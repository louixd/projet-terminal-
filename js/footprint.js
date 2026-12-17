// Footprint data for crypto pairs, from Binance's free public trade feed: every aggressive trade is
// filed under its minute and a fine price step, split between buyers and sellers. The chart regroups
// those minutes into its own candles and price rows, so changing interval needs no new download.
const REST = 'https://api.binance.com/api/v3/aggTrades';
const STREAM = 'wss://data-stream.binance.vision/ws/';
const KEEP_MINUTES = 24 * 60;
const MAX_REQUESTS = 400;
const REQUEST_PAUSE = 120;
const KEEP_SECONDS = 12 * 3600;
// Price detail second by second, for candles shorter than a minute.
const KEEP_FINE_SECONDS = 3 * 3600;
const MAX_GAP_REQUESTS = 60;
// Aggressive orders worth at least this much are kept one by one for the bubbles of the chart.
export const BIG_TRADE_FLOOR = 5000;
const MAX_BIG_TRADES = 40000;

const niceStep = (raw) => {
    const power = 10 ** Math.floor(Math.log10(raw));
    const ratio = raw / power;
    return (ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10) * power;
};

export const createFootprint = () => {
    let socket = null;
    let ticker = null;
    let session = 0;
    let base = null;
    let history = 0;
    let dirty = false;
    // minutes: minute number → Map(fine price index → [bought, sold]) in base-asset units.
    // fine: the same second by second, over the last hours only.
    // seconds: second → [bought (USD), sold (USD), quantity], the aggressive pressure of each second.
    const state = { status: 'off', minutes: new Map(), fine: new Map(), step: 0, from: null, loading: false, version: 0, seconds: new Map(), trades: [] };

    // One market order that sweeps several prices arrives as several trades with the same timestamp and side:
    // they are merged back into a single order.
    let group = null;
    let unsorted = false;
    const flushGroup = () => {
        if (!group) return;
        if (group.usd >= BIG_TRADE_FLOOR) {
            state.trades.push([group.time / 1000, group.usd / group.quantity, group.usd, group.sell ? 1 : 0]);
            unsorted = true;
        }
        group = null;
    };
    const file = (buckets, key, index, side, quantity) => {
        let levels = buckets.get(key);
        if (!levels) {
            levels = new Map();
            buckets.set(key, levels);
        }
        let cell = levels.get(index);
        if (!cell) {
            cell = [0, 0];
            levels.set(index, cell);
        }
        cell[side] += quantity;
    };
    const add = (trade) => {
        const price = Number(trade.p);
        const quantity = Number(trade.q);
        if (!(price > 0) || !(quantity > 0)) return;
        const sell = Boolean(trade.m);
        if (!group || group.time !== trade.T || group.sell !== sell) {
            flushGroup();
            group = { time: trade.T, sell, usd: 0, quantity: 0 };
        }
        group.usd += price * quantity;
        group.quantity += quantity;
        if (!state.step) state.step = niceStep(price * 0.00004);
        const second = Math.floor(trade.T / 1000);
        const index = Math.floor(price / state.step + 1e-9);
        // m: the buyer was the passive side, so the trade is an aggressive sale.
        const side = trade.m ? 1 : 0;
        file(state.minutes, Math.floor(second / 60), index, side, quantity);
        if (second > Date.now() / 1000 - KEEP_FINE_SECONDS) file(state.fine, second, index, side, quantity);
        let pressure = state.seconds.get(second);
        if (!pressure) {
            pressure = [0, 0, 0];
            state.seconds.set(second, pressure);
        }
        pressure[trade.m ? 1 : 0] += price * quantity;
        pressure[2] += quantity;
        dirty = true;
    };

    const stop = () => {
        session += 1;
        if (socket) {
            socket.onclose = null;
            socket.close();
            socket = null;
        }
        window.clearInterval(ticker);
        ticker = null;
        base = null;
        dirty = false;
        state.status = 'off';
        state.minutes = new Map();
        state.fine = new Map();
        state.step = 0;
        state.from = null;
        state.loading = false;
        state.seconds = new Map();
        state.trades = [];
        group = null;
        unsorted = false;
        state.version += 1;
    };

    const start = (nextBase, historyMinutes) => {
        stop();
        base = nextBase;
        history = historyMinutes;
        const current = session;
        const pair = `${nextBase}USDT`;
        let pending = [];
        // Number of the last trade filed. Trades are numbered without holes, so a jump means some were missed.
        let lastId = null;
        let waiting = null;
        state.status = 'connecting';

        const fillGap = async () => {
            try {
                for (let request = 0; request < MAX_GAP_REQUESTS && lastId + 1 < waiting[0].a; request += 1) {
                    const response = await fetch(`${REST}?symbol=${pair}&limit=1000&fromId=${lastId + 1}`);
                    if (!response.ok) throw new Error(`aggTrades ${response.status}`);
                    const trades = await response.json();
                    if (current !== session) return;
                    if (!Array.isArray(trades) || trades.length === 0) break;
                    for (const trade of trades) {
                        if (trade.a <= lastId || trade.a >= waiting[0].a) continue;
                        add(trade);
                        lastId = trade.a;
                    }
                    if (trades.at(-1).a >= waiting[0].a) break;
                }
            } catch (error) {
                console.error('Unable to load the trades missed by the live feed:', error);
            }
            if (current !== session) return;
            const queue = waiting;
            waiting = null;
            lastId = queue[0].a - 1;
            for (const trade of queue) receive(trade);
        };
        const receive = (trade) => {
            if (pending) pending.push(trade);
            else if (waiting) waiting.push(trade);
            else if (trade.a <= lastId) return;
            else if (lastId > 0 && trade.a > lastId + 1) {
                waiting = [trade];
                fillGap();
            } else {
                add(trade);
                lastId = trade.a;
            }
        };
        const release = (id) => {
            lastId = id;
            const queue = pending ?? [];
            pending = null;
            for (const trade of queue) receive(trade);
        };

        const backfill = async () => {
            state.loading = true;
            try {
                const target = Date.now() - historyMinutes * 60000;
                let fromId = null;
                for (let request = 0; request < MAX_REQUESTS; request += 1) {
                    const response = await fetch(`${REST}?symbol=${pair}&limit=1000${fromId == null ? '' : `&fromId=${fromId}`}`);
                    if (!response.ok) throw new Error(`aggTrades ${response.status}`);
                    const trades = await response.json();
                    if (current !== session) return;
                    if (!Array.isArray(trades) || trades.length === 0) break;
                    if (pending) {
                        release(trades.at(-1).a);
                        state.status = 'live';
                    }
                    for (const trade of trades) if (trade.T >= target) add(trade);
                    state.from = Math.max(target, trades[0].T) / 1000;
                    if (trades[0].T <= target || trades[0].a <= 0) break;
                    fromId = Math.max(0, trades[0].a - 1000);
                    await new Promise((resolve) => window.setTimeout(resolve, REQUEST_PAUSE));
                }
            } catch (error) {
                console.error('Unable to load the trade history for the footprint:', error);
                if (current === session && pending) {
                    // Live trades still build the footprint from now on.
                    release(-1);
                    state.from = Date.now() / 1000;
                    state.status = 'live';
                }
            } finally {
                if (current === session) {
                    state.loading = false;
                    dirty = true;
                }
            }
        };

        const connect = () => {
            if (current !== session) return;
            socket = new WebSocket(`${STREAM}${pair.toLowerCase()}@aggTrade`);
            socket.onmessage = (message) => {
                if (current !== session) return;
                const trade = JSON.parse(message.data);
                if (trade?.e !== 'aggTrade') return;
                receive(trade);
            };
            socket.onclose = () => {
                if (current !== session) return;
                window.setTimeout(connect, 4000);
            };
        };
        connect();
        backfill();
        ticker = window.setInterval(() => {
            if (state.seconds.size > KEEP_SECONDS + 600) {
                const floor = Math.floor(Date.now() / 1000) - KEEP_SECONDS;
                for (const second of state.seconds.keys()) if (second < floor) state.seconds.delete(second);
            }
            if (state.fine.size > KEEP_FINE_SECONDS + 600) {
                const floor = Math.floor(Date.now() / 1000) - KEEP_FINE_SECONDS;
                for (const second of state.fine.keys()) if (second < floor) state.fine.delete(second);
            }
            // The order being merged is complete once nothing has been added to it for a tick.
            if (group && Date.now() - group.time > 300) {
                flushGroup();
                dirty = true;
            }
            if (!dirty) return;
            dirty = false;
            if (state.trades.length > MAX_BIG_TRADES) {
                bigTrades();
                state.trades.splice(0, state.trades.length - MAX_BIG_TRADES);
            }
            const oldest = Math.floor(Date.now() / 60000) - KEEP_MINUTES;
            for (const minute of state.minutes.keys()) {
                if (minute < oldest) state.minutes.delete(minute);
            }
            state.version += 1;
        }, 300);
    };

    // Buyers and sellers per price row for one candle: rows are `multiple` fine steps tall.
    const candleRows = (fromSecond, toSecond, multiple) => {
        const rows = new Map();
        const whole = toSecond - fromSecond >= 60;
        const [buckets, size] = whole ? [state.minutes, 60] : [state.fine, 1];
        for (let bucket = Math.floor(fromSecond / size); bucket * size < toSecond; bucket += 1) {
            const levels = buckets.get(bucket);
            if (!levels) continue;
            for (const [index, cell] of levels) {
                const row = Math.floor(index / multiple);
                const target = rows.get(row);
                if (target) {
                    target[0] += cell[0];
                    target[1] += cell[1];
                } else {
                    rows.set(row, [cell[0], cell[1]]);
                }
            }
        }
        return rows;
    };

    // Large orders in time order: [time (s), average price, value (USD), 0 = aggressive buy / 1 = aggressive sale].
    const bigTrades = () => {
        if (unsorted) {
            state.trades.sort((a, b) => a[0] - b[0]);
            unsorted = false;
        }
        return state.trades;
    };

    return {
        state,
        get base() {
            return base;
        },
        get history() {
            return history;
        },
        start,
        stop,
        candleRows,
        bigTrades
    };
};
