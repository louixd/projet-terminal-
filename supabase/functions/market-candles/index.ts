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
