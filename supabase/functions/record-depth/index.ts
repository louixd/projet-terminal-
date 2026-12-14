import { createClient } from 'npm:@supabase/supabase-js@2';

// Records the order book of a few cryptos for the liquidity map: two samples per call, 30 seconds apart.
// Binance's public market-data host, free and without a key.
const DEPTH = 'https://data-api.binance.vision/api/v3/depth';
const BASES = ['BTC', 'ETH', 'SOL'];
const RANGE = 0.02;
const SAMPLES = 2;
const GAP_MS = 30_000;

const niceStep = (raw: number) => {
  const power = 10 ** Math.floor(Math.log10(raw));
  const ratio = raw / power;
  return (ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10) * power;
};

type Column = { t: number; s: number; b: number; a: number; k: number[]; v: number[] };

// One sample: resting orders within ±2 % of the price, summed in dollars per price level
// (buy orders positive, sell orders negative).
const sample = async (base: string): Promise<Column | null> => {
  const response = await fetch(`${DEPTH}?symbol=${base}USDT&limit=5000`);
  if (!response.ok) throw new Error(`depth ${base} ${response.status}`);
  const book = await response.json();
  const bid = Number(book.bids?.[0]?.[0]);
  const ask = Number(book.asks?.[0]?.[0]);
  if (!(bid > 0) || !(ask > bid)) return null;
  const mid = (bid + ask) / 2;
  const step = niceStep(mid * 0.00025);
  const buckets = new Map<number, number>();
  const collect = (levels: [string, string][], sign: number) => {
    for (const [rawPrice, rawSize] of levels) {
      const price = Number(rawPrice);
      if (price < mid * (1 - RANGE) || price > mid * (1 + RANGE)) continue;
      const key = Math.round(price / step);
      buckets.set(key, (buckets.get(key) ?? 0) + sign * Number(rawSize) * price);
    }
  };
  collect(book.bids, 1);
  collect(book.asks, -1);
  const keys: number[] = [];
  const values: number[] = [];
  for (const [key, value] of [...buckets].sort((first, second) => first[0] - second[0])) {
    if (Math.abs(value) < 500) continue;
    keys.push(key);
    values.push(Math.round(value));
  }
  return { t: Math.round(Date.now() / 1000), s: step, b: bid, a: ask, k: keys, v: values };
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Depth recording is not configured on the server.' }, { status: 503 });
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

  const minute = Math.floor(Date.now() / 60000);
  const columns = new Map<string, Column[]>(BASES.map((base) => [base, []]));
  const failures: string[] = [];
  for (let round = 0; round < SAMPLES; round += 1) {
    if (round > 0) await new Promise((resolve) => setTimeout(resolve, GAP_MS));
    await Promise.all(BASES.map(async (base) => {
      try {
        const column = await sample(base);
        if (column) columns.get(base)!.push(column);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }));
    // Saved after each round, so a late second sample never loses the first.
    const rows = BASES.filter((base) => columns.get(base)!.length > 0).map((base) => ({ base, minute, columns: columns.get(base) }));
    if (rows.length > 0) {
      const { error } = await admin.from('depth_minutes').upsert(rows, { onConflict: 'base,minute' });
      if (error) {
        console.error('Unable to save the depth history:', error);
        return Response.json({ error: 'Unable to save the depth history.' }, { status: 502 });
      }
    }
  }
  if (failures.length > 0) console.error('Depth samples missed:', failures.join(', '));
  return Response.json({ minute, saved: Object.fromEntries([...columns].map(([base, list]) => [base, list.length])), failures });
});
