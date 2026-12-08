declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const allowedIntervals = new Set(['1min', '5min', '15min', '30min', '1h', '4h', '1day', '1week', '1month']);

// Index levels published by the Federal Reserve Bank of St. Louis (FRED): daily closes only, one business day late.
const FRED_SERIES: Record<string, string> = {
  SPX: 'SP500',
  NDX: 'NASDAQ100',
  IXIC: 'NASDAQCOM',
  DJI: 'DJIA',
  VIX: 'VIXCLS',
  N225: 'NIKKEI225'
};

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

async function loadFredCloses(series: string): Promise<Candle[] | null> {
  const response = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}`);
  if (!response.ok) return null;
  const candles: Candle[] = [];
  for (const line of (await response.text()).split('\n').slice(1)) {
    const [date, raw] = line.trim().split(',');
    const close = Number(raw);
    const time = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
    // Holidays are published as "." or left empty.
    if (!raw || !Number.isFinite(close) || close <= 0 || !Number.isFinite(time)) continue;
    candles.push({ time, open: close, high: close, low: close, close, volume: 0 });
  }
  return candles;
}

// Weeks start on Monday and months on the 1st (UTC); each bucket keeps its last close.
function groupCloses(candles: Candle[], interval: string): Candle[] {
  if (interval === '1day') return candles;
  const buckets = new Map<number, Candle>();
  for (const candle of candles) {
    const date = new Date(candle.time * 1000);
    const start = interval === '1month'
      ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000
      : Math.floor((candle.time - 345600) / 604800) * 604800 + 345600;
    buckets.set(start, { ...candle, time: start });
  }
  return [...buckets.values()];
}

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  const apiKey = Deno.env.get('TWELVE_DATA_API_KEY');
  if (!apiKey) return jsonResponse({ error: 'Les données de marché ne sont pas configurées.' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid request body.' }, 400);
  }

  if (body.action === 'search') {
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 40) : '';
    if (query.length < 2) return jsonResponse({ results: [] });
    const searchResponse = await fetch(`https://api.twelvedata.com/symbol_search?symbol=${encodeURIComponent(query)}&outputsize=30`, { headers: { Authorization: `apikey ${apiKey}` } });
    const searchPayload = await searchResponse.json().catch(() => null);
    const rows = Array.isArray(searchPayload?.data) ? searchPayload.data : [];
    const results = rows.map((row: Record<string, string>) => ({
      symbol: String(row.symbol ?? '').toUpperCase(),
      name: row.instrument_name ?? '',
      type: row.instrument_type ?? '',
      exchange: [row.exchange, row.currency].filter(Boolean).join(' · ')
    })).filter((row: { symbol: string }) => /^[A-Z0-9][A-Z0-9.:/-]{0,19}$/.test(row.symbol));
    return jsonResponse({ results });
  }

  const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
  const interval = typeof body.interval === 'string' ? body.interval : '1day';
  if (!/^[A-Z0-9][A-Z0-9.:/-]{0,19}$/.test(symbol) || !allowedIntervals.has(interval)) {
    return jsonResponse({ error: 'Symbole ou intervalle invalide.' }, 400);
  }

  const fredSeries = FRED_SERIES[symbol];
  if (fredSeries) {
    if (interval !== '1day' && interval !== '1week' && interval !== '1month') {
      return jsonResponse({ error: `${symbol} n’est disponible qu’en clôtures quotidiennes : choisis 1J, 1S ou 1M.` }, 400);
    }
    // The whole history comes in one page: a "before" request means there is nothing older.
    if (Number(body.before) > 0) return jsonResponse({ symbol, interval, candles: [], closeOnly: true });
    const closes = await loadFredCloses(fredSeries);
    if (!closes || closes.length === 0) return jsonResponse({ error: `Aucune donnée pour ${symbol}.` }, 404);
    const grouped = groupCloses(closes, interval);
    const limit = Number(body.limit);
    return jsonResponse({ symbol, interval, candles: Number.isInteger(limit) && limit > 0 ? grouped.slice(-Math.min(limit, 20000)) : grouped, closeOnly: true });
  }

  // Daily and weekly history fits in one large page; intraday is paged with "before" (unix seconds).
  const outputSize = interval === '1day' || interval === '1week' || interval === '1month' ? 5000 : 1000;
  const before = Number(body.before);
  const endDate = Number.isFinite(before) && before > 0
    ? `&end_date=${encodeURIComponent(new Date(before * 1000).toISOString().slice(0, 19).replace('T', ' '))}`
    : '';
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=${interval}&outputsize=${outputSize}&order=ASC&timezone=UTC${endDate}`;
  const response = await fetch(url, { headers: { Authorization: `apikey ${apiKey}` } });
  const payload = await response.json();
  if (!response.ok || payload?.status === 'error' || !Array.isArray(payload?.values)) {
    const rateLimited = response.status === 429 || Number(payload?.code) === 429;
    return jsonResponse({ error: rateLimited ? 'Limite du fournisseur de données atteinte, réessaie dans une minute.' : `Aucune donnée pour ${symbol}.` }, rateLimited ? 429 : 404);
  }

  const candles = payload.values.map((value: Record<string, string>) => ({
    time: Math.floor(Date.parse(`${value.datetime.replace(' ', 'T')}${value.datetime.length > 10 ? 'Z' : 'T00:00:00Z'}`) / 1000),
    open: Number(value.open),
    high: Number(value.high),
    low: Number(value.low),
    close: Number(value.close),
    volume: Number(value.volume ?? 0)
  })).filter((candle: { time: number; close: number }) => Number.isFinite(candle.time) && Number.isFinite(candle.close));

  return jsonResponse({ symbol, interval, candles });
});
