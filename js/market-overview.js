// Market overview shown above the asset table: global crypto figures, sentiment, reference indices,
// a market-cap heatmap, perpetual futures and trending coins. Every source is public and free;
// each block loads on its own so one failing provider never empties the page.
import { supabase } from './supabase.js';

const COINGECKO = 'https://api.coingecko.com/api/v3';
const FUTURES = 'https://fapi.binance.com';
const STABLE_OR_WRAPPED = new Set(['usdt', 'usdc', 'dai', 'usds', 'usde', 'fdusd', 'pyusd', 'tusd', 'usd1', 'busd', 'wbtc', 'weth', 'steth', 'wsteth', 'weeth', 'cbbtc', 'susde', 'susds', 'bsc-usd', 'usdt0', 'buidl', 'wbeth', 'reth', 'leo']);
const REFERENCES = [
    ['SPX', 'S&P 500', 'indice', 'points'],
    ['NDX', 'Nasdaq 100', 'indice', 'points'],
    ['DJI', 'Dow Jones', 'indice', 'points'],
    ['N225', 'Nikkei 225', 'indice', 'points'],
    ['VIX', 'VIX', 'volatilité', 'points'],
    ['XAU/USD', 'Or', 'once', 'usd'],
    ['EUR/USD', 'Euro / Dollar', 'forex', 'usd']
];
const FUTURES_PAIRS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT'];
const SENTIMENT_LABELS = { 'Extreme Fear': 'Peur extrême', Fear: 'Peur', Neutral: 'Neutre', Greed: 'Avidité', 'Extreme Greed': 'Avidité extrême' };

const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 2 });
const points = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const price = (value) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: value < 1 ? 5 : value < 10 ? 4 : 2 }).format(value);
const percent = (value, digits = 2) => `${value > 0 ? '+' : ''}${value.toFixed(digits).replace('.', ',')} %`;
const tone = (value) => (value >= 0 ? 'is-positive' : 'is-negative');
const chartUrl = (symbol) => `./graphique.html?symbol=${encodeURIComponent(symbol)}`;

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};
const empty = (host, message = 'Données indisponibles pour le moment.') => host.replaceChildren(element('p', 'card__empty', message));

// Small time-boxed cache so reloading the page does not burn the providers' free quotas.
const cached = async (key, minutes, load) => {
    const storageKey = `tradio-market-${key}`;
    try {
        const stored = JSON.parse(localStorage.getItem(storageKey));
        if (stored && Date.now() - stored.at < minutes * 60000) return stored.data;
    } catch {
        // Unreadable cache: load again.
    }
    const data = await load();
    try {
        localStorage.setItem(storageKey, JSON.stringify({ at: Date.now(), data }));
    } catch {
        // Storage full or blocked: the page still works without the cache.
    }
    return data;
};
const getJson = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response.json();
};

// ---- Global figures and sentiment
const metric = (host, label, value, detail, detailClass = '') => {
    const card = element('div', 'card metric');
    card.append(element('span', '', label), element('strong', '', value));
    if (detail) card.append(element('span', detailClass, detail));
    host.append(card);
    return card;
};

const loadGlobal = async () => {
    const host = document.getElementById('market-global');
    try {
        const [{ data: global }, sentiment] = await Promise.all([
            cached('global', 5, () => getJson(`${COINGECKO}/global`)),
            cached('sentiment', 30, () => getJson('https://api.alternative.me/fng/?limit=1')).catch(() => null)
        ]);
        host.replaceChildren();
        const change = global.market_cap_change_percentage_24h_usd;
        metric(host, 'Capitalisation crypto', `${compact.format(global.total_market_cap.usd)} $`, `${percent(change)} sur 24 h`, tone(change));
        metric(host, 'Volume 24 h', `${compact.format(global.total_volume.usd)} $`, `${compact.format(global.active_cryptocurrencies)} cryptos suivies`);
        metric(host, 'Dominance Bitcoin', `${global.market_cap_percentage.btc.toFixed(1).replace('.', ',')} %`, `Ethereum ${global.market_cap_percentage.eth.toFixed(1).replace('.', ',')} %`);
        const reading = sentiment?.data?.[0];
        if (reading) {
            const value = Number(reading.value);
            const card = metric(host, 'Peur et avidité', `${value} / 100`, SENTIMENT_LABELS[reading.value_classification] ?? reading.value_classification);
            const gauge = element('div', 'gauge');
            gauge.setAttribute('role', 'img');
            gauge.setAttribute('aria-label', `Indice peur et avidité : ${value} sur 100`);
            const marker = element('i');
            marker.style.left = `${Math.max(0, Math.min(100, value))}%`;
            gauge.append(marker);
            card.append(gauge);
        }
    } catch (error) {
        console.error('Unable to load global market figures:', error);
        empty(host);
    }
};

