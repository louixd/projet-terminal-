// @ts-nocheck Deno resolves npm: imports and its own globals at runtime.
// Games server: the daily challenge and the duels. Every price and every result is computed here.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const jsonResponse = (body, status = 200) => Response.json(body, { status, headers: corsHeaders });

const BINANCE = 'https://data-api.binance.vision/api/v3';
const DUEL_PAIRS = { 'BTC/USD': 'BTCUSDT', 'ETH/USD': 'ETHUSDT', 'SOL/USD': 'SOLUSDT' };
const DAILY_PAIRS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LINKUSDT'];
const VISIBLE = 120;
const HIDDEN = 40;
const QUARTER_HOUR = 15 * 60 * 1000;
const STOPS = [0.005, 0.01, 0.02];
const TARGETS = [0.01, 0.02, 0.04];
// Each change of position costs this share of the stake, so that switching all the time does not pay.
const MOVE_COST = 0.0002;
const MOVE_PAUSE_MS = 1500;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// The scenario of a day depends on a server secret: it cannot be worked out from the date alone.
export async function dailyScenario(day, secret) {
  const seed = await sha256Hex(`${day}:${secret}`);
  const pair = DAILY_PAIRS[parseInt(seed.slice(0, 8), 16) % DAILY_PAIRS.length];
  const from = Date.UTC(2021, 0, 1);
  const to = Date.parse(`${day}T00:00:00Z`) - 90 * 24 * 3600 * 1000;
  const share = parseInt(seed.slice(8, 16), 16) / 0xffffffff;
  const end = Math.floor((from + share * (to - from)) / QUARTER_HOUR) * QUARTER_HOUR;
  return { pair, end };
}

