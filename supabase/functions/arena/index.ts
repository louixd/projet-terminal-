// @ts-nocheck Deno resolves npm: imports and its own globals at runtime.
// Games server: the daily challenge. Every price and every result is computed here.
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const jsonResponse = (body, status = 200) => Response.json(body, { status, headers: corsHeaders });

const BINANCE = 'https://data-api.binance.vision/api/v3';
const DAILY_PAIRS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LINKUSDT'];
const VISIBLE = 120;
const HIDDEN = 40;
const QUARTER_HOUR = 15 * 60 * 1000;
const STOPS = [0.005, 0.01, 0.02];
const TARGETS = [0.01, 0.02, 0.04];
// Each change of position costs this share of the stake, so that switching all the time does not pay.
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

    return jsonResponse({ error: 'Action inconnue.' }, 400);
  } catch (error) {
    console.error('Arena request failed:', error);
    return jsonResponse({ error: 'Les cours sont indisponibles pour le moment. Réessaie dans un instant.' }, 503);
  }
}

if (typeof Deno !== 'undefined') Deno.serve((request) => handle(request, Deno.env));
