import { createClient } from 'npm:@supabase/supabase-js@2';

// Records the forced liquidations of a few cryptos, as Binance and Bybit publish them on their free public feeds.
// Called every minute, it listens a little longer than a minute so that two calls overlap and nothing falls between.
// Each liquidation is kept only if the exchange's own trades show it was executed: same contract, same side,
// same size, at the same moment. Its price is then the executed one. Nothing is estimated.
// Bybit sends every liquidation; Binance at most one per contract and per second, so its totals are a floor.
const BASES = ['BTC', 'ETH', 'SOL'];
const LISTEN_MS = 64_000;
const BINANCE_FEED = 'wss://fstream.binance.com/market/stream?streams=';
const BYBIT_FEED = 'wss://stream.bybit.com/v5/public/linear';

export type Liquidation = { exchange: 'binance' | 'bybit'; base: string; time_ms: number; side: 'long' | 'short'; price: number; quantity: number };
export type Trade = { base: string; time: number; price: number; quantity: number; takerSells: boolean };

const baseOf = (symbol: string) => (symbol?.endsWith('USDT') ? symbol.slice(0, -4) : '');

// Pure: a liquidation of the Binance feed, or null. A forced SELL closes a long, a forced BUY a short.
// The average price and the quantity filled are the executed ones.
export const parseBinance = (order: Record<string, string | number> | undefined): Liquidation | null => {
  if (!order) return null;
  const base = baseOf(String(order.s));
  const price = Number(order.ap);
  const quantity = Number(order.z);
  const time = Number(order.T);
  if (!BASES.includes(base) || !(price > 0) || !(quantity > 0) || !(time > 0)) return null;
  if (order.S !== 'SELL' && order.S !== 'BUY') return null;
  return { exchange: 'binance', base, time_ms: time, side: order.S === 'SELL' ? 'long' : 'short', price, quantity };
};

// Pure: the liquidations of one Bybit message. Bybit names the position: "Buy" is a long that was liquidated.
// Its price is the bankruptcy price of the position, replaced by the executed price once checked.
export const parseBybit = (items: Array<Record<string, string | number>> | undefined): Liquidation[] => {
  const list: Liquidation[] = [];
  for (const item of items ?? []) {
    const base = baseOf(String(item.s));
    const price = Number(item.p);
    const quantity = Number(item.v);
    const time = Number(item.T);
    if (!BASES.includes(base) || !(price > 0) || !(quantity > 0) || !(time > 0)) continue;
    if (item.S !== 'Buy' && item.S !== 'Sell') continue;
    list.push({ exchange: 'bybit', base, time_ms: time, side: item.S === 'Buy' ? 'long' : 'short', price, quantity });
  }
  return list;
};

// Pure: the liquidation as executed, or null when no trade shows it.
// A long is closed by a forced sale, so the taker of the matching trades sold; a short, the opposite.
// Binance: within a second, trades of one same moment on the closing side that add up to the quantity filled,
// with the average price of the liquidation inside their price range.
// Bybit: one trade of exactly the same size on the closing side within a second; its price is the executed one.
export const verify = (event: Liquidation, trades: Trade[]): Liquidation | null => {
  const takerSells = event.side === 'long';
  if (event.exchange === 'binance') {
    // Trades are grouped by their own time: one forced order fills at one moment of the matching engine.
    const groups = new Map<number, { quantity: number; low: number; high: number }>();
    for (const trade of trades) {
      if (trade.base !== event.base || trade.takerSells !== takerSells || Math.abs(trade.time - event.time_ms) > 1000) continue;
      const group = groups.get(trade.time) ?? { quantity: 0, low: Infinity, high: -Infinity };
      group.quantity += trade.quantity;
      group.low = Math.min(group.low, trade.price);
      group.high = Math.max(group.high, trade.price);
      groups.set(trade.time, group);
    }
    for (const group of groups.values()) {
      if (group.quantity >= event.quantity * 0.999 && event.price >= group.low - 1e-9 && event.price <= group.high + 1e-9) return event;
    }
    return null;
  }
  let best: Trade | null = null;
  for (const trade of trades) {
    if (trade.base !== event.base || trade.takerSells !== takerSells || Math.abs(trade.time - event.time_ms) > 1000) continue;
    if (Math.abs(trade.quantity - event.quantity) > event.quantity * 1e-9) continue;
    if (!best || Math.abs(trade.time - event.time_ms) < Math.abs(best.time - event.time_ms)) best = trade;
  }
  return best ? { ...event, price: best.price } : null;
};

