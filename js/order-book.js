// Order book of a crypto pair from Binance's free public data: a locally maintained book
// (REST snapshot + diff stream) sampled into price buckets for the liquidity map.
import { SUPABASE_URL, SUPABASE_KEY } from './supabase.js';

const REST = 'https://api.binance.com/api/v3/depth';
const STREAM = 'wss://data-stream.binance.vision/ws/';
const KEEP_SECONDS = 12 * 3600;
// The server records the book of these cryptos every 30 seconds and keeps two days of it,
// so the map has a past even when this browser was closed.
export const SERVER_BASES = ['BTC', 'ETH', 'SOL'];
export const HISTORY_SECONDS = 48 * 3600;
const SERVER_CHUNK = 6 * 3600;
const SERVER_HOLD = 45;

// Long history: Binance publishes each day, for its perpetual futures, the resting orders within ±0.2, 1, 2, 3, 4
// and 5 % of the price. The depth-history function serves them per 5 minutes; the map shows them before the
// period that was recorded level by level.
export const LONG_HISTORY_DAYS = 120;
const BAND_DAYS_PER_CALL = 4;
const BAND_HOLD = 300;
const niceBandStep = (raw) => {
    const power = 10 ** Math.floor(Math.log10(raw));
    const ratio = raw / power;
    return (ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10) * power;
};

// Pure: rows { day, p: 288 prices, d: 288 × 12 cumulative depths in thousands of USD } → map columns.
// Each band (0–0.2 %, 0.2–1 %, 1–2 %… 4–5 % on each side) is spread evenly over its prices, then expressed per
// price step of the live map (0.025 % of the price), so the colours of both periods can be compared.
export const bandColumns = (rows, percentages) => {
    const columns = [];
    const sides = [
        { sign: 1, order: [5, 4, 3, 2, 1, 0] },
        { sign: -1, order: [6, 7, 8, 9, 10, 11] }
    ];
    for (const row of rows ?? []) {
        const dayStart = Date.parse(`${row?.day}T00:00:00Z`) / 1000;
        if (!Number.isFinite(dayStart) || !Array.isArray(row.p) || !Array.isArray(row.d)) continue;
        for (let slot = 0; slot < row.p.length; slot += 1) {
            const price = Number(row.p[slot]);
            if (!(price > 0)) continue;
            const depths = row.d.slice(slot * 12, slot * 12 + 12).map((value) => (value == null ? null : Number(value) * 1000));
            if (depths.length !== 12 || depths.some((value) => !(value >= 0))) continue;
            const step = niceBandStep(price * 0.001);
            const liveStep = niceBandStep(price * 0.00025);
            const levels = new Map();
            for (const { sign, order } of sides) {
                let previousDepth = 0;
                let previousEdge = 0;
                for (const index of order) {
                    const edge = Math.abs(percentages[index]) / 100;
                    const amount = Math.max(0, depths[index] - previousDepth);
                    const near = price * (1 - sign * previousEdge);
                    const far = price * (1 - sign * edge);
                    const first = Math.ceil(Math.min(near, far) / step);
                    const last = Math.floor(Math.max(near, far) / step);
                    const count = Math.max(1, last - first + 1);
                    for (let key = first; key <= Math.max(first, last); key += 1) {
                        levels.set(key, (levels.get(key) ?? 0) + sign * (amount / count) * (liveStep / step));
                    }
                    previousDepth = depths[index];
                    previousEdge = edge;
                }
            }
            const prices = new Float64Array(levels.size);
            const sizes = new Float32Array(levels.size);
            let max = 0;
            let position = 0;
            for (const [key, value] of [...levels].sort((first, second) => first[0] - second[0])) {
                prices[position] = key * step;
                sizes[position] = value;
                max = Math.max(max, Math.abs(value));
                position += 1;
            }
            columns.push({ time: dayStart + slot * 300, step, prices, sizes, max, bid: price, ask: price, hold: BAND_HOLD, band: true });
        }
    }
    return columns;
};

// Pure: turns the rows of the server history into map columns.
export const serverColumns = (rows) => {
    const columns = [];
    for (const row of rows ?? []) {
        for (const item of row?.columns ?? []) {
            if (!(item?.t > 0) || !(item.s > 0) || !Array.isArray(item.k) || !Array.isArray(item.v) || item.k.length !== item.v.length) continue;
            const prices = new Float64Array(item.k.length);
            const sizes = new Float32Array(item.k.length);
            let max = 0;
            for (let index = 0; index < item.k.length; index += 1) {
                prices[index] = item.k[index] * item.s;
                sizes[index] = item.v[index];
                if (Math.abs(item.v[index]) > max) max = Math.abs(item.v[index]);
            }
            columns.push({ time: item.t, step: item.s, prices, sizes, max, bid: item.b, ask: item.a, hold: SERVER_HOLD });
        }
    }
    return columns;
};

