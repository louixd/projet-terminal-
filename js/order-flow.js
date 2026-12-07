// Order flow data for crypto pairs, from Binance's free public market data:
// a locally maintained order book (snapshot + diff stream) sampled once per second into price buckets,
// and aggressive trades aggregated per second and per side.
const REST = 'https://api.binance.com/api/v3/depth';
const STREAM = 'wss://data-stream.binance.vision/stream?streams=';
const MAX_COLUMNS = 12500;
const MAX_TRADES = 40000;
const KEEP_SECONDS = 24 * 3600;
const FULL_DETAIL_SECONDS = 3600;

// The recorded book is kept in the browser (IndexedDB), one record per symbol and minute,
// so the heatmap keeps growing across reloads instead of restarting from zero.
const database = new Promise((resolve) => {
    try {
        const request = indexedDB.open('tradio-orderflow', 1);
        request.onupgradeneeded = () => {
            const store = request.result.createObjectStore('minutes', { keyPath: 'id' });
            store.createIndex('byBase', ['base', 'minute']);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
    } catch {
        resolve(null);
    }
});
const saveMinute = async (record) => {
    const db = await database;
    if (!db) return;
    try {
        db.transaction('minutes', 'readwrite').objectStore('minutes').put(record);
    } catch (error) {
        console.error('Unable to save the order flow history:', error);
    }
};
const loadMinutes = async (base) => {
    const db = await database;
    if (!db) return [];
    const now = Math.floor(Date.now() / 60000);
    const oldest = now - KEEP_SECONDS / 60;
    return new Promise((resolve) => {
        try {
            const transaction = db.transaction('minutes', 'readwrite');
            const index = transaction.objectStore('minutes').index('byBase');
            const records = [];
            index.openCursor(IDBKeyRange.bound([base, 0], [base, now + 1])).onsuccess = (event) => {
                const cursor = event.target.result;
                if (!cursor) return;
                if (cursor.value.minute < oldest) cursor.delete();
                else records.push(cursor.value);
                cursor.continue();
            };
            transaction.oncomplete = () => resolve(records);
            transaction.onerror = () => resolve([]);
        } catch {
            resolve([]);
        }
    });
};

const niceStep = (raw) => {
    const power = 10 ** Math.floor(Math.log10(raw));
    const ratio = raw / power;
    return (ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10) * power;
};

export const createOrderFlow = () => {
    let socket = null;
    let sampler = null;
    let session = 0;
    let base = null;
    let range = 0.015;
    let bids = new Map();
    let asks = new Map();
    let synced = false;
    let buffer = [];
    let currentSecond = null;
    let minuteColumns = [];
    let minuteKey = null;
    let samplesSinceSave = 0;
    const flushMinute = () => {
        if (!base || minuteKey == null || minuteColumns.length === 0) return;
        const from = minuteKey * 60;
        saveMinute({
            id: `${base}|${range}|${minuteKey}`,
            base: `${base}|${range}`,
            minute: minuteKey,
            columns: minuteColumns,
            trades: state.trades.filter((trade) => trade.time >= from && trade.time < from + 60)
        });
        samplesSinceSave = 0;
    };
    const state = { status: 'off', columns: [], trades: [], book: null, version: 0, delta: 0 };

    const apply = (side, levels) => {
        for (const [price, quantity] of levels) {
            const size = Number(quantity);
            if (size === 0) side.delete(Number(price));
            else side.set(Number(price), size);
        }
    };

    const sample = () => {
        if (!synced || bids.size === 0 || asks.size === 0) return;
        let bestBid = -Infinity;
        let bestAsk = Infinity;
        for (const price of bids.keys()) if (price > bestBid) bestBid = price;
        for (const price of asks.keys()) if (price < bestAsk) bestAsk = price;
        // A crossed book means a missed update: drop the stale side of the cross.
        if (bestBid >= bestAsk) {
            for (const price of bids.keys()) if (price >= bestAsk) bids.delete(price);
            return;
        }
        const mid = (bestBid + bestAsk) / 2;
        const step = niceStep(mid * 0.00025);
        const low = mid * (1 - range);
        const high = mid * (1 + range);
        const buckets = new Map();
        const collect = (side, sign) => {
            for (const [price, size] of side) {
                if (price < low || price > high) {
                    if (price < mid * 0.9 || price > mid * 1.1) side.delete(price);
                    continue;
                }
                const key = Math.round(price / step);
                buckets.set(key, (buckets.get(key) ?? 0) + sign * size * price);
            }
        };
        collect(bids, 1);
        collect(asks, -1);
        const prices = new Float64Array(buckets.size);
        const sizes = new Float32Array(buckets.size);
        let max = 0;
        let index = 0;
        for (const [key, value] of buckets) {
            prices[index] = key * step;
            sizes[index] = value;
            if (Math.abs(value) > max) max = Math.abs(value);
            index += 1;
        }
        const column = { time: Date.now() / 1000, step, prices, sizes, max, mid };
        const key = Math.floor(column.time / 60);
        if (key !== minuteKey) {
            flushMinute();
            minuteKey = key;
            minuteColumns = [];
        }
        minuteColumns.push(column);
        samplesSinceSave += 1;
        if (samplesSinceSave >= 15) flushMinute();
        state.columns.push(column);
        if (state.columns.length > MAX_COLUMNS) state.columns.shift();
        state.book = column;
        state.version += 1;
    };

    const onTrade = (trade) => {
        const second = Math.floor(trade.T / 1000);
        const side = trade.m ? 'sell' : 'buy';
        const quantity = Number(trade.q);
        const price = Number(trade.p);
        if (!currentSecond || currentSecond.second !== second) {
            currentSecond = { second, buy: null, sell: null };
        }
        let entry = currentSecond[side];
        if (!entry) {
            entry = { time: second + 0.5, side, notional: 0, quantity: 0, price };
            currentSecond[side] = entry;
            state.trades.push(entry);
            if (state.trades.length > MAX_TRADES) state.trades.shift();
        }
        entry.notional += quantity * price;
        entry.quantity += quantity;
        entry.price = entry.notional / entry.quantity;
        state.delta += (side === 'buy' ? 1 : -1) * quantity * price;
    };

    const stop = () => {
        flushMinute();
        minuteColumns = [];
        minuteKey = null;
        session += 1;
        if (socket) {
            socket.onclose = null;
            socket.close();
            socket = null;
        }
        window.clearInterval(sampler);
        sampler = null;
        base = null;
        synced = false;
        bids = new Map();
        asks = new Map();
        buffer = [];
        currentSecond = null;
        state.status = 'off';
        state.columns = [];
        state.trades = [];
        state.book = null;
        state.delta = 0;
        state.version += 1;
    };

    const start = (nextBase, nextRange) => {
        stop();
        base = nextBase;
        range = nextRange;
        const current = session;
        const pair = `${nextBase}USDT`;
        state.status = 'connecting';
        loadMinutes(`${nextBase}|${nextRange}`).then((records) => {
            if (current !== session || records.length === 0) return;
            const detailFrom = Date.now() / 1000 - FULL_DETAIL_SECONDS;
            const columns = [];
            const trades = [];
            for (const record of records.sort((first, second) => first.minute - second.minute)) {
                // Older than an hour: one column every ten seconds is enough.
                record.columns.forEach((column, index) => {
                    if (column.time >= detailFrom || index % 10 === 0) columns.push(column);
                });
                trades.push(...record.trades);
            }
            const firstLive = state.columns[0]?.time ?? Infinity;
            state.columns = [...columns.filter((column) => column.time < firstLive), ...state.columns].slice(-MAX_COLUMNS);
            const firstTrade = state.trades[0]?.time ?? Infinity;
            state.trades = [...trades.filter((trade) => trade.time < firstTrade), ...state.trades].slice(-MAX_TRADES);
            state.version += 1;
        });

        const connect = () => {
            if (current !== session) return;
            synced = false;
            buffer = [];
            socket = new WebSocket(`${STREAM}${pair.toLowerCase()}@depth@1000ms/${pair.toLowerCase()}@aggTrade`);
            socket.onopen = async () => {
                try {
                    const response = await fetch(`${REST}?symbol=${pair}&limit=5000`);
                    if (!response.ok) throw new Error(`depth ${response.status}`);
                    const snapshot = await response.json();
                    if (current !== session) return;
                    bids = new Map();
                    asks = new Map();
                    apply(bids, snapshot.bids);
                    apply(asks, snapshot.asks);
                    for (const event of buffer) {
                        if (event.u <= snapshot.lastUpdateId) continue;
                        apply(bids, event.b);
                        apply(asks, event.a);
                    }
                    buffer = [];
                    synced = true;
                    state.status = 'live';
                    sample();
                } catch (error) {
                    console.error('Unable to load the order book:', error);
                    if (current === session) state.status = 'error';
                }
            };
            socket.onmessage = (message) => {
                if (current !== session) return;
                const payload = JSON.parse(message.data)?.data;
                if (!payload) return;
                if (payload.e === 'aggTrade') {
                    onTrade(payload);
                } else if (payload.e === 'depthUpdate') {
                    if (!synced) {
                        buffer.push(payload);
                    } else {
                        apply(bids, payload.b);
                        apply(asks, payload.a);
                    }
                }
            };
            socket.onclose = () => {
                if (current !== session) return;
                state.status = 'connecting';
                window.setTimeout(connect, 4000);
            };
        };
        connect();
        sampler = window.setInterval(sample, 1000);
    };

    return {
        state,
        get base() {
            return base;
        },
        get range() {
            return range;
        },
        start,
        stop
    };
};
