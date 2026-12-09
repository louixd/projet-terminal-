// Forced liquidations on Binance perpetual contracts (free public stream). The exchange publishes
// no history, so events are collected while the page is open and kept for a day in this browser.
// The stream carries at most one liquidation per second: totals are a floor, not an exhaustive count.
const STORAGE_KEY = 'tradio-liquidations';
const KEEP = 24 * 3600;
const MAX_EVENTS = 600;

const readStore = () => {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    } catch {
        return {};
    }
};

export const createLiquidations = () => {
    // events: { time (s), price, notional (USD), side: 'long' | 'short' (the side that was liquidated) }
    const state = { status: 'off', events: [], version: 0 };
    let socket = null;
    let retry = null;
    let base = null;
    let saver = null;

    const save = () => {
        saver = null;
        try {
            const store = readStore();
            store[base] = state.events;
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch {}
    };
    const connect = () => {
        const current = base;
        socket = new WebSocket(`wss://fstream.binance.com/ws/${current.toLowerCase()}usdt@forceOrder`);
        socket.addEventListener('open', () => {
            if (base === current) state.status = 'live';
        });
        socket.addEventListener('message', (event) => {
            if (base !== current) return;
            try {
                const order = JSON.parse(event.data).o;
                const price = Number(order.ap) || Number(order.p);
                const quantity = Number(order.z) || Number(order.q);
                if (!(price > 0) || !(quantity > 0)) return;
                // A forced SELL closes a long position; a forced BUY closes a short one.
                state.events.push({ time: Number(order.T) / 1000, price, notional: price * quantity, side: order.S === 'SELL' ? 'long' : 'short' });
                const floor = Date.now() / 1000 - KEEP;
                state.events = state.events.filter((item) => item.time >= floor).slice(-MAX_EVENTS);
                state.version += 1;
                if (!saver) saver = window.setTimeout(save, 2000);
            } catch {}
        });
        socket.addEventListener('close', () => {
            if (base !== current) return;
            state.status = 'reconnecting';
            retry = window.setTimeout(connect, 5000);
        });
    };

    const stop = () => {
        base = null;
        window.clearTimeout(retry);
        socket?.close();
        socket = null;
        state.status = 'off';
        state.events = [];
        state.version += 1;
    };

    return {
        state,
        get base() {
            return base;
        },
        stop,
        start(nextBase) {
            stop();
            base = nextBase;
            const floor = Date.now() / 1000 - KEEP;
            const stored = readStore()[base];
            state.events = Array.isArray(stored) ? stored.filter((item) => item && item.time >= floor && item.price > 0) : [];
            state.status = 'connecting';
            state.version += 1;
            connect();
        }
    };
};