// Pure: one time-ordered list. What this browser recorded is denser, so a server sample is
// dropped when a local one exists within 20 seconds of it.
export const mergeColumns = (current, extra) => {
    const all = [...current, ...extra].sort((first, second) => first.time - second.time);
    const local = all.filter((column) => !column.hold).map((column) => column.time);
    const merged = [];
    let pointer = 0;
    let lastServer = -Infinity;
    for (const column of all) {
        if (!column.hold) {
            merged.push(column);
            continue;
        }
        while (pointer < local.length && local[pointer] < column.time - 20) pointer += 1;
        if (pointer < local.length && local[pointer] <= column.time + 20) continue;
        if (column.time === lastServer) continue;
        lastServer = column.time;
        merged.push(column);
    }
    return merged;
};
// The current book is refreshed every second; one sample out of three is kept for the history.
const KEEP_EVERY = 3;

// The exchange gives no history of the book: what was recorded is kept in this browser (IndexedDB),
// one record per symbol and minute, so a reload does not restart the map from zero.
const database = new Promise((resolve) => {
    try {
        const request = indexedDB.open('tradio-orderbook', 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('minutes', { keyPath: 'id' }).createIndex('byBase', ['base', 'minute']);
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
        console.error('Unable to save the order book history:', error);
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
            const records = [];
            transaction.objectStore('minutes').index('byBase').openCursor(IDBKeyRange.bound([base, 0], [base, now + 1])).onsuccess = (event) => {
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

export const createOrderBook = () => {
    let socket = null;
    let sampler = null;
    let session = 0;
    let base = null;
    let range = 0.015;
    let bids = new Map();
    let asks = new Map();
    let synced = false;
    let lastUpdate = 0;
    let buffer = [];
    let minuteColumns = [];
    let minuteKey = null;
    let unsaved = 0;
    let lastKept = 0;
    // columns: one every few seconds — { time (s), step, prices, sizes (USD, bids positive, asks negative), max, bid, ask }
    const state = { status: 'off', columns: [], bands: [], book: null, version: 0, since: null, history: 'off', longHistory: 'off' };
    let bandsFrom = null;
    let bandsBusy = false;
    let bandsRetry = 0;
    let serverFrom = null;
    let serverBusy = false;
    let serverRetry = 0;

    const flushMinute = () => {
        if (!base || minuteKey == null || minuteColumns.length === 0) return;
        saveMinute({ id: `${base}|${range}|${minuteKey}`, base: `${base}|${range}`, minute: minuteKey, columns: minuteColumns });
        unsaved = 0;
    };
    const apply = (side, levels) => {
        for (const [price, quantity] of levels) {
            const size = Number(quantity);
            if (size === 0) side.delete(Number(price));
            else side.set(Number(price), size);
        }
    };

    const sample = () => {
        if (!synced || bids.size === 0 || asks.size === 0) return;
        let bid = -Infinity;
        let ask = Infinity;
        for (const price of bids.keys()) if (price > bid) bid = price;
        for (const price of asks.keys()) if (price < ask) ask = price;
        // A crossed book means a missed update: drop the stale side of the cross.
        if (bid >= ask) {
            for (const price of bids.keys()) if (price >= ask) bids.delete(price);
            return;
        }
        const mid = (bid + ask) / 2;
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
        const column = { time: Date.now() / 1000, step, prices, sizes, max, bid, ask };
        state.book = column;
        state.version += 1;
        if (column.time - lastKept < KEEP_EVERY - 0.5) return;
        lastKept = column.time;
        const key = Math.floor(column.time / 60);
        if (key !== minuteKey) {
            flushMinute();
            minuteKey = key;
            minuteColumns = [];
        }
        minuteColumns.push(column);
        unsaved += 1;
        if (unsaved >= 5) flushMinute();
        state.columns.push(column);
        while (state.columns.length > 0 && state.columns[0].time < column.time - HISTORY_SECONDS) state.columns.shift();
        state.since = state.columns[0].time;
    };

    const stop = () => {
        flushMinute();
        minuteColumns = [];
        minuteKey = null;
        lastKept = 0;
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
        Object.assign(state, { status: 'off', columns: [], bands: [], book: null, since: null, history: 'off', longHistory: 'off' });
        bandsFrom = null;
        bandsBusy = false;
        bandsRetry = 0;
        serverFrom = null;
        serverBusy = false;
        serverRetry = 0;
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
            const stored = records.sort((first, second) => first.minute - second.minute).flatMap((record) => record.columns);
            const known = new Set(state.columns.filter((column) => !column.hold).map((column) => column.time));
            state.columns = mergeColumns(state.columns, stored.filter((column) => !known.has(column.time)));
            state.since = state.columns[0]?.time ?? state.since;
            state.version += 1;
        });
        serverFrom = Date.now() / 1000;
        state.history = SERVER_BASES.includes(nextBase) ? 'idle' : 'none';
        // The archive of a day is published the next morning: the long history ends at midnight UTC.
        bandsFrom = Math.floor(Date.now() / 86_400_000) * 86_400;
        state.longHistory = SERVER_BASES.includes(nextBase) ? 'idle' : 'none';

        const connect = () => {
            if (current !== session) return;
            synced = false;
            buffer = [];
            socket = new WebSocket(`${STREAM}${pair.toLowerCase()}@depth@100ms`);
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
                    lastUpdate = snapshot.lastUpdateId;
                    for (const event of buffer) {
                        if (event.u <= lastUpdate) continue;
                        apply(bids, event.b);
                        apply(asks, event.a);
                        lastUpdate = event.u;
                    }
                    buffer = [];
                    synced = true;
                    state.status = 'live';
                    sample();
                } catch (error) {
                    console.error('Unable to load the order book:', error);
                    if (current !== session) return;
                    state.status = 'error';
                    socket?.close();
                }
            };
            socket.onmessage = (message) => {
                if (current !== session) return;
                const payload = JSON.parse(message.data);
                if (payload?.e !== 'depthUpdate') return;
                if (!synced) {
                    buffer.push(payload);
                    return;
                }
                if (payload.u <= lastUpdate) return;
                // Each update starts right after the previous one: a hole means lost messages, so start over.
                if (payload.U > lastUpdate + 1) {
                    synced = false;
                    state.status = 'connecting';
                    socket.close();
                    return;
                }
                apply(bids, payload.b);
                apply(asks, payload.a);
                lastUpdate = payload.u;
            };
            socket.onclose = () => {
                if (current !== session) return;
                if (state.status !== 'error') state.status = 'connecting';
                window.setTimeout(connect, 4000);
            };
        };
        connect();
        sampler = window.setInterval(sample, 1000);
    };

    // Loads the server history back to `fromTime` (seconds), six hours at a time, newest first.
    // Called from the drawing loop: it does nothing while a load is running or nothing is missing.
    const ensureHistory = (fromTime) => {
        if (!base || serverFrom == null || serverBusy || state.history === 'none' || Date.now() < serverRetry) return;
        const floor = Date.now() / 1000 - HISTORY_SECONDS;
        const target = Math.max(floor, fromTime);
        if (target >= serverFrom - 60) return;
        const current = session;
        const to = serverFrom;
        const from = Math.max(target, to - SERVER_CHUNK);
        serverBusy = true;
        state.history = 'loading';
        const query = `select=columns&base=eq.${base}&minute=gte.${Math.floor(from / 60)}&minute=lt.${Math.ceil(to / 60)}&order=minute.asc&limit=1000`;
        fetch(`${SUPABASE_URL}/rest/v1/depth_minutes?${query}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } })
            .then((response) => {
                if (!response.ok) throw new Error(`depth history ${response.status}`);
                return response.json();
            })
            .then((rows) => {
                if (current !== session) return;
                state.columns = mergeColumns(state.columns, serverColumns(rows).filter((column) => column.time < to));
                state.since = state.columns[0]?.time ?? state.since;
                serverFrom = from;
                state.history = 'idle';
                state.version += 1;
            })
            .catch((error) => {
                if (current !== session) return;
                console.error('Unable to load the order book history:', error);
                // Not available (yet): try again in a few minutes rather than at every frame.
                serverRetry = Date.now() + 5 * 60 * 1000;
                state.history = 'error';
            })
            .finally(() => {
                if (current === session) serverBusy = false;
            });
    };

    // Loads the long history back to `fromTime` (seconds), four days per call, newest first.
    const ensureDays = (fromTime) => {
        if (!base || bandsFrom == null || bandsBusy || state.longHistory === 'none' || Date.now() < bandsRetry) return;
        const floor = Math.floor(Date.now() / 86_400_000) * 86_400 - LONG_HISTORY_DAYS * 86_400;
        const target = Math.max(floor, Math.floor(fromTime / 86_400) * 86_400);
        if (target >= bandsFrom) return;
        const current = session;
        const days = [];
        for (let day = bandsFrom - 86_400; day >= target && days.length < BAND_DAYS_PER_CALL; day -= 86_400) {
            days.push(new Date(day * 1000).toISOString().slice(0, 10));
        }
        const oldest = bandsFrom - days.length * 86_400;
        bandsBusy = true;
        state.longHistory = 'loading';
        fetch(`${SUPABASE_URL}/functions/v1/depth-history`, {
            method: 'POST',
            headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ base, days })
        })
            .then((response) => {
                if (!response.ok) throw new Error(`depth-history ${response.status}`);
                return response.json();
            })
            .then((payload) => {
                if (current !== session) return;
                const added = bandColumns(payload.rows, payload.percentages);
                state.bands = [...added, ...state.bands].sort((first, second) => first.time - second.time);
                bandsFrom = oldest;
                state.longHistory = 'idle';
                state.version += 1;
            })
            .catch((error) => {
                if (current !== session) return;
                console.error('Unable to load the long order book history:', error);
                bandsRetry = Date.now() + 2 * 60 * 1000;
                state.longHistory = 'error';
            })
            .finally(() => {
                if (current === session) bandsBusy = false;
            });
    };

    // The `rows` nearest price levels on each side, grouped by `group` (0 = automatic).
    // Bids are rounded down and asks up, so the two sides never share a level.
    const ladder = (group, rows) => {
        if (!synced || bids.size === 0 || asks.size === 0) return null;
        let bid = -Infinity;
        let ask = Infinity;
        for (const price of bids.keys()) if (price > bid) bid = price;
        for (const price of asks.keys()) if (price < ask) ask = price;
        if (bid >= ask) return null;
        const size = group > 0 ? group : niceStep(((bid + ask) / 2) * 0.0002);
        const collect = (side, keyOf, direction) => {
            const levels = new Map();
            for (const [price, quantity] of side) {
                const key = keyOf(price);
                const level = levels.get(key);
                if (level) {
                    level.quantity += quantity;
                    level.usd += quantity * price;
                } else levels.set(key, { price: key * size, quantity, usd: quantity * price });
            }
            return [...levels.entries()].sort((a, b) => (a[0] - b[0]) * direction).slice(0, rows).map((entry) => entry[1]);
        };
        return {
            bid, ask, step: size,
            bids: collect(bids, (price) => Math.floor(price / size + 1e-9), -1),
            asks: collect(asks, (price) => Math.ceil(price / size - 1e-9), 1)
        };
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
        stop,
        ensureHistory,
        ensureDays,
        ladder
    };
};

// ── Estimated liquidation levels ──
// An estimate, not exchange data: nobody publishes where positions would be liquidated.
// Assumption: every rise of open interest on the Binance perpetual over the last ~41 hours opened as many
// longs as shorts at that moment's price, spread over common leverages; a level disappears once price has crossed it.
const LEVERAGES = [[5, 0.15], [10, 0.3], [25, 0.3], [50, 0.15], [100, 0.1]];
const estimates = new Map();
export const loadLiquidationEstimate = (base) => {
    const cached = estimates.get(base);
    if (cached && Date.now() - cached.time < 5 * 60 * 1000) return cached.promise;
    const symbol = `${base}USDT`;
    const read = async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Binance ${response.status}`);
        return response.json();
    };
    const promise = Promise.all([
        read(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=5m&limit=500`),
        read(`https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=5m&limit=500`)
    ]).then(([interest, klines]) => {
        const candles = klines.map((row) => ({ time: row[0], high: Number(row[2]), low: Number(row[3]), close: Number(row[4]) }));
        // Lowest low and highest high from each candle to now, to drop the levels already reached.
        const lowAfter = new Array(candles.length + 1).fill(Infinity);
        const highAfter = new Array(candles.length + 1).fill(-Infinity);
        for (let index = candles.length - 1; index >= 0; index -= 1) {
            lowAfter[index] = Math.min(lowAfter[index + 1], candles[index].low);
            highAfter[index] = Math.max(highAfter[index + 1], candles[index].high);
        }
        const indexOf = new Map(candles.map((candle, index) => [candle.time, index]));
        const levels = [];
        for (let row = 1; row < interest.length; row += 1) {
            const opened = Number(interest[row].sumOpenInterest) - Number(interest[row - 1].sumOpenInterest);
            const index = indexOf.get(interest[row].timestamp);
            if (!(opened > 0) || index == null) continue;
            const price = candles[index].close;
            for (const [leverage, weight] of LEVERAGES) {
                const notional = opened * price * weight;
                const long = price * (1 - 1 / leverage);
                const short = price * (1 + 1 / leverage);
                if (lowAfter[index + 1] > long) levels.push({ price: long, notional, side: 'long' });
                if (highAfter[index + 1] < short) levels.push({ price: short, notional, side: 'short' });
            }
        }
        return levels;
    });
    estimates.set(base, { time: Date.now(), promise });
    promise.catch(() => estimates.delete(base));
    return promise;
};
