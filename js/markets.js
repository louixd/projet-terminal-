import { CATALOG, CATEGORIES } from './symbol-search.js';

const body = document.getElementById('markets-body');
const tabs = document.getElementById('markets-tabs');
const search = document.getElementById('markets-search');
const status = document.getElementById('markets-status');
const gainers = document.getElementById('markets-gainers');
const losers = document.getElementById('markets-losers');

const formatPrice = (value) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: value < 1 ? 5 : 2 }).format(value);
const formatCompact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
const labels = Object.fromEntries(CATEGORIES);
const pairOf = (symbol) => `${symbol.split('/')[0]}USDT`;
const cryptoItems = CATALOG.filter((item) => item.type === 'crypto');
const quotes = new Map();
const sparklines = new Map();
let category = 'all';

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};
const chartUrl = (symbol) => `./graphique.html?symbol=${encodeURIComponent(symbol)}`;
const changeText = (percent) => `${percent > 0 ? '+' : ''}${percent.toFixed(2).replace('.', ',')} %`;

const sparkline = (values) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'sparkline');
    svg.setAttribute('viewBox', '0 0 110 30');
    svg.setAttribute('aria-hidden', 'true');
    const min = Math.min(...values);
    const range = Math.max(...values) - min || 1;
    const points = values.map((value, index) => `${((index / (values.length - 1)) * 110).toFixed(1)},${(28 - ((value - min) / range) * 26).toFixed(1)}`).join(' ');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line.setAttribute('points', points);
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', values.at(-1) >= values[0] ? 'var(--up)' : 'var(--down)');
    line.setAttribute('stroke-width', '1.6');
    svg.append(line);
    return svg;
};

const renderTable = () => {
    const query = search.value.trim().toUpperCase();
    const rows = CATALOG.filter((item) => (category === 'all' || item.type === category)
        && (!query || item.symbol.includes(query) || item.name.toUpperCase().includes(query)))
        // An asset listed in two categories (an ETF also offered as an index) appears once in the full list.
        .filter((item, index, list) => category !== 'all' || list.findIndex((other) => other.symbol === item.symbol) === index)
        .sort((first, second) => Number(quotes.has(second.symbol)) - Number(quotes.has(first.symbol)));
    body.replaceChildren();
    if (rows.length === 0) {
        const row = element('tr');
        const cell = element('td', '', 'Aucun actif ne correspond.');
        cell.colSpan = 7;
        row.append(cell);
        body.append(row);
        return;
    }
    for (const item of rows) {
        const row = element('tr');
        row.dataset.symbol = item.symbol;
        const name = element('td');
        const link = element('a', 'table__symbol');
        link.href = chartUrl(item.symbol);
        link.append(element('strong', '', item.symbol), element('span', '', item.name));
        name.append(link);
        const quote = quotes.get(item.symbol);
        const change = element('td', quote ? (quote.change >= 0 ? 'is-positive' : 'is-negative') : '', quote ? changeText(quote.change) : '—');
        const trend = element('td');
        if (sparklines.has(item.symbol)) trend.append(sparkline(sparklines.get(item.symbol)));
        else trend.textContent = '—';
        const action = element('td');
        const open = element('a', 'table__link', 'Graphique');
        open.href = chartUrl(item.symbol);
        action.append(open);
        row.append(
            name,
            element('td', '', labels[item.type] ?? item.type),
            element('td', '', quote ? formatPrice(quote.price) : '—'),
            change,
            element('td', '', quote ? `${formatCompact.format(quote.volume)} $` : '—'),
            trend,
            action
        );
        body.append(row);
    }
};

const renderMovers = () => {
    const ranked = cryptoItems.filter((item) => quotes.has(item.symbol)).sort((first, second) => quotes.get(second.symbol).change - quotes.get(first.symbol).change);
    const fill = (host, list) => {
        host.replaceChildren();
        if (list.length === 0) {
            host.append(element('p', 'card__empty', 'Cotations indisponibles pour le moment.'));
            return;
        }
        for (const item of list) {
            const quote = quotes.get(item.symbol);
            const row = element('a', 'mover');
            row.href = chartUrl(item.symbol);
            row.append(element('strong', '', item.symbol), element('span', '', formatPrice(quote.price)), element('span', quote.change >= 0 ? 'is-positive' : 'is-negative', changeText(quote.change)));
            host.append(row);
        }
    };
    fill(gainers, ranked.slice(0, 3));
    fill(losers, ranked.slice(-3).reverse());
};

const render = () => {
    renderTable();
    renderMovers();
};

for (const [key, label] of CATEGORIES) {
    const tab = element('button', 'tab', label);
    tab.type = 'button';
    tab.role = 'tab';
    tab.setAttribute('aria-selected', String(key === category));
    tab.addEventListener('click', () => {
        category = key;
        tabs.querySelectorAll('.tab').forEach((item) => item.setAttribute('aria-selected', String(item === tab)));
        renderTable();
    });
    tabs.append(tab);
}
search.addEventListener('input', renderTable);
render();

const symbolByPair = new Map(cryptoItems.map((item) => [pairOf(item.symbol), item.symbol]));

const loadQuotes = async () => {
    const list = encodeURIComponent(JSON.stringify([...symbolByPair.keys()]));
    const response = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${list}`);
    if (!response.ok) throw new Error('quotes');
    for (const ticker of await response.json()) {
        const symbol = symbolByPair.get(ticker.symbol);
        if (symbol) quotes.set(symbol, { price: Number(ticker.lastPrice), change: Number(ticker.priceChangePercent), volume: Number(ticker.quoteVolume) });
    }
};

const loadSparklines = () => Promise.allSettled(cryptoItems.map(async (item) => {
    const response = await fetch(`https://api.binance.com/api/v3/klines?symbol=${pairOf(item.symbol)}&interval=4h&limit=42`);
    if (!response.ok) return;
    const closes = (await response.json()).map((row) => Number(row[4]));
    if (closes.length > 1) sparklines.set(item.symbol, closes);
}));

const connectLive = () => {
    const streams = [...symbolByPair.keys()].map((pair) => `${pair.toLowerCase()}@miniTicker`).join('/');
    const socket = new WebSocket(`wss://data-stream.binance.vision/stream?streams=${streams}`);
    let pending = false;
    socket.onopen = () => {
        status.textContent = 'Cryptos en temps réel';
        status.className = 'note is-positive';
    };
    socket.onmessage = (event) => {
        const ticker = JSON.parse(event.data)?.data;
        const symbol = symbolByPair.get(ticker?.s);
        if (!symbol) return;
        const open = Number(ticker.o);
        const price = Number(ticker.c);
        quotes.set(symbol, { price, change: open > 0 ? ((price - open) / open) * 100 : 0, volume: Number(ticker.q) });
        if (pending) return;
        pending = true;
        window.setTimeout(() => {
            pending = false;
            if (document.activeElement !== search) render();
            else renderMovers();
        }, 1500);
    };
    socket.onclose = () => {
        status.textContent = 'Hors ligne';
        status.className = 'note';
        window.setTimeout(connectLive, 5000);
    };
};

try {
    await loadQuotes();
    render();
    connectLive();
    await loadSparklines();
    render();
} catch (error) {
    console.error('Unable to load market quotes:', error);
    status.textContent = 'Cotations indisponibles pour le moment.';
    renderMovers();
}