const listen = (url: string, subscribe: unknown[] | null, onMessage: (message: any) => void, ping: unknown | null) =>
  new Promise<string>((resolve) => {
    let status = 'no connection';
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch (error) {
      resolve(`error: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    let pinger: number | undefined;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(pinger);
      try {
        socket.close();
      } catch {}
      resolve(status);
    };
    const timer = setTimeout(finish, LISTEN_MS);
    socket.onopen = () => {
      status = 'listening';
      for (const message of subscribe ?? []) socket.send(JSON.stringify(message));
      if (ping) pinger = setInterval(() => socket.readyState === 1 && socket.send(JSON.stringify(ping)), 20_000);
    };
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data));
        if (message?.success === false) status = `refused: ${message.ret_msg ?? ''}`;
        onMessage(message);
      } catch {}
    };
    socket.onerror = () => {
      status = status === 'listening' ? 'interrupted' : 'unreachable';
    };
    socket.onclose = () => {
      clearTimeout(timer);
      finish();
    };
  });

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Liquidation recording is not configured on the server.' }, { status: 503 });
  }
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  // Only the scheduled job may call: it writes a single-use token just before.
  const cronToken = request.headers.get('x-cron-token') ?? '';
  let authorized = false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cronToken)) {
    const { data: consumed, error: tokenError } = await admin
      .from('paper_cron_tokens')
      .delete()
      .eq('token', cronToken)
      .gt('created_at', new Date(Date.now() - 120_000).toISOString())
      .select('token');
    authorized = !tokenError && (consumed ?? []).length === 1;
  }
  if (!authorized) return Response.json({ error: 'Unauthorized.' }, { status: 401 });

  const received: Liquidation[] = [];
  const trades = { binance: [] as Trade[], bybit: [] as Trade[] };
  const pairs = BASES.map((base) => `${base.toLowerCase()}usdt`);
  const [binance, bybit] = await Promise.all([
    listen(`${BINANCE_FEED}${[...pairs.map((pair) => `${pair}@forceOrder`), ...pairs.map((pair) => `${pair}@aggTrade`)].join('/')}`, null, (message) => {
      const data = message?.data;
      if (data?.e === 'forceOrder') {
        const event = parseBinance(data.o);
        if (event) received.push(event);
      } else if (data?.e === 'aggTrade') {
        // The buyer is the maker when the taker sold.
        trades.binance.push({ base: baseOf(String(data.s)), time: Number(data.T), price: Number(data.p), quantity: Number(data.q), takerSells: data.m === true });
      }
    }, null),
    listen(BYBIT_FEED, [{ op: 'subscribe', args: [...BASES.map((base) => `allLiquidation.${base}USDT`), ...BASES.map((base) => `publicTrade.${base}USDT`)] }], (message) => {
      if (message?.topic?.startsWith('allLiquidation.')) received.push(...parseBybit(message.data));
      else if (message?.topic?.startsWith('publicTrade.')) {
        for (const trade of message.data ?? []) {
          trades.bybit.push({ base: baseOf(String(trade.s)), time: Number(trade.T), price: Number(trade.p), quantity: Number(trade.v), takerSells: trade.S === 'Sell' });
        }
      }
    }, { op: 'ping' })
  ]);

  const kept: Liquidation[] = [];
  let unverified = 0;
  for (const event of received) {
    const checked = verify(event, trades[event.exchange]);
    if (checked) kept.push(checked);
    else unverified += 1;
  }
  if (kept.length > 0) {
    const { error } = await admin.from('liquidation_events').upsert(kept, { onConflict: 'exchange,base,time_ms,side,price,quantity', ignoreDuplicates: true });
    if (error) {
      console.error('Unable to save the liquidations:', error);
      return Response.json({ error: 'Unable to save the liquidations.' }, { status: 502 });
    }
  }
  return Response.json({
    feeds: { binance, bybit },
    trades: { binance: trades.binance.length, bybit: trades.bybit.length },
    received: received.length,
    saved: kept.length,
    unverified
  });
});