// ---- Reference indices (daily close versus the previous close)
const loadReference = (symbol) => cached(`ref3-${symbol}`, 15, async () => {
    const { data, error } = await supabase.functions.invoke('market-candles', { body: { symbol, interval: '1day', limit: 10 } });
    const candles = data?.candles;
    if (error || !Array.isArray(candles) || candles.length < 2) throw new Error(`reference ${symbol}`);
    // Weekend stubs (forex and metals trade a few hours on Sunday) are not sessions: compare trading days only.
    const sessions = candles.filter((candle) => ![0, 6].includes(new Date(candle.time * 1000).getUTCDay()));
    const last = sessions.at(-1);
    const previous = sessions.at(-2);
    if (!last || !previous) throw new Error(`reference ${symbol}`);
    const day = (time) => new Date(time * 1000).toISOString().slice(0, 10);
    return { close: last.close, change: ((last.close - previous.close) / previous.close) * 100, time: last.time, live: day(last.time) === day(Date.now() / 1000) };
});

const loadReferences = async () => {
    const host = document.getElementById('market-references');
    host.replaceChildren();
    let shown = 0;
    // One at a time: the stock data provider only allows a few calls per minute on its free plan.
    for (const [symbol, name, detail, unit] of REFERENCES) {
        try {
            const quote = await loadReference(symbol);
            const card = element('a', 'card metric reference');
            card.href = chartUrl(symbol);
            card.append(
                element('span', '', `${name} · ${detail}`),
                element('strong', '', unit === 'points' ? points.format(quote.close) : price(quote.close)),
                element('span', tone(quote.change), quote.live
                    ? `${percent(quote.change)} · séance en cours`
                    : `${percent(quote.change)} · clôture du ${new Date(quote.time * 1000).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })}`)
            );
            host.append(card);
            shown += 1;
        } catch (error) {
            console.error('Unable to load a reference quote:', error);
        }
    }
    if (shown === 0) empty(host, 'Indices indisponibles pour le moment (quota du fournisseur de données atteint). Réessaie dans une minute.');
};

// ---- Heatmap (squarified treemap, area = market capitalisation)
const squarify = (items, width, height) => {
    const total = items.reduce((sum, item) => sum + item.value, 0);
    const rest = items.map((item) => ({ item, area: (item.value / total) * width * height }));
    const tiles = [];
    let x = 0;
    let y = 0;
    let w = width;
    let h = height;
    while (rest.length > 0) {
        const short = Math.min(w, h);
        let row = [];
        let rowArea = 0;
        let best = Infinity;
        while (rest.length > 0) {
            const candidate = [...row, rest[0]];
            const area = rowArea + rest[0].area;
            const side = area / short;
            const worst = Math.max(...candidate.map((entry) => {
                const length = entry.area / side;
                return Math.max(side / length, length / side);
            }));
            if (worst > best) break;
            row = candidate;
            rowArea = area;
            best = worst;
            rest.shift();
        }
        const side = rowArea / short;
        let offset = 0;
        for (const entry of row) {
            const length = entry.area / side;
            tiles.push(w >= h ? { item: entry.item, x, y: y + offset, w: side, h: length } : { item: entry.item, x: x + offset, y, w: length, h: side });
            offset += length;
        }
        if (w >= h) {
            x += side;
            w -= side;
        } else {
            y += side;
            h -= side;
        }
    }
    return tiles;
};

