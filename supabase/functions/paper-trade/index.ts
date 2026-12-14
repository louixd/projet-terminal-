// @ts-ignore Deno resolves npm: imports at runtime; the workspace TypeScript resolver does not.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CLOSE_ONLY_SYMBOLS, getPrices } from '../_shared/market-data.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function parseOptionalPrice(value: unknown): number | null | undefined {
  if (value === null || value === '') return null;
  const price = Number(value);
  return Number.isFinite(price) && price > 0 && price <= 1_000_000
    ? price
    : undefined;
}

function isPositionId(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Méthode non autorisée.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const marketDataApiKey = Deno.env.get('TWELVE_DATA_API_KEY');
  if (!supabaseUrl || !serviceRoleKey || !marketDataApiKey) {
    return jsonResponse({ error: 'Le compte démo n’est pas configuré sur le serveur.' }, 503);
  }

  const authorization = request.headers.get('authorization');
  const accessToken = authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!accessToken) return jsonResponse({ error: 'Connecte-toi pour passer un ordre.' }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: { user }, error: authError } = await admin.auth.getUser(accessToken);
  if (authError || !user) return jsonResponse({ error: 'Ta session a expiré. Reconnecte-toi.' }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Requête invalide.' }, 400);
  }

  const action = body.action;
  try {
    if (action === 'order' || action === 'buy') {
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const side = action === 'buy' ? 'long' : body.side;
      const quantity = Number(body.quantity);
      const leverage = Number(body.leverage);
      const limitPrice = parseOptionalPrice(action === 'buy' ? body.max_price : body.limit_price);
      const takeProfit = parseOptionalPrice(body.take_profit);
      const stopLoss = parseOptionalPrice(body.stop_loss);
      // A stop entry order needs a trigger price; without order_type the order is a limit order as before.
      const orderType = body.order_type == null ? 'limit' : body.order_type;
      if ((orderType !== 'limit' && orderType !== 'stop') || (orderType === 'stop' && limitPrice == null)) {
        return jsonResponse({ error: 'Type d’ordre invalide : un ordre stop demande un prix de déclenchement.' }, 400);
      }
      if (!/^[A-Z0-9][A-Z0-9./-]{0,19}$/.test(symbol)
        || (side !== 'long' && side !== 'short')
        || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000
        || !Number.isFinite(leverage) || leverage < 1 || leverage > 10
        || limitPrice === undefined || takeProfit === undefined || stopLoss === undefined
        || (body.account_id != null && !isPositionId(body.account_id))) {
        return jsonResponse({ error: 'Saisis un symbole valide (ex. AAPL, SPY, BTC/USD), un sens (long ou short), une quantité, un levier (1x–10x) et des prix valides.' }, 400);
      }

      if (CLOSE_ONLY_SYMBOLS.has(symbol)) {
        return jsonResponse({ error: `${symbol} est un indice suivi en clôtures quotidiennes : il ne se négocie pas sur le compte démo. Choisis un ETF équivalent, par exemple SPY ou QQQ.` }, 400);
      }

      const [price] = Object.values(await getPrices([symbol], marketDataApiKey));
      const { data, error } = await admin.rpc('place_paper_order', {
        p_user_id: user.id,
        p_symbol: symbol,
        p_side: side,
        p_quantity: quantity,
        p_leverage: leverage,
        p_limit_price: limitPrice,
        p_take_profit: takeProfit,
        p_stop_loss: stopLoss,
        p_current_price: price,
        // Null targets the demo account; otherwise the order goes to one of the user's prop accounts.
        p_account_id: body.account_id ?? null,
        // Only sent for stop orders, so limit and market orders keep working with an older database.
        ...(orderType === 'stop' ? { p_order_type: 'stop' } : {})
      });
      if (error) {
        return jsonResponse({ error: error.message }, error.code === '23514' ? 409 : 400);
      }
      return jsonResponse({ order: data });
    }

    // Runs the market cycle for the symbols this user holds, so stops, targets and limit orders
    // execute while the site is open even if the scheduled refresh is not configured.
    if (action === 'refresh') {
      const [{ data: positions, error: positionsError }, { data: orders, error: ordersError }] = await Promise.all([
        admin.from('paper_positions').select('symbol').eq('user_id', user.id).eq('status', 'open'),
        admin.from('paper_limit_orders').select('symbol').eq('user_id', user.id).eq('status', 'pending')
      ]);
      if (positionsError || ordersError) return jsonResponse({ error: 'Impossible de charger tes positions.' }, 500);
      const symbols = [...new Set([...(positions ?? []), ...(orders ?? [])].map(({ symbol }) => symbol))].slice(0, 8);
      if (symbols.length === 0) return jsonResponse({ filled_orders: 0, closed_positions: 0, updated_symbols: 0 });

      const prices = await getPrices(symbols, marketDataApiKey, { partial: true });
      if (Object.keys(prices).length === 0) return jsonResponse({ filled_orders: 0, closed_positions: 0, updated_symbols: 0 });
      const { data, error } = await admin.rpc('run_paper_market_cycle', { p_prices: prices });
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ ...data, updated_symbols: Object.keys(prices).length });
    }

    if (action === 'cancel_limit') {
      if (!isPositionId(body.order_id)) {
        return jsonResponse({ error: 'Choisis un ordre limite en attente à annuler.' }, 400);
      }

      const { data, error } = await admin.rpc('cancel_paper_limit_order', {
        p_user_id: user.id,
        p_order_id: body.order_id
      });
      if (error) return jsonResponse({ error: error.message }, error.code === 'P0002' ? 404 : 400);
      return jsonResponse({ order: data });
    }

    if (action === 'set_brackets' || action === 'sell_limit') {
      const positionId = body.position_id;
      if (!isPositionId(positionId)) {
        return jsonResponse({ error: 'Choisis une position ouverte.' }, 400);
      }

      const { data: position, error: positionError } = await admin
        .from('paper_positions')
        .select('symbol')
        .eq('id', positionId)
        .eq('user_id', user.id)
        .eq('status', 'open')
        .maybeSingle();
      if (positionError) return jsonResponse({ error: 'Impossible de charger cette position.' }, 500);
      if (!position) return jsonResponse({ error: 'Cette position ouverte est introuvable.' }, 404);

      if (action === 'sell_limit') {
        const limitPrice = parseOptionalPrice(body.limit_price);
        if (limitPrice === undefined) {
          return jsonResponse({ error: 'Saisis un prix limite de vente valide en USD ou laisse le champ vide pour l’annuler.' }, 400);
        }

        const [price] = limitPrice === null
          ? [null]
          : Object.values(await getPrices([position.symbol], marketDataApiKey));
        const { data, error } = await admin.rpc('place_paper_sell_limit', {
          p_user_id: user.id,
          p_position_id: positionId,
          p_limit_price: limitPrice,
          p_current_price: price
        });
        if (error) return jsonResponse({ error: error.message }, error.code === 'P0002' ? 404 : 400);
        return jsonResponse({ order: data });
      }

      const [price] = Object.values(await getPrices([position.symbol], marketDataApiKey));
      const takeProfit = parseOptionalPrice(body.take_profit);
      const stopLoss = parseOptionalPrice(body.stop_loss);
      if (takeProfit === undefined || stopLoss === undefined) {
        return jsonResponse({ error: 'Saisis un prix de take profit ou stop loss valide en USD.' }, 400);
      }
      const { data, error } = await admin.rpc('set_paper_position_brackets', {
        p_user_id: user.id,
        p_position_id: positionId,
        p_take_profit: takeProfit,
        p_stop_loss: stopLoss,
        p_current_price: price
      });
      if (error) return jsonResponse({ error: error.message }, error.code === 'P0002' ? 404 : 400);
      return jsonResponse({ order: data });
    }

    if (action === 'sell') {
      const positionId = body.position_id;
      if (!isPositionId(positionId)) {
        return jsonResponse({ error: 'Choisis une position ouverte à clôturer.' }, 400);
      }

      const { data: position, error: positionError } = await admin
        .from('paper_positions')
        .select('symbol')
        .eq('id', positionId)
        .eq('user_id', user.id)
        .eq('status', 'open')
        .maybeSingle();
      if (positionError) return jsonResponse({ error: 'Impossible de charger cette position.' }, 500);
      if (!position) return jsonResponse({ error: 'Cette position ouverte est introuvable.' }, 404);

      const [price] = Object.values(await getPrices([position.symbol], marketDataApiKey));
      // A fraction below 1 closes only that share of the position.
      const fraction = body.fraction == null ? 1 : Number(body.fraction);
      if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
        return jsonResponse({ error: 'Choisis une part à clôturer entre 1 et 100 %.' }, 400);
      }
      const { data, error } = fraction < 1
        ? await admin.rpc('close_paper_position_part', {
          p_user_id: user.id,
          p_position_id: positionId,
          p_fraction: fraction,
          p_price: price
        })
        : await admin.rpc('close_paper_position', {
          p_user_id: user.id,
          p_position_id: positionId,
          p_price: price
        });
      if (error) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ order: data });
    }

    return jsonResponse({ error: 'Action inconnue.' }, 400);
  } catch (error) {
    console.error('Paper trade failed:', error);
    const message = error instanceof Error ? error.message : 'L’ordre n’a pas pu être exécuté.';
    return jsonResponse({ error: message }, 502);
  }
});
