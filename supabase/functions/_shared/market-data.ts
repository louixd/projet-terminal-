type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUsdQuoted(quote: JsonRecord, symbol: string): boolean {
  const currency = String(quote.currency ?? quote.currency_quote ?? '').toUpperCase();
  return currency === 'USD' || currency === 'US DOLLAR' || symbol.endsWith('/USD');
}

const CRYPTO_SYMBOL = /^([A-Z0-9]{2,10})\/USDT?$/;

// Indices charted from daily closes only: there is no live quote to fill an order against.
export const CLOSE_ONLY_SYMBOLS = new Set(['SPX', 'NDX', 'IXIC', 'DJI', 'VIX', 'N225']);

// Crypto quotes come from Binance's public market-data mirror: no key, no quota shared with the charts,
// and the same price the chart shows. Anything it does not list falls through to the provider below.
async function getCryptoPrices(symbols: string[]): Promise<Record<string, number>> {
  const prices: Record<string, number> = {};
  await Promise.all(symbols.map(async (symbol) => {
    const match = CRYPTO_SYMBOL.exec(symbol);
    if (!match) return;
    try {
      const response = await fetch(
        `https://data-api.binance.vision/api/v3/ticker/price?symbol=${match[1]}USDT`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (!response.ok) return;
      const payload: unknown = await response.json();
      const price = isRecord(payload) ? Number(payload.price) : NaN;
      if (Number.isFinite(price) && price > 0) prices[symbol] = price;
    } catch {
      // Fall back to the provider.
    }
  }));
  return prices;
}

export async function getPrices(
  requestedSymbols: string[],
  apiKey: string,
  options: { partial?: boolean } = {}
): Promise<Record<string, number>> {
  const allSymbols = [...new Set(requestedSymbols.map((symbol) => symbol.toUpperCase()))];
  if (allSymbols.length === 0) return {};

  const prices: Record<string, number> = await getCryptoPrices(allSymbols);
  const symbols = allSymbols.filter((symbol) => prices[symbol] === undefined);
  if (symbols.length === 0) return prices;
  try {
    Object.assign(prices, await getProviderPrices(symbols, apiKey, options.partial === true));
  } catch (error) {
    if (!options.partial) throw error;
    console.error('Provider quotes unavailable:', error);
  }
  return prices;
}

async function getProviderPrices(
  symbols: string[],
  apiKey: string,
  partial: boolean
): Promise<Record<string, number>> {

  const requests = Object.fromEntries(symbols.map((symbol, index) => [
    `quote_${index}`,
    {
      url: `/quote?symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`
    }
  ]));
  const response = await fetch('https://api.twelvedata.com/batch', {
    method: 'POST',
    headers: {
      'Authorization': `apikey ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requests)
  });
  const payload: unknown = await response.json();
  const responseCode = isRecord(payload) ? Number(payload.code) : NaN;

  if (!response.ok || (isRecord(payload) && payload.status === 'error')) {
    if (response.status === 429 || responseCode === 429) {
      throw new Error('Limite de requêtes de cotations atteinte. Réessaie dans une minute.');
    }
    throw new Error('Le fournisseur de cotations ne connaît pas ce symbole.');
  }

  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new Error('Le fournisseur de cotations a renvoyé une réponse invalide.');
  }

  const prices: Record<string, number> = {};
  for (const [index, requestedSymbol] of symbols.entries()) {
    const result = payload.data[`quote_${index}`];
    if (!isRecord(result) || result.status !== 'success' || !isRecord(result.response)) {
      continue;
    }

    const quote = result.response;
    const symbol = requestedSymbol.toUpperCase();
    if (!isUsdQuoted(quote, symbol)) {
      if (partial) continue;
      throw new Error(`Seuls les actifs cotés en dollars américains sont acceptés : ${symbol}.`);
    }

    const price = Number(quote.close);
    if (Number.isFinite(price) && price > 0) prices[symbol] = price;
  }

  const missingSymbols = symbols.filter((symbol) => prices[symbol.toUpperCase()] === undefined);
  if (missingSymbols.length > 0 && !partial) {
    throw new Error(`Aucune cotation disponible pour ${missingSymbols.join(', ')}.`);
  }

  return prices;
}
