// Forced liquidations on the perpetual contracts of Binance and Bybit: real events, nothing estimated.
// A liquidation is shown only once the exchange's own trades show it was executed: same contract, same side,
// same size, at the same moment, and its price is the executed one. The server does the same check every minute
// for a few cryptos (see the record-liquidations function), which gives the past; the page checks the live ones.
// Bybit sends every liquidation; Binance at most one per contract and per second, so its share is a floor.
import { SUPABASE_URL, SUPABASE_KEY } from './supabase.js';

export const RECORDED_BASES = ['BTC', 'ETH', 'SOL'];
export const LIQUIDATION_HISTORY_DAYS = 90;
const CHUNK = 86_400;
const ROWS_PER_CALL = 5000;
// A liquidation is checked once its trades have had time to arrive, and dropped if none show it.
const CHECK_AFTER_MS = 1500;
const TRADES_KEPT_MS = 10_000;

// Pure: one row of the server table, or one checked live liquidation, as an event of the chart.
// events: { time (s), price, notional (USD), side: 'long' | 'short' (the side that was liquidated), exchange }
// The price is left out of the key: the page and the server read it from trades and may round it differently.
export const toEvent = (row) => ({
    time: Number(row.time_ms) / 1000,
    price: Number(row.price),
    notional: Number(row.price) * Number(row.quantity),
    side: row.side,
    exchange: row.exchange,
    key: `${row.exchange}|${row.time_ms}|${row.side}|${Number(row.quantity)}`
});

// Pure: one time-ordered list without the same liquidation twice.
export const mergeEvents = (current, extra) => {
    const seen = new Set();
    const merged = [];
    for (const event of [...current, ...extra].sort((first, second) => first.time - second.time)) {
        if (seen.has(event.key)) continue;
        seen.add(event.key);
        merged.push(event);
    }
    return merged;
};

