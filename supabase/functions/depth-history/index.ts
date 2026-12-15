import { createClient } from 'npm:@supabase/supabase-js@2';

// Long history of the liquidity map, from the daily files Binance publishes for free on data.binance.vision:
// resting orders of the perpetual futures within ±0.2, 1, 2, 3, 4 and 5 % of the price, every 30 seconds,
// and the 5-minute candles of the same contract. A day is read once, reduced to one value per 5 minutes,
// then served from the depth_days table.
const ARCHIVE = 'https://data.binance.vision/data/futures/um/daily';
const BASES = new Set(['BTC', 'ETH', 'SOL']);
const PERCENTAGES = [-5, -4, -3, -2, -1, -0.2, 0.2, 1, 2, 3, 4, 5];
const SLOTS = 288;
const MAX_DAYS = 4;
const OLDEST_DAYS = 400;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' }
});

// The archive files are zip files holding one CSV: the central directory says where it starts and how it is packed.
export async function unzipFirst(bytes: Uint8Array): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('Not a zip file');
  const central = view.getUint32(end + 16, true);
  if (view.getUint32(central, true) !== 0x02014b50) throw new Error('Broken zip directory');
  const method = view.getUint16(central + 10, true);
  const packedSize = view.getUint32(central + 20, true);
  const local = view.getUint32(central + 42, true);
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const packed = bytes.subarray(start, start + packedSize);
  if (method === 0) return new TextDecoder().decode(packed);
  if (method !== 8) throw new Error(`Unsupported zip method ${method}`);
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(stream).text();
}

// Pure: one day of depth samples and 5-minute candles → 288 prices and 288 × 12 average depths (thousands of USD).
export function reduceDay(depthCsv: string, candleCsv: string, dayStart: number) {
  const sums = new Float64Array(SLOTS * PERCENTAGES.length);
  const counts = new Uint16Array(SLOTS * PERCENTAGES.length);
  for (const line of depthCsv.split('\n')) {
    const [stamp, percentage, , notional] = line.split(',');
    const column = PERCENTAGES.indexOf(Number(percentage));
    const value = Number(notional);
    if (column < 0 || !Number.isFinite(value) || !stamp) continue;
    const time = Date.parse(`${stamp.trim().replace(' ', 'T')}Z`);
    const slot = Math.floor((time - dayStart) / 300_000);
    if (!(slot >= 0 && slot < SLOTS)) continue;
    sums[slot * PERCENTAGES.length + column] += value;
    counts[slot * PERCENTAGES.length + column] += 1;
  }
  const d: (number | null)[] = [];
  for (let index = 0; index < sums.length; index += 1) {
    d.push(counts[index] > 0 ? Math.round(sums[index] / counts[index] / 1000) : null);
  }
  const p: (number | null)[] = new Array(SLOTS).fill(null);
  for (const line of candleCsv.split('\n')) {
    const fields = line.split(',');
    const openTime = Number(fields[0]);
    const close = Number(fields[4]);
    if (!Number.isFinite(openTime) || !(close > 0)) continue;
    const slot = Math.floor((openTime - dayStart) / 300_000);
    if (slot >= 0 && slot < SLOTS) p[slot] = Number(close.toPrecision(7));
  }
  return { p, d };
}

async function download(url: string): Promise<Uint8Array | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function readDay(base: string, day: string) {
  const pair = `${base}USDT`;
  const [depth, candles] = await Promise.all([
    download(`${ARCHIVE}/bookDepth/${pair}/${pair}-bookDepth-${day}.zip`),
    download(`${ARCHIVE}/klines/${pair}/5m/${pair}-5m-${day}.zip`)
  ]);
  if (!depth || !candles) return null;
  return reduceDay(await unzipFirst(depth), await unzipFirst(candles), Date.parse(`${day}T00:00:00Z`));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  let body: { base?: unknown; days?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }
  const base = String(body.base ?? '').toUpperCase();
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const days = [...new Set(Array.isArray(body.days) ? body.days.map(String) : [])]
    .filter((day) => DAY.test(day))
    .filter((day) => {
      const start = Date.parse(`${day}T00:00:00Z`);
      // The file of a day is published the next morning: today is never asked for.
      return start < today && start >= today - OLDEST_DAYS * 86_400_000;
    });
  if (!BASES.has(base) || days.length === 0 || days.length > MAX_DAYS) {
    return json({ error: `Ask for 1 to ${MAX_DAYS} past days of BTC, ETH or SOL.` }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Server is not configured.' }, 500);
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: stored, error } = await admin.from('depth_days').select('day, p, d').eq('base', base).in('day', days);
  if (error) {
    console.error('Unable to read the depth days:', error);
    return json({ error: 'Unable to read the depth history.' }, 502);
  }
  const rows = [...(stored ?? [])];
  const missing = days.filter((day) => !rows.some((row) => row.day === day));
  const unavailable: string[] = [];
  await Promise.all(missing.map(async (day) => {
    try {
      const reduced = await readDay(base, day);
      if (!reduced) {
        unavailable.push(day);
        return;
      }
      rows.push({ day, ...reduced });
      const { error: saveError } = await admin.from('depth_days').upsert({ base, day, ...reduced }, { onConflict: 'base,day' });
      if (saveError) console.error('Unable to save a depth day:', saveError);
    } catch (caught) {
      console.error('Unable to read a depth day:', caught);
      unavailable.push(day);
    }
  }));
  rows.sort((first, second) => String(first.day).localeCompare(String(second.day)));
  return json({ base, percentages: PERCENTAGES, rows, unavailable });
});