const PERIODS = [['1h', '1 h', 'price_change_percentage_1h_in_currency', 2], ['24h', '24 h', 'price_change_percentage_24h_in_currency', 8], ['7d', '7 j', 'price_change_percentage_7d_in_currency', 20]];
let heatCoins = [];
let heatPeriod = '24h';
let binanceBases = null;

const renderHeatmap = () => {
    const host = document.getElementById('market-heatmap');
    if (heatCoins.length === 0 || host.clientWidth === 0) return;
    const [, , field, limit] = PERIODS.find(([key]) => key === heatPeriod);
    const width = host.clientWidth;
    const height = host.clientHeight;
    host.replaceChildren();
    for (const tile of squarify(heatCoins.map((coin) => ({ ...coin, value: coin.market_cap })), width, height)) {
        const coin = tile.item;
        const change = Number(coin[field] ?? 0);
        const symbol = coin.symbol.toUpperCase();
        const tradable = binanceBases?.has(symbol);
        const node = element(tradable ? 'a' : 'div', 'heat-tile');
        if (tradable) node.href = chartUrl(`${symbol}/USD`);
        node.style.left = `${(tile.x / width) * 100}%`;
        node.style.top = `${(tile.y / height) * 100}%`;
        node.style.width = `${(tile.w / width) * 100}%`;
        node.style.height = `${(tile.h / height) * 100}%`;
        // Colour strength follows the size of the move; the figure is always written on the tile or in its tooltip.
        const strength = Math.round(18 + Math.min(1, Math.abs(change) / limit) * 62);
        node.style.setProperty('--heat', `color-mix(in srgb, var(${change >= 0 ? '--up' : '--down'}) ${strength}%, var(--surface))`);
        const label = `${coin.name} (${symbol}) : ${price(coin.current_price)}, ${percent(change)}, capitalisation ${compact.format(coin.market_cap)} $`;
        node.title = label;
        node.setAttribute('aria-label', label);
        if (tile.w > 46 && tile.h > 30) {
            const name = element('strong', '', symbol);
            name.style.fontSize = `${Math.max(11, Math.min(30, Math.min(tile.w / 4.2, tile.h / 3)))}px`;
            node.append(name);
            if (tile.h > 46) node.append(element('span', '', percent(change)));
            if (tile.w > 110 && tile.h > 90) node.append(element('small', '', price(coin.current_price)));
        }
        host.append(node);
    }
};

const loadHeatmap = async () => {
    const host = document.getElementById('market-heatmap');
    const tabs = document.getElementById('market-heatmap-periods');
    for (const [key, label] of PERIODS) {
        const tab = element('button', 'tab', label);
        tab.type = 'button';
        tab.setAttribute('aria-pressed', String(key === heatPeriod));
        tab.addEventListener('click', () => {
            heatPeriod = key;
            tabs.querySelectorAll('.tab').forEach((item) => item.setAttribute('aria-pressed', String(item === tab)));
            renderHeatmap();
        });
        tabs.append(tab);
    }
    try {
        const [coins, exchange] = await Promise.all([
            cached('coins', 3, () => getJson(`${COINGECKO}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=60&page=1&price_change_percentage=1h,24h,7d`)),
            cached('pairs', 720, async () => (await getJson('https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT')).symbols
                .filter((item) => item.quoteAsset === 'USDT' && item.status === 'TRADING').map((item) => item.baseAsset)).catch(() => [])
        ]);
        binanceBases = new Set(exchange);
        heatCoins = coins.filter((coin) => coin.market_cap > 0 && !STABLE_OR_WRAPPED.has(coin.symbol)).slice(0, 36);
        renderHeatmap();
        new ResizeObserver(renderHeatmap).observe(host);
    } catch (error) {
        console.error('Unable to load the heatmap:', error);
        empty(host);
    }
};