async function fetchDailyCandles(scenario) {
  const total = VISIBLE + HIDDEN;
  const url = `${BINANCE}/klines?symbol=${scenario.pair}&interval=15m&endTime=${scenario.end}&limit=${total}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error('Market data unavailable');
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length < total) throw new Error('Market data incomplete');
  return rows.slice(-total).map((row) => ({
    time: Number(row[0]), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5])
  }));
}

// Prices are rebased to 100 and dates are dropped, so the chart does not give the asset or the period away.
export function maskCandles(candles, base, volumeBase) {
  const scale = 100 / base;
  return candles.map((candle) => [
    Number((candle.open * scale).toFixed(3)), Number((candle.high * scale).toFixed(3)),
    Number((candle.low * scale).toFixed(3)), Number((candle.close * scale).toFixed(3)),
    Number((candle.volume / volumeBase).toFixed(3))
  ]);
}

// Result in R: -1 at the stop, target / stop at the target, otherwise the open result when the period ends.
// When one candle touches both levels, the stop is counted first.
export function scoreTrade(entry, hidden, side, stop, target) {
  const direction = side === 'short' ? -1 : 1;
  const stopPrice = entry * (1 - direction * stop);
  const targetPrice = entry * (1 + direction * target);
  for (const candle of hidden) {
    const worst = direction === 1 ? candle.low : candle.high;
    const best = direction === 1 ? candle.high : candle.low;
    if (direction * (worst - stopPrice) <= 0) return -1;
    if (direction * (best - targetPrice) >= 0) return Number((target / stop).toFixed(3));
  }
  const last = hidden[hidden.length - 1].close;
  return Number((direction * (last / entry - 1) / stop).toFixed(3));
}

// Result of one duel player in percent: the stake follows the price while a position is held.
export function duelResult(moves, endPrice) {
  let equity = 1;
  let position = 'flat';
  let entry = 0;
  const settle = (price) => {
    if (position !== 'flat') equity *= 1 + (position === 'short' ? -1 : 1) * (price / entry - 1);
  };
  for (const move of moves) {
    if (move.position === position) continue;
    const price = Number(move.price);
    settle(price);
    if (move.position !== 'flat') equity *= 1 - MOVE_COST;
    position = move.position;
    entry = price;
  }
  settle(endPrice);
  return Number(((equity - 1) * 100).toFixed(4));
}

async function livePrice(symbol) {
  const response = await fetch(`${BINANCE}/ticker/price?symbol=${DUEL_PAIRS[symbol]}`, { signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error('Price unavailable');
  const price = Number((await response.json()).price);
  if (!Number.isFinite(price) || price <= 0) throw new Error('Price unavailable');
  return price;
}

async function usernames(admin, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data } = await admin.from('profiles').select('id, username').in('id', unique);
  return Object.fromEntries((data ?? []).map((row) => [row.id, row.username]));
}

async function dailyBoard(admin, day) {
  const { data: entries } = await admin.from('daily_challenge_entries')
    .select('user_id, side, result_r, created_at').eq('day', day)
    .order('result_r', { ascending: false }).order('created_at').limit(20);
  const names = await usernames(admin, (entries ?? []).map((entry) => entry.user_id));
  return (entries ?? []).map((entry, index) => ({
    rank: index + 1, username: names[entry.user_id] ?? null, side: entry.side, result_r: Number(entry.result_r)
  }));
}

async function dailyView(admin, user, secret) {
  const day = utcDay();
  const scenario = await dailyScenario(day, secret);
  const candles = await fetchDailyCandles(scenario);
  const base = candles[0].open;
  const volumeBase = Math.max(...candles.map((candle) => candle.volume)) || 1;
  const view = { day, candles: maskCandles(candles.slice(0, VISIBLE), base, volumeBase), stops: STOPS, targets: TARGETS, hidden_count: HIDDEN };
  if (!user) return { view, candles };
  const { data: entry } = await admin.from('daily_challenge_entries')
    .select('side, stop_pct, target_pct, result_r').eq('day', day).eq('user_id', user.id).maybeSingle();
  if (entry) {
    view.entry = { side: entry.side, stop: Number(entry.stop_pct), target: Number(entry.target_pct), result_r: Number(entry.result_r) };
    // The answer is shown only to players who have already played.
    view.reveal = {
      candles: maskCandles(candles.slice(VISIBLE), base, volumeBase),
      pair: scenario.pair.replace('USDT', '/USD'),
      from: new Date(candles[0].time).toISOString(),
      to: new Date(candles[candles.length - 1].time).toISOString()
    };
    view.board = await dailyBoard(admin, day);
  }
  return { view, candles };
}

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

async function duelView(admin, duel, user) {
  const { data: moves } = await admin.from('duel_moves').select('user_id, position, price').eq('duel_id', duel.id).order('id');
  const names = await usernames(admin, [duel.host_id, duel.guest_id]);
  const mine = (moves ?? []).filter((move) => move.user_id === user.id);
  const view = {
    id: duel.id, code: duel.code, symbol: duel.symbol, minutes: duel.minutes, status: duel.status,
    start_at: duel.start_at, end_at: duel.end_at, start_price: duel.start_price == null ? null : Number(duel.start_price),
    end_price: duel.end_price == null ? null : Number(duel.end_price),
    host: names[duel.host_id] ?? null, guest: duel.guest_id ? names[duel.guest_id] ?? null : null,
    me: duel.host_id === user.id ? 'host' : 'guest',
    my_position: mine.length ? mine[mine.length - 1].position : 'flat',
    server_now: new Date().toISOString()
  };
  if (duel.status === 'live') {
    const price = await livePrice(duel.symbol);
    view.price = price;
    view.host_result = duelResult((moves ?? []).filter((move) => move.user_id === duel.host_id), price);
    view.guest_result = duelResult((moves ?? []).filter((move) => move.user_id === duel.guest_id), price);
  } else if (duel.status === 'finished') {
    view.host_result = Number(duel.host_result);
    view.guest_result = Number(duel.guest_result);
    view.winner = duel.winner_id == null ? 'draw' : duel.winner_id === duel.host_id ? 'host' : 'guest';
  }
  return view;
}

// Ends a duel whose time is over. The update is conditional, so two players asking at once settle it only once.
async function finishDuel(admin, duel) {
  const price = await livePrice(duel.symbol);
  const { data: moves } = await admin.from('duel_moves').select('user_id, position, price').eq('duel_id', duel.id).order('id');
  const hostResult = duelResult((moves ?? []).filter((move) => move.user_id === duel.host_id), price);
  const guestResult = duelResult((moves ?? []).filter((move) => move.user_id === duel.guest_id), price);
  const winner = hostResult === guestResult ? null : hostResult > guestResult ? duel.host_id : duel.guest_id;
  const { data } = await admin.from('duels')
    .update({ status: 'finished', end_price: price, host_result: hostResult, guest_result: guestResult, winner_id: winner })
    .eq('id', duel.id).eq('status', 'live').select().maybeSingle();
  if (data) return data;
  const { data: current } = await admin.from('duels').select().eq('id', duel.id).single();
  return current;
}

async function loadDuel(admin, id, user) {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const { data: duel } = await admin.from('duels').select().eq('id', id).maybeSingle();
  if (!duel || (duel.host_id !== user.id && duel.guest_id !== user.id)) return null;
  return duel;
}

export async function handle(request, env) {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405);
  const supabaseUrl = env.get('SUPABASE_URL');
  const serviceRoleKey = env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ error: 'Les jeux ne sont pas configurés sur le serveur.' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Requête invalide.' }, 400);
  }
  const action = body?.action;

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const accessToken = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  let user = null;
  if (accessToken) {
    const { data, error } = await admin.auth.getUser(accessToken);
    if (!error) user = data.user;
  }

  try {
    // A visitor can look at the challenge of the day; everything else needs an account.
    if (action === 'daily_get') return jsonResponse((await dailyView(admin, user, serviceRoleKey)).view);
    if (!user) return jsonResponse({ error: 'Connecte-toi pour jouer.' }, 401);

    if (action === 'daily_answer') {
      const stop = Number(body.stop);
      const target = Number(body.target);
      if ((body.side !== 'long' && body.side !== 'short') || !STOPS.includes(stop) || !TARGETS.includes(target)) {
        return jsonResponse({ error: 'Choisis un sens, un stop et un objectif proposés.' }, 400);
      }
      const { view, candles } = await dailyView(admin, user, serviceRoleKey);
      if (view.entry) return jsonResponse({ error: 'Tu as déjà joué le défi du jour.' }, 409);
      const result = scoreTrade(candles[VISIBLE - 1].close, candles.slice(VISIBLE), body.side, stop, target);
      const { error } = await admin.from('daily_challenge_entries')
        .insert({ day: view.day, user_id: user.id, side: body.side, stop_pct: stop, target_pct: target, result_r: result });
      if (error) return jsonResponse({ error: error.code === '23505' ? 'Tu as déjà joué le défi du jour.' : 'Impossible d’enregistrer ta réponse.' }, 409);
      return jsonResponse((await dailyView(admin, user, serviceRoleKey)).view);
    }

    if (action === 'duel_list') {
      const [{ data: open }, { data: mine }] = await Promise.all([
        admin.from('duels').select('id, code, symbol, minutes, host_id, created_at').eq('status', 'waiting')
          .neq('host_id', user.id).gte('created_at', new Date(Date.now() - 30 * 60 * 1000).toISOString())
          .order('created_at', { ascending: false }).limit(10),
        admin.from('duels').select().or(`host_id.eq.${user.id},guest_id.eq.${user.id}`).neq('status', 'cancelled')
          .order('created_at', { ascending: false }).limit(10)
      ]);
      const names = await usernames(admin, [...(open ?? []).map((duel) => duel.host_id), ...(mine ?? []).flatMap((duel) => [duel.host_id, duel.guest_id])]);
      return jsonResponse({
        open: (open ?? []).map((duel) => ({ code: duel.code, symbol: duel.symbol, minutes: duel.minutes, host: names[duel.host_id] ?? null })),
        mine: (mine ?? []).map((duel) => ({
          id: duel.id, code: duel.code, symbol: duel.symbol, minutes: duel.minutes, status: duel.status,
          opponent: names[duel.host_id === user.id ? duel.guest_id : duel.host_id] ?? null,
          my_result: duel.status === 'finished' ? Number(duel.host_id === user.id ? duel.host_result : duel.guest_result) : null,
          their_result: duel.status === 'finished' ? Number(duel.host_id === user.id ? duel.guest_result : duel.host_result) : null,
          outcome: duel.status !== 'finished' ? null : duel.winner_id == null ? 'draw' : duel.winner_id === user.id ? 'won' : 'lost'
        }))
      });
    }

    if (action === 'duel_create') {
      const minutes = Number(body.minutes);
      if (!DUEL_PAIRS[body.symbol] || (minutes !== 5 && minutes !== 15)) return jsonResponse({ error: 'Choisis un actif et une durée proposés.' }, 400);
      // One waiting duel per player: a new one replaces the previous.
      await admin.from('duels').update({ status: 'cancelled' }).eq('host_id', user.id).eq('status', 'waiting');
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const { data, error } = await admin.from('duels')
          .insert({ code: randomCode(), symbol: body.symbol, minutes, host_id: user.id }).select().single();
        if (!error) return jsonResponse({ duel: await duelView(admin, data, user) });
        if (error.code !== '23505') break;
      }
      return jsonResponse({ error: 'Impossible de créer le duel.' }, 500);
    }

    if (action === 'duel_join') {
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!/^[A-Z2-9]{6}$/.test(code)) return jsonResponse({ error: 'Code de duel invalide.' }, 400);
      const { data: waiting } = await admin.from('duels').select().eq('code', code).maybeSingle();
      if (!waiting || waiting.status !== 'waiting') return jsonResponse({ error: 'Ce duel n’est plus disponible.' }, 404);
      if (waiting.host_id === user.id) return jsonResponse({ error: 'Tu ne peux pas rejoindre ton propre duel.' }, 400);
      const price = await livePrice(waiting.symbol);
      const now = Date.now();
      const { data: started } = await admin.from('duels').update({
        guest_id: user.id, status: 'live', start_price: price,
        start_at: new Date(now).toISOString(), end_at: new Date(now + waiting.minutes * 60 * 1000).toISOString()
      }).eq('id', waiting.id).eq('status', 'waiting').select().maybeSingle();
      if (!started) return jsonResponse({ error: 'Ce duel n’est plus disponible.' }, 409);
      return jsonResponse({ duel: await duelView(admin, started, user) });
    }

    if (action === 'duel_state' || action === 'duel_move' || action === 'duel_cancel') {
      let duel = await loadDuel(admin, body.duel_id, user);
      if (!duel) return jsonResponse({ error: 'Duel introuvable.' }, 404);

      if (action === 'duel_cancel') {
        if (duel.host_id !== user.id || duel.status !== 'waiting') return jsonResponse({ error: 'Ce duel ne peut plus être annulé.' }, 409);
        await admin.from('duels').update({ status: 'cancelled' }).eq('id', duel.id).eq('status', 'waiting');
        return jsonResponse({ cancelled: true });
      }

      if (duel.status === 'live' && Date.now() >= Date.parse(duel.end_at)) duel = await finishDuel(admin, duel);

      if (action === 'duel_move') {
        if (duel.status !== 'live') return jsonResponse({ error: duel.status === 'waiting' ? 'Le duel n’a pas encore commencé.' : 'Le duel est terminé.' }, 409);
        if (!['long', 'short', 'flat'].includes(body.position)) return jsonResponse({ error: 'Position invalide.' }, 400);
        const { data: last } = await admin.from('duel_moves').select('position, created_at')
          .eq('duel_id', duel.id).eq('user_id', user.id).order('id', { ascending: false }).limit(1).maybeSingle();
        if ((last?.position ?? 'flat') !== body.position) {
          if (last && Date.now() - Date.parse(last.created_at) < MOVE_PAUSE_MS) return jsonResponse({ error: 'Attends une seconde entre deux changements.' }, 429);
          const price = await livePrice(duel.symbol);
          await admin.from('duel_moves').insert({ duel_id: duel.id, user_id: user.id, position: body.position, price });
        }
      }
      return jsonResponse({ duel: await duelView(admin, duel, user) });
    }

    return jsonResponse({ error: 'Action inconnue.' }, 400);
  } catch (error) {
    console.error('Arena request failed:', error);
    return jsonResponse({ error: 'Les cours sont indisponibles pour le moment. Réessaie dans un instant.' }, 503);
  }
}

if (typeof Deno !== 'undefined') Deno.serve((request) => handle(request, Deno.env));
