import { supabase } from './supabase.js';
import { scheduleWorkspacePush } from './workspace-sync.js';

// Price alerts and the watchlist. Both live in localStorage and travel with the chart workspace of the account.
// Alerts are checked while a chart page is open: every chart reports its own price, and the cryptos of
// every alert are also polled from Binance, so an alert fires even when its symbol is not on screen.
export const ALERTS_KEY = 'tradio-price-alerts';
export const WATCHLIST_KEY = 'tradio-watchlist';
const DEFAULT_WATCHLIST = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'AAPL', 'SPY'];
const MAX_ALERTS = 50;
const MAX_WATCHED = 30;
const FIAT_BASES = new Set(['EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'CHF', 'JPY', 'USD', 'XAU', 'XAG', 'XPT', 'XPD', 'WTI', 'CNY', 'SEK', 'NOK', 'MXN', 'SGD', 'HKD']);
const SYMBOL = /^[A-Z0-9][A-Z0-9.:/-]{0,19}$/;

export const cryptoBaseOf = (symbol) => {
    const match = /^([A-Z0-9]{2,10})\/USDT?$/.exec(symbol);
    return match && !FIAT_BASES.has(match[1]) ? match[1] : null;
};

const readList = (key) => {
    try {
        const stored = JSON.parse(localStorage.getItem(key));
        return Array.isArray(stored) ? stored : null;
    } catch {
        return null;
    }
};
// Parsed lists are kept in memory: the chart reads the alerts on every frame.
const cache = new Map();
window.addEventListener('storage', (event) => {
    if (event.key === ALERTS_KEY || event.key === WATCHLIST_KEY) {
        cache.clear();
        window.dispatchEvent(new CustomEvent('tradio-lists-change'));
    }
});
const writeList = (key, list) => {
    cache.delete(key);
    try {
        localStorage.setItem(key, JSON.stringify(list));
    } catch {}
    scheduleWorkspacePush();
    window.dispatchEvent(new CustomEvent('tradio-lists-change'));
};

// ── Alerts ──
const validAlert = (alert) => alert && typeof alert.id === 'string' && SYMBOL.test(alert.symbol) && alert.price > 0 && (alert.direction === 'above' || alert.direction === 'below');
export const readAlerts = () => {
    if (!cache.has(ALERTS_KEY)) cache.set(ALERTS_KEY, (readList(ALERTS_KEY) ?? []).filter(validAlert));
    return cache.get(ALERTS_KEY);
};

export const addAlert = (symbol, price, currentPrice) => {
    const alerts = readAlerts();
    if (!SYMBOL.test(symbol) || !(price > 0)) throw new Error('Prix d’alerte invalide.');
    if (alerts.length >= MAX_ALERTS) throw new Error(`${MAX_ALERTS} alertes au maximum : supprime-en une d’abord.`);
    // The alert fires when the price crosses its level from where it is now.
    const direction = currentPrice > 0 && price < currentPrice ? 'below' : 'above';
    const alert = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, symbol, price, direction, created: Date.now() };
    writeList(ALERTS_KEY, [...alerts, alert]);
    return alert;
};

export const removeAlert = (id) => writeList(ALERTS_KEY, readAlerts().filter((alert) => alert.id !== id));

const beep = () => {
    try {
        const audio = new AudioContext();
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.frequency.value = 660;
        gain.gain.setValueAtTime(0.1, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.6);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start();
        oscillator.stop(audio.currentTime + 0.62);
        oscillator.onended = () => audio.close();
    } catch {}
};

// prices: { 'BTC/USD': 50000, … }. Fired alerts are removed, announced on the page and, when allowed, by the browser.
export const checkAlerts = (prices) => {
    const alerts = readAlerts();
    const fired = alerts.filter((alert) => {
        const price = prices[alert.symbol];
        if (!(price > 0)) return false;
        return alert.direction === 'above' ? price >= alert.price : price <= alert.price;
    });
    if (fired.length === 0) return;
    writeList(ALERTS_KEY, alerts.filter((alert) => !fired.includes(alert)));
    beep();
    for (const alert of fired) {
        const price = prices[alert.symbol];
        window.dispatchEvent(new CustomEvent('tradio-alert', { detail: { alert, price } }));
        if ('Notification' in window && Notification.permission === 'granted') {
            try {
                new Notification(`Tradio · alerte ${alert.symbol}`, {
                    body: `${alert.symbol} ${alert.direction === 'above' ? 'a dépassé' : 'est passé sous'} ${alert.price} (cours ${price}).`,
                    tag: alert.id
                });
            } catch {}
        }
    }
};

export const notificationsState = () => ('Notification' in window ? Notification.permission : 'unsupported');
export const askNotifications = async () => {
    if (!('Notification' in window) || Notification.permission !== 'default') return notificationsState();
    try {
        return await Notification.requestPermission();
    } catch {
        return notificationsState();
    }
};

// The cryptos of every alert, polled from Binance (a symbol that does not exist there is simply skipped).
let pollTimer = null;
const pollCryptoAlerts = async () => {
    if (document.hidden) return;
    const bases = [...new Set(readAlerts().map((alert) => cryptoBaseOf(alert.symbol)).filter(Boolean))];
    if (bases.length === 0) return;
    const prices = {};
    await Promise.all(bases.map(async (base) => {
        try {
            const response = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${base}USDT`);
            if (!response.ok) return;
            const price = Number((await response.json()).price);
            if (price > 0) for (const alert of readAlerts()) if (cryptoBaseOf(alert.symbol) === base) prices[alert.symbol] = price;
        } catch {}
    }));
    checkAlerts(prices);
};
export const startAlertPolling = () => {
    if (pollTimer) return;
    pollTimer = window.setInterval(pollCryptoAlerts, 20000);
    pollCryptoAlerts();
};

// ── Watchlist ──
export const readWatchlist = () => {
    const stored = readList(WATCHLIST_KEY);
    return (stored ?? DEFAULT_WATCHLIST).filter((symbol) => typeof symbol === 'string' && SYMBOL.test(symbol));
};
export const isWatched = (symbol) => readWatchlist().includes(symbol);
export const toggleWatched = (symbol) => {
    const list = readWatchlist();
    if (list.includes(symbol)) writeList(WATCHLIST_KEY, list.filter((item) => item !== symbol));
    else if (list.length < MAX_WATCHED && SYMBOL.test(symbol)) writeList(WATCHLIST_KEY, [...list, symbol]);
};

// Last price and change over 24 hours. Cryptos come from Binance; other assets from the quote provider,
// whose free plan allows few calls: their quotes are kept two minutes.
const quotes = new Map();
export const loadQuote = async (symbol) => {
    const cached = quotes.get(symbol);
    const crypto = cryptoBaseOf(symbol);
    if (cached && Date.now() - cached.at < (crypto ? 10000 : 120000)) return cached;
    let quote = null;
    if (crypto) {
        const response = await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${crypto}USDT&type=MINI`);
        if (response.ok) {
            const data = await response.json();
            const last = Number(data.lastPrice);
            const open = Number(data.openPrice);
            if (last > 0) quote = { price: last, change: open > 0 ? (last / open - 1) * 100 : null };
        }
    }
    if (!quote) {
        const { data } = await supabase.functions.invoke('market-candles', { body: { symbol, interval: '1day' } });
        const candles = Array.isArray(data?.candles) ? data.candles : [];
        const last = Number(candles.at(-1)?.close);
        const previous = Number(candles.at(-2)?.close);
        if (last > 0) quote = { price: last, change: previous > 0 ? (last / previous - 1) * 100 : null };
    }
    if (!quote) throw new Error(`No quote for ${symbol}`);
    quote.at = Date.now();
    quotes.set(symbol, quote);
    return quote;
};