// ---- Perpetual futures
const loadFutures = async () => {
    const body = document.getElementById('market-futures');
    try {
        const [marks, tickers] = await Promise.all([getJson(`${FUTURES}/fapi/v1/premiumIndex`), getJson(`${FUTURES}/fapi/v1/ticker/24hr`)]);
        const details = await Promise.all(FUTURES_PAIRS.map(async (pair) => {
            const [interest, ratio] = await Promise.all([
                getJson(`${FUTURES}/fapi/v1/openInterest?symbol=${pair}`).catch(() => null),
                getJson(`${FUTURES}/futures/data/globalLongShortAccountRatio?symbol=${pair}&period=1h&limit=1`).catch(() => null)
            ]);
            return { pair, interest: Number(interest?.openInterest), long: Number(ratio?.[0]?.longAccount) };
        }));
        body.replaceChildren();
        for (const { pair, interest, long } of details) {
            const mark = marks.find((item) => item.symbol === pair);
            const ticker = tickers.find((item) => item.symbol === pair);
            if (!mark || !ticker) continue;
            const markPrice = Number(mark.markPrice);
            const funding = Number(mark.lastFundingRate) * 100;
            const change = Number(ticker.priceChangePercent);
            const basis = ((markPrice - Number(mark.indexPrice)) / Number(mark.indexPrice)) * 100;
            const row = element('tr');
            const name = element('td');
            const link = element('a', 'table__symbol');
            link.href = chartUrl(`${pair.replace('USDT', '')}/USD`);
            link.append(element('strong', '', `${pair.replace('USDT', '')} perpétuel`), element('span', '', 'Binance USDⓈ-M'));
            name.append(link);
            const ratio = element('td');
            if (Number.isFinite(long)) {
                const bar = element('div', 'ratio');
                bar.setAttribute('role', 'img');
                bar.setAttribute('aria-label', `${(long * 100).toFixed(0).replace('.', ',')} % de comptes acheteurs, ${((1 - long) * 100).toFixed(0).replace('.', ',')} % vendeurs`);
                const fill = element('i');
                fill.style.width = `${long * 100}%`;
                bar.append(fill);
                ratio.append(bar, element('span', 'ratio__text', `${(long * 100).toFixed(0).replace('.', ',')} % / ${((1 - long) * 100).toFixed(0).replace('.', ',')} %`));
            } else ratio.textContent = '—';
            row.append(
                name,
                element('td', '', price(markPrice)),
                element('td', tone(change), percent(change)),
                element('td', tone(funding), percent(funding, 4)),
                element('td', '', new Date(mark.nextFundingTime).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })),
                element('td', tone(basis), percent(basis, 3)),
                element('td', '', Number.isFinite(interest) ? `${compact.format(interest * markPrice)} $` : '—'),
                element('td', '', `${compact.format(Number(ticker.quoteVolume))} $`),
                ratio
            );
            body.append(row);
        }
        if (body.childElementCount === 0) throw new Error('no futures rows');
    } catch (error) {
        console.error('Unable to load futures data:', error);
        const row = element('tr');
        const cell = element('td', '', 'Données des contrats à terme indisponibles pour le moment.');
        cell.colSpan = 9;
        row.append(cell);
        body.replaceChildren(row);
    }
};

// ---- Trending searches
const loadTrending = async () => {
    const host = document.getElementById('market-trending');
    try {
        const { coins } = await cached('trending', 15, () => getJson(`${COINGECKO}/search/trending`));
        host.replaceChildren();
        for (const { item } of coins.slice(0, 8)) {
            const change = Number(item.data?.price_change_percentage_24h?.usd);
            const row = element('div', 'mover');
            row.append(
                element('strong', '', `${item.symbol.toUpperCase()} · ${item.name}`),
                element('span', '', item.market_cap_rank ? `n° ${item.market_cap_rank}` : '—'),
                element('span', Number.isFinite(change) ? tone(change) : '', Number.isFinite(change) ? percent(change) : '—')
            );
            host.append(row);
        }
        if (host.childElementCount === 0) empty(host);
    } catch (error) {
        console.error('Unable to load trending coins:', error);
        empty(host);
    }
};

loadGlobal();
loadHeatmap();
loadFutures();
loadTrending();
loadReferences();
window.setInterval(loadFutures, 60 * 1000);
window.setInterval(loadGlobal, 5 * 60 * 1000);
