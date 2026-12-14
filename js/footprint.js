// Footprint data for crypto pairs, from Binance's free public trade feed: every aggressive trade is
// filed under its minute and a fine price step, split between buyers and sellers. The chart regroups
// those minutes into its own candles and price rows, so changing interval needs no new download.
const REST = 'https://api.binance.com/api/v3/aggTrades';
const STREAM = 'wss://data-stream.binance.vision/ws/';
const KEEP_MINUTES = 24 * 60;
const MAX_REQUESTS = 400;
const REQUEST_PAUSE = 120;
const KEEP_SECONDS = 12 * 3600;
// Aggressive orders worth at least this much are kept one by one for the bubbles of the chart.
export const BIG_TRADE_FLOOR = 10000;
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
    // seconds: second → [bought (USD), sold (USD), quantity], the aggressive pressure of each second.
    const state = { status: 'off', minutes: new Map(), step: 0, from: null, loading: false, version: 0, seconds: new Map(), trades: [] };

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
        const minute = Math.floor(trade.T / 60000);
        let levels = state.minutes.get(minute);
        if (!levels) {
            levels = new Map();
            state.minutes.set(minute, levels);
        }
        const index = Math.floor(price / state.step + 1e-9);
        let cell = levels.get(index);
        if (!cell) {
            cell = [0, 0];
            levels.set(index, cell);
        }
        // m: the buyer was the passive side, so the trade is an aggressive sale.
        cell[trade.m ? 1 : 0] += quantity;
        const second = Math.floor(trade.T / 1000);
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
        let lastRestId = null;
        state.status = 'connecting';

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
                    if (lastRestId == null) {
                        lastRestId = trades.at(-1).a;
                        for (const trade of pending) if (trade.a > lastRestId) add(trade);
                        pending = null;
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
                if (current === session && lastRestId == null) {
                    // Live trades still build the footprint from now on.
                    lastRestId = -1;
                    for (const trade of pending ?? []) add(trade);
                    pending = null;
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
                if (pending) pending.push(trade);
                else if (trade.a > lastRestId) add(trade);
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
        for (let minute = Math.floor(fromSecond / 60); minute * 60 < toSecond; minute += 1) {
            const levels = state.minutes.get(minute);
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