// Pure: the liquidation as executed, or null when no trade shows it (same rule as on the server).
// A long is closed by a forced sale, so the taker of the matching trades sold; a short, the opposite.
// Binance: within a second, trades of one same moment on the closing side that add up to the quantity filled,
// with the average price of the liquidation inside their price range.
// Bybit: one trade of exactly the same size on the closing side within a second; its price is the executed one.
export const verifyLiquidation = (event, trades) => {
    const takerSells = event.side === 'long';
    if (event.exchange === 'binance') {
        // Trades are grouped by their own time: one forced order fills at one moment of the matching engine.
        const groups = new Map();
        for (const trade of trades) {
            if (trade.takerSells !== takerSells || Math.abs(trade.time - event.time_ms) > 1000) continue;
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
    let best = null;
    for (const trade of trades) {
        if (trade.takerSells !== takerSells || Math.abs(trade.time - event.time_ms) > 1000) continue;
        if (Math.abs(trade.quantity - event.quantity) > event.quantity * 1e-9) continue;
        if (!best || Math.abs(trade.time - event.time_ms) < Math.abs(best.time - event.time_ms)) best = trade;
    }
    return best ? { ...event, price: best.price } : null;
};

export const createLiquidations = () => {
    const state = { status: 'off', events: [], version: 0, history: 'off', since: null, unverified: 0 };
    let sockets = [];
    let retries = [];
    let checker = null;
    let base = null;
    let session = 0;
    let loadedFrom = null;
    let busy = false;
    let retryAt = 0;
    const trades = { binance: [], bybit: [] };
    let pending = [];

    const add = (rows) => {
        const events = rows.map(toEvent).filter((event) => event.price > 0 && event.notional > 0);
        if (events.length === 0) return;
        state.events = mergeEvents(state.events, events);
        state.version += 1;
    };
    const check = () => {
        const now = Date.now();
        const ready = pending.filter((item) => now - item.received >= CHECK_AFTER_MS);
        if (ready.length === 0) return;
        pending = pending.filter((item) => now - item.received < CHECK_AFTER_MS);
        const checked = [];
        for (const { event } of ready) {
            const result = verifyLiquidation(event, trades[event.exchange]);
            if (result) checked.push(result);
            else state.unverified += 1;
        }
        add(checked);
        for (const exchange of ['binance', 'bybit']) trades[exchange] = trades[exchange].filter((trade) => trade.time >= now - TRADES_KEPT_MS);
    };

    const connect = (current, exchange) => {
        if (current !== session) return;
        const pair = `${base}USDT`;
        // Binance moved the market data of its futures under /market: the former address no longer sends anything.
        const socket = exchange === 'binance'
            ? new WebSocket(`wss://fstream.binance.com/market/stream?streams=${pair.toLowerCase()}@forceOrder/${pair.toLowerCase()}@aggTrade`)
            : new WebSocket('wss://stream.bybit.com/v5/public/linear');
        let pinger = null;
        socket.addEventListener('open', () => {
            if (current !== session) return;
            state.status = 'live';
            if (exchange === 'bybit') {
                socket.send(JSON.stringify({ op: 'subscribe', args: [`allLiquidation.${pair}`, `publicTrade.${pair}`] }));
                pinger = window.setInterval(() => socket.readyState === 1 && socket.send(JSON.stringify({ op: 'ping' })), 20_000);
            }
        });
        socket.addEventListener('message', (message) => {
            if (current !== session) return;
            try {
                const payload = JSON.parse(message.data);
                const received = Date.now();
                if (exchange === 'binance') {
                    const data = payload.data;
                    if (data?.e === 'aggTrade') trades.binance.push({ time: Number(data.T), price: Number(data.p), quantity: Number(data.q), takerSells: data.m === true });
                    else if (data?.e === 'forceOrder' && data.o) {
                        // A forced SELL closes a long position; a forced BUY closes a short one.
                        const order = data.o;
                        pending.push({ received, event: { exchange, time_ms: Number(order.T), side: order.S === 'SELL' ? 'long' : 'short', price: Number(order.ap), quantity: Number(order.z) } });
                    }
                } else if (payload.topic?.startsWith('publicTrade.')) {
                    for (const trade of payload.data ?? []) trades.bybit.push({ time: Number(trade.T), price: Number(trade.p), quantity: Number(trade.v), takerSells: trade.S === 'Sell' });
                } else if (payload.topic?.startsWith('allLiquidation.')) {
                    // Bybit names the position: "Buy" is a long that was liquidated, "Sell" a short.
                    for (const item of payload.data ?? []) {
                        pending.push({ received, event: { exchange, time_ms: Number(item.T), side: item.S === 'Buy' ? 'long' : 'short', price: Number(item.p), quantity: Number(item.v) } });
                    }
                }
            } catch {}
        });
        socket.addEventListener('close', () => {
            window.clearInterval(pinger);
            if (current !== session) return;
            state.status = 'reconnecting';
            retries.push(window.setTimeout(() => connect(current, exchange), 5000));
        });
        sockets.push(socket);
    };

    // Loads the recorded liquidations back to `fromTime` (seconds), a day at a time, newest first.
    // Called from the drawing loops: it does nothing while a load is running or nothing is missing.
    const ensureHistory = (fromTime) => {
        if (!base || loadedFrom == null || busy || state.history === 'none' || Date.now() < retryAt) return;
        const floor = Date.now() / 1000 - LIQUIDATION_HISTORY_DAYS * 86_400;
        const target = Math.max(floor, fromTime);
        if (target >= loadedFrom - 60) return;
        const current = session;
        const to = loadedFrom;
        const from = Math.max(target, to - CHUNK);
        busy = true;
        state.history = 'loading';
        // Newest first: on a day with more liquidations than one call returns, the next call goes on from the oldest one received.
        const query = `select=exchange,time_ms,side,price,quantity&base=eq.${base}&time_ms=gte.${Math.floor(from * 1000)}&time_ms=lte.${Math.ceil(to * 1000)}&order=time_ms.desc&limit=${ROWS_PER_CALL}`;
        fetch(`${SUPABASE_URL}/rest/v1/liquidation_events?${query}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } })
            .then((response) => {
                if (!response.ok) throw new Error(`liquidations ${response.status}`);
                return response.json();
            })
            .then((rows) => {
                if (current !== session) return;
                add(rows);
                const reached = rows.length >= ROWS_PER_CALL ? Number(rows.at(-1).time_ms) / 1000 : from;
                loadedFrom = reached;
                state.since = state.since == null ? reached : Math.min(state.since, reached);
                state.history = 'idle';
                state.version += 1;
            })
            .catch((error) => {
                if (current !== session) return;
                console.error('Unable to load the recorded liquidations:', error);
                retryAt = Date.now() + 2 * 60 * 1000;
                state.history = 'error';
            })
            .finally(() => {
                if (current === session) busy = false;
            });
    };

    const stop = () => {
        session += 1;
        base = null;
        for (const timer of retries) window.clearTimeout(timer);
        retries = [];
        window.clearInterval(checker);
        checker = null;
        pending = [];
        trades.binance = [];
        trades.bybit = [];
        for (const socket of sockets) socket.close();
        sockets = [];
        loadedFrom = null;
        busy = false;
        retryAt = 0;
        Object.assign(state, { status: 'off', events: [], history: 'off', since: null, unverified: 0 });
        state.version += 1;
    };

    return {
        state,
        get base() {
            return base;
        },
        stop,
        ensureHistory,
        start(nextBase) {
            stop();
            base = nextBase;
            const current = session;
            state.status = 'connecting';
            state.history = RECORDED_BASES.includes(nextBase) ? 'idle' : 'none';
            loadedFrom = Date.now() / 1000;
            state.version += 1;
            connect(current, 'binance');
            connect(current, 'bybit');
            checker = window.setInterval(check, 500);
            // The last day at once: the chart's totals and the map need it right away.
            ensureHistory(Date.now() / 1000 - CHUNK);
        }
    };
};
