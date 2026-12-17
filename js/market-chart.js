import { supabase } from './supabase.js';
import { openSymbolSearch } from './symbol-search.js';
import { scheduleWorkspacePush } from './workspace-sync.js';
import { createLiquidations, RECORDED_BASES } from './liquidations.js';
import { setIcon } from './icons.js';
import { createOrderBook } from './order-book.js';
import { OPTION_CURRENCIES, loadOptionChain, computeGex } from './options-data.js';
import { createFootprint, BIG_TRADE_FLOOR } from './footprint.js';
import { rowMultiple, readRows, isComplete, findStacks, zoneEnd, findAbsorption, absorptionHeld, findUnfinished, sessionPocs } from './orderflow-signals.js';
import { createPerpetualCandles } from './perpetual-candles.js';
import { readAlerts, addAlert, removeAlert, checkAlerts, startAlertPolling, readWatchlist, isWatched, toggleWatched, loadQuote, notificationsState, askNotifications } from './price-alerts.js';
import { TEMPLATE, MAX_CODE_LENGTH, MAX_INDICATORS, describeIndicator, runIndicator, inputValues, openIndicatorEditor } from './custom-indicators.js';
import { openIndicatorDialog } from './indicator-dialog.js';
import { INTERVAL_LABELS } from './chart-shell.js';
import { CHART_DEF, INDICATOR_DEFS, INDICATOR_GROUPS, TOOL_DEFS, loadSettings, saveSettings, openSettingsDialog } from './chart-settings.js';

// Two interchangeable chart engines: Tradio's own (js/tradio-chart.js) and Lightweight Charts.
// The choice is kept in the browser; "?engine=tradio" or "?engine=lightweight" in the address switches it.
const ENGINE_KEY = 'tradio-chart-engine';
const readEngine = () => {
    try {
        const requested = new URLSearchParams(window.location.search).get('engine');
        if (requested === 'tradio' || requested === 'lightweight') localStorage.setItem(ENGINE_KEY, requested);
        // Tradio's own engine is the default; Lightweight Charts stays available as a fallback.
        return localStorage.getItem(ENGINE_KEY) === 'lightweight' ? 'lightweight' : 'tradio';
    } catch {
        return 'tradio';
    }
};
export const chartEngine = readEngine();
const { createChart, createSeriesMarkers, CrosshairMode, LineStyle, CandlestickSeries, HistogramSeries, LineSeries, BarSeries, AreaSeries } = await import(
    chartEngine === 'tradio' ? './tradio-chart.js' : 'https://unpkg.com/lightweight-charts@5.0.8/dist/lightweight-charts.standalone.production.mjs'
);

const DRAWINGS_KEY = 'tradio-chart-drawings';
const HIT_TOLERANCE = 7;
const DASHES = { solid: [], dashed: [6, 4], dotted: [2, 3] };

const readDrawings = () => {
    try {
        const stored = JSON.parse(localStorage.getItem(DRAWINGS_KEY));
        return stored && typeof stored === 'object' ? stored : {};
    } catch {
        return {};
    }
};
const writeDrawings = (drawings) => {
    try {
        localStorage.setItem(DRAWINGS_KEY, JSON.stringify(drawings));
        scheduleWorkspacePush();
    } catch {
        // Stockage indisponible : les dessins restent en mémoire.
    }
};

const hexToRgba = (hex, alpha) => {
    const value = parseInt(String(hex).slice(1), 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};
const isLightColor = (hex) => {
    const value = parseInt(String(hex).slice(1), 16);
    return (0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255)) > 150;
};

const priceOf = (candle, source) => (source === 'hl2' ? (candle.high + candle.low) / 2 : candle[source] ?? candle.close);
const movingAverage = (candles, period, source = 'close') => {
    const result = [];
    let sum = 0;
    candles.forEach((candle, index) => {
        sum += priceOf(candle, source);
        if (index >= period) sum -= priceOf(candles[index - period], source);
        if (index >= period - 1) result.push({ time: candle.time, value: sum / period });
    });
    return result;
};
const exponentialAverage = (candles, period, source = 'close') => {
    const factor = 2 / (period + 1);
    if (candles.length < period) return [];
    let previous = candles.slice(0, period).reduce((sum, candle) => sum + priceOf(candle, source), 0) / period;
    const result = [{ time: candles[period - 1].time, value: previous }];
    for (const candle of candles.slice(period)) {
        previous = priceOf(candle, source) * factor + previous * (1 - factor);
        result.push({ time: candle.time, value: previous });
    }
    return result;
};
const bollingerBands = (candles, period, deviations) => {
    const middle = movingAverage(candles, period);
    const upper = [];
    const lower = [];
    middle.forEach((point, index) => {
        const window = candles.slice(index, index + period);
        const deviation = Math.sqrt(window.reduce((sum, candle) => sum + (candle.close - point.value) ** 2, 0) / period);
        upper.push({ time: point.time, value: point.value + deviations * deviation });
        lower.push({ time: point.time, value: point.value - deviations * deviation });
    });
    return { middle, upper, lower };
};
const smoothValues = (values, period, kind) => {
    const result = new Array(values.length).fill(null);
    const alpha = kind === 'rma' ? 1 / period : 2 / (period + 1);
    let previous = null;
    let window = [];
    values.forEach((value, index) => {
        if (value == null) return;
        if (kind === 'sma') {
            window.push(value);
            if (window.length > period) window.shift();
            if (window.length === period) result[index] = window.reduce((sum, item) => sum + item, 0) / period;
            return;
        }
        if (previous == null) {
            window.push(value);
            if (window.length === period) previous = window.reduce((sum, item) => sum + item, 0) / period;
        } else {
            previous = alpha * value + (1 - alpha) * previous;
        }
        if (previous != null) result[index] = previous;
    });
    return result;
};
const toSeries = (candles, values) => values.flatMap((value, index) => (value == null || !Number.isFinite(value) ? [] : [{ time: candles[index].time, value }]));
const relativeStrength = (candles, period) => {
    const changes = candles.map((candle, index) => (index === 0 ? null : candle.close - candles[index - 1].close));
    const gains = smoothValues(changes.map((change) => (change == null ? null : Math.max(change, 0))), period, 'rma');
    const losses = smoothValues(changes.map((change) => (change == null ? null : Math.max(-change, 0))), period, 'rma');
    return toSeries(candles, gains.map((gain, index) => (gain == null ? null : losses[index] === 0 ? 100 : 100 - 100 / (1 + gain / losses[index]))));
};
const macdValues = (candles, fast, slow, signal) => {
    const closes = candles.map((candle) => candle.close);
    const fastLine = smoothValues(closes, fast, 'ema');
    const slowLine = smoothValues(closes, slow, 'ema');
    const macdLine = fastLine.map((value, index) => (value == null || slowLine[index] == null ? null : value - slowLine[index]));
    const signalLine = smoothValues(macdLine, signal, 'ema');
    return {
        macd: toSeries(candles, macdLine),
        signal: toSeries(candles, signalLine),
        histogram: toSeries(candles, macdLine.map((value, index) => (value == null || signalLine[index] == null ? null : value - signalLine[index])))
    };
};
const stochasticValues = (candles, kPeriod, smooth, dPeriod) => {
    const raw = candles.map((candle, index) => {
        if (index < kPeriod - 1) return null;
        const window = candles.slice(index - kPeriod + 1, index + 1);
        const low = Math.min(...window.map((item) => item.low));
        const high = Math.max(...window.map((item) => item.high));
        return high === low ? 50 : ((candle.close - low) / (high - low)) * 100;
    });
    const k = smoothValues(raw, smooth, 'sma');
    return { k: toSeries(candles, k), d: toSeries(candles, smoothValues(k, dPeriod, 'sma')) };
};
const averageTrueRange = (candles, period) => toSeries(candles, smoothValues(candles.map((candle, index) => (index === 0
    ? candle.high - candle.low
    : Math.max(candle.high - candle.low, Math.abs(candle.high - candles[index - 1].close), Math.abs(candle.low - candles[index - 1].close)))), period, 'rma'));
// Aggressive buys minus aggressive sells of a candle. Null when the data source does not give the split.
const candleDelta = (candle) => (candle.takerBuy != null && Number.isFinite(candle.takerBuy) ? 2 * candle.takerBuy - candle.volume : null);
const resetKey = (time, reset) => (reset === 'week' ? Math.floor((time / 86400 + 3) / 7) : reset === 'day' ? Math.floor(time / 86400) : 0);
// With a daily or weekly reset, the first period loaded is usually cut: it is left out, so every value shown
// is a full count since the reset.
const cumulativeDelta = (candles, reset) => {
    const firstKey = candles.length ? resetKey(candles[0].time, reset) : null;
    let key = firstKey;
    let complete = reset === 'none';
    let sum = 0;
    return toSeries(candles, candles.map((candle) => {
        const delta = candleDelta(candle);
        const current = resetKey(candle.time, reset);
        if (current !== key) {
            key = current;
            complete = true;
            sum = 0;
        }
        if (delta == null || !complete) return null;
        sum += delta;
        return sum;
    }));
};
const onBalanceVolume = (candles) => {
    let sum = 0;
    return toSeries(candles, candles.map((candle, index) => {
        if (index > 0) sum += Math.sign(candle.close - candles[index - 1].close) * (candle.volume || 0);
        return sum;
    }));
};
const trueRanges = (candles) => candles.map((candle, index) => (index === 0
    ? candle.high - candle.low
    : Math.max(candle.high - candle.low, Math.abs(candle.high - candles[index - 1].close), Math.abs(candle.low - candles[index - 1].close))));
const donchianBands = (candles, period) => {
    const upper = [];
    const lower = [];
    const middle = [];
    for (let index = period - 1; index < candles.length; index += 1) {
        let high = -Infinity;
        let low = Infinity;
        for (let back = index - period + 1; back <= index; back += 1) {
            high = Math.max(high, candles[back].high);
            low = Math.min(low, candles[back].low);
        }
        const time = candles[index].time;
        upper.push({ time, value: high });
        lower.push({ time, value: low });
        middle.push({ time, value: (high + low) / 2 });
    }
    return { upper, middle, lower };
};
const keltnerBands = (candles, period, atrPeriod, multiplier) => {
    const average = smoothValues(candles.map((candle) => candle.close), period, 'ema');
    const range = smoothValues(trueRanges(candles), atrPeriod, 'rma');
    const band = (sign) => toSeries(candles, average.map((value, index) => (value == null || range[index] == null ? null : value + sign * multiplier * range[index])));
    return { upper: band(1), middle: band(0), lower: band(-1) };
};
// The line sits under the price in an uptrend and above it in a downtrend; it only moves towards the price.
const supertrendValues = (candles, period, multiplier, upColor, downColor) => {
    const range = smoothValues(trueRanges(candles), period, 'rma');
    const points = [];
    let upper = null;
    let lower = null;
    let rising = true;
    candles.forEach((candle, index) => {
        if (range[index] == null) return;
        const middle = (candle.high + candle.low) / 2;
        const rawUpper = middle + multiplier * range[index];
        const rawLower = middle - multiplier * range[index];
        const previousClose = candles[index - 1]?.close ?? candle.close;
        upper = upper == null || rawUpper < upper || previousClose > upper ? rawUpper : upper;
        lower = lower == null || rawLower > lower || previousClose < lower ? rawLower : lower;
        const wasRising = rising;
        if (rising && candle.close < lower) rising = false;
        else if (!rising && candle.close > upper) rising = true;
        if (rising !== wasRising) {
            // A new trend restarts from its own side of the price.
            if (rising) lower = rawLower;
            else upper = rawUpper;
        }
        points.push({
            time: candle.time,
            value: rising ? lower : upper,
            // The jump from one side to the other is not drawn.
            color: rising !== wasRising && points.length ? 'rgba(0, 0, 0, 0)' : rising ? upColor : downColor
        });
    });
    return points;
};
// High and low of the previous day and of the previous week, and the open of the current day (UTC).
const automaticLevels = (candles) => {
    const result = { dayHigh: [], dayLow: [], dayOpen: [], weekHigh: [], weekLow: [] };
    const track = (keyOf, onPoint) => {
        let key = null;
        let current = null;
        let previous = null;
        for (const candle of candles) {
            const next = keyOf(candle.time);
            if (next !== key) {
                key = next;
                previous = current;
                current = { open: candle.open, high: candle.high, low: candle.low };
            } else {
                current.high = Math.max(current.high, candle.high);
                current.low = Math.min(current.low, candle.low);
            }
            onPoint(candle.time, current, previous);
        }
    };
    track((time) => Math.floor(time / 86400), (time, current, previous) => {
        result.dayOpen.push({ time, value: current.open });
        if (!previous) return;
        result.dayHigh.push({ time, value: previous.high });
        result.dayLow.push({ time, value: previous.low });
    });
    track((time) => Math.floor((time / 86400 + 3) / 7), (time, current, previous) => {
        if (!previous) return;
        result.weekHigh.push({ time, value: previous.high });
        result.weekLow.push({ time, value: previous.low });
    });
    return result;
};
// Volume-weighted average price from the first candle at or after the anchor time.
const anchoredVwap = (candles, anchorTime) => {
    const points = [];
    let volumeSum = 0;
    let weightedSum = 0;
    for (let index = 0; index < candles.length; index += 1) {
        const candle = candles[index];
        if (candle.time < anchorTime) continue;
        const volume = candle.volume || 1;
        volumeSum += volume;
        weightedSum += ((candle.high + candle.low + candle.close) / 3) * volume;
        points.push({ index, value: weightedSum / volumeSum });
    }
    return points;
};
// Positioning data of Binance perpetual futures, in periods of 5 minutes to 1 day and over the last 30 days at most.
const FUTURES_API = 'https://fapi.binance.com';
const FUTURES_PERIODS = [[300, '5m'], [900, '15m'], [1800, '30m'], [3600, '1h'], [7200, '2h'], [14400, '4h'], [21600, '6h'], [43200, '12h'], [86400, '1d']];
const FUTURES_KEYS = ['openInterest', 'funding', 'longShort'];
const loadFuturesSeries = async (base, seconds) => {
    const period = (FUTURES_PERIODS.find(([length]) => length >= seconds) ?? FUTURES_PERIODS.at(-1))[1];
    const read = async (path, timeKey, valueKey, scale = 1) => {
        try {
            const response = await fetch(`${FUTURES_API}${path}`);
            if (!response.ok) return [];
            const rows = await response.json();
            return Array.isArray(rows)
                ? rows.map((row) => ({ time: Math.floor(Number(row[timeKey]) / 1000), value: Number(row[valueKey]) * scale })).filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
                : [];
        } catch {
            return [];
        }
    };
    const [openInterest, funding, longShort] = await Promise.all([
        read(`/futures/data/openInterestHist?symbol=${base}USDT&period=${period}&limit=500`, 'timestamp', 'sumOpenInterest'),
        read(`/fapi/v1/fundingRate?symbol=${base}USDT&limit=1000`, 'fundingTime', 'fundingRate', 100),
        read(`/futures/data/globalLongShortAccountRatio?symbol=${base}USDT&period=${period}&limit=500`, 'timestamp', 'longShortRatio')
    ]);
    return { openInterest, funding, longShort };
};
// Each point goes to the candle that contains it; the last point of a candle wins.
const alignToCandles = (candles, points) => {
    const aligned = [];
    let index = 0;
    for (const point of points) {
        if (!candles.length || point.time < candles[0].time) continue;
        while (index + 1 < candles.length && candles[index + 1].time <= point.time) index += 1;
        const time = candles[index].time;
        if (aligned.length && aligned.at(-1).time === time) aligned.at(-1).value = point.value;
        else aligned.push({ time, value: point.value });
    }
    return aligned;
};
// A threshold set for Bitcoin, adapted to a less traded crypto: `factor` is 1 for Bitcoin and smaller below.
// Rounded to a readable amount (39 400 → 40 000).
export const scaledThreshold = (amount, factor) => {
    const raw = Math.max(0, Number(amount) || 0) * Math.max(0, Number(factor) || 0);
    if (!(raw > 0)) return 0;
    const unit = 10 ** Math.floor(Math.log10(raw)) / 2;
    return Math.max(unit, Math.round(raw / unit) * unit);
};
// How much a crypto trades compared with Bitcoin over 24 hours (square root, so the threshold falls gently).
const volumeFactors = new Map();
const loadVolumeFactor = (base) => {
    if (base === 'BTC') return 1;
    const known = volumeFactors.get(base);
    if (known != null) return typeof known === 'number' ? known : null;
    const pending = fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(['BTCUSDT', `${base}USDT`]))}&type=MINI`)
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`ticker ${response.status}`))))
        .then((rows) => {
            const volume = (pair) => Number(rows.find((row) => row.symbol === pair)?.quoteVolume);
            const ratio = volume(`${base}USDT`) / volume('BTCUSDT');
            volumeFactors.set(base, Number.isFinite(ratio) && ratio > 0 ? Math.min(1, Math.max(0.05, Math.sqrt(ratio))) : 1);
        })
        .catch((error) => {
            console.error('Unable to compare traded volumes:', error);
            volumeFactors.set(base, 1);
        });
    volumeFactors.set(base, pending);
    return null;
};
let alertAudio = null;
const alertBeep = (high) => {
    try {
        alertAudio ??= new AudioContext();
        const oscillator = alertAudio.createOscillator();
        const gain = alertAudio.createGain();
        oscillator.frequency.value = high ? 880 : 330;
        gain.gain.setValueAtTime(0.08, alertAudio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, alertAudio.currentTime + 0.4);
        oscillator.connect(gain).connect(alertAudio.destination);
        oscillator.start();
        oscillator.stop(alertAudio.currentTime + 0.42);
    } catch {}
};

// Point of control and value area as they stood after each candle of the session (a session = one UTC day).
// Each candle spreads its volume evenly between its low and its high. Returns one entry per candle
// ({ poc, high, low }) or null where the session has no volume yet.
export const developingValue = (candles, share = 0.7) => {
    const result = new Array(candles.length).fill(null);
    let day = null;
    let step = 0;
    let bins = null;
    let total = 0;
    for (let index = 0; index < candles.length; index += 1) {
        const candle = candles[index];
        const current = Math.floor(candle.time / 86400);
        if (current !== day) {
            day = current;
            const raw = candle.close * 0.0005;
            const power = 10 ** Math.floor(Math.log10(raw));
            step = (raw / power < 1.5 ? 1 : raw / power < 3.5 ? 2 : raw / power < 7.5 ? 5 : 10) * power;
            bins = new Map();
            total = 0;
        }
        const volume = Number(candle.volume) || 0;
        if (volume > 0) {
            const first = Math.round(candle.low / step);
            const last = Math.max(first, Math.round(candle.high / step));
            const part = volume / (last - first + 1);
            for (let key = first; key <= last; key += 1) bins.set(key, (bins.get(key) ?? 0) + part);
            total += volume;
        }
        if (!(total > 0)) continue;
        let poc = 0;
        let best = -1;
        let lowest = Infinity;
        let highest = -Infinity;
        for (const [key, value] of bins) {
            if (value > best) {
                best = value;
                poc = key;
            }
            if (key < lowest) lowest = key;
            if (key > highest) highest = key;
        }
        let low = poc;
        let high = poc;
        let inside = best;
        while (inside < total * share && (low > lowest || high < highest)) {
            const below = low > lowest ? bins.get(low - 1) ?? 0 : -1;
            const above = high < highest ? bins.get(high + 1) ?? 0 : -1;
            if (above >= below) {
                high += 1;
                inside += Math.max(0, above);
            } else {
                low -= 1;
                inside += Math.max(0, below);
            }
        }
        result[index] = { poc: poc * step, high: high * step, low: low * step };
    }
    return result;
};
// Highest and lowest running delta inside a candle, from the per-second pressure ([buy USD, sell USD, …]).
export const deltaExtremes = (seconds, from, to) => {
    let running = 0;
    let max = 0;
    let min = 0;
    let seen = false;
    for (let second = from; second < to; second += 1) {
        const pressure = seconds.get(second);
        if (!pressure) continue;
        seen = true;
        running += pressure[0] - pressure[1];
        if (running > max) max = running;
        if (running < min) min = running;
    }
    return seen ? { max, min, delta: running } : null;
};

// Large orders between two times: those worth at least `min`, or the `limit` largest when min is 0. Largest first.
const selectBigTrades = (sorted, fromTime, toTime, min, limit) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (sorted[middle][0] < fromTime) low = middle + 1;
        else high = middle;
    }
    const picked = [];
    for (let index = low; index < sorted.length && sorted[index][0] < toTime; index += 1) {
        if (sorted[index][2] >= min) picked.push(sorted[index]);
    }
    picked.sort((a, b) => b[2] - a[2]);
    return picked.slice(0, limit);
};

// Candles shorter than a minute: Binance serves one-second candles, the 5 and 15 second ones are grouped from them.
const SECOND_GROUPS = { '1s': 1, '5s': 5, '15s': 15 };
const groupCandles = (list, size) => {
    const grouped = [];
    for (const candle of list) {
        const time = Math.floor(candle.time / size) * size;
        const last = grouped.at(-1);
        if (last && last.time === time) {
            if (candle.high > last.high) last.high = candle.high;
            if (candle.low < last.low) last.low = candle.low;
            last.close = candle.close;
            last.volume += candle.volume;
            last.takerBuy += candle.takerBuy;
        } else grouped.push({ ...candle, time });
    }
    return grouped;
};

// ── Market profile (TPO): one letter per period at every price level the period traded ──
const TPO_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
// Height of a price level: the range split into about `rows` levels, rounded up to 1, 2 or 5 times a power of ten.
const tpoStep = (range, rows) => {
    const raw = range / rows;
    if (!(raw > 0)) return 0;
    const power = 10 ** Math.floor(Math.log10(raw));
    const unit = raw / power;
    return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
};
// bars: [{ high, low, open, slot }] in time order, slot being the number of the period inside the session.
const computeTpo = (bars, step, valueAreaPercent, initialSlots) => {
    if (bars.length === 0 || !(step > 0)) return null;
    let low = Infinity;
    let high = -Infinity;
    for (const bar of bars) {
        if (bar.low < low) low = bar.low;
        if (bar.high > high) high = bar.high;
    }
    const base = Math.floor(low / step) * step;
    const count = Math.floor((high - base) / step) + 1;
    if (!(count >= 1) || count > 2000) return null;
    const rows = Array.from({ length: count }, () => []);
    for (const bar of bars) {
        const from = Math.max(0, Math.floor((bar.low - base) / step));
        const to = Math.min(count - 1, Math.floor((bar.high - base) / step));
        for (let row = from; row <= to; row += 1) if (rows[row].at(-1) !== bar.slot) rows[row].push(bar.slot);
    }
    let total = 0;
    let maxCount = 0;
    let pocRow = 0;
    const middle = (count - 1) / 2;
    rows.forEach((slots, row) => {
        total += slots.length;
        // On a tie, the level nearest the middle of the range is kept.
        if (slots.length > maxCount || (slots.length === maxCount && Math.abs(row - middle) < Math.abs(pocRow - middle))) {
            maxCount = slots.length;
            pocRow = row;
        }
    });
    let vaLow = pocRow;
    let vaHigh = pocRow;
    let inside = rows[pocRow].length;
    const target = (total * valueAreaPercent) / 100;
    while (inside < target && (vaLow > 0 || vaHigh < count - 1)) {
        const above = vaHigh < count - 1 ? rows[vaHigh + 1].length : -1;
        const below = vaLow > 0 ? rows[vaLow - 1].length : -1;
        if (above >= below) {
            vaHigh += 1;
            inside += above;
        } else {
            vaLow -= 1;
            inside += below;
        }
    }
    let initialHigh = -Infinity;
    let initialLow = Infinity;
    for (const bar of bars) {
        if (bar.slot >= bars[0].slot + initialSlots) break;
        if (bar.high > initialHigh) initialHigh = bar.high;
        if (bar.low < initialLow) initialLow = bar.low;
    }
    return {
        base, step, rows, total, maxCount, pocRow, vaLow, vaHigh,
        poc: base + (pocRow + 0.5) * step,
        vah: base + (vaHigh + 1) * step,
        val: base + vaLow * step,
        open: bars[0].open,
        initialHigh, initialLow
    };
};

const vwapValues = (candles, anchor) => {
    const periodKey = (time) => {
        const date = new Date(time * 1000);
        if (anchor === 'month') return `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
        if (anchor === 'week') return Math.floor((time / 86400 + 3) / 7);
        return Math.floor(time / 86400);
    };
    let key = null;
    let volumeSum = 0;
    let weightedSum = 0;
    return candles.map((candle) => {
        const current = periodKey(candle.time);
        if (current !== key) {
            key = current;
            volumeSum = 0;
            weightedSum = 0;
        }
        const volume = candle.volume || 1;
        volumeSum += volume;
        weightedSum += ((candle.high + candle.low + candle.close) / 3) * volume;
        return { time: candle.time, value: weightedSum / volumeSum };
    });
};
const distanceToSegment =(point, a, b) => {
    const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / lengthSquared));
    return Math.hypot(point.x - (a.x + ratio * (b.x - a.x)), point.y - (a.y + ratio * (b.y - a.y)));
};
const computeProfile = (list, rows, valueAreaPercent) => {
    if (list.length === 0) return null;
    const low = Math.min(...list.map((candle) => candle.low));
    const high = Math.max(...list.map((candle) => candle.high));
    const step = (high - low) / rows || 1;
    const buckets = Array.from({ length: rows }, () => ({ up: 0, down: 0 }));
    for (const candle of list) {
        const first = Math.min(rows - 1, Math.floor((candle.low - low) / step));
        const last = Math.min(rows - 1, Math.floor((candle.high - low) / step));
        const share = (candle.volume || 1) / (last - first + 1);
        const bought = candle.takerBuy != null && candle.volume > 0 ? Math.min(1, candle.takerBuy / candle.volume) : candle.close >= candle.open ? 1 : 0;
        for (let row = first; row <= last; row += 1) {
            buckets[row].up += share * bought;
            buckets[row].down += share * (1 - bought);
        }
    }
    const totals = buckets.map((bucket) => bucket.up + bucket.down);
    const maxVolume = Math.max(...totals) || 1;
    const pocIndex = totals.indexOf(maxVolume);
    const inValueArea = new Set([pocIndex]);
    const target = totals.reduce((sum, value) => sum + value, 0) * (valueAreaPercent / 100);
    let covered = totals[pocIndex];
    let [below, above] = [pocIndex - 1, pocIndex + 1];
    while (covered < target && (below >= 0 || above < rows)) {
        const row = below < 0 || (above < rows && totals[above] >= totals[below]) ? above++ : below--;
        inValueArea.add(row);
        covered += totals[row];
    }
    return {
        low, high, step, buckets, maxVolume, pocIndex, inValueArea,
        poc: low + (pocIndex + 0.5) * step,
        val: low + Math.min(...inValueArea) * step,
        vah: low + (Math.max(...inValueArea) + 1) * step
    };
};
const parseFibLevels =(text) => String(text).split(',').map(Number).filter(Number.isFinite);
const lineStyleOf = (style) => ({ solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted }[style] ?? LineStyle.Solid);

// Series published as closes only (indices from FRED) are drawn close to close:
// each candle opens at the previous close, so its body is the day's change and nothing is invented.
const closeToClose = (list) => list.map((candle, index) => {
    const open = index > 0 ? list[index - 1].close : candle.close;
    return { ...candle, open, high: Math.max(open, candle.close), low: Math.min(open, candle.close) };
});
const SINGLE_CLICK_TOOLS = new Set(['hline', 'vline', 'text', 'hray', 'cross', 'pricelabel', 'avwap']);
const POINT_HANDLE_TOOLS = new Set(['text', 'hray', 'cross', 'pricelabel', 'avwap']);
const RISK_TOOLS = new Set(['longpos', 'shortpos']);
// Seconds to add to a UTC timestamp to read it as New York wall-clock time (daylight saving included).
const nyParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
const nyOffsets = new Map();
const nyOffset = (time) => {
    const hour = Math.floor(time / 3600);
    let offset = nyOffsets.get(hour);
    if (offset === undefined) {
        const parts = Object.fromEntries(nyParts.formatToParts(new Date(hour * 3600000)).map((part) => [part.type, Number(part.value)]));
        offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000 - hour * 3600;
        if (nyOffsets.size > 20000) nyOffsets.clear();
        nyOffsets.set(hour, offset);
    }
    return offset;
};
// Trading sessions in New York time, without overlap: Asia 19:00–03:00, London 03:00–09:30, New York 09:30–16:00.
const sessionOf = (time) => {
    const offset = nyOffset(time);
    const local = time + offset;
    const day = Math.floor(local / 86400);
    const hour = (local - day * 86400) / 3600;
    const until = (dayIndex, hours) => dayIndex * 86400 + hours * 3600 - offset;
    if (hour >= 19) return { key: 'asia', name: 'Asie', id: `asia${day + 1}`, ends: until(day + 1, 3) };
    if (hour < 3) return { key: 'asia', name: 'Asie', id: `asia${day}`, ends: until(day, 3) };
    if (hour < 9.5) return { key: 'london', name: 'Londres', id: `london${day}`, ends: until(day, 9.5) };
    if (hour < 16) return { key: 'ny', name: 'New York', id: `ny${day}`, ends: until(day, 16) };
    return { key: 'off', name: 'Hors session', id: `off${day}`, ends: until(day, 19) };
};
const INTERVAL_SECONDS = { '1s': 1, '5s': 5, '15s': 15, '1min': 60, '3min': 180, '1month': 2592000, '5min': 300, '15min': 900, '30min': 1800, '1h': 3600, '4h': 14400, '1day': 86400, '1week': 604800 };
let activeChartContainer = null;
const EYE_ICON = '<svg class="chart-tool__icon" viewBox="0 0 28 28" aria-hidden="true"><path d="M3.5 14S7.5 7.5 14 7.5 24.5 14 24.5 14 20.5 20.5 14 20.5 3.5 14 3.5 14z"/><circle cx="14" cy="14" r="3"/></svg>';
const EYE_OFF_ICON = '<svg class="chart-tool__icon" viewBox="0 0 28 28" aria-hidden="true"><path d="M3.5 14S7.5 7.5 14 7.5 24.5 14 24.5 14 20.5 20.5 14 20.5 3.5 14 3.5 14z"/><circle cx="14" cy="14" r="3"/><path d="M5 23 23 5"/></svg>';

const WORKSPACES = [
    ['Scalping · 15 s, footprint, carnet, bulles', '15s', ['volume', 'footprint', 'bigTrades', 'orderBook']],
    ['Intraday · 5 min, VWAP, niveaux, zone de valeur', '5min', ['volume', 'vwap', 'levels', 'developingVa', 'bigTrades']],
    ['Swing · 4 h, profil de volume, moyennes', '4h', ['volume', 'volumeProfile', 'ema', 'levels']]
];
export const createMarketChart = ({ container, initialSymbol = 'AAPL', initialInterval = '1day', onSymbolChange, onBracketsChange, onClosePosition, onLimitOrder, onOrderMove, onViewChange, onDraftChange, onRiskTool, onReplayStart, onReplayStep, onReplayEnd }) => {
    const settings = loadSettings();
    const drawingsBySymbol = readDrawings();

    const chartHost = container.querySelector('[data-chart-host]');
    const overlay = container.querySelector('[data-chart-overlay]');
    const statusElement = container.querySelector('[data-chart-status]');
    const legend = container.querySelector('[data-chart-legend]');
    // The page frame moves these controls out of the chart once it is created: they are looked up only here.
    const intervalPicker = container.querySelector('[data-chart-interval]');
    const typePicker = container.querySelector('[data-chart-type]');
    const settingsButton = container.querySelector('[data-chart-settings]');
    const historyNote = container.querySelector('[data-history-note]');
    const toolButtons = [...container.querySelectorAll('[data-tool]')];
    const setPicker = (picker, value) => {
        picker.value = value;
        picker.dispatchEvent(new Event('tradio-sync'));
    };
    const visibilityButton = container.querySelector('[data-toggle-drawings]');
    const context = overlay.getContext('2d');

    const chart = createChart(chartHost, {
        autoSize: true,
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderVisible: false },
        timeScale: { borderVisible: false, timeVisible: true, rightOffset: 8, minBarSpacing: 0.05 }
    });
    const candleSeries = chart.addSeries(CandlestickSeries);
    const volumeSeries = chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    const lineOptions = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    const volumeMaSeries = chart.addSeries(LineSeries, { ...lineOptions, priceScaleId: 'volume' });
    const compareSeries = chart.addSeries(LineSeries, { ...lineOptions, color: '#f59e0b', lineWidth: 2 });
    const smaSeries = chart.addSeries(LineSeries, lineOptions);
    const emaSeries = chart.addSeries(LineSeries, lineOptions);
    const bollingerSeries = [0, 1, 2].map(() => chart.addSeries(LineSeries, lineOptions));
    const vwapSeries = chart.addSeries(LineSeries, lineOptions);
    // Far levels (last week's high, for instance) must not flatten the candles: they stay out of the autoscale.
    const levelSeries = [0, 1, 2, 3, 4].map(() => chart.addSeries(LineSeries, { ...lineOptions, autoscaleInfoProvider: () => null }));
    const supertrendSeries = chart.addSeries(LineSeries, lineOptions);
    const donchianSeries = [0, 1, 2].map(() => chart.addSeries(LineSeries, lineOptions));
    const keltnerSeries = [0, 1, 2].map(() => chart.addSeries(LineSeries, lineOptions));
    const PANE_KEYS = ['rsi', 'macd', 'stochastic', 'atr', 'delta', 'cvd', 'cvdCompare', 'obv', 'openInterest', 'funding', 'longShort'];
    const HISTOGRAM_PANES = new Set(['delta', 'funding']);
    let futuresData = { key: '', openInterest: [], funding: [], longShort: [] };
    let cvdBackfill = { key: '', pages: 0 };
    const perpetuals = createPerpetualCandles(() => renderFlowIndicators());
    let cvdCompared = null;
    const paneOptions = { ...lineOptions, lastValueVisible: true };
    let paneSeries = {};
    let rsiGuides = [];
    const ohlcElement = container.querySelector('[data-chart-ohlc]');
    const quoteDigits = (value) => {
        const magnitude = Math.abs(Number(value));
        return magnitude >= 10 ? 2 : magnitude >= 1 ? 4 : magnitude > 0 ? Math.min(12, Math.ceil(-Math.log10(magnitude)) + 3) : 2;
    };
    const formatQuote = (value) => Number(value).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: quoteDigits(value) });
    const formatVolume = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
    // Open, high, low, close and volume of the candle under the crosshair (the latest one otherwise).
    const renderOhlc = (candle) => {
        const name = document.createElement('strong');
        name.className = 'chart-ohlc__symbol';
        name.dataset.noTranslate = '';
        name.textContent = symbol;
        const unit = document.createElement('span');
        unit.className = 'chart-ohlc__unit';
        unit.textContent = INTERVAL_LABELS[interval] ?? '';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'chart-ohlc__toggle';
        setIcon(toggle, settings.legendCollapsed ? 'right' : 'down');
        toggle.title = settings.legendCollapsed ? 'Afficher les indicateurs' : 'Replier les indicateurs';
        toggle.setAttribute('aria-label', toggle.title);
        toggle.setAttribute('aria-expanded', String(!settings.legendCollapsed));
        toggle.addEventListener('click', () => {
            settings.legendCollapsed = !settings.legendCollapsed;
            persist();
            legend.hidden = settings.legendCollapsed;
            renderOhlc(candle);
        });
        ohlcElement.replaceChildren(...(challenge ? [] : [name, unit]), toggle);
        if (!candle) return;
        const tone = candle.close >= candle.open ? 'is-up' : 'is-down';
        const item = (label, value) => {
            const node = document.createElement('span');
            node.className = 'chart-ohlc__item';
            const name = document.createElement('span');
            name.textContent = label;
            const number = document.createElement('strong');
            number.className = tone;
            number.textContent = value;
            node.append(name, number);
            return node;
        };
        const change = candle.open ? ((candle.close - candle.open) / candle.open) * 100 : 0;
        ohlcElement.append(
            item('O', formatQuote(candle.open)),
            item('H', formatQuote(candle.high)),
            item('B', formatQuote(candle.low)),
            item('C', formatQuote(candle.close)),
            item('', `${change >= 0 ? '+' : ''}${change.toFixed(2).replace('.', ',')} %`)
        );
        if (candle.volume != null) ohlcElement.append(item('Vol', formatVolume.format(candle.volume)));
        ohlcElement.append(toggle);
        // Crypto prices come from an exchange pair that is not always quoted in dollars: say which one.
        const pair = /^([A-Z0-9]{2,10})\/USDT?$/.exec(symbol);
        if (pair && (quoteSource === 'binance' || quoteSource === 'bitstamp')) {
            const source = document.createElement('span');
            source.className = 'chart-ohlc__source';
            source.textContent = quoteSource === 'binance' ? `Binance · ${pair[1]}/USDT` : `Bitstamp · ${pair[1]}/USD`;
            source.title = quoteSource === 'binance'
                ? 'Cours du marché Binance, coté en USDT (stablecoin indexé sur le dollar). Il peut s’écarter d’environ 0,1 % du cours en dollars.'
                : 'Cours du marché Bitstamp, coté en dollars.';
            ohlcElement.append(source);
        }
        if (closeOnlySeries) {
            const source = document.createElement('span');
            source.className = 'chart-ohlc__source';
            source.textContent = 'FRED · clôtures quotidiennes';
            source.title = 'Indice publié en clôture quotidienne, avec un jour ouvré de délai. Chaque bougie va de la clôture précédente à la clôture du jour.';
            ohlcElement.append(source);
        }
    };
    let hoveringCandle = false;
    chart.subscribeCrosshairMove((param) => {
        const hovered = param?.time != null ? candles[indexOfTime(param.time)] : null;
        hoveringCandle = Boolean(hovered);
        renderOhlc(hovered ?? candles.at(-1));
    });
    const footprint = createFootprint();
    const footCanvas = document.createElement('canvas');
    const footContext = footCanvas.getContext('2d');
    const footprintButton = container.querySelector('[data-chart-footprint]');
    let footKey = '';
    let footShown = 0;
    // One trade feed serves both the footprint and the bubbles of the liquidity map.
    const syncFootprint = () => {
        const { footprint: cells, orderflow: bubbles, bigTrades: orders, orderBook: ladderPane } = settings.indicators;
        const signals = SIGNAL_KEYS.map((name) => settings.indicators[name]).filter((config) => config.enabled).map((config) => Math.max(10, Number(config.history) || 180));
        const tape = ladderPane.enabled && ladderPane.showTape;
        footprintButton?.setAttribute('aria-pressed', String(cells.enabled));
        const wanted = Math.max(cells.enabled ? cells.history : 0, bubbles.enabled || flowRecording ? Math.max(10, Number(bubbles.history) || 120) : 0, orders.enabled || tape ? Math.max(10, Number(orders.history) || 120) : 0, ...signals);
        const base = wanted > 0 && !replay ? cryptoBase(symbol) : null;
        if (!base) {
            if (footprint.base) footprint.stop();
            return;
        }
        if (footprint.base !== base || footprint.history !== wanted) footprint.start(base, wanted);
    };
    const SIGNAL_KEYS = ['stacks', 'absorption', 'unfinished'];
    const liquidations = createLiquidations();
    const book = createOrderBook();
    // Once the map has been opened, the book keeps being recorded for this symbol even with the window closed.
    let flowRecording = false;
    const syncOrderFlow = () => {
        const map = settings.indicators.orderflow;
        if (map.enabled) flowRecording = true;
        syncFootprint();
        const crypto = replay ? null : cryptoBase(symbol);
        const base = settings.indicators.liquidations.enabled || (map.enabled && map.showLiquidations) ? crypto : null;
        if (!base) {
            if (liquidations.base) liquidations.stop();
        } else if (liquidations.base !== base) liquidations.start(base);
        const bookBase = map.enabled || flowRecording || settings.indicators.orderBook.enabled ? crypto : null;
        if (!bookBase) {
            if (book.base) book.stop();
        } else {
            // Other exchanges only feed the liquidity map: the order book pane stays on Binance alone.
            const extras = map.enabled ? ['coinbase', 'bybit'].filter((name) => map[name]) : [];
            if (book.base !== bookBase || book.range !== map.depth / 100 || book.extras !== [...extras].sort().join('+')) book.start(bookBase, map.depth / 100, extras);
        }
    };

    let symbol = initialSymbol;
    let interval = initialInterval;
    let candles = [];
    // Symbol and interval of the candles on screen: they lag behind the two above while new ones load.
    let candlesView = '';
    const candlesReady = () => candlesView === `${symbol}|${interval}`;
    let bands = null;
    let positions = [];
    let orders = [];
    let draft = null;
    let tradeLines = [];
    let dragging = null;
    let activeTool = 'cursor';
    let pendingPoint = null;
    let hoverPoint = null;
    let selected = null;
    let quoteSource = '';
    let closeOnlySeries = false;

    // A pane opened in its own browser window shows that pane alone and never saves settings.
    // Exercise mode: the page is embedded in the learning exercises, which hand it anonymous candles.
    // The chart keeps its zoom, its drawing tools and its indicators, but loads nothing and trades nothing.
    const CHALLENGE_HIDDEN = ['footprint', 'stacks', 'absorption', 'unfinished', 'cvdCompare', 'bigTrades', 'orderBook', 'orderflow', 'gex', 'delta', 'cvd', 'openInterest', 'funding', 'longShort', 'liquidations'];
    const challenge = container.id === 'market-chart' && new URLSearchParams(window.location.search).has('challenge')
        ? { base: 946857600, step: 3600, round: null, from: null, lines: [], timer: null }
        : null;
    if (challenge) {
        symbol = 'EXERCICE';
        onViewChange = onLimitOrder = onSymbolChange = null;
        // Tools fed by a live crypto market have nothing to show on anonymous candles.
        for (const key of CHALLENGE_HIDDEN) if (settings.indicators[key]) settings.indicators[key].enabled = false;
        document.documentElement.classList.add('challenge');
    }
    const challengeNumber = (time) => Math.round((time - challenge.base) / challenge.step) + 1;
    const solo = container.id === 'market-chart' ? new URLSearchParams(window.location.search).get('solo') : null;
    if (solo === 'flow') settings.indicators.orderflow.enabled = true;
    if (solo === 'book') settings.indicators.orderBook.enabled = true;
    if (solo === 'flow' || solo === 'book') document.documentElement.classList.add('solo', `solo-${solo}`);
    const popOut = (pane, width, height) => window.open(`${window.location.pathname}?symbol=${encodeURIComponent(symbol)}&solo=${pane}`, `tradio-${pane}`, `popup,width=${width},height=${height}`);
    const popButton = (className, pane, width, height) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        button.dataset.popout = pane;
        button.textContent = '⧉';
        button.title = 'Ouvrir dans une fenêtre séparée';
        button.setAttribute('aria-label', 'Ouvrir dans une fenêtre séparée');
        button.addEventListener('click', () => popOut(pane, width, height));
        return button;
    };
    const persist = () => {
        if (!solo && !challenge) saveSettings(settings);
    };
    let undoStack = [];
    let redoStack = [];
    let lastDrawingState = JSON.stringify(drawingsBySymbol[symbol] ?? []);
    const storeDrawings = () => {
        const stored = readDrawings();
        stored[symbol] = drawingsBySymbol[symbol] ?? [];
        writeDrawings(stored);
    };
    // Every saved change to the drawings becomes one undo step.
    const saveDrawings = () => {
        const current = JSON.stringify(drawingsBySymbol[symbol] ?? []);
        if (current !== lastDrawingState) {
            undoStack.push(lastDrawingState);
            if (undoStack.length > 100) undoStack.shift();
            redoStack = [];
            lastDrawingState = current;
        }
        storeDrawings();
    };
    const resetDrawingHistory = () => {
        undoStack = [];
        redoStack = [];
        lastDrawingState = JSON.stringify(drawingsBySymbol[symbol] ?? []);
    };
    const restoreDrawings = (serialised) => {
        drawingsBySymbol[symbol] = JSON.parse(serialised);
        lastDrawingState = serialised;
        select(null);
        storeDrawings();
    };
    const undoDrawing = () => {
        if (undoStack.length === 0) return;
        redoStack.push(lastDrawingState);
        restoreDrawings(undoStack.pop());
    };
    const redoDrawing = () => {
        if (redoStack.length === 0) return;
        undoStack.push(lastDrawingState);
        restoreDrawings(redoStack.pop());
    };
    const drawings = () => {
        drawingsBySymbol[symbol] ??= [];
        for (const shape of drawingsBySymbol[symbol]) shape.style ??= { ...settings.tools[shape.type] };
        return drawingsBySymbol[symbol];
    };
    const setStatus = (text) => {
        statusElement.textContent = text;
        statusElement.hidden = !text;
    };

    // The candlestick series always exists: price lines, drawings and coordinates hang on it.
    // Bars, line and area are drawn by a second series while the candles are made transparent.
    let altSeries = null;
    let altType = null;
    const heikinAshi = (list) => {
        const result = [];
        let previousOpen = null;
        let previousClose = null;
        for (const candle of list) {
            const close = (candle.open + candle.high + candle.low + candle.close) / 4;
            const open = previousOpen == null ? (candle.open + candle.close) / 2 : (previousOpen + previousClose) / 2;
            result.push({ time: candle.time, open, high: Math.max(candle.high, open, close), low: Math.min(candle.low, open, close), close });
            previousOpen = open;
            previousClose = close;
        }
        return result;
    };
    const ohlcPoint = (candle) => ({ time: candle.time, open: candle.open, high: candle.high, low: candle.low, close: candle.close });
    const closePoint = (candle) => ({ time: candle.time, value: candle.close });
    const setMainData = () => {
        const type = settings.chart.type;
        candleSeries.setData(type === 'heikin' ? heikinAshi(candles) : candles.map(ohlcPoint));
        if (altSeries) altSeries.setData(candles.map(type === 'bars' ? ohlcPoint : closePoint));
    };
    const updateMain = (candle) => {
        const type = settings.chart.type;
        if (type === 'heikin') {
            candleSeries.setData(heikinAshi(candles));
            return;
        }
        candleSeries.update(ohlcPoint(candle));
        if (altSeries) altSeries.update(type === 'bars' ? ohlcPoint(candle) : closePoint(candle));
    };

    const applyChartSettings = () => {
        const { type, background, gradient, backgroundBottom, up, down, borderUp, borderDown, wickUp, wickDown, grid, priceLine, scale, crosshair, timezone } = settings.chart;
        const light = isLightColor(background);
        const gridColor = grid ? (light ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)') : 'transparent';
        const zoneOf = () => ((INTERVAL_SECONDS[interval] ?? 0) >= 86400 || timezone === 'utc' ? 'UTC' : timezone === 'local' ? undefined : 'America/New_York');
        const inSeconds = () => (INTERVAL_SECONDS[interval] ?? 60) < 60;
        const formats = new Map();
        const formatsOf = (zone) => {
            if (!formats.has(zone)) {
                const formatter = (options) => new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: zone });
                formats.set(zone, {
                    ticks: [formatter({ year: 'numeric' }), formatter({ month: 'short' }), formatter({ day: 'numeric', month: 'short' }), formatter({ hour: '2-digit', minute: '2-digit' })],
                    full: formatter({ dateStyle: 'medium', timeStyle: 'short' }),
                    seconds: formatter({ hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                    fullSeconds: formatter({ dateStyle: 'medium', timeStyle: 'medium' })
                });
            }
            return formats.get(zone);
        };
        // The same instant read on the wall clock of the displayed zone, so a new day starts at its midnight.
        const wallClock = (time) => {
            const zone = zoneOf();
            return new Date((time + (zone === 'UTC' ? 0 : zone ? nyOffset(time) : -new Date(time * 1000).getTimezoneOffset() * 60)) * 1000);
        };
        chart.applyOptions({
            layout: {
                background: gradient ? { type: 'gradient', topColor: background, bottomColor: backgroundBottom } : { type: 'solid', color: background },
                textColor: light ? '#1f2937' : '#a0a5b0'
            },
            grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } },
            crosshair: { mode: crosshair === 'magnet' ? CrosshairMode.Magnet : CrosshairMode.Normal },
            localization: { timeFormatter: (time) => (challenge ? `Bougie ${challengeNumber(time)}` : formatsOf(zoneOf())[inSeconds() ? 'fullSeconds' : 'full'].format(new Date(time * 1000))) },
            timeScale: {
                tickMarkFormatter: (time, kind) => (challenge ? String(challengeNumber(time)) : (kind >= 3 && inSeconds() ? formatsOf(zoneOf()).seconds : formatsOf(zoneOf()).ticks[Math.min(kind, 3)]).format(new Date(time * 1000))),
                tickKindOf: (time, previous) => {
                    if (previous == null) return 2;
                    const current = wallClock(time);
                    const before = wallClock(previous);
                    if (current.getUTCFullYear() !== before.getUTCFullYear()) return 0;
                    if (current.getUTCMonth() !== before.getUTCMonth()) return 1;
                    return current.getUTCDate() !== before.getUTCDate() ? 2 : 3;
                }
            }
        });
        chart.priceScale('right').applyOptions({ mode: { normal: 0, log: 1, percent: 2 }[scale] ?? 0 });
        container.style.setProperty('--chart-background', background);
        // The header sits on the chart, whose background is chosen apart from the site theme.
        const [red, green, blue] = [1, 3, 5].map((index) => Number.parseInt(background.slice(index, index + 2), 16) || 0);
        container.dataset.chartTone = red * 0.299 + green * 0.587 + blue * 0.114 > 140 ? 'light' : 'dark';

        const replaced = type === 'bars' || type === 'line' || type === 'area';
        const clear = 'rgba(0, 0, 0, 0)';
        candleSeries.applyOptions({
            upColor: replaced || type === 'hollow' ? clear : up,
            downColor: replaced ? clear : down,
            borderUpColor: replaced ? clear : borderUp,
            borderDownColor: replaced ? clear : borderDown,
            wickUpColor: replaced ? clear : wickUp,
            wickDownColor: replaced ? clear : wickDown,
            priceLineVisible: priceLine
        });
        const wanted = replaced ? type : null;
        if (altType !== wanted) {
            if (altSeries) chart.removeSeries(altSeries);
            const base = { priceLineVisible: false, lastValueVisible: false };
            altSeries = wanted === 'bars' ? chart.addSeries(BarSeries, base)
                : wanted === 'line' ? chart.addSeries(LineSeries, base)
                    : wanted === 'area' ? chart.addSeries(AreaSeries, base) : null;
            altType = wanted;
        }
        if (altSeries) {
            altSeries.applyOptions(type === 'bars' ? { upColor: up, downColor: down }
                : type === 'line' ? { color: up, lineWidth: 2 }
                    : { lineColor: up, lineWidth: 2, topColor: hexToRgba(up, 0.3), bottomColor: hexToRgba(up, 0) });
        }
        setPicker(typePicker, type);
        setMainData();
        renderIndicators();
        renderTradeLines();
    };

    const renderIndicators = () => {
        const { volume, sma, ema, bollinger, vwap, rsi, macd, stochastic, atr } = settings.indicators;
        chart.priceScale('volume').applyOptions({ scaleMargins: { top: 1 - volume.height / 100, bottom: 0 } });
        const panes = candles.length ? PANE_KEYS.filter((key) => settings.indicators[key].enabled) : [];
        const samePanes = panes.join(',') === Object.keys(paneSeries).join(',');
        if (!samePanes) {
            clearCustomSeries();
            for (const seriesList of Object.values(paneSeries)) seriesList.forEach((series) => chart.removeSeries(series));
            paneSeries = {};
            rsiGuides = [];
            for (let index = chart.panes().length - 1; index > 0; index -= 1) chart.removePane(index);
        }
        if (!samePanes) panes.forEach((key, index) => {
            const pane = index + 1;
            paneSeries[key] = key === 'macd'
                ? [chart.addSeries(HistogramSeries, { ...paneOptions, lastValueVisible: false }, pane), chart.addSeries(LineSeries, paneOptions, pane), chart.addSeries(LineSeries, paneOptions, pane)]
                : key === 'stochastic' || key === 'cvdCompare'
                    ? [chart.addSeries(LineSeries, paneOptions, pane), chart.addSeries(LineSeries, paneOptions, pane)]
                    : HISTOGRAM_PANES.has(key)
                        ? [chart.addSeries(HistogramSeries, paneOptions, pane)]
                        : [chart.addSeries(LineSeries, paneOptions, pane)];
        });
        if (!samePanes) chart.panes().forEach((pane, index) => pane.setStretchFactor?.(index === 0 ? 3 : 1));

        vwapSeries.applyOptions({ color: vwap.color, lineWidth: vwap.width, lineStyle: lineStyleOf(vwap.style) });
        vwapSeries.setData(vwap.enabled ? vwapValues(candles, vwap.anchor) : []);

        if (paneSeries.rsi) {
            rsiGuides.forEach((line) => paneSeries.rsi[0].removePriceLine(line));
            paneSeries.rsi[0].applyOptions({ color: rsi.color, lineWidth: rsi.width });
            paneSeries.rsi[0].setData(relativeStrength(candles, rsi.period));
            rsiGuides = [rsi.overbought, 50, rsi.oversold].map((price) => paneSeries.rsi[0].createPriceLine({ price, color: hexToRgba(rsi.levelColor ?? '#a0a5b0', 0.45), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false }));
        }
        if (paneSeries.macd) {
            const values = macdValues(candles, macd.fast, macd.slow, macd.signal);
            const [histogram, line, signal] = paneSeries.macd;
            histogram.setData(values.histogram.map((point) => ({ ...point, color: hexToRgba(point.value >= 0 ? macd.upColor : macd.downColor, 0.6) })));
            line.applyOptions({ color: macd.color, lineWidth: macd.width ?? 1 });
            line.setData(values.macd);
            signal.applyOptions({ color: macd.signalColor, lineWidth: macd.width ?? 1 });
            signal.setData(values.signal);
        }
        if (paneSeries.stochastic) {
            const values = stochasticValues(candles, stochastic.kPeriod, stochastic.smooth, stochastic.dPeriod);
            paneSeries.stochastic[0].applyOptions({ color: stochastic.color, lineWidth: stochastic.width ?? 1 });
            paneSeries.stochastic[0].setData(values.k);
            paneSeries.stochastic[1].applyOptions({ color: stochastic.dColor, lineWidth: stochastic.width ?? 1 });
            paneSeries.stochastic[1].setData(values.d);
        }
        if (paneSeries.atr) {
            paneSeries.atr[0].applyOptions({ color: atr.color, lineWidth: atr.width });
            paneSeries.atr[0].setData(averageTrueRange(candles, atr.period));
        }
        renderFlowIndicators();
        volumeSeries.setData(volume.enabled ? candles.map((candle) => {
            const rising = candle.close >= candle.open;
            const base = volume.candleColors ? (rising ? settings.chart.up : settings.chart.down) : (rising ? volume.upColor : volume.downColor);
            return { time: candle.time, value: candle.volume, color: hexToRgba(base, volume.opacity) };
        }) : []);

        volumeMaSeries.applyOptions({ color: volume.maColor, lineWidth: 1 });
        const volumeMa = [];
        if (volume.enabled && volume.showMa) {
            let sum = 0;
            candles.forEach((candle, index) => {
                sum += candle.volume;
                if (index >= volume.maPeriod) sum -= candles[index - volume.maPeriod].volume;
                if (index >= volume.maPeriod - 1) volumeMa.push({ time: candle.time, value: sum / volume.maPeriod });
            });
        }
        volumeMaSeries.setData(volumeMa);

        for (const [series, config, compute] of [[smaSeries, sma, movingAverage], [emaSeries, ema, exponentialAverage]]) {
            series.applyOptions({ color: config.color, lineWidth: config.width, lineStyle: lineStyleOf(config.style) });
            series.setData(config.enabled && candles.length >= config.period ? compute(candles, config.period, config.source) : []);
        }

        bands = bollinger.enabled && candles.length >= bollinger.period ? bollingerBands(candles, bollinger.period, bollinger.deviation) : null;
        ['upper', 'middle', 'lower'].forEach((key, index) => {
            bollingerSeries[index].applyOptions({ color: bollinger.color, lineWidth: bollinger.width, lineStyle: key === 'middle' ? LineStyle.Dashed : LineStyle.Solid });
            bollingerSeries[index].setData(bands ? bands[key] : []);
        });
        if (!samePanes) drawCustom();
        scheduleCustom();
        renderLegend();
        legend.hidden = settings.legendCollapsed;
        renderOhlc(candles.at(-1));
        syncOrderFlow();
        drawCompare();
    };

    // A reset shorter than two candles would only repeat the delta of each candle.
    const usableReset = (reset) => {
        const candleSeconds = INTERVAL_SECONDS[interval] ?? 60;
        return (reset === 'day' && candleSeconds >= 43200) || (reset === 'week' && candleSeconds >= 302400) ? 'none' : reset;
    };
    // Cumulative delta of the spot market and of the perpetual contract, counted over the same candles.
    const renderCvdCompare = (config) => {
        const [spotSeries, perpSeries] = paneSeries.cvdCompare;
        spotSeries.applyOptions({ color: config.spotColor, lineWidth: config.width });
        perpSeries.applyOptions({ color: config.perpColor, lineWidth: config.width, priceScaleId: config.scale === 'own' ? 'perpetual' : 'right' });
        const base = cryptoBase(symbol);
        const seconds = INTERVAL_SECONDS[interval] ?? 60;
        let spot = [];
        let perpetual = [];
        if (base && seconds >= 60 && candles.length && candlesReady()) {
            perpetuals.follow(base, BINANCE_INTERVALS[interval], seconds, allCandles[0].time, Boolean(replay));
            const shared = candles.filter((candle) => perpetuals.at(candle.time));
            const reset = usableReset(config.reset);
            spot = cumulativeDelta(shared, reset);
            perpetual = cumulativeDelta(shared.map((candle) => perpetuals.at(candle.time)), reset);
        } else perpetuals.stop();
        spotSeries.setData(spot);
        perpSeries.setData(perpetual);
        cvdCompared = { base, seconds, spot: spot.at(-1)?.value ?? null, perpetual: perpetual.at(-1)?.value ?? null };
    };

    // Order flow panes, automatic levels and trend channels.
    const renderFlowIndicators = () => {
        const { delta, cvd, cvdCompare, obv, openInterest, funding, longShort, levels, supertrend, donchian, keltner } = settings.indicators;
        if (paneSeries.delta) {
            paneSeries.delta[0].applyOptions({ color: delta.upColor });
            paneSeries.delta[0].setData(candles.flatMap((candle) => {
                const value = candleDelta(candle);
                return value == null ? [] : [{ time: candle.time, value, color: hexToRgba(value >= 0 ? delta.upColor : delta.downColor, delta.opacity) }];
            }));
        }
        if (paneSeries.cvd) {
            paneSeries.cvd[0].applyOptions({ color: cvd.color, lineWidth: cvd.width });
            paneSeries.cvd[0].setData(cumulativeDelta(candles, usableReset(cvd.reset)));
        }
        if (paneSeries.cvdCompare) renderCvdCompare(cvdCompare);
        else {
            cvdCompared = null;
            perpetuals.stop();
        }
        const resets = [paneSeries.cvd && cvd.reset, paneSeries.cvdCompare && cvdCompare.reset].filter(Boolean).map(usableReset);
        if (resets.length > 0) {
            // The current day or week must be loaded from its start: fetch older candles until it is.
            const reset = resets.includes('week') ? 'week' : resets.includes('day') ? 'day' : 'none';
            const backfillKey = `${symbol}:${interval}:${reset}`;
            if (backfillKey !== cvdBackfill.key) cvdBackfill = { key: backfillKey, pages: 0 };
            const cut = reset !== 'none' && candles.length > 0 && resetKey(candles[0].time, reset) === resetKey(candles.at(-1).time, reset);
            if (cut && !replay && cryptoBase(symbol) && cvdBackfill.pages < 12) {
                cvdBackfill.pages += 1;
                loadOlder();
            }
        }
        if (paneSeries.obv) {
            paneSeries.obv[0].applyOptions({ color: obv.color, lineWidth: obv.width });
            paneSeries.obv[0].setData(onBalanceVolume(candles));
        }

        const base = replay ? null : cryptoBase(symbol);
        const wanted = FUTURES_KEYS.some((key) => paneSeries[key]);
        const futuresKey = wanted && base ? `${base}:${interval}` : '';
        if (futuresKey !== futuresData.key) {
            futuresData = { key: futuresKey, openInterest: [], funding: [], longShort: [] };
            if (futuresKey) {
                loadFuturesSeries(base, INTERVAL_SECONDS[interval] ?? 60).then((loaded) => {
                    if (futuresData.key !== futuresKey) return;
                    futuresData = { key: futuresKey, ...loaded };
                    renderFlowIndicators();
                });
            }
        }
        if (paneSeries.openInterest) {
            paneSeries.openInterest[0].applyOptions({ color: openInterest.color, lineWidth: openInterest.width });
            paneSeries.openInterest[0].setData(alignToCandles(candles, futuresData.openInterest));
        }
        if (paneSeries.funding) {
            paneSeries.funding[0].applyOptions({ color: funding.upColor });
            paneSeries.funding[0].setData(alignToCandles(candles, futuresData.funding).map((point) => ({ ...point, color: hexToRgba(point.value >= 0 ? funding.upColor : funding.downColor, funding.opacity) })));
        }
        if (paneSeries.longShort) {
            paneSeries.longShort[0].applyOptions({ color: longShort.color, lineWidth: longShort.width });
            paneSeries.longShort[0].setData(alignToCandles(candles, futuresData.longShort));
        }

        const seconds = INTERVAL_SECONDS[interval] ?? 60;
        const found = levels.enabled && candles.length ? automaticLevels(candles) : null;
        [
            ['dayHigh', levels.showDay && seconds < 86400, levels.color, LineStyle.Solid],
            ['dayLow', levels.showDay && seconds < 86400, levels.color, LineStyle.Solid],
            ['dayOpen', levels.showOpen && seconds < 86400, levels.openColor, LineStyle.Dashed],
            ['weekHigh', levels.showWeek && seconds < 604800, levels.weekColor, LineStyle.Solid],
            ['weekLow', levels.showWeek && seconds < 604800, levels.weekColor, LineStyle.Solid]
        ].forEach(([key, shown, lineColor, style], index) => {
            levelSeries[index].applyOptions({ color: lineColor, lineWidth: levels.width, lineStyle: style });
            levelSeries[index].setData(found && shown ? found[key] : []);
        });

        supertrendSeries.applyOptions({ color: supertrend.upColor, lineWidth: supertrend.width });
        supertrendSeries.setData(supertrend.enabled && candles.length > supertrend.period ? supertrendValues(candles, supertrend.period, supertrend.multiplier, supertrend.upColor, supertrend.downColor) : []);

        const channels = [
            [donchianSeries, donchian, () => donchianBands(candles, donchian.period)],
            [keltnerSeries, keltner, () => keltnerBands(candles, keltner.period, keltner.atrPeriod, keltner.multiplier)]
        ];
        for (const [seriesList, config, compute] of channels) {
            const values = config.enabled && candles.length >= config.period ? compute() : null;
            ['upper', 'middle', 'lower'].forEach((key, index) => {
                seriesList[index].applyOptions({ color: config.color, lineWidth: config.width, lineStyle: key === 'middle' ? LineStyle.Dashed : LineStyle.Solid });
                seriesList[index].setData(values ? values[key] : []);
            });
        }
    };

    const iconButton = (icon, label, onClick) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chart-icon-button';
        setIcon(button, icon);
        button.title = label;
        button.setAttribute('aria-label', label);
        button.addEventListener('click', onClick);
        return button;
    };

    const openIndicatorSettings = (key) => openSettingsDialog({
        title: INDICATOR_DEFS[key].label,
        params: INDICATOR_DEFS[key].params,
        values: settings.indicators[key],
        onChange: () => {
            persist();
            renderIndicators();
        }
    });

    const footprintReady = () => settings.indicators.footprint.enabled && !replay && Boolean(cryptoBase(symbol)) && (INTERVAL_SECONDS[interval] ?? 60) <= 900;
    const setIndicatorEnabled = (key, enabled) => {
        settings.indicators[key].enabled = enabled;
        persist();
        renderIndicators();
        renderIndicatorList();
        if (key !== 'footprint' || !enabled || replay || !cryptoBase(symbol)) return;
        // A footprint needs short candles, wide enough to hold the numbers.
        if ((INTERVAL_SECONDS[interval] ?? 60) > 900) {
            interval = '1min';
            setPicker(intervalPicker, interval);
            loadCandles();
        } else {
            showRecent();
        }
    };

    // ── Indicators written by the user (see js/custom-indicators.js for the sandbox) ──
    const customResults = new Map();
    let customSeries = [];
    let customBands = [];
    let customTimer = null;
    let customBusy = false;
    let customAgain = false;
    let customKey = '';
    const markerLayer = createSeriesMarkers(candleSeries, []);
    const clearCustomSeries = () => {
        for (const series of customSeries) chart.removeSeries(series);
        customSeries = [];
        customBands = [];
    };
    const drawCustom = () => {
        clearCustomSeries();
        const builtIn = Object.keys(paneSeries).length;
        for (let index = chart.panes().length - 1; index > builtIn; index -= 1) {
            try {
                chart.removePane(index);
            } catch {
                // the pane was already removed with its last series
            }
        }
        const markers = [];
        let nextPane = builtIn + 1;
        for (const entry of settings.customIndicators) {
            const result = customResults.get(entry.id);
            if (!entry.enabled || !result?.plots || result.length !== candles.length) continue;
            const pane = entry.pane === 'separate' ? nextPane++ : 0;
            const base = { priceLineVisible: false, lastValueVisible: pane !== 0, crosshairMarkerVisible: false };
            const addLine = (values, lineColor, width, dashed) => {
                const data = [];
                values.forEach((value, index) => {
                    if (value != null) data.push({ time: candles[index].time, value });
                });
                const series = chart.addSeries(LineSeries, { ...base, color: lineColor, lineWidth: width, lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid }, pane);
                series.setData(data);
                customSeries.push(series);
            };
            for (const plot of result.plots) {
                if (plot.type === 'line') {
                    addLine(plot.values, plot.color, plot.width, false);
                } else if (plot.type === 'histogram') {
                    const data = [];
                    plot.values.forEach((value, index) => {
                        if (value != null) data.push({ time: candles[index].time, value, color: value < 0 && plot.negativeColor ? plot.negativeColor : plot.color });
                    });
                    const series = chart.addSeries(HistogramSeries, { ...base, color: plot.color }, pane);
                    series.setData(data);
                    customSeries.push(series);
                } else if (plot.type === 'band') {
                    addLine(plot.upper, plot.color, 1, false);
                    addLine(plot.lower, plot.color, 1, false);
                    if (pane === 0) customBands.push(plot);
                } else if (plot.type === 'hline') {
                    const constant = candles.map((_, index) => (index === 0 || index === candles.length - 1 ? plot.value : null));
                    addLine(constant, plot.color, 1, true);
                } else if (plot.type === 'markers') {
                    for (const marker of plot.markers) markers.push({ time: candles[marker.index].time, position: marker.position, shape: marker.shape, color: marker.color, text: marker.text });
                }
            }
        }
        markers.sort((first, second) => first.time - second.time);
        markerLayer.setMarkers(markers);
        chart.panes().forEach((pane, index) => pane.setStretchFactor?.(index === 0 ? 3 : 1));
    };
    // Fill between the two lines of a "band" plot, on the price pane.
    const drawCustomBands = () => {
        if (customBands.length === 0) return;
        const visible = chart.timeScale().getVisibleLogicalRange();
        if (!visible) return;
        const from = Math.max(0, Math.floor(visible.from));
        const to = Math.min(candles.length - 1, Math.ceil(visible.to));
        for (const band of customBands) {
            if (band.upper.length !== candles.length) continue;
            const top = [];
            const bottom = [];
            for (let index = from; index <= to; index += 1) {
                if (band.upper[index] == null || band.lower[index] == null) continue;
                const x = chart.timeScale().logicalToCoordinate(index);
                const upperY = candleSeries.priceToCoordinate(band.upper[index]);
                const lowerY = candleSeries.priceToCoordinate(band.lower[index]);
                if (x == null || upperY == null || lowerY == null) continue;
                top.push([x, upperY]);
                bottom.push([x, lowerY]);
            }
            if (top.length < 2) continue;
            context.beginPath();
            top.forEach(([x, y], index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
            bottom.reverse().forEach(([x, y]) => context.lineTo(x, y));
            context.closePath();
            context.fillStyle = hexToRgba(band.color, band.opacity);
            context.fill();
        }
    };
    const computeCustom = async () => {
        if (customBusy) {
            customAgain = true;
            return;
        }
        customBusy = true;
        const snapshot = candles;
        for (const entry of settings.customIndicators.filter((item) => item.enabled)) {
            if (snapshot.length === 0) break;
            const answer = await runIndicator({ code: entry.code, candles: snapshot, inputs: inputValues({ inputs: entry.schema ?? [] }, entry.inputs) });
            customResults.set(entry.id, answer.ok ? { plots: answer.plots, length: snapshot.length } : { error: answer.error });
        }
        customBusy = false;
        drawCustom();
        renderLegend();
        if (customAgain) {
            customAgain = false;
            scheduleCustom(true);
        }
    };
    // Recalculates when the data or the scripts change. Updates are grouped: at most one run every 1.2 s.
    const scheduleCustom = (force = false) => {
        const enabled = settings.customIndicators.filter((item) => item.enabled);
        const last = candles.at(-1);
        const key = JSON.stringify([symbol, interval, candles.length, last?.time, last?.close, enabled.map((item) => [item.id, item.revision, item.inputs])]);
        if (!force && key === customKey) return;
        customKey = key;
        window.clearTimeout(customTimer);
        if (enabled.length === 0) {
            customResults.clear();
            drawCustom();
            return;
        }
        customTimer = window.setTimeout(computeCustom, force ? 0 : 1200);
    };
    const exportCustom = (name, code) => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${name.replace(/[^\w-]+/g, '-').slice(0, 40) || 'indicateur'}.js`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const refreshCustomUi = () => {
        renderLegend();
        renderIndicatorList();
    };
    const applyCustomCode = async (entry, code, save) => {
        if (candles.length === 0) return { ok: false, message: 'Charge d’abord un graphique pour tester l’indicateur.' };
        const described = await describeIndicator(code);
        if (!described.ok) return { ok: false, message: described.error };
        const inputs = inputValues(described.meta, entry.inputs);
        const answer = await runIndicator({ code, candles, inputs });
        if (!answer.ok) return { ok: false, message: answer.error };
        if (!settings.customIndicators.includes(entry)) {
            if (settings.customIndicators.length >= MAX_INDICATORS) return { ok: false, message: `Tu as atteint la limite de ${MAX_INDICATORS} indicateurs.` };
            settings.customIndicators.push(entry);
        }
        Object.assign(entry, { code, name: described.meta.name, pane: described.meta.pane, schema: described.meta.inputs, inputs, enabled: true, revision: (entry.revision ?? 0) + 1 });
        customResults.set(entry.id, { plots: answer.plots, length: candles.length });
        drawCustom();
        refreshCustomUi();
        if (save) persist();
        return { ok: true, message: save ? 'Indicateur enregistré.' : `Test réussi : ${answer.plots.length} tracé(s) affiché(s) sur le graphique. Pense à enregistrer.` };
    };
    const removeCustom = (entry) => {
        settings.customIndicators = settings.customIndicators.filter((item) => item !== entry);
        customResults.delete(entry.id);
        persist();
        scheduleCustom(true);
        refreshCustomUi();
    };
    const openCustomEditor = (existing, initialCode) => {
        const isNew = !existing;
        const entry = existing ?? { id: `custom-${Date.now().toString(36)}`, name: '', pane: 'price', code: '', enabled: false, inputs: {}, schema: [], revision: 0 };
        const original = isNew ? null : structuredClone(entry);
        openIndicatorEditor({
            code: initialCode ?? (entry.code || TEMPLATE),
            isNew,
            onTest: (code) => applyCustomCode(entry, code, false),
            onSave: (code) => applyCustomCode(entry, code, true),
            onExport: (code) => exportCustom(entry.name, code),
            onDelete: () => removeCustom(entry),
            // Closing without saving drops whatever "Tester" put on the chart.
            onClose: (saved) => {
                if (saved) return;
                if (isNew) settings.customIndicators = settings.customIndicators.filter((item) => item !== entry);
                else Object.assign(entry, original);
                customResults.delete(entry.id);
                scheduleCustom(true);
                refreshCustomUi();
            }
        });
    };
    const openCustomSettings = (entry) => {
        if (!entry.schema?.length) {
            openCustomEditor(entry);
            return;
        }
        openSettingsDialog({
            title: entry.name,
            params: entry.schema,
            values: entry.inputs,
            onChange: () => {
                persist();
                scheduleCustom(true);
            },
            extraActions: [{ label: 'Modifier le code', run: () => openCustomEditor(entry) }]
        });
    };
    const importCustomFile = () => {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.js,text/javascript,application/javascript';
        picker.addEventListener('change', async () => {
            const file = picker.files?.[0];
            if (!file) return;
            if (file.size > MAX_CODE_LENGTH) {
                window.alert(`Ce fichier est trop gros : ${MAX_CODE_LENGTH} caractères au maximum.`);
                return;
            }
            // The file opens in the editor first: nothing runs or is saved until the user tests or saves it.
            openCustomEditor(null, await file.text());
        });
        picker.click();
    };

    // Comparison: a second asset drawn as a line, rescaled so both start from the same point at the left edge
    // of the view. The line then shows relative performance, readable on the main asset's price axis.
    let compare = null;
    let compareStamp = 0;
    let compareKey = '';
    const compareText = document.createElement('span');
    const signedPercent = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(2).replace('.', ',')} %`;
    const drawCompare = () => {
        if (!compare?.candles?.length || candles.length === 0) {
            if (compareKey !== '') compareSeries.setData([]);
            compareKey = '';
            return;
        }
        const others = compare.candles;
        const range = chart.timeScale().getVisibleLogicalRange();
        const firstVisible = Math.min(candles.length - 1, Math.max(0, Math.ceil(range?.from ?? 0)));
        // For every main candle, the other asset's latest close at or before it (markets do not share opening hours).
        const aligned = new Array(candles.length).fill(null);
        let pointer = -1;
        candles.forEach((candle, index) => {
            while (pointer + 1 < others.length && others[pointer + 1].time <= candle.time) pointer += 1;
            if (pointer >= 0) aligned[index] = others[pointer].close;
        });
        let anchor = firstVisible;
        while (anchor < candles.length && aligned[anchor] == null) anchor += 1;
        if (anchor >= candles.length) {
            compareSeries.setData([]);
            compareKey = '';
            compareText.textContent = `Comparaison : ${compare.symbol} · pas de données sur cette période`;
            return;
        }
        const factor = candles[anchor].close / aligned[anchor];
        const key = `${compare.symbol}|${candles.length}|${candles[0].time}|${candles.at(-1).close}|${others.length}|${factor}`;
        if (key !== compareKey) {
            compareKey = key;
            compareSeries.setData(candles.flatMap((candle, index) => (aligned[index] == null ? [] : [{ time: candle.time, value: aligned[index] * factor }])));
        }
        const otherChange = (aligned.at(-1) / aligned[anchor] - 1) * 100;
        const mainChange = (candles.at(-1).close / candles[anchor].close - 1) * 100;
        compareText.textContent = `Comparaison : ${compare.symbol} ${signedPercent(otherChange)} · ${symbol} ${signedPercent(mainChange)}`;
        compareText.title = 'Variation depuis le bord gauche de la vue. La courbe est remise à l’échelle pour partir du même point que l’actif principal.';
    };
    const fetchCloses = async (requested) => {
        const direct = await loadCryptoFallback(requested).catch(() => null);
        if (direct?.length) return direct;
        const { data } = await supabase.functions.invoke('market-candles', { body: { symbol: requested, interval } }).catch(() => ({ data: null }));
        return Array.isArray(data?.candles) && data.candles.length > 0 ? data.candles : null;
    };
    const loadCompare = async () => {
        const requested = settings.compareSymbol;
        const stamp = ++compareStamp;
        if (!requested || requested === symbol) {
            compare = null;
            drawCompare();
            renderLegend();
            return;
        }
        const list = await fetchCloses(requested);
        if (stamp !== compareStamp) return;
        compare = { symbol: requested, candles: list ?? [] };
        compareKey = '';
        if (!list) compareText.textContent = `Comparaison : ${requested} · données indisponibles sur cette unité de temps`;
        drawCompare();
        renderLegend();
    };
    const setCompare = (next) => {
        settings.compareSymbol = next && next !== symbol ? next : '';
        persist();
        loadCompare();
    };
    let compareTimer = null;
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
        if (!compare) return;
        window.clearTimeout(compareTimer);
        compareTimer = window.setTimeout(drawCompare, 120);
    });

    const renderLegend = () => {
        legend.replaceChildren();
        if (compare) {
            const row = document.createElement('div');
            row.className = 'chart-legend__row';
            const swatch = document.createElement('span');
            swatch.className = 'chart-legend__swatch';
            swatch.style.background = '#f59e0b';
            row.append(swatch, compareText, iconButton('close', `Retirer la comparaison avec ${compare.symbol}`, () => setCompare('')));
            legend.append(row);
        }
        for (const entry of settings.customIndicators) {
            if (!entry.enabled) continue;
            const result = customResults.get(entry.id);
            const row = document.createElement('div');
            row.className = 'chart-legend__row';
            const swatch = document.createElement('span');
            swatch.className = 'chart-legend__swatch';
            swatch.style.background = result?.plots?.find((plot) => plot.color)?.color ?? '#8b5cf6';
            const name = document.createElement('span');
            name.textContent = entry.name;
            row.append(swatch, name);
            if (result?.error) {
                const warning = document.createElement('span');
                warning.className = 'chart-legend__error';
                warning.textContent = 'erreur';
                warning.title = result.error;
                row.append(warning);
            }
            row.append(
                iconButton('gear', `Paramètres : ${entry.name}`, () => openCustomSettings(entry)),
                iconButton('close', `Retirer : ${entry.name}`, () => {
                    entry.enabled = false;
                    persist();
                    scheduleCustom(true);
                    refreshCustomUi();
                })
            );
            legend.append(row);
        }
        for (const [key, definition] of Object.entries(INDICATOR_DEFS)) {
            const config = settings.indicators[key];
            if (!config.enabled) continue;
            const row = document.createElement('div');
            row.className = 'chart-legend__row';
            const swatch = document.createElement('span');
            swatch.className = 'chart-legend__swatch';
            swatch.style.background = config.color ?? config.upColor ?? config.spotColor ?? config.highColor ?? config.buyColor ?? settings.chart.up;
            const name = document.createElement('span');
            name.className = 'chart-legend__name';
            name.textContent = definition.short ?? definition.label;
            row.title = definition.label;
            const summary = document.createElement('span');
            summary.className = 'chart-legend__summary';
            summary.textContent = definition.summary(config);
            row.append(
                swatch,
                name,
                summary,
                iconButton('gear', `Paramètres : ${definition.label}`, () => openIndicatorSettings(key)),
                iconButton('close', `Retirer : ${definition.label}`, () => setIndicatorEnabled(key, false))
            );
            legend.append(row);
        }
    };

    let indicatorDialog = null;
    const renderIndicatorList = () => {
        if (indicatorDialog?.open) indicatorDialog.refresh();
    };
    const indicatorEntries = () => [
        ...INDICATOR_GROUPS.flatMap(([group, , keys]) => keys.filter((key) => !challenge || !CHALLENGE_HIDDEN.includes(key)).map((key) => {
            const { label, short } = INDICATOR_DEFS[key];
            return {
                id: key,
                group,
                name: short ?? label,
                detail: short && short !== label ? label : null,
                enabled: settings.indicators[key].enabled,
                toggle: (enabled) => setIndicatorEnabled(key, enabled),
                settings: () => openIndicatorSettings(key)
            };
        })),
        ...settings.customIndicators.map((entry) => ({
            id: entry.id,
            group: 'own',
            own: true,
            name: entry.name,
            enabled: entry.enabled,
            toggle: (enabled) => {
                entry.enabled = enabled;
                persist();
                scheduleCustom(true);
                refreshCustomUi();
            },
            settings: () => openCustomSettings(entry),
            edit: () => openCustomEditor(entry)
        }))
    ];
    container.querySelector('[data-chart-indicators]').addEventListener('click', () => {
        indicatorDialog = openIndicatorDialog({
            groups: [...INDICATOR_GROUPS, ['own', 'Mes indicateurs']],
            entries: indicatorEntries,
            onCreate: () => openCustomEditor(null),
            onImport: importCustomFile
        });
    });

    const BINANCE_INTERVALS = { '1s': '1s', '5s': '1s', '15s': '1s', '1min': '1m', '3min': '3m', '1month': '1M', '5min': '5m', '15min': '15m', '30min': '30m', '1h': '1h', '4h': '4h', '1day': '1d', '1week': '1w' };
    const FIAT_BASES = new Set(['EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'CHF', 'JPY', 'USD', 'XAU', 'XAG', 'XPT', 'XPD', 'WTI', 'CNY', 'SEK', 'NOK', 'MXN', 'SGD', 'HKD']);
    const cryptoBase = (requested) => {
        const match = /^([A-Z0-9]{2,10})\/USDT?$/.exec(requested);
        return match && !FIAT_BASES.has(match[1]) ? match[1] : null;
    };
    const liveBadge = container.querySelector('[data-live-badge]');
    const replayBar = container.querySelector('[data-replay-bar]');
    const replayButton = container.querySelector('[data-replay]');
    const replayPlayButton = container.querySelector('[data-replay-play]');
    const replayInfo = container.querySelector('[data-replay-info]');
    let liveSocket = null;
    let liveTimer = null;
    let liveStamp = 0;
    let indicatorTimer = null;
    let allCandles = [];
    let dataSource = 'provider';
    let historyComplete = false;
    let loadingOlder = false;
    let replay = null;
    let replayPicking = false;

    const setLiveBadge = (state) => {
        liveBadge.dataset.state = state;
        liveBadge.textContent = state === 'polling' && closeOnlySeries
            ? 'Clôtures quotidiennes'
            : { live: 'Temps réel', polling: 'Actualisé toutes les 2 min', replay: 'Replay', off: 'Hors ligne' }[state] ?? '';
    };
    // One-second candles of the 5 or 15 second candle being built, so the live stream can complete it.
    let liveSeconds = { time: 0, map: new Map() };
    let fallbackNoteTimer = 0;
    const stopLive = () => {
        if (liveSocket) {
            liveSocket.onclose = null;
            liveSocket.onmessage = null;
            // Closing a socket that is still connecting logs an error: let it open first, then close it.
            const socket = liveSocket;
            if (socket.readyState === WebSocket.CONNECTING) socket.onopen = () => socket.close();
            else socket.close();
            liveSocket = null;
        }
        window.clearInterval(liveTimer);
        liveTimer = null;
    };
    const applyLiveCandle = (candle) => {
        const last = allCandles.at(-1);
        if (!last || candle.time < last.time) return;
        if (candle.time === last.time) allCandles[allCandles.length - 1] = candle;
        else allCandles.push(candle);
        if (replay) return;
        candles = allCandles;
        updateMain(candle);
        // Candles in seconds change too fast for the three-second refresh: the header follows each one.
        if (!hoveringCandle && (INTERVAL_SECONDS[interval] ?? 60) < 60) renderOhlc(candle);
        if (!indicatorTimer) {
            indicatorTimer = window.setTimeout(() => {
                indicatorTimer = null;
                if (!replay) renderIndicators();
            }, 3000);
        }
    };
    const startLive = (source) => {
        stopLive();
        if (challenge) return;
        const stamp = ++liveStamp;
        const base = cryptoBase(symbol);
        if (source === 'binance' && base && BINANCE_INTERVALS[interval]) {
            const connect = () => {
                if (stamp !== liveStamp) return;
                liveSocket = new WebSocket(`wss://data-stream.binance.vision/ws/${base.toLowerCase()}usdt@kline_${BINANCE_INTERVALS[interval]}`);
                liveSocket.onopen = () => stamp === liveStamp && !replay && setLiveBadge('live');
                liveSocket.onmessage = (event) => {
                    if (stamp !== liveStamp) return;
                    const kline = JSON.parse(event.data)?.k;
                    if (!kline) return;
                    const live = { time: Math.floor(kline.t / 1000), open: Number(kline.o), high: Number(kline.h), low: Number(kline.l), close: Number(kline.c), volume: Number(kline.v), takerBuy: Number(kline.V) };
                    const size = SECOND_GROUPS[interval] ?? 1;
                    if (size === 1) {
                        applyLiveCandle(live);
                        return;
                    }
                    const bucket = Math.floor(live.time / size) * size;
                    if (liveSeconds.time !== bucket) liveSeconds = { time: bucket, map: new Map() };
                    liveSeconds.map.set(live.time, live);
                    applyLiveCandle(groupCandles([...liveSeconds.map.values()].sort((a, b) => a.time - b.time), size)[0]);
                };
                liveSocket.onclose = () => {
                    if (stamp !== liveStamp) return;
                    if (!replay) setLiveBadge('off');
                    window.setTimeout(connect, 5000);
                };
            };
            connect();
            return;
        }
        setLiveBadge('polling');
        liveTimer = window.setInterval(async () => {
            if (document.hidden || stamp !== liveStamp) return;
            const { data } = await supabase.functions.invoke('market-candles', { body: { symbol, interval } }).catch(() => ({ data: null }));
            if (stamp !== liveStamp || !Array.isArray(data?.candles)) return;
            (data.closeOnly ? closeToClose(data.candles).slice(-1) : data.candles.slice(-2)).forEach(applyLiveCandle);
        }, 120000);
    };

    const showCandles = (list) => {
        candles = list;
        setMainData();
        renderIndicators();
        renderTradeLines();
    };
    const updateReplayUi = () => {
        replayBar.hidden = !replay && !replayPicking;
        replayButton.setAttribute('aria-pressed', String(Boolean(replay) || replayPicking));
        setIcon(replayPlayButton, replay?.timer ? 'pause' : 'play', replay?.timer ? 'Pause' : 'Lecture');
        replayPlayButton.disabled = !replay;
        container.querySelector('[data-replay-step]').disabled = !replay;
        replayInfo.textContent = replay
            ? `${new Date(candles.at(-1).time * 1000).toISOString().slice(0, (INTERVAL_SECONDS[interval] ?? 60) < 60 ? 19 : 16).replace('T', ' ')} UTC · ${allCandles.length - replay.index - 1} bougie(s) restante(s)`
            : 'Clique sur une bougie pour choisir le point de départ.';
    };
    const pauseReplay = () => {
        if (!replay) return;
        window.clearInterval(replay.timer);
        replay.timer = null;
        updateReplayUi();
    };
    const stepReplay = () => {
        if (!replay) return;
        if (replay.index >= allCandles.length - 1) {
            pauseReplay();
            return;
        }
        replay.index += 1;
        candles = allCandles.slice(0, replay.index + 1);
        const candle = candles.at(-1);
        updateMain(candle);
        renderIndicators();
        updateReplayUi();
        onReplayStep?.(candle);
    };
    const playReplay = () => {
        if (!replay) return;
        if (replay.timer) {
            pauseReplay();
            return;
        }
        const speed = Number(container.querySelector('[data-replay-speed]').value) || 1;
        replay.timer = window.setInterval(stepReplay, Math.max(60, 1000 / speed));
        updateReplayUi();
    };
    const startReplayAt = (index) => {
        replayPicking = false;
        replay = { index: Math.max(1, Math.min(allCandles.length - 1, index)), timer: null };
        select(null);
        setTool('cursor');
        showCandles(allCandles.slice(0, replay.index + 1));
        setLiveBadge('replay');
        updateReplayUi();
        syncOrderFlow();
        onReplayStart?.(candles.at(-1));
    };
    const exitReplay = () => {
        const wasActive = Boolean(replay);
        pauseReplay();
        replay = null;
        replayPicking = false;
        setTool('cursor');
        updateReplayUi();
        if (wasActive) {
            showCandles(allCandles);
            setLiveBadge(liveSocket ? 'live' : liveTimer ? 'polling' : 'off');
            syncOrderFlow();
            onReplayEnd?.();
        }
    };
    const toggleReplay = () => {
        if (replay || replayPicking) {
            exitReplay();
            return;
        }
        if (allCandles.length < 10) return;
        replayPicking = true;
        select(null);
        setTool('cursor');
        overlay.style.pointerEvents = 'auto';
        overlay.style.cursor = 'crosshair';
        updateReplayUi();
    };

    const loadCryptoFallback = async (requested, beforeTime = null) => {
        const match = cryptoBase(requested) ? [null, cryptoBase(requested)] : null;
        if (!match || !BINANCE_INTERVALS[interval]) return null;
        const size = SECOND_GROUPS[interval] ?? 1;
        // Grouped candles need several pages of one-second candles to fill the screen: up to 6 000 seconds per load.
        const pages = Math.min(size, 6);
        let rows = [];
        let end = beforeTime ? beforeTime * 1000 - 1 : null;
        for (let page = 0; page < pages; page += 1) {
            const response = await fetch(`https://api.binance.com/api/v3/klines?symbol=${match[1]}USDT&interval=${BINANCE_INTERVALS[interval]}&limit=1000${end ? `&endTime=${end}` : ''}`);
            if (!response.ok) {
                if (page === 0) return null;
                break;
            }
            const batch = await response.json();
            if (!Array.isArray(batch)) return page === 0 ? null : [];
            if (batch.length === 0) break;
            rows = batch.concat(rows);
            end = batch[0][0] - 1;
            if (batch.length < 1000) break;
        }
        const list = rows.map((row) => ({
            time: Math.floor(row[0] / 1000), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]), takerBuy: Number(row[9])
        }));
        if (size === 1) return list;
        const grouped = groupCandles(list, size);
        // The oldest candle may miss its first seconds: it comes back whole with the next page.
        if (grouped.length > 1 && list[0].time % size !== 0) grouped.shift();
        if (!beforeTime && grouped.length) {
            const time = grouped.at(-1).time;
            liveSeconds = { time, map: new Map(list.filter((candle) => candle.time >= time).map((candle) => [candle.time, candle])) };
        }
        return grouped;
    };

    const loadCandles = async () => {
        if (challenge) return;
        // Candles in seconds only exist for cryptos: another symbol goes back to one minute.
        const fellBack = (INTERVAL_SECONDS[interval] ?? 60) < 60 && !cryptoBase(symbol);
        if (fellBack) {
            interval = '1min';
            setPicker(intervalPicker, interval);
            onViewChange?.();
        }
        const requested = symbol;
        const requestedInterval = interval;
        setStatus(`Chargement de ${requested}…`);
        stopLive();
        liveStamp += 1;
        if (replay || replayPicking) exitReplay();
        setLiveBadge('off');
        let source = 'provider';
        historyComplete = false;
        loadingOlder = false;
        let data = null;
        let error = null;
        const direct = await loadCryptoFallback(requested).catch(() => null);
        if (direct?.length) {
            data = { candles: direct };
            source = 'binance';
        } else {
            ({ data, error } = await supabase.functions.invoke('market-candles', { body: { symbol: requested, interval } }).catch((caught) => ({ data: null, error: caught })));
        }
        if (requested !== symbol || requestedInterval !== interval) return;
        if (error || data?.error || !Array.isArray(data?.candles) || data.candles.length === 0) {
            let reason = data?.error;
            if (!reason && error?.context instanceof Response) {
                reason = await error.context.clone().json().then((body) => body?.error).catch(() => null);
            }
            candles = [];
            allCandles = [];
            candleSeries.setData([]);
            if (altSeries) altSeries.setData([]);
            renderIndicators();
            setStatus(reason ?? `Impossible de charger les cotations de ${symbol}.`);
            return;
        }
        dataSource = source;
        quoteSource = source;
        allCandles = data.closeOnly ? closeToClose(data.candles) : data.candles;
        candlesView = `${symbol}|${interval}`;
        closeOnlySeries = Boolean(data.closeOnly);
        candles = allCandles;
        setHistoryNote();
        setMainData();
        renderIndicators();
        // A new symbol or timeframe starts from an automatic price scale again.
        chart.priceScale('right').applyOptions({ autoScale: true });
        showRecent();
        setStatus(fellBack ? 'Les bougies en secondes n’existent que pour les cryptos : retour à 1 minute.' : '');
        window.clearTimeout(fallbackNoteTimer);
        if (fellBack) fallbackNoteTimer = window.setTimeout(() => statusElement.textContent === 'Les bougies en secondes n’existent que pour les cryptos : retour à 1 minute.' && setStatus(''), 6000);
        renderTradeLines();
        dataSource = source;
        quoteSource = source;
        startLive(source);
        syncOrderFlow();
        loadCompare();
        // Daily and weekly charts are small enough to load in full straight away.
        // Daily and longer charts load their whole history in the background; shorter ones a few pages ahead.
        // The quoted provider allows few calls per minute on its free plan: intraday preloading is kept for cryptos.
        const longTerm = interval === '1day' || interval === '1week' || interval === '1month';
        loadFullHistory(requested, requestedInterval, longTerm ? 40 : source === 'binance' ? 4 : 0);
    };
    // Opening view: about 160 candles, like most charting tools, instead of everything squeezed together.
    const showRecent = () => {
        if (candles.length === 0) return;
        if (footprintReady()) {
            chart.timeScale().setVisibleLogicalRange({ from: candles.length - 11.5, to: candles.length + 1.5 });
            return;
        }
        chart.timeScale().setVisibleLogicalRange({ from: Math.max(-2, candles.length - 160), to: candles.length + 8 });
    };

    // Binance only lists a pair from the day it started trading there (August 2017 for Bitcoin).
    // Bitstamp's free public API goes further back (2011 for Bitcoin): it takes over once Binance runs out.
    const BITSTAMP_STEPS = { '1min': 60, '3min': 180, '1month': 86400, '5min': 300, '15min': 900, '30min': 1800, '1h': 3600, '4h': 14400, '1day': 86400, '1week': 86400 };
    const WEEK = 604800;
    const MONDAY_OFFSET = 345600;
    const loadBitstampOlder = async (requested, beforeTime) => {
        const base = cryptoBase(requested);
        const step = BITSTAMP_STEPS[interval];
        if (!base || !step) return null;
        const response = await fetch(`https://www.bitstamp.net/api/v2/ohlc/${base.toLowerCase()}usd/?step=${step}&limit=1000&end=${beforeTime - 1}`);
        if (!response.ok) return null;
        const rows = (await response.json())?.data?.ohlc;
        if (!Array.isArray(rows)) return null;
        const list = rows.map((row) => ({
            time: Number(row.timestamp), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume)
        })).filter((candle) => candle.time < beforeTime && candle.close > 0).sort((first, second) => first.time - second.time);
        if (interval !== '1week' && interval !== '1month') return list;
        // Bitstamp has no weekly or monthly candles: build them from daily ones
        // (weeks start on Monday and months on the 1st, like Binance).
        const monthly = interval === '1month';
        const weeks = new Map();
        for (const day of list) {
            const date = new Date(day.time * 1000);
            const start = monthly
                ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000
                : Math.floor((day.time - MONDAY_OFFSET) / WEEK) * WEEK + MONDAY_OFFSET;
            const week = weeks.get(start);
            if (!week) weeks.set(start, { ...day, time: start });
            else {
                week.high = Math.max(week.high, day.high);
                week.low = Math.min(week.low, day.low);
                week.close = day.close;
                week.volume += day.volume;
            }
        }
        const result = [...weeks.values()].filter((week) => week.time < beforeTime);
        // The oldest week of a full page may be cut by the page boundary: leave it to the next page.
        if (rows.length >= 1000) result.shift();
        return result;
    };

    // Older candles are fetched page by page, back to the first one the data source has.
    // Candles of an exercise: [open, high, low, close, volume], without dates. A new round replaces the chart;
    // the same round with more candles plays the hidden part one candle at a time, like the replay.
    const receiveChallenge = (data) => {
        const rows = (Array.isArray(data.candles) ? data.candles : [])
            .filter((row) => Array.isArray(row) && row.length >= 4 && row.slice(0, 4).every((value) => Number.isFinite(value) && value > 0))
            .slice(0, 3000);
        if (rows.length < 2) return;
        window.clearInterval(challenge.timer);
        challenge.timer = null;
        challenge.lines = (Array.isArray(data.lines) ? data.lines : [])
            .filter((line) => Number.isFinite(line?.price))
            .slice(0, 6)
            .map((line) => ({ price: line.price, tone: line.tone === 'up' || line.tone === 'down' ? line.tone : 'flat' }));
        const fresh = data.round !== challenge.round;
        if (fresh) {
            challenge.round = data.round;
            challenge.step = INTERVAL_SECONDS[data.interval] ? INTERVAL_SECONDS[data.interval] : 3600;
            interval = INTERVAL_SECONDS[data.interval] ? data.interval : '1h';
            drawingsBySymbol[symbol] = [];
            saveDrawings();
            select(null);
        }
        const revealFrom = Number.isInteger(data.revealFrom) && data.revealFrom > 0 && data.revealFrom < rows.length ? data.revealFrom : null;
        const before = fresh ? 0 : candles.length;
        challenge.from = revealFrom;
        allCandles = rows.map((row, index) => ({
            time: challenge.base + index * challenge.step,
            open: row[0], high: row[1], low: row[2], close: row[3],
            volume: Number.isFinite(row[4]) && row[4] > 0 ? row[4] : 0
        }));
        historyComplete = true;
        closeOnlySeries = false;
        setStatus('');
        if (fresh || revealFrom == null || before >= rows.length || before < revealFrom) {
            showCandles(allCandles);
            if (fresh) {
                chart.priceScale('right').applyOptions({ autoScale: true });
                showRecent();
            }
            return;
        }
        // The engine follows new candles when the last one is on screen. Otherwise the view is brought back
        // to the last visible candle first, at the same zoom, so the reveal is not played off screen.
        const range = chart.timeScale().getVisibleLogicalRange();
        if (range && (range.to < before - 1 || range.from > before - 1)) {
            chart.timeScale().setVisibleLogicalRange({ from: before + 1 - (range.to - range.from), to: before + 1 });
        }
        let shown = before;
        challenge.timer = window.setInterval(() => {
            shown += 1;
            candles = allCandles.slice(0, shown);
            updateMain(candles.at(-1));
            renderIndicators();
            if (shown >= allCandles.length) {
                window.clearInterval(challenge.timer);
                challenge.timer = null;
            }
        }, 140);
    };
    if (challenge) {
        window.addEventListener('message', (event) => {
            if (event.origin !== window.location.origin || event.source !== window.parent) return;
            if (event.data?.type === 'tradio-challenge') receiveChallenge(event.data);
        });
        window.parent.postMessage({ type: 'tradio-challenge-ready' }, window.location.origin);
    }
    const loadOlder = async () => {
        if (challenge || loadingOlder || historyComplete || replay || allCandles.length === 0) return false;
        loadingOlder = true;
        historyNote.textContent = 'Chargement de l’historique…';
        const requested = symbol;
        const requestedInterval = interval;
        const before = allCandles[0].time;
        let older = null;
        try {
            if (dataSource === 'binance') {
                older = await loadCryptoFallback(requested, before);
                if (!older || older.filter((candle) => candle.time < before).length === 0) {
                    dataSource = 'bitstamp';
                    older = await loadBitstampOlder(requested, before);
                }
            } else if (dataSource === 'bitstamp') {
                older = await loadBitstampOlder(requested, before);
            } else {
                const { data } = await supabase.functions.invoke('market-candles', { body: { symbol: requested, interval: requestedInterval, before } });
                older = Array.isArray(data?.candles) ? data.candles : null;
            }
        } catch {
            older = null;
        }
        if (requested !== symbol || requestedInterval !== interval || replay) {
            loadingOlder = false;
            setHistoryNote();
            return false;
        }
        const fresh = (older ?? []).filter((candle) => candle.time < before);
        if (fresh.length === 0) {
            historyComplete = true;
            loadingOlder = false;
            setHistoryNote();
            return false;
        }
        const visible = chart.timeScale().getVisibleLogicalRange();
        allCandles = [...fresh, ...allCandles];
        candles = allCandles;
        setMainData();
        if (visible) chart.timeScale().setVisibleLogicalRange({ from: visible.from + fresh.length, to: visible.to + fresh.length });
        renderIndicators();
        renderTradeLines();
        loadingOlder = false;
        setHistoryNote();
        return true;
    };
    const loadFullHistory = async (requested, requestedInterval, pages) => {
        for (let page = 0; page < pages; page += 1) {
            if (requested !== symbol || requestedInterval !== interval) return;
            // Another page may already be loading (scrolling triggers it too): wait for it instead of stopping.
            while (loadingOlder) await new Promise((resolve) => window.setTimeout(resolve, 120));
            if (historyComplete || !(await loadOlder())) break;
        }
    };
    const setHistoryNote = () => {
        if (allCandles.length === 0) return;
        const first = new Date(allCandles[0].time * 1000).toISOString().slice(0, 10);
        historyNote.textContent = historyComplete ? `Historique complet depuis le ${first}` : `Historique depuis le ${first}`;
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (range && range.from < 40) loadOlder();
    });

    const removeTradeLines = () => {
        for (const line of tradeLines) candleSeries.removePriceLine(line.priceLine);
        tradeLines = [];
    };
    const addTradeLine = (definition) => {
        const priceLine = candleSeries.createPriceLine({
            price: definition.price,
            color: definition.color,
            lineWidth: 2,
            lineStyle: definition.kind === 'entry' || definition.kind === 'limit' ? LineStyle.Solid : LineStyle.Dashed,
            axisLabelVisible: true,
            title: definition.title
        });
        tradeLines.push({ ...definition, priceLine });
    };
    const renderTradeLines = () => {
        if (dragging) return;
        removeTradeLines();
        const { up, down } = settings.chart;
        for (const position of positions.filter((item) => item.symbol === symbol)) {
            const side = position.side ?? 'long';
            addTradeLine({ kind: 'entry', side, owner: position, price: Number(position.entry_price), color: side === 'short' ? down : up, title: 'Entrée' });
            if (position.take_profit_price != null) addTradeLine({ kind: 'tp', owner: position, price: Number(position.take_profit_price), color: up, title: 'TP' });
            if (position.stop_loss_price != null) addTradeLine({ kind: 'sl', owner: position, price: Number(position.stop_loss_price), color: down, title: 'SL' });
        }
        for (const order of orders.filter((item) => item.symbol === symbol)) {
            addTradeLine({ kind: 'order', side: order.side ?? 'long', owner: order, price: Number(order.limit_price), color: '#8b5cf6', title: `${order.side === 'short' ? 'Sell' : 'Buy'} ${order.order_type === 'stop' ? 'stop' : 'limit'}` });
        }
        if (draft?.symbol === symbol && draft.limit > 0) {
            addTradeLine({ kind: 'limit', side: draft.side ?? 'long', owner: 'draft', price: draft.limit, color: '#8b5cf6', title: `${draft.side === 'short' ? 'Sell' : 'Buy'} ${draft.orderType === 'stop' ? 'stop' : draft.isLimit ? 'limit' : 'marché'} · glisser = TP/SL` });
            if (draft.tp > 0) addTradeLine({ kind: 'tp', owner: 'draft', price: draft.tp, color: up, title: 'TP (ordre)' });
            if (draft.sl > 0) addTradeLine({ kind: 'sl', owner: 'draft', price: draft.sl, color: down, title: 'SL (ordre)' });
        }
        renderTradeTags();
    };

    const localPoint = (event) => {
        const bounds = chartHost.getBoundingClientRect();
        return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const indexOfTime = (time) => {
        let low = 0;
        let high = candles.length - 1;
        while (low <= high) {
            const middle = (low + high) >> 1;
            if (candles[middle].time === time) return middle;
            if (candles[middle].time < time) low = middle + 1;
            else high = middle - 1;
        }
        return -1;
    };
    const pointFromLogical = (logical, price) => {
        const index = Math.max(0, Math.min(candles.length - 1, Math.round(logical)));
        return { time: candles[index]?.time, offset: Math.round(logical) - index, price };
    };
    const logicalOf = (point) => {
        const index = indexOfTime(point.time);
        return index < 0 ? null : index + (point.offset ?? 0);
    };
    const pointFromEvent = (event) => {
        const { x, y } = localPoint(event);
        const logical = chart.timeScale().coordinateToLogical(x);
        const price = candleSeries.coordinateToPrice(y);
        return logical == null || price == null || candles.length === 0 ? null : pointFromLogical(logical, price);
    };
    const toScreen = (point) => {
        const logical = logicalOf(point);
        if (logical == null) return null;
        const x = chart.timeScale().logicalToCoordinate(logical);
        const y = candleSeries.priceToCoordinate(point.price);
        return x == null || y == null ? null : { x, y };
    };

    // Screen points of an anchored VWAP, limited to the visible candles.
    const anchoredPath = (shape) => {
        const range = chart.timeScale().getVisibleLogicalRange();
        if (!range) return [];
        const path = [];
        for (const point of anchoredVwap(candles, shape.a.time)) {
            if (point.index < range.from - 1 || point.index > range.to + 1) continue;
            const x = chart.timeScale().logicalToCoordinate(point.index);
            const y = candleSeries.priceToCoordinate(point.value);
            if (x != null && y != null) path.push({ x, y, value: point.value });
        }
        return path;
    };

    const rangeProfile = (shape) => {
        const [first, last] = [logicalOf(shape.a), logicalOf(shape.b)].sort((left, right) => left - right);
        if (first == null || last == null) return null;
        const list = candles.slice(Math.max(0, Math.round(first)), Math.min(candles.length, Math.round(last) + 1));
        return computeProfile(list, shape.style.rows, shape.style.valueArea);
    };

    const handlesOf = (shape) => {
        const a = toScreen(shape.a);
        const b = shape.b && toScreen(shape.b);
        if (!a) return [];
        if (shape.type === 'hline') return [{ key: 'a', x: chartHost.clientWidth / 2, y: a.y }];
        if (shape.type === 'vline') return [{ key: 'a', x: a.x, y: chartHost.clientHeight / 3 }];
        if (POINT_HANDLE_TOOLS.has(shape.type)) return [{ key: 'a', ...a }];
        if (!b) return [];
        if (shape.type === 'channel') {
            const stopY = candleSeries.priceToCoordinate(shape.stop);
            return [{ key: 'a', ...a }, { key: 'b', ...b }, ...(stopY == null ? [] : [{ key: 'stop', x: a.x, y: stopY }])];
        }
        if (RISK_TOOLS.has(shape.type)) {
            const stopY = candleSeries.priceToCoordinate(shape.stop);
            return [{ key: 'a', ...a }, { key: 'b', x: b.x, y: b.y }, ...(stopY == null ? [] : [{ key: 'stop', x: a.x, y: stopY }])];
        }
        if (shape.type === 'vprofile') {
            const profile = rangeProfile(shape);
            const middle = profile ? candleSeries.priceToCoordinate((profile.low + profile.high) / 2) : (a.y + b.y) / 2;
            return [{ key: 'a', x: a.x, y: middle ?? a.y }, { key: 'b', x: b.x, y: middle ?? b.y }];
        }
        return [{ key: 'a', ...a }, { key: 'b', ...b }];
    };

    const findTradeLineAt = (y) => {
        let closest = null;
        for (const line of tradeLines) {
            const lineY = candleSeries.priceToCoordinate(line.priceLine.options().price);
            const distance = lineY == null ? Infinity : Math.abs(lineY - y);
            if (distance <= HIT_TOLERANCE && (!closest || distance < closest.distance)) closest = { line, distance };
        }
        return closest?.line ?? null;
    };

    const hitDrawing = (point) => {
        if (!settings.drawingsVisible) return null;
        const width = chartHost.clientWidth;
        for (const shape of [...drawings()].reverse()) {
            const a = toScreen(shape.a);
            if (!a) continue;
            if (shape.type === 'hline' && Math.abs(point.y - a.y) <= HIT_TOLERANCE) return shape;
            if (shape.type === 'vline' && Math.abs(point.x - a.x) <= HIT_TOLERANCE) return shape;
            if (shape.type === 'avwap') {
                const path = anchoredPath(shape);
                const near = path.some((current, index) => {
                    const next = path[index + 1];
                    if (!next || point.x < current.x || point.x > next.x) return false;
                    const share = next.x === current.x ? 0 : (point.x - current.x) / (next.x - current.x);
                    return Math.abs(point.y - (current.y + share * (next.y - current.y))) <= HIT_TOLERANCE;
                });
                if (near || Math.hypot(point.x - a.x, point.y - a.y) <= HIT_TOLERANCE + 4) return shape;
                continue;
            }
            if (shape.type === 'text') {
                context.font = `${shape.style.size}px Inter, system-ui, sans-serif`;
                const textWidth = context.measureText(shape.style.text || ' ').width;
                context.font = '11px Inter, system-ui, sans-serif';
                if (point.x >= a.x - 4 && point.x <= a.x + textWidth + 4 && point.y >= a.y - shape.style.size - 4 && point.y <= a.y + 6) return shape;
                continue;
            }
            if (shape.type === 'hray') {
                if (Math.abs(point.y - a.y) <= HIT_TOLERANCE && point.x >= a.x - HIT_TOLERANCE) return shape;
                continue;
            }
            if (shape.type === 'cross') {
                if (Math.abs(point.y - a.y) <= HIT_TOLERANCE || Math.abs(point.x - a.x) <= HIT_TOLERANCE) return shape;
                continue;
            }
            if (shape.type === 'pricelabel') {
                const size = shape.style.size ?? 12;
                if (point.x >= a.x - 4 && point.x <= a.x + size * 7 && point.y >= a.y - size - 4 && point.y <= a.y + size + 4) return shape;
                continue;
            }
            const b = shape.b && toScreen(shape.b);
            if (!b) continue;
            if (shape.type === 'channel') {
                const offset = (candleSeries.priceToCoordinate(shape.stop) ?? a.y) - a.y;
                const [start, end] = extendSegment(a, b, shape.style.extend, width);
                const shifted = (p) => ({ x: p.x, y: p.y + offset });
                if (distanceToSegment(point, start, end) <= HIT_TOLERANCE || distanceToSegment(point, shifted(start), shifted(end)) <= HIT_TOLERANCE) return shape;
                continue;
            }
            const [left, right, top, bottom] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
            if (shape.type === 'trend' || shape.type === 'ray' || shape.type === 'arrow') {
                const [start, end] = shape.type === 'ray' ? rayEnds(a, b, width) : extendSegment(a, b, shape.style.extend, width);
                if (distanceToSegment(point, start, end) <= HIT_TOLERANCE) return shape;
            } else if (RISK_TOOLS.has(shape.type)) {
                const stopY = candleSeries.priceToCoordinate(shape.stop) ?? a.y;
                if (point.x >= left - HIT_TOLERANCE && point.x <= right + HIT_TOLERANCE
                    && point.y >= Math.min(b.y, stopY) - HIT_TOLERANCE && point.y <= Math.max(b.y, stopY) + HIT_TOLERANCE) return shape;
            } else if (shape.type === 'vprofile') {
                const profile = rangeProfile(shape);
                const profileTop = profile && candleSeries.priceToCoordinate(profile.high);
                const profileBottom = profile && candleSeries.priceToCoordinate(profile.low);
                if (profileTop != null && point.x >= left - HIT_TOLERANCE && point.x <= right + HIT_TOLERANCE
                    && point.y >= profileTop - HIT_TOLERANCE && point.y <= profileBottom + HIT_TOLERANCE) {
                    return shape;
                }
            } else if (point.x >= left - HIT_TOLERANCE && point.x <= (shape.type === 'fib' && shape.style.extend ? width : right) + HIT_TOLERANCE
                && point.y >= top - HIT_TOLERANCE && point.y <= bottom + HIT_TOLERANCE) {
                return shape;
            }
        }
        return null;
    };

    // Quick bar shown over the chart for the selected drawing: colours, width, line style, lock, duplicate, settings, delete.
    const PALETTE = [
        '#ffffff', '#d1d4dc', '#9598a1', '#5d606b', '#2a2e39', '#000000', '#fecaca', '#fed7aa', '#fef08a', '#bbf7d0',
        '#f87171', '#fb923c', '#facc15', '#34d399', '#2dd4bf', '#38bdf8', '#60a5fa', '#a78bfa', '#8b5cf6', '#f472b6',
        '#dc2626', '#ea580c', '#ca8a04', '#059669', '#0d9488', '#0284c7', '#2563eb', '#7c3aed', '#6d28d9', '#db2777',
        '#7f1d1d', '#7c2d12', '#713f12', '#064e3b', '#134e4a', '#0c4a6e', '#1e3a8a', '#4c1d95', '#3b0764', '#831843'
    ];
    const BAR_ICONS = {
        lock: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>',
        unlock: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.6-1.3"/></svg>',
        copy: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/></svg>',
        gear: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4"/></svg>',
        trash: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9M6.7 7v4M9.3 7v4"/></svg>'
    };
    const quickBar = document.createElement('div');
    quickBar.className = 'drawing-bar';
    quickBar.hidden = true;
    quickBar.setAttribute('role', 'toolbar');
    quickBar.setAttribute('aria-label', 'Style du dessin sélectionné');
    chartHost.parentElement.append(quickBar);
    quickBar.addEventListener('pointerdown', (event) => event.stopPropagation());
    let palette = null;
    const closePalette = () => {
        palette?.remove();
        palette = null;
    };
    const openPalette = (current, onPick) => {
        closePalette();
        palette = document.createElement('div');
        palette.className = 'drawing-palette';
        for (const tone of PALETTE) {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = 'drawing-palette__swatch';
            swatch.style.background = tone;
            swatch.title = tone;
            swatch.setAttribute('aria-label', tone);
            if (tone.toLowerCase() === String(current).toLowerCase()) swatch.setAttribute('aria-pressed', 'true');
            swatch.addEventListener('click', () => {
                onPick(tone);
                closePalette();
            });
            palette.append(swatch);
        }
        const custom = document.createElement('label');
        custom.className = 'drawing-palette__custom';
        custom.textContent = 'Personnalisée';
        const input = document.createElement('input');
        input.type = 'color';
        input.value = /^#[0-9a-f]{6}$/i.test(current) ? current : '#8b5cf6';
        input.addEventListener('input', () => onPick(input.value));
        custom.append(input);
        palette.append(custom);
        quickBar.append(palette);
    };
    const barButton = (icon, label, onClick) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'drawing-bar__button';
        button.innerHTML = icon;
        button.title = label;
        button.setAttribute('aria-label', label);
        button.addEventListener('click', onClick);
        return button;
    };
    const barSelect = (label, options, value, onChange) => {
        const control = document.createElement('select');
        control.className = 'drawing-bar__select';
        control.title = label;
        control.setAttribute('aria-label', label);
        for (const option of options) control.add(new Option(option.label, option.value));
        control.value = String(value);
        control.addEventListener('change', () => onChange(control.value));
        return control;
    };
    const renderQuickBar = () => {
        closePalette();
        quickBar.replaceChildren();
        quickBar.hidden = !selected;
        if (!selected) return;
        const shape = selected;
        const params = TOOL_DEFS[shape.type].params;
        const name = document.createElement('span');
        name.className = 'drawing-bar__name';
        name.textContent = TOOL_DEFS[shape.type].label;
        quickBar.append(name);
        for (const param of params.filter((item) => item.type === 'color')) {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = 'drawing-bar__swatch';
            swatch.title = param.label;
            swatch.setAttribute('aria-label', param.label);
            const paint = () => { swatch.style.setProperty('--swatch', shape.style[param.key] ?? param.default); };
            paint();
            swatch.addEventListener('click', () => openPalette(shape.style[param.key] ?? param.default, (tone) => {
                shape.style[param.key] = tone;
                paint();
                saveDrawings();
            }));
            quickBar.append(swatch);
        }
        if (params.some((item) => item.key === 'width' && item.label === 'Épaisseur')) {
            quickBar.append(barSelect('Épaisseur', [1, 2, 3, 4, 5].map((value) => ({ value, label: `${value} px` })), shape.style.width, (value) => {
                shape.style.width = Number(value);
                saveDrawings();
            }));
        }
        const styleParam = params.find((item) => item.key === 'style');
        if (styleParam) {
            quickBar.append(barSelect(styleParam.label, styleParam.options, shape.style.style ?? styleParam.default, (value) => {
                shape.style.style = value;
                saveDrawings();
            }));
        }
        quickBar.append(
            barButton(shape.locked ? BAR_ICONS.lock : BAR_ICONS.unlock, shape.locked ? 'Déverrouiller' : 'Verrouiller', () => {
                shape.locked = !shape.locked;
                saveDrawings();
                renderQuickBar();
            }),
            barButton(BAR_ICONS.copy, 'Dupliquer', () => {
                const shift = (point) => point && pointFromLogical(logicalOf(point) + 4, point.price);
                const copy = { ...JSON.parse(JSON.stringify(shape)), a: shift(shape.a), b: shift(shape.b), locked: false };
                drawings().push(copy);
                saveDrawings();
                select(copy);
            }),
            barButton(BAR_ICONS.gear, 'Tous les réglages', () => openDrawingSettings(shape)),
            barButton(BAR_ICONS.trash, 'Supprimer', () => deleteDrawing(shape))
        );
    };

    const select = (shape) => {
        const changed = selected !== shape;
        selected = shape;
        if (changed) renderQuickBar();
    };

    const openDrawingSettings = (shape) => openSettingsDialog({
        title: TOOL_DEFS[shape.type].label,
        params: TOOL_DEFS[shape.type].params,
        values: shape.style,
        onChange: () => saveDrawings(),
        extraActions: [
            ...(RISK_TOOLS.has(shape.type) && onRiskTool ? [{ label: 'Préparer l’ordre', run: () => onRiskTool(riskSummary(shape)) }] : []),
            { label: 'Définir par défaut', run: () => { settings.tools[shape.type] = { ...shape.style }; persist(); } },
            { label: 'Supprimer', danger: true, run: () => deleteDrawing(shape) }
        ]
    });

    const deleteDrawing = (shape) => {
        drawingsBySymbol[symbol] = drawings().filter((item) => item !== shape);
        saveDrawings();
        if (selected === shape) select(null);
    };

    // Two decimals for ordinary prices, more for assets quoted far below one dollar.
    const roundPrice = (price) => Number(Number(price).toFixed(Math.abs(price) >= 10 ? 2 : Math.abs(price) >= 1 ? 4 : Math.abs(price) > 0 ? Math.min(12, Math.ceil(-Math.log10(Math.abs(price))) + 3) : 2));

    const commitTradeDrag = () => {
        const { line, kind } = dragging;
        const price = roundPrice(line.priceLine.options().price);
        if (kind === 'order') {
            // A pending order that barely moved stays where it was.
            if (Math.abs(price - line.price) >= line.price * 0.0005) onOrderMove?.(line.owner, price);
            return;
        }
        if (line.origin && Math.abs(price - line.origin) < line.origin * 0.001) return;
        if (line.owner === 'draft') {
            draft = { ...draft, [kind]: price };
            onDraftChange?.({ tp: draft.tp || null, sl: draft.sl || null });
            return;
        }
        const position = line.owner;
        const levels = { take_profit: position.take_profit_price ?? null, stop_loss: position.stop_loss_price ?? null };
        levels[kind === 'tp' ? 'take_profit' : 'stop_loss'] = price;
        position.take_profit_price = levels.take_profit;
        position.stop_loss_price = levels.stop_loss;
        onBracketsChange?.(position, levels);
    };

    const startDrag = (event, state) => {
        event.preventDefault();
        event.stopPropagation();
        chart.applyOptions({ handleScroll: false, handleScale: false });
        dragging = { ...state, pointerId: event.pointerId };
        chartHost.setPointerCapture(event.pointerId);
    };

    chartHost.addEventListener('pointerdown', (event) => {
        if (activeTool !== 'cursor' || event.button !== 0) return;
        const point = localPoint(event);
        const line = findTradeLineAt(point.y);
        if (line) {
            select(null);
            let target = line;
            if (line.kind === 'entry' || line.kind === 'limit') {
                const priceLine = candleSeries.createPriceLine({ price: line.price, color: '#8b5cf6', lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' });
                target = { ...line, origin: line.price, priceLine };
                tradeLines.push(target);
            }
            startDrag(event, { type: 'trade', line: target, kind: target.origin ? null : line.kind });
            if (line.kind === 'order' && !onOrderMove) endDrag();
            return;
        }
        const handle = handleAt(point);
        if (handle) {
            startDrag(event, { type: 'handle', shape: selected, key: handle.key });
            return;
        }
        const shape = hitDrawing(point);
        select(shape);
        if (shape && !shape.locked) {
            const start = pointFromEvent(event);
            if (start) startDrag(event, { type: 'drawing', shape, start, original: { a: { ...shape.a }, b: shape.b && { ...shape.b }, stop: shape.stop } });
        }
    }, true);

    const handleAt = (point) => (selected && !selected.locked && settings.drawingsVisible
        ? handlesOf(selected).find((handle) => Math.hypot(handle.x - point.x, handle.y - point.y) <= HIT_TOLERANCE + 2)
        : null);

    chartHost.addEventListener('pointermove', (event) => {
        const point = localPoint(event);
        if (!dragging) {
            if (activeTool === 'cursor') {
                const handle = handleAt(point);
                chartHost.style.cursor = handle
                    ? (selected.type === 'vprofile' ? 'ew-resize' : 'grab')
                    : findTradeLineAt(point.y) ? 'ns-resize' : hitDrawing(point) ? 'move' : '';
            }
            return;
        }
        if (dragging.type === 'handle') {
            const current = pointFromEvent(event);
            if (current && dragging.key === 'stop') dragging.shape.stop = current.price;
            else if (current) dragging.shape[dragging.key] = current;
            return;
        }
        if (dragging.type === 'drawing') {
            const current = pointFromEvent(event);
            if (!current) return;
            const deltaLogical = logicalOf(current) - logicalOf(dragging.start);
            const deltaPrice = current.price - dragging.start.price;
            const move = (original) => pointFromLogical(logicalOf(original) + deltaLogical, original.price + deltaPrice);
            dragging.shape.a = move(dragging.original.a);
            if (dragging.original.b) dragging.shape.b = move(dragging.original.b);
            if (dragging.original.stop != null) dragging.shape.stop = dragging.original.stop + deltaPrice;
            return;
        }
        const price = candleSeries.coordinateToPrice(point.y);
        if (price == null || price <= 0) return;
        const { line } = dragging;
        if (dragging.kind === 'order') {
            line.priceLine.applyOptions({ price, title: `${line.side === 'short' ? 'Sell' : 'Buy'} limit ${roundPrice(price)}` });
            return;
        }
        if (line.origin) dragging.kind = (price > line.origin) === (line.side !== 'short') ? 'tp' : 'sl';
        line.priceLine.applyOptions({
            price,
            color: dragging.kind === 'tp' ? settings.chart.up : settings.chart.down,
            title: `${dragging.kind.toUpperCase()} ${roundPrice(price)}`
        });
    });

    const endDrag = () => {
        if (!dragging) return;
        chart.applyOptions({ handleScroll: true, handleScale: true });
        if (chartHost.hasPointerCapture(dragging.pointerId)) chartHost.releasePointerCapture(dragging.pointerId);
        const finished = dragging;
        dragging = null;
        if (finished.type === 'drawing' || finished.type === 'handle') saveDrawings();
        else {
            dragging = finished;
            if (finished.kind) commitTradeDrag();
            dragging = null;
            renderTradeLines();
        }
    };
    chartHost.addEventListener('pointerup', endDrag);
    chartHost.addEventListener('pointercancel', endDrag);
    chartHost.addEventListener('dblclick', (event) => {
        const shape = hitDrawing(localPoint(event));
        if (shape) openDrawingSettings(shape);
    });

    overlay.addEventListener('pointermove', (event) => {
        hoverPoint = pointFromEvent(event);
    });
    let pressStart = null;
    overlay.addEventListener('pointerdown', (event) => {
        if (replayPicking) {
            const logical = chart.timeScale().coordinateToLogical(localPoint(event).x);
            if (logical != null) startReplayAt(Math.round(logical));
            return;
        }
        const point = pointFromEvent(event);
        if (!point || event.button !== 0) return;
        if (!SINGLE_CLICK_TOOLS.has(activeTool) && !pendingPoint) {
            pendingPoint = point;
            pressStart = localPoint(event);
            overlay.setPointerCapture(event.pointerId);
            return;
        }
        finishDrawing(point);
    });
    overlay.addEventListener('pointerup', (event) => {
        if (!pressStart || !pendingPoint) return;
        const end = localPoint(event);
        const moved = Math.hypot(end.x - pressStart.x, end.y - pressStart.y) > 6;
        pressStart = null;
        const point = pointFromEvent(event);
        if (moved && point) finishDrawing(point);
    });

    const finishDrawing = (point) => {
        const single = SINGLE_CLICK_TOOLS.has(activeTool);
        const shape = { type: activeTool, a: single ? point : pendingPoint, b: single ? null : point, style: { ...settings.tools[activeTool] } };
        if (RISK_TOOLS.has(activeTool)) {
            const direction = activeTool === 'longpos' ? 1 : -1;
            const distance = Math.abs(point.price - shape.a.price) || shape.a.price * 0.01;
            shape.b = { ...point, price: shape.a.price + direction * distance };
            shape.stop = shape.a.price - direction * distance;
        }
        if (activeTool === 'channel') {
            // The second line starts below the first; its handle sets the channel's width.
            const visible = [candleSeries.coordinateToPrice(0), candleSeries.coordinateToPrice(chartHost.clientHeight)];
            const span = Math.abs((visible[0] ?? 0) - (visible[1] ?? 0)) || shape.a.price * 0.1;
            shape.stop = shape.a.price - span * 0.08;
        }
        pendingPoint = null;
        pressStart = null;
        drawings().push(shape);
        saveDrawings();
        settings.drawingsVisible = true;
        persist();
        updateVisibilityButton();
        setTool('cursor');
        select(shape);
    };
    activeChartContainer ??= container;
    container.addEventListener('pointerdown', () => {
        activeChartContainer = container;
    }, true);

    // Right-click menu on the chart and on drawings.
    const contextMenu = document.createElement('div');
    contextMenu.className = 'chart-context';
    contextMenu.hidden = true;
    contextMenu.setAttribute('role', 'menu');
    chartHost.parentElement.append(contextMenu);
    const closeContextMenu = () => {
        contextMenu.hidden = true;
    };
    chartHost.parentElement.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        const local = localPoint(event);
        const shape = hitDrawing(local);
        const point = pointFromEvent(event);
        const entries = [];
        if (shape) {
            entries.push(['Paramètres du dessin…', () => openDrawingSettings(shape)]);
            entries.push(['Supprimer le dessin', () => deleteDrawing(shape)]);
            entries.push(null);
        }
        if (point) {
            entries.push([`Ligne horizontale à ${formatQuote(point.price)}`, () => {
                drawings().push({ type: 'hline', a: point, b: null, style: { ...settings.tools.hline } });
                saveDrawings();
            }]);
            const last = candles.at(-1)?.close;
            if (onLimitOrder && !closeOnlySeries && last > 0 && point.price > 0) {
                // Below the market a limit order buys and a stop order sells; above it, the reverse.
                const below = point.price < last;
                entries.push([`${below ? 'Buy' : 'Sell'} limit à ${formatQuote(point.price)}`, () => onLimitOrder(below ? 'long' : 'short', roundPrice(point.price), symbol)]);
                entries.push([`${below ? 'Sell' : 'Buy'} stop à ${formatQuote(point.price)}`, () => onLimitOrder(below ? 'short' : 'long', roundPrice(point.price), symbol, 'stop')]);
            }
            if (!challenge && last > 0 && point.price > 0) {
                entries.push([`Alerte de prix à ${formatQuote(point.price)}`, () => {
                    try {
                        addAlert(symbol, roundPrice(point.price), last);
                        askNotifications();
                    } catch (error) {
                        setStatus(error.message);
                    }
                }]);
            }
        }
        entries.push(['Afficher tout l’historique chargé', () => chart.timeScale().fitContent()]);
        entries.push([settings.drawingsVisible ? 'Masquer les dessins' : 'Afficher les dessins', () => visibilityButton.click()]);
        entries.push(null);
        entries.push(['Annuler  (Ctrl+Z)', undoDrawing, undoStack.length === 0]);
        entries.push(['Rétablir  (Ctrl+Y)', redoDrawing, redoStack.length === 0]);
        entries.push(null);
        entries.push(['Apparence du graphique…', () => settingsButton.click()]);
        contextMenu.replaceChildren();
        for (const entry of entries) {
            if (!entry) {
                const rule = document.createElement('hr');
                contextMenu.append(rule);
                continue;
            }
            const [label, run, disabled] = entry;
            const item = document.createElement('button');
            item.type = 'button';
            item.setAttribute('role', 'menuitem');
            item.textContent = label;
            item.disabled = Boolean(disabled);
            item.addEventListener('click', () => {
                closeContextMenu();
                run();
            });
            contextMenu.append(item);
        }
        contextMenu.hidden = false;
        const bounds = chartHost.parentElement.getBoundingClientRect();
        contextMenu.style.left = `${Math.max(4, Math.min(local.x, bounds.width - contextMenu.offsetWidth - 4))}px`;
        contextMenu.style.top = `${Math.max(4, Math.min(local.y, bounds.height - contextMenu.offsetHeight - 4))}px`;
        contextMenu.querySelector('button:not(:disabled)')?.focus();
    });
    document.addEventListener('pointerdown', (event) => {
        if (!contextMenu.hidden && !contextMenu.contains(event.target)) closeContextMenu();
    }, true);

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !contextMenu.hidden) {
            closeContextMenu();
            return;
        }
        if (event.target.closest?.('input, select, textarea, dialog')) return;
        if ((event.ctrlKey || event.metaKey) && activeChartContainer === container) {
            const key = event.key.toLowerCase();
            if (key === 'z' && !event.shiftKey) {
                event.preventDefault();
                undoDrawing();
                return;
            }
            if (key === 'y' || (key === 'z' && event.shiftKey)) {
                event.preventDefault();
                redoDrawing();
                return;
            }
        }
        if (event.key === 'Escape') {
            if (pendingPoint) pendingPoint = null;
            else setTool('cursor');
            select(null);
        }
        if ((event.key === 'Delete' || event.key === 'Backspace') && selected && !event.target.closest?.('input, select, textarea')) deleteDrawing(selected);
    });

    const strokeLine = (from, to, style) => {
        context.setLineDash(DASHES[style.style] ?? []);
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
        context.setLineDash([]);
    };

    const extendSegment = (a, b, extend, width) => {
        if (!extend || extend === 'none' || a.x === b.x) return [a, b];
        const slope = (b.y - a.y) / (b.x - a.x);
        const [left, right] = a.x < b.x ? [a, b] : [b, a];
        const end = { x: width, y: right.y + slope * (width - right.x) };
        const start = extend === 'both' ? { x: 0, y: left.y - slope * left.x } : left;
        return [start, end];
    };

    const drawVolumeProfile = (width, height) => {
        const config = settings.indicators.volumeProfile;
        const range = chart.timeScale().getVisibleLogicalRange();
        if (!range || candles.length === 0) return;
        const profile = computeProfile(candles.slice(Math.max(0, Math.floor(range.from)), Math.min(candles.length, Math.ceil(range.to) + 1)), config.rows, config.valueArea);
        if (!profile) return;
        const { low, step, buckets, maxVolume, pocIndex, inValueArea } = profile;

        const scaleWidth = chart.priceScale('right').width() || 0;
        const plotWidth = width - scaleWidth;
        const maxWidth = plotWidth * (config.width / 100);
        buckets.forEach((bucket, row) => {
            const top = candleSeries.priceToCoordinate(low + (row + 1) * step);
            const bottom = candleSeries.priceToCoordinate(low + row * step);
            if (top == null || bottom == null || bottom < 0 || top > height) return;
            const barHeight = Math.max(1, bottom - top - 1);
            const upWidth = (bucket.up / maxVolume) * maxWidth;
            const downWidth = (bucket.down / maxVolume) * maxWidth;
            const alpha = Math.min(1, config.opacity * (inValueArea.has(row) ? 1.6 : 0.8));
            const start = config.side === 'right' ? plotWidth - 4 - upWidth - downWidth : 4;
            context.fillStyle = hexToRgba(config.upColor, alpha);
            context.fillRect(start, top, upWidth, barHeight);
            context.fillStyle = hexToRgba(config.downColor, alpha);
            context.fillRect(start + upWidth, top, downWidth, barHeight);
        });
        if (config.showPoc) {
            const pocY = candleSeries.priceToCoordinate(low + (pocIndex + 0.5) * step);
            if (pocY != null) {
                context.strokeStyle = config.pocColor;
                context.lineWidth = 1;
                strokeLine({ x: 0, y: pocY }, { x: plotWidth, y: pocY }, { style: 'dashed' });
                context.fillStyle = config.pocColor;
                context.fillText('POC', config.side === 'right' ? 6 : plotWidth - 30, pocY - 4);
            }
        }
    };

    const drawBollingerFill = () => {
        const config = settings.indicators.bollinger;
        if (!bands || !config.fill) return;
        const timeScale = chart.timeScale();
        // The built-in engine has no timeToCoordinate: fall back to the candle-centre helper.
        const bandX = (time) => (timeScale.timeToCoordinate ? timeScale.timeToCoordinate(time) : timeToX(time + (INTERVAL_SECONDS[interval] ?? 60) / 2));
        const upper = bands.upper.map((point) => ({ x: bandX(point.time), y: candleSeries.priceToCoordinate(point.value) })).filter((point) => point.x != null && point.y != null);
        const lower = bands.lower.map((point) => ({ x: bandX(point.time), y: candleSeries.priceToCoordinate(point.value) })).filter((point) => point.x != null && point.y != null);
        if (upper.length < 2) return;
        context.beginPath();
        upper.forEach((point, index) => (index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y)));
        [...lower].reverse().forEach((point) => context.lineTo(point.x, point.y));
        context.closePath();
        context.fillStyle = hexToRgba(config.color, config.fillOpacity);
        context.fill();
    };

    const drawRangeProfile = (shape, a, b, width) => {
        const style = shape.style;
        const profile = rangeProfile(shape);
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        if (!profile) return;
        const top = candleSeries.priceToCoordinate(profile.high);
        const bottom = candleSeries.priceToCoordinate(profile.low);
        if (top == null || bottom == null) return;
        context.fillStyle = hexToRgba(style.color, 0.06);
        context.fillRect(left, top, right - left, bottom - top);
        context.strokeStyle = hexToRgba(style.color, 0.6);
        context.lineWidth = 1;
        strokeLine({ x: left, y: top }, { x: left, y: bottom }, { style: 'solid' });
        strokeLine({ x: right, y: top }, { x: right, y: bottom }, { style: 'solid' });

        const maxWidth = (right - left) * (style.width / 100);
        profile.buckets.forEach((bucket, row) => {
            const rowTop = candleSeries.priceToCoordinate(profile.low + (row + 1) * profile.step);
            const rowBottom = candleSeries.priceToCoordinate(profile.low + row * profile.step);
            if (rowTop == null || rowBottom == null) return;
            const alpha = Math.min(1, style.opacity * (profile.inValueArea.has(row) ? 1.6 : 0.8));
            const upWidth = (bucket.up / profile.maxVolume) * maxWidth;
            const downWidth = (bucket.down / profile.maxVolume) * maxWidth;
            const barHeight = Math.max(1, rowBottom - rowTop - 1);
            context.fillStyle = hexToRgba(style.upColor, alpha);
            context.fillRect(left, rowTop, upWidth, barHeight);
            context.fillStyle = hexToRgba(style.downColor, alpha);
            context.fillRect(left + upWidth, rowTop, downWidth, barHeight);
        });

        const levelLine = (price, color, label, extend) => {
            const y = candleSeries.priceToCoordinate(price);
            if (y == null) return;
            context.strokeStyle = color;
            strokeLine({ x: left, y }, { x: extend ? width : right, y }, { style: label === 'POC' ? 'solid' : 'dashed' });
            context.fillStyle = color;
            context.fillText(`${label} ${price.toFixed(2)}`, right + 4, y + 4);
        };
        if (style.showValueArea) {
            levelLine(profile.vah, hexToRgba(style.color, 0.9), 'VAH', false);
            levelLine(profile.val, hexToRgba(style.color, 0.9), 'VAL', false);
        }
        if (style.showPoc) levelLine(profile.poc, style.pocColor, 'POC', style.extendPoc);
    };

    const rayEnds = (a, b, width) => {
        if (a.x === b.x) return [a, { x: b.x, y: b.y > a.y ? chartHost.clientHeight : 0 }];
        const edge = b.x > a.x ? width : 0;
        return [a, { x: edge, y: a.y + ((b.y - a.y) / (b.x - a.x)) * (edge - a.x) }];
    };
    const tag = (text, x, y, background) => {
        const textWidth = context.measureText(text).width;
        context.fillStyle = background;
        context.fillRect(x - textWidth / 2 - 6, y - 11, textWidth + 12, 18);
        context.fillStyle = '#ffffff';
        context.fillText(text, x - textWidth / 2, y + 2);
    };
    const formatNumber = (value, digits = 2) => Number(value).toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(2, digits) });
    const drawMeasure = (shape, a, b) => {
        const style = shape.style;
        const change = shape.b.price - shape.a.price;
        const color = change >= 0 ? style.upColor : style.downColor;
        context.fillStyle = hexToRgba(color, style.fillOpacity);
        context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        context.strokeStyle = color;
        context.lineWidth = 1;
        strokeLine({ x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y }, { style: 'solid' });
        strokeLine({ x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 }, { style: 'solid' });
        const bars = Math.round((logicalOf(shape.b) ?? 0) - (logicalOf(shape.a) ?? 0));
        const seconds = Math.abs((shape.b.time ?? 0) - (shape.a.time ?? 0));
        const duration = seconds >= 86400 ? `${Math.round(seconds / 86400)} j` : `${Math.round(seconds / 3600)} h`;
        tag(`${change >= 0 ? '+' : ''}${formatNumber(change)} (${formatNumber((change / shape.a.price) * 100)} %) · ${bars} barres · ${duration}`, (a.x + b.x) / 2, Math.max(a.y, b.y) + 16, color);
    };
    const riskSummary = (shape) => {
        const side = shape.type === 'longpos' ? 'long' : 'short';
        const entry = shape.a.price;
        const target = shape.b.price;
        const stop = shape.stop;
        const riskPerUnit = Math.abs(entry - stop);
        const rewardPerUnit = Math.abs(target - entry);
        const riskAmount = (shape.style.account * shape.style.risk) / 100;
        const quantity = riskPerUnit > 0 ? riskAmount / riskPerUnit : 0;
        return {
            side, symbol, entry, target, stop, quantity,
            ratio: riskPerUnit > 0 ? rewardPerUnit / riskPerUnit : 0,
            riskAmount, rewardAmount: quantity * rewardPerUnit
        };
    };
    const drawRiskTool = (shape, a, b) => {
        const style = shape.style;
        const stopY = candleSeries.priceToCoordinate(shape.stop);
        if (stopY == null) return;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        const summary = riskSummary(shape);
        context.fillStyle = hexToRgba(style.profitColor, style.fillOpacity);
        context.fillRect(left, a.y, right - left, b.y - a.y);
        context.fillStyle = hexToRgba(style.lossColor, style.fillOpacity);
        context.fillRect(left, a.y, right - left, stopY - a.y);
        context.strokeStyle = '#a0a5b0';
        context.lineWidth = 1;
        strokeLine({ x: left, y: a.y }, { x: right, y: a.y }, { style: 'solid' });
        const middle = (left + right) / 2;
        const percent = (price) => formatNumber((Math.abs(price - summary.entry) / summary.entry) * 100);
        const targetAbove = b.y < stopY;
        tag(`Cible ${formatNumber(summary.target)} (${percent(summary.target)} %) · +${formatNumber(summary.rewardAmount)} $`, middle, b.y + (targetAbove ? -12 : 14), style.profitColor);
        tag(`Stop ${formatNumber(summary.stop)} (${percent(summary.stop)} %) · -${formatNumber(summary.riskAmount)} $`, middle, stopY + (targetAbove ? 14 : -12), style.lossColor);
        tag(`${summary.side === 'long' ? 'Long' : 'Short'} · R:R ${formatNumber(summary.ratio)} · Qté ${formatNumber(summary.quantity, 4)}`, middle, a.y + (targetAbove ? 14 : -12), 'rgba(31, 26, 39, 0.92)');
    };

    const drawShape = (shape, width, isSelected) => {
        const style = shape.style;
        const a = toScreen(shape.a);
        if (!a) return;
        context.strokeStyle = style.color;
        context.fillStyle = style.color;
        context.lineWidth = style.width;
        if (shape.type === 'hline') {
            strokeLine({ x: 0, y: a.y }, { x: width, y: a.y }, style);
            if (style.showPrice) context.fillText(shape.a.price.toFixed(2), 6, a.y - 4);
        } else if (shape.type === 'avwap') {
            const path = anchoredPath(shape);
            context.setLineDash(DASHES[style.style] ?? []);
            context.beginPath();
            path.forEach((point, index) => (index === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
            context.stroke();
            context.setLineDash([]);
            context.beginPath();
            context.arc(a.x, path[0]?.y ?? a.y, 3.5, 0, Math.PI * 2);
            context.fill();
            const end = path.at(-1);
            if (style.showLabel && end) context.fillText(`VWAP ancré ${formatQuote(end.value)}`, Math.min(end.x + 6, width - 130), end.y - 6);
        } else if (shape.type === 'vline') {
            strokeLine({ x: a.x, y: 0 }, { x: a.x, y: chartHost.clientHeight }, style);
            if (style.showDate && shape.a.time) context.fillText(new Date(shape.a.time * 1000).toISOString().slice(0, 16).replace('T', ' '), a.x + 4, 14);
        } else if (shape.type === 'hray') {
            strokeLine(a, { x: width, y: a.y }, style);
            if (style.showPrice) context.fillText(formatQuote(shape.a.price), a.x + 6, a.y - 4);
        } else if (shape.type === 'cross') {
            strokeLine({ x: 0, y: a.y }, { x: width, y: a.y }, style);
            strokeLine({ x: a.x, y: 0 }, { x: a.x, y: chartHost.clientHeight }, style);
            if (style.showPrice) context.fillText(formatQuote(shape.a.price), a.x + 6, a.y - 4);
        } else if (shape.type === 'pricelabel') {
            const size = style.size ?? 12;
            const label = formatQuote(shape.a.price);
            context.font = `700 ${size}px Inter, system-ui, sans-serif`;
            const boxWidth = context.measureText(label).width + 14;
            const boxHeight = size + 10;
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(a.x + 8, a.y - boxHeight / 2);
            context.lineTo(a.x + 8 + boxWidth, a.y - boxHeight / 2);
            context.lineTo(a.x + 8 + boxWidth, a.y + boxHeight / 2);
            context.lineTo(a.x + 8, a.y + boxHeight / 2);
            context.closePath();
            context.fill();
            context.fillStyle = style.textColor ?? '#ffffff';
            context.fillText(label, a.x + 15, a.y + size * 0.36);
            context.font = '11px Inter, system-ui, sans-serif';
        } else if (shape.type === 'text') {
            context.font = `${style.size}px Inter, system-ui, sans-serif`;
            const text = style.text || ' ';
            if (style.background) {
                context.fillStyle = 'rgba(16, 18, 22, 0.8)';
                context.fillRect(a.x - 4, a.y - style.size - 2, context.measureText(text).width + 8, style.size + 8);
            }
            context.fillStyle = style.color;
            context.fillText(text, a.x, a.y);
            context.font = '11px Inter, system-ui, sans-serif';
        } else {
            const b = toScreen(shape.b);
            if (!b) return;
            if (shape.type === 'channel') {
                const offset = (candleSeries.priceToCoordinate(shape.stop) ?? a.y) - a.y;
                const [start, end] = extendSegment(a, b, style.extend, width);
                const shifted = (p, ratio = 1) => ({ x: p.x, y: p.y + offset * ratio });
                if (style.fill) {
                    context.fillStyle = hexToRgba(style.color, style.fillOpacity);
                    context.beginPath();
                    context.moveTo(start.x, start.y);
                    context.lineTo(end.x, end.y);
                    context.lineTo(end.x, end.y + offset);
                    context.lineTo(start.x, start.y + offset);
                    context.closePath();
                    context.fill();
                }
                strokeLine(start, end, style);
                strokeLine(shifted(start), shifted(end), style);
                if (style.middle) {
                    context.globalAlpha = 0.6;
                    strokeLine(shifted(start, 0.5), shifted(end, 0.5), { style: 'dashed' });
                    context.globalAlpha = 1;
                }
            } else if (shape.type === 'ellipse') {
                context.beginPath();
                context.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
                context.fillStyle = hexToRgba(style.fillColor ?? style.color, style.fillOpacity);
                context.fill();
                context.setLineDash(DASHES[style.style] ?? []);
                context.stroke();
                context.setLineDash([]);
            } else if (shape.type === 'trend') {
                const [start, end] = extendSegment(a, b, style.extend, width);
                strokeLine(start, end, style);
            } else if (shape.type === 'ray') {
                const [start, end] = rayEnds(a, b, width);
                strokeLine(start, end, style);
            } else if (shape.type === 'arrow') {
                strokeLine(a, b, { style: 'solid' });
                const angle = Math.atan2(b.y - a.y, b.x - a.x);
                const head = 8 + style.width * 2;
                context.beginPath();
                context.moveTo(b.x, b.y);
                context.lineTo(b.x - head * Math.cos(angle - 0.45), b.y - head * Math.sin(angle - 0.45));
                context.lineTo(b.x - head * Math.cos(angle + 0.45), b.y - head * Math.sin(angle + 0.45));
                context.closePath();
                context.fill();
            } else if (shape.type === 'measure') {
                drawMeasure(shape, a, b);
            } else if (RISK_TOOLS.has(shape.type)) {
                drawRiskTool(shape, a, b);
            } else if (shape.type === 'rect') {
                context.fillStyle = hexToRgba(style.fillColor ?? style.color, style.fillOpacity);
                context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
                context.setLineDash(DASHES[style.style] ?? []);
                context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
                context.setLineDash([]);
            } else if (shape.type === 'fib') {
                const left = Math.min(a.x, b.x);
                const right = style.extend ? width : Math.max(a.x, b.x);
                const levels = parseFibLevels(style.levels).sort((first, second) => first - second);
                let previousY = null;
                levels.forEach((level, index) => {
                    const price = shape.b.price + (shape.a.price - shape.b.price) * level;
                    const y = candleSeries.priceToCoordinate(price);
                    if (y == null) return;
                    const levelColor = Math.abs(level - 0.618) < 1e-6 ? style.keyColor : style.color;
                    if (style.fill && previousY != null) {
                        context.fillStyle = hexToRgba(levelColor, index % 2 ? 0.08 : 0.04);
                        context.fillRect(left, previousY, right - left, y - previousY);
                    }
                    context.strokeStyle = levelColor;
                    strokeLine({ x: left, y }, { x: right, y }, { style: 'solid' });
                    context.fillStyle = levelColor;
                    context.fillText(style.showPrices ? `${level} (${price.toFixed(2)})` : String(level), left + 4, y - 3);
                    previousY = y;
                });
                context.strokeStyle = hexToRgba(style.color, 0.5);
                strokeLine(a, b, { style: 'dashed' });
            } else if (shape.type === 'vprofile') {
                drawRangeProfile(shape, a, b, width);
            }
        }
        if (isSelected) {
            context.fillStyle = '#101216';
            context.strokeStyle = '#a78bfa';
            context.lineWidth = 2;
            for (const handle of handlesOf(shape)) {
                context.beginPath();
                context.arc(handle.x, handle.y, 4.5, 0, Math.PI * 2);
                context.fill();
                context.stroke();
            }
        }
    };

    const timeToX = (time) => {
        if (candles.length === 0) return null;
        let low = 0;
        let high = candles.length - 1;
        while (low < high) {
            const middle = (low + high + 1) >> 1;
            if (candles[middle].time <= time) low = middle;
            else high = middle - 1;
        }
        // logicalToCoordinate only accepts whole candle indexes: interpolate inside the candle by hand.
        const anchor = chart.timeScale().logicalToCoordinate(low);
        if (anchor == null) return null;
        const spacing = chart.timeScale().options().barSpacing;
        return anchor + ((time - candles[low].time) / (INTERVAL_SECONDS[interval] ?? 60) - 0.5) * spacing;
    };
    const footVolume = (value) => {
        const text = value >= 1e6 ? `${(value / 1e6).toFixed(1)}M`
            : value >= 1e4 ? `${Math.round(value / 1e3)}k`
            : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k`
            : value >= 100 ? String(Math.round(value))
            : value >= 10 ? value.toFixed(1)
            : value >= 1 ? value.toFixed(2)
            : value >= 0.0005 ? value.toFixed(3)
            : '0';
        return text.replace('.', ',');
    };
    const FOOT_MULTIPLES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    const drawFootprint = (width, height) => {
        const config = settings.indicators.footprint;
        const notice = (text) => {
            context.fillStyle = '#a0a5b0';
            context.fillText(text, width / 2 - context.measureText(text).width / 2, 46);
        };
        if (replay) return notice('Footprint : indisponible pendant le replay');
        if (!cryptoBase(symbol)) return notice('Footprint : disponible uniquement sur les cryptos (transactions gratuites)');
        const { step, from, loading, version } = footprint.state;
        const range = chart.timeScale().getVisibleLogicalRange();
        const last = candles.at(-1);
        if (!range || !last || !step || from == null) return notice('Footprint : chargement des transactions…');
        const plotWidth = width - (chart.priceScale('right').width() || 0);
        const plotHeight = chart.panes()[0]?.getHeight?.() ?? height;
        const spacing = plotWidth / Math.max(1, range.to - range.from);
        if (spacing < 2) return notice('Footprint : trop de bougies à l’écran pour afficher le détail');
        const referenceY = candleSeries.priceToCoordinate(last.close);
        const stepY = candleSeries.priceToCoordinate(last.close + step);
        if (referenceY == null || stepY == null) return null;
        const pixelsPerStep = Math.abs(referenceY - stepY);
        const detailed = spacing >= 44;
        const footFont = Math.max(0, Math.min(22, Number(config.fontSize) || 0));
        // Between the two: coloured rows with the delta of each row.
        const numbered = !detailed && spacing >= 24;
        let multiple = config.tick > 0 ? Math.max(1, Math.round(config.tick / step)) : 1;
        if (!(config.tick > 0)) {
            for (const candidate of FOOT_MULTIPLES) {
                multiple = candidate;
                if (pixelsPerStep * candidate >= (detailed ? Math.max(13, footFont + 3) : numbered ? Math.max(10, footFont + 2) : 4)) break;
            }
        }
        const key = [version, candles.length, range.from.toFixed(2), range.to.toFixed(2), referenceY.toFixed(1), pixelsPerStep.toFixed(5), width, height, multiple, JSON.stringify(config), settings.chart.background, settings.chart.up, settings.chart.down].join('|');
        if (key !== footKey) {
            footKey = key;
            if (footCanvas.width !== overlay.width || footCanvas.height !== overlay.height) {
                footCanvas.width = overlay.width;
                footCanvas.height = overlay.height;
            }
            const ratio = overlay.width / width;
            const g = footContext;
            g.setTransform(ratio, 0, 0, ratio, 0, 0);
            g.clearRect(0, 0, width, height);
            g.save();
            g.beginPath();
            g.rect(0, 0, plotWidth, plotHeight);
            g.clip();
            const seconds = INTERVAL_SECONDS[interval] ?? 60;
            const rowSize = step * multiple;
            const textColor = config.customText ? config.textColor : getComputedStyle(chartHost).color;
            const rangeVolume = new Map();
            const items = [];
            let peakSide = 0;
            let peakTotal = 0;
            const firstIndex = Math.max(0, Math.floor(range.from));
            const lastIndex = Math.min(candles.length - 1, Math.ceil(range.to));
            for (let index = firstIndex; index <= lastIndex; index += 1) {
                const candle = candles[index];
                if (candle.time < from) continue;
                const rows = footprint.candleRows(candle.time, candles[index + 1]?.time ?? candle.time + seconds, multiple);
                const x = chart.timeScale().logicalToCoordinate(index);
                if (rows.size === 0 || x == null) continue;
                let buy = 0;
                let sell = 0;
                let pocRow = null;
                let pocVolume = 0;
                let lowRow = Infinity;
                let highRow = -Infinity;
                for (const [row, [bought, sold]] of rows) {
                    buy += bought;
                    sell += sold;
                    lowRow = Math.min(lowRow, row);
                    highRow = Math.max(highRow, row);
                    peakSide = Math.max(peakSide, bought, sold);
                    peakTotal = Math.max(peakTotal, bought + sold);
                    rangeVolume.set(row, (rangeVolume.get(row) ?? 0) + bought + sold);
                    if (bought + sold > pocVolume) {
                        pocVolume = bought + sold;
                        pocRow = row;
                    }
                }
                items.push({ candle, x, rows, buy, sell, pocRow, lowRow, highRow });
            }
            const yOf = (row) => candleSeries.priceToCoordinate(row * rowSize);
            for (const { candle, x, rows, buy, sell, pocRow, lowRow, highRow } of items) {
                const cellWidth = spacing >= 6 ? spacing - 2 : Math.max(1, spacing - 0.5);
                const left = x - cellWidth / 2;
                const half = cellWidth / 2;
                const columnTop = yOf(highRow + 1);
                const columnBottom = yOf(lowRow);
                if (columnTop == null || columnBottom == null) continue;
                g.fillStyle = hexToRgba(settings.chart.background, config.opacity);
                g.fillRect(left, columnTop, cellWidth, columnBottom - columnTop);
                for (const [row, [bought, sold]] of rows) {
                    const top = yOf(row + 1);
                    const bottom = yOf(row);
                    if (top == null || bottom == null || bottom < 0 || top > plotHeight) continue;
                    const rowHeight = Math.max(1, bottom - top - 1);
                    if (!detailed) {
                        g.fillStyle = hexToRgba(bought >= sold ? config.buyColor : config.sellColor, 0.15 + 0.75 * ((bought + sold) / peakTotal));
                        g.fillRect(left, top, cellWidth, rowHeight);
                        if (numbered && rowHeight >= 8) {
                            const delta = bought - sold;
                            g.font = `${footFont || Math.max(8, Math.min(10, rowHeight - 1))}px Inter, system-ui, sans-serif`;
                            g.fillStyle = textColor;
                            g.textAlign = 'center';
                            g.fillText(`${delta < 0 ? '−' : ''}${footVolume(Math.abs(delta))}`, x, top + rowHeight / 2 + 3.5);
                        }
                    } else {
                        g.fillStyle = hexToRgba(config.sellColor, 0.06 + 0.5 * (sold / peakSide));
                        g.fillRect(left, top, half - 2, rowHeight);
                        g.fillStyle = hexToRgba(config.buyColor, 0.06 + 0.5 * (bought / peakSide));
                        g.fillRect(left + half + 2, top, half - 2, rowHeight);
                        if (rowHeight >= 8) {
                            const below = rows.get(row - 1)?.[1];
                            const above = rows.get(row + 1)?.[0];
                            const buyImbalance = config.showImbalance && bought > 0 && below !== undefined && bought >= config.imbalance * below;
                            const sellImbalance = config.showImbalance && sold > 0 && above !== undefined && sold >= config.imbalance * above;
                            // A chosen size still shrinks on narrow candles, so the two columns never run into each other.
                            const size = footFont ? Math.max(8, Math.min(footFont, Math.floor(half / 1.9))) : Math.max(8, Math.min(11, rowHeight - 1, Math.floor(half / 2.3)));
                            const baseline = top + rowHeight / 2 + size * 0.36;
                            g.font = `${sellImbalance ? '700 ' : ''}${size}px Inter, system-ui, sans-serif`;
                            g.fillStyle = sellImbalance ? config.sellColor : textColor;
                            g.textAlign = 'right';
                            g.fillText(footVolume(sold), left + half - 5, baseline);
                            g.font = `${buyImbalance ? '700 ' : ''}${size}px Inter, system-ui, sans-serif`;
                            g.fillStyle = buyImbalance ? config.buyColor : textColor;
                            g.textAlign = 'left';
                            g.fillText(footVolume(bought), left + half + 5, baseline);
                        }
                    }
                    if (config.showPoc && row === pocRow) {
                        g.strokeStyle = config.pocColor;
                        g.lineWidth = 2;
                        g.strokeRect(left + 1, top + 1, cellWidth - 2, Math.max(1, rowHeight - 2));
                    }
                }
                if (spacing >= 6) {
                    const candleColor = candle.close >= candle.open ? settings.chart.up : settings.chart.down;
                    const openY = candleSeries.priceToCoordinate(candle.open);
                    const closeY = candleSeries.priceToCoordinate(candle.close);
                    const highY = candleSeries.priceToCoordinate(candle.high);
                    const lowY = candleSeries.priceToCoordinate(candle.low);
                    if (openY != null && closeY != null && highY != null && lowY != null) {
                        g.fillStyle = candleColor;
                        g.fillRect(left + half - 0.5, highY, 1, lowY - highY);
                        g.fillRect(left + half - 1.5, Math.min(openY, closeY), 3, Math.max(1, Math.abs(closeY - openY)));
                    }
                }
                if (config.showTotals && spacing >= 44) {
                    const delta = buy - sell;
                    const totalSize = footFont || 10;
                    g.font = `700 ${totalSize}px Inter, system-ui, sans-serif`;
                    g.textAlign = 'center';
                    g.fillStyle = delta >= 0 ? config.buyColor : config.sellColor;
                    g.fillText(`Δ ${delta >= 0 ? '+' : '−'}${footVolume(Math.abs(delta))}`, x, columnBottom + totalSize + 3);
                    g.font = `${totalSize}px Inter, system-ui, sans-serif`;
                    g.fillStyle = textColor;
                    g.fillText(`Vol ${footVolume(buy + sell)}`, x, columnBottom + totalSize * 2 + 5);
                }
            }
            // POC of everything on screen: the price row with the most volume across the visible candles.
            if (config.showRangePoc && items.length > 1) {
                let best = null;
                let bestVolume = 0;
                for (const [row, volume] of rangeVolume) {
                    if (volume > bestVolume) {
                        bestVolume = volume;
                        best = row;
                    }
                }
                const y = best == null ? null : yOf(best + 0.5);
                if (y != null) {
                    g.strokeStyle = config.pocColor;
                    g.lineWidth = 1.5;
                    g.setLineDash([6, 4]);
                    g.beginPath();
                    g.moveTo(0, y);
                    g.lineTo(plotWidth, y);
                    g.stroke();
                    g.setLineDash([]);
                    const label = `POC ${formatQuote((best + 0.5) * rowSize)}`;
                    g.font = '700 11px Inter, system-ui, sans-serif';
                    g.textAlign = 'left';
                    const labelWidth = g.measureText(label).width + 10;
                    g.fillStyle = config.pocColor;
                    g.fillRect(4, y - 16, labelWidth, 15);
                    g.fillStyle = '#111827';
                    g.fillText(label, 9, y - 5);
                }
            }
            g.restore();
            footShown = items.length;
        }
        context.drawImage(footCanvas, 0, 0, width, height);
        if (loading) notice('Footprint : chargement de l’historique des transactions…');
        else if (footShown === 0) notice('Footprint : aucune bougie visible n’est couverte, choisis une unité de temps plus courte ou reviens aux dernières bougies');
        return null;
    };
    const flowMoney = (value) => (value >= 1e6 ? `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)} M$` : `${Math.round(value / 1e3)} k$`).replace('.', ',');
    // ── Shared helpers of the overlays below ──
    const plotArea = (width) => ({ plotWidth: width - (chart.priceScale('right').width() || 0), plotHeight: chart.panes()[0]?.getHeight?.() ?? chartHost.clientHeight });
    const overlayNote = (text, width, y) => {
        context.fillStyle = '#a0a5b0';
        context.fillText(text, width / 2 - context.measureText(text).width / 2, y);
    };
    const visibleIndexes = () => {
        const range = chart.timeScale().getVisibleLogicalRange();
        if (!range || candles.length === 0) return null;
        const from = Math.max(0, Math.floor(range.from));
        const to = Math.min(candles.length - 1, Math.ceil(range.to));
        return from <= to ? [from, to] : null;
    };
    const candleX = (index) => chart.timeScale().logicalToCoordinate(index);
    const clipPlot = (plotWidth, plotHeight) => {
        context.save();
        context.beginPath();
        context.rect(0, 0, plotWidth, plotHeight);
        context.clip();
    };

    // ── Sessions: tinted background, high / low box and the session running now ──
    let sessionCache = { key: '', groups: [] };
    const drawSessions = (width) => {
        const config = settings.indicators.sessions;
        const { plotWidth, plotHeight } = plotArea(width);
        const colors = { asia: config.asiaColor, london: config.londonColor, ny: config.nyColor };
        if (config.showBadge) {
            const now = Date.now() / 1000;
            const current = sessionOf(now);
            const left = Math.max(0, current.ends - now);
            const text = `Session : ${current.name} · ${current.key === 'off' ? 'Asie dans' : 'fin dans'} ${Math.floor(left / 3600)} h ${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}`;
            const textWidth = context.measureText(text).width;
            const x = plotWidth - textWidth - 12;
            context.fillStyle = 'rgba(16, 18, 22, 0.78)';
            context.fillRect(x - 20, 6, textWidth + 28, 19);
            context.fillStyle = colors[current.key] ?? '#a0a5b0';
            context.beginPath();
            context.arc(x - 9, 15.5, 4, 0, Math.PI * 2);
            context.fill();
            context.fillStyle = '#e6e8ed';
            context.fillText(text, x, 19.5);
        }
        if (!config.showBands && !config.showRange) return;
        if ((INTERVAL_SECONDS[interval] ?? 86400) > 3600) return overlayNote('Sessions : visibles jusqu’à l’unité de temps 1 h', width, 126);
        const visible = visibleIndexes();
        if (!visible) return;
        const [from, to] = visible;
        const key = [symbol, interval, from, to, candles.length, candles[to].high, candles[to].low].join('|');
        if (key !== sessionCache.key) {
            const groups = [];
            let current = null;
            for (let index = from; index <= to; index += 1) {
                const session = sessionOf(candles[index].time);
                if (!current || current.id !== session.id) {
                    current = { id: session.id, key: session.key, name: session.name, first: index, last: index, high: candles[index].high, low: candles[index].low };
                    groups.push(current);
                } else {
                    current.last = index;
                    current.high = Math.max(current.high, candles[index].high);
                    current.low = Math.min(current.low, candles[index].low);
                }
            }
            sessionCache = { key, groups: groups.filter((group) => group.key !== 'off') };
        }
        const half = chart.timeScale().options().barSpacing / 2;
        clipPlot(plotWidth, plotHeight);
        for (const group of sessionCache.groups) {
            const left = candleX(group.first);
            const right = candleX(group.last);
            if (left == null || right == null) continue;
            const x = left - half;
            const span = right - left + half * 2;
            const tone = colors[group.key];
            if (config.showBands) {
                context.fillStyle = hexToRgba(tone, config.opacity);
                context.fillRect(x, 0, span, plotHeight);
            }
            const top = candleSeries.priceToCoordinate(group.high);
            const bottom = candleSeries.priceToCoordinate(group.low);
            if (config.showRange && top != null && bottom != null) {
                context.strokeStyle = hexToRgba(tone, 0.75);
                context.lineWidth = 1;
                context.strokeRect(x + 0.5, top, span - 1, bottom - top);
            }
            if (span > 44) {
                context.fillStyle = tone;
                context.fillText(group.name, x + 4, config.showRange && top != null ? Math.max(40, top - 4) : 40);
            }
        }
        context.restore();
        return null;
    };

    // ── Volume profile of each session, with the previous session's levels carried forward ──
    let profileCache = { key: '', days: [] };
    const drawSessionProfile = (width) => {
        const config = settings.indicators.sessionProfile;
        if ((INTERVAL_SECONDS[interval] ?? 86400) >= 86400) return overlayNote('Volume profile par séance : choisis une unité de temps inférieure à 1 jour', width, 78);
        const visible = visibleIndexes();
        if (!visible) return null;
        const shift = Number(config.start) * 3600;
        const dayOf = (time) => Math.floor((time + nyOffset(time) - shift) / 86400);
        let [from, to] = visible;
        const firstDay = dayOf(candles[from].time);
        const lastDay = dayOf(candles[to].time);
        if (lastDay - firstDay > 60) return overlayNote('Volume profile par séance : zoome pour afficher moins de 60 séances', width, 78);
        while (from > 0 && dayOf(candles[from - 1].time) === firstDay) from -= 1;
        while (to < candles.length - 1 && dayOf(candles[to + 1].time) === lastDay) to += 1;
        const key = [symbol, interval, from, to, candles.length, candles.at(-1).volume, config.rows, config.valueArea, config.start].join('|');
        if (key !== profileCache.key) {
            const days = [];
            let current = null;
            for (let index = from; index <= to; index += 1) {
                const day = dayOf(candles[index].time);
                if (!current || current.day !== day) {
                    current = { day, first: index, last: index };
                    days.push(current);
                } else current.last = index;
            }
            for (const day of days) day.profile = computeProfile(candles.slice(day.first, day.last + 1), config.rows, config.valueArea);
            profileCache = { key, days };
        }
        const { plotWidth, plotHeight } = plotArea(width);
        const half = chart.timeScale().options().barSpacing / 2;
        clipPlot(plotWidth, plotHeight);
        profileCache.days.forEach((day, position) => {
            const profile = day.profile;
            const left = candleX(day.first);
            const right = candleX(day.last);
            if (!profile || left == null || right == null) return;
            const x = left - half;
            const span = right - left + half * 2;
            const maxWidth = span * (config.width / 100);
            if (x < plotWidth && x + span > 0) {
                profile.buckets.forEach((bucket, row) => {
                    const top = candleSeries.priceToCoordinate(profile.low + (row + 1) * profile.step);
                    const bottom = candleSeries.priceToCoordinate(profile.low + row * profile.step);
                    if (top == null || bottom == null) return;
                    const barHeight = Math.max(1, bottom - top - 1);
                    const upWidth = (bucket.up / profile.maxVolume) * maxWidth;
                    const downWidth = (bucket.down / profile.maxVolume) * maxWidth;
                    const alpha = Math.min(1, config.opacity * (profile.inValueArea.has(row) ? 1.6 : 0.8));
                    context.fillStyle = hexToRgba(config.upColor, alpha);
                    context.fillRect(x, top, upWidth, barHeight);
                    context.fillStyle = hexToRgba(config.downColor, alpha);
                    context.fillRect(x + upWidth, top, downWidth, barHeight);
                });
                context.strokeStyle = hexToRgba('#a0a5b0', 0.35);
                context.lineWidth = 1;
                strokeLine({ x, y: 0 }, { x, y: plotHeight }, { style: 'dotted' });
                const pocY = candleSeries.priceToCoordinate(profile.poc);
                if (config.showPoc && pocY != null) {
                    context.strokeStyle = config.pocColor;
                    strokeLine({ x, y: pocY }, { x: x + span, y: pocY }, { style: 'solid' });
                }
            }
            if (!config.extend) return;
            const next = profileCache.days[position + 1];
            const start = x + span;
            const nextRight = next ? candleX(next.last) : null;
            const end = next && nextRight != null ? nextRight + half : plotWidth;
            if (end <= start || start > plotWidth || end < 0) return;
            for (const [name, level, tone] of [['POC', profile.poc, config.pocColor], ['VAH', profile.vah, '#a0a5b0'], ['VAL', profile.val, '#a0a5b0']]) {
                const y = candleSeries.priceToCoordinate(level);
                if (y == null) continue;
                context.strokeStyle = hexToRgba(tone, 0.85);
                context.lineWidth = 1;
                strokeLine({ x: start, y }, { x: end, y }, { style: 'dashed' });
                const label = `${name} veille`;
                context.fillStyle = tone;
                context.fillText(label, Math.min(end, plotWidth) - context.measureText(label).width - 4, y - 3);
            }
        });
        context.restore();
        return null;
    };

    // ── Stacked imbalances, absorption and unfinished auctions: read from the footprint of closed candles ──
    let signalFlows = { owner: null, key: '', multiples: new Map(), byMultiple: new Map() };
    const signalResults = new Map();
    // Footprint rows of every closed candle covered by the trade feed, at the price step of the tool.
    const closedFlows = (tick) => {
        const { minutes, step, from } = footprint.state;
        const key = `${symbol}|${interval}|${step}`;
        // The feed replaces its map when it restarts: everything read from the former one is dropped.
        if (signalFlows.owner !== minutes || signalFlows.key !== key) {
            signalFlows = { owner: minutes, key, multiples: new Map(), byMultiple: new Map() };
            signalResults.clear();
        }
        let multiple = signalFlows.multiples.get(tick);
        if (!multiple) {
            multiple = tick > 0 ? Math.max(1, Math.round(tick / step)) : rowMultiple(candles.slice(-301, -1), step);
            // The automatic step is settled once, so the zones do not move while the chart is open.
            if (tick > 0 || candles.length > 30) signalFlows.multiples.set(tick, multiple);
        }
        let flows = signalFlows.byMultiple.get(multiple);
        if (!flows) {
            flows = new Map();
            signalFlows.byMultiple.set(multiple, flows);
        }
        const seconds = INTERVAL_SECONDS[interval] ?? 60;
        for (let index = candles.length - 2; index >= 0 && candles[index].time >= from; index -= 1) {
            const candle = candles[index];
            if (flows.has(candle.time)) continue;
            const rows = footprint.candleRows(candle.time, candle.time + seconds, multiple);
            if (rows.size === 0) continue;
            const flow = readRows(rows);
            if (isComplete(flow, candle.volume)) flows.set(candle.time, { rows, flow });
        }
        return { flows, rowSize: step * multiple };
    };
    // Computes a tool again only when a candle closes, when older trades arrive or when a setting changes.
    const signalsOf = (name, compute) => {
        const config = settings.indicators[name];
        const { flows, rowSize } = closedFlows(Math.max(0, Number(config.tick) || 0));
        const key = [flows.size, candles.length, candles[0].time, rowSize, JSON.stringify(config)].join('|');
        const known = signalResults.get(name);
        if (known?.key === key) return known.list;
        const closed = candles.slice(0, -1);
        const entries = [];
        closed.forEach((candle, index) => {
            const entry = flows.get(candle.time);
            if (entry) entries.push({ ...entry, candle, index });
        });
        const list = compute(entries, closed, rowSize, config);
        signalResults.set(name, { key, list });
        return list;
    };
    const stackZones = (entries, closed, rowSize, config) => entries.flatMap(({ rows, flow, index }) => findStacks(rows, flow, config).map((run) => {
        const zone = { side: run.side, bottom: run.low * rowSize, top: (run.high + 1) * rowSize, index };
        return { ...zone, end: zoneEnd(zone, closed, index, config.until) };
    }));
    const absorptions = (entries, closed, rowSize, config) => {
        const lookback = Math.max(5, Number(config.lookback) || 20);
        const confirm = Math.max(0, Number(config.confirm) || 0);
        return entries.flatMap(({ flow, candle, index }, position) => {
            const before = entries.slice(Math.max(0, position - lookback), position);
            if (before.length < 5 || index + confirm >= closed.length) return [];
            const usual = {
                bought: before.reduce((sum, entry) => sum + entry.flow.topBuy.volume, 0) / before.length,
                sold: before.reduce((sum, entry) => sum + entry.flow.topSell.volume, 0) / before.length
            };
            const following = closed.slice(index + 1, index + 1 + confirm);
            return findAbsorption(flow, usual, candle, rowSize, config.factor)
                .filter((signal) => absorptionHeld(signal, following, rowSize))
                .map((signal) => ({ ...signal, index, candle, bottom: signal.row * rowSize, top: (signal.row + 1) * rowSize, usd: signal.volume * (signal.row + 0.5) * rowSize }));
        });
    };
    const unfinishedLevels = (entries, closed, rowSize, config) => entries.flatMap(({ rows, flow, candle, index }) => {
        const ends = findUnfinished(rows, flow, config.minShare);
        const after = closed.slice(index + 1);
        return [
            ends.high && !after.some((item) => item.high >= candle.high) ? { side: 'high', price: candle.high, index } : null,
            ends.low && !after.some((item) => item.low <= candle.low) ? { side: 'low', price: candle.low, index } : null
        ].filter(Boolean);
    });
    const drawSignals = (width) => {
        const { stacks, absorption, unfinished } = settings.indicators;
        const note = (text) => overlayNote(`${width < 700 ? 'Order flow' : SIGNAL_KEYS.filter((name) => settings.indicators[name].enabled).map((name) => INDICATOR_DEFS[name].short).join(', ')} : ${text}`, width, 62);
        if (replay) return note('indisponible pendant le replay');
        if (!cryptoBase(symbol)) return note('disponible uniquement sur les cryptos (transactions gratuites)');
        const { step, from, loading } = footprint.state;
        if (!step || from == null || candles.length < 2 || !candlesReady()) return note('chargement des transactions…');
        if (!loading && candles.length > 8 && candles.at(-8).time < from) return note('trop peu de bougies couvertes par l’historique, choisis une unité de temps plus courte');
        const { plotWidth, plotHeight } = plotArea(width);
        const half = chart.timeScale().options().barSpacing / 2;
        const yOf = (price) => candleSeries.priceToCoordinate(price);
        clipPlot(plotWidth, plotHeight);
        if (stacks.enabled) {
            for (const zone of signalsOf('stacks', stackZones)) {
                if (zone.end != null && !stacks.showEnded) continue;
                const left = candleX(zone.index);
                const right = zone.end == null ? plotWidth : candleX(zone.end);
                const top = yOf(zone.top);
                const bottom = yOf(zone.bottom);
                if (left == null || right == null || top == null || bottom == null || right < 0 || left > plotWidth) continue;
                const tone = zone.side === 'buy' ? stacks.buyColor : stacks.sellColor;
                context.fillStyle = hexToRgba(tone, stacks.opacity * (zone.end == null ? 1 : 0.4));
                context.fillRect(left - half, top, right - left + half, Math.max(1, bottom - top));
                if (zone.end != null) continue;
                context.strokeStyle = hexToRgba(tone, 0.9);
                context.lineWidth = 1;
                context.strokeRect(left - half + 0.5, top, right - left + half + 2, Math.max(1, bottom - top));
            }
        }
        if (unfinished.enabled) {
            context.lineWidth = unfinished.width;
            for (const level of signalsOf('unfinished', unfinishedLevels)) {
                const x = candleX(level.index);
                const y = yOf(level.price);
                if (x == null || y == null || x > plotWidth) continue;
                context.strokeStyle = level.side === 'high' ? unfinished.highColor : unfinished.lowColor;
                strokeLine({ x: x - half, y }, { x: plotWidth, y }, { style: 'dotted' });
            }
        }
        if (absorption.enabled) {
            context.textAlign = 'center';
            for (const signal of signalsOf('absorption', absorptions)) {
                const x = candleX(signal.index);
                const top = yOf(signal.top);
                const bottom = yOf(signal.bottom);
                const extreme = yOf(signal.side === 'sell' ? signal.candle.low : signal.candle.high);
                if (x == null || top == null || bottom == null || extreme == null || x < -20 || x > plotWidth + 20) continue;
                const reach = Math.max(5, half);
                context.strokeStyle = signal.side === 'sell' ? absorption.buyColor : absorption.sellColor;
                context.fillStyle = context.strokeStyle;
                context.lineWidth = 2;
                context.strokeRect(x - reach, top, reach * 2, Math.max(2, bottom - top));
                // The arrow points to where the price was pushed back: up when sales were absorbed.
                const away = signal.side === 'sell' ? 1 : -1;
                context.beginPath();
                context.moveTo(x, extreme + away * 5);
                context.lineTo(x - 5, extreme + away * 13);
                context.lineTo(x + 5, extreme + away * 13);
                context.fill();
                if (absorption.showVolume) context.fillText(flowMoney(signal.usd), x, extreme + away * 13 + (away > 0 ? 12 : -4));
            }
            context.textAlign = 'left';
        }
        context.restore();
        if (loading) note('chargement de l’historique des transactions…');
        return null;
    };

    // ── Points of control of past sessions that the price never came back to ──
    const POC_PAGE = 1000;
    const POC_INTERVAL = 300;
    let pocHistory = { key: '', candles: [], loading: false, until: 0 };
    let pocCache = { key: '', list: [] };
    // Cryptos use their own five-minute candles, so the levels are the same on every timeframe.
    const loadPocHistory = async (base, sessions) => {
        const key = `${base}|${sessions}`;
        const stale = pocHistory.key === key && Date.now() > pocHistory.until;
        if (pocHistory.loading && pocHistory.key === key) return;
        if (pocHistory.key === key && !stale) return;
        const request = { key, candles: stale ? pocHistory.candles : [], loading: true, until: 0 };
        pocHistory = request;
        const start = (Math.floor(Date.now() / 86400000) - sessions - 2) * 86400000;
        const list = [];
        let failed = false;
        try {
            for (let time = start; time < Date.now(); ) {
                const response = await fetch(`https://api.binance.com/api/v3/klines?symbol=${base}USDT&interval=5m&limit=${POC_PAGE}&startTime=${time}`);
                if (!response.ok) throw new Error(`klines ${response.status}`);
                const rows = await response.json();
                if (pocHistory !== request) return;
                for (const row of rows) list.push({ time: row[0] / 1000, high: Number(row[2]), low: Number(row[3]), close: Number(row[4]), volume: Number(row[5]) });
                if (rows.length < POC_PAGE) break;
                time = rows.at(-1)[0] + 1;
            }
        } catch (error) {
            failed = true;
            console.error('Unable to load the past sessions:', error);
        }
        if (pocHistory !== request) return;
        pocHistory = { key, candles: failed ? request.candles : list, loading: false, until: Date.now() + (failed ? 60000 : POC_INTERVAL * 1000) };
    };
    const pocDay = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
    const drawNakedPoc = (width) => {
        const config = settings.indicators.nakedPoc;
        const note = (text) => overlayNote(`POC non retestés : ${text}`, width, 142);
        const sessions = Math.max(2, Math.min(60, Math.round(Number(config.sessions) || 20)));
        const base = replay || challenge ? null : cryptoBase(symbol);
        const last = candles.at(-1);
        if (!last) return null;
        if (base) loadPocHistory(base, sessions);
        else if ((INTERVAL_SECONDS[interval] ?? 86400) >= 86400) return note('choisis une unité de temps inférieure à 1 jour');
        const source = base ? pocHistory.candles : candles;
        if (source.length === 0) return note(pocHistory.loading ? 'chargement des séances passées…' : 'données indisponibles pour le moment');
        const key = [symbol, base ? '' : interval, source.length, source[0].time, source.at(-1).time, JSON.stringify(config)].join('|');
        if (key !== pocCache.key) {
            const shift = Number(config.start) * 3600;
            pocCache = { key, list: sessionPocs(source, (time) => Math.floor((time + nyOffset(time) - shift) / 86400)).slice(-sessions) };
        }
        // The latest candles may be newer than the history the levels come from.
        const edge = source.at(-1).time;
        let recent = candles.length;
        while (recent > 0 && candles[recent - 1].time >= edge) recent -= 1;
        const touched = (price) => {
            for (let index = recent; index < candles.length; index += 1) if (candles[index].low <= price && candles[index].high >= price) return candles[index].time;
            return null;
        };
        const { plotWidth, plotHeight } = plotArea(width);
        clipPlot(plotWidth, plotHeight);
        context.lineWidth = config.width;
        for (const level of pocCache.list) {
            const tested = level.tested ?? touched(level.price);
            if (tested != null && !config.showTested) continue;
            const y = candleSeries.priceToCoordinate(level.price);
            const start = Math.max(0, level.from < candles[0].time ? 0 : timeToX(level.from) ?? 0);
            const end = tested == null ? plotWidth : tested < candles[0].time ? null : timeToX(tested);
            if (y == null || end == null || end < 0 || start > plotWidth) continue;
            context.strokeStyle = hexToRgba(config.color, tested == null ? 0.95 : 0.4);
            strokeLine({ x: start, y }, { x: end, y }, { style: tested == null ? 'solid' : 'dotted' });
            if (tested != null) continue;
            const label = `POC ${pocDay.format(new Date(level.id * 86400000))} · ${formatQuote(level.price)}`;
            context.fillStyle = config.color;
            context.fillText(label, plotWidth - context.measureText(label).width - 6, y - 4);
        }
        context.restore();
        return null;
    };

    // Names and latest values of the two curves, written in their own pane.
    const drawCvdCompare = () => {
        const position = Object.keys(paneSeries).indexOf('cvdCompare') + 1;
        if (position === 0 || !cvdCompared) return;
        const config = settings.indicators.cvdCompare;
        const panes = chart.panes();
        let top = 16;
        for (let index = 0; index < position; index += 1) top += panes[index]?.getHeight?.() ?? 0;
        const { base, seconds } = cvdCompared;
        const text = !base ? 'CVD comptant / perpétuels : disponible uniquement sur les cryptos'
            : seconds < 60 ? 'CVD comptant / perpétuels : à partir de bougies de 1 minute'
            : perpetuals.missing ? `Pas de contrat perpétuel Binance pour ${base}`
            : cvdCompared.spot == null || cvdCompared.perpetual == null ? 'CVD comptant / perpétuels : chargement…' : null;
        if (text) {
            context.fillStyle = '#a0a5b0';
            context.fillText(text, 8, top);
            return;
        }
        const signed = (value) => `${value < 0 ? '−' : '+'}${formatVolume.format(Math.abs(value))} ${base}`;
        const spot = `Comptant ${signed(cvdCompared.spot)}`;
        context.fillStyle = config.spotColor;
        context.fillText(spot, 8, top);
        context.fillStyle = config.perpColor;
        context.fillText(`Perpétuels ${signed(cvdCompared.perpetual)}`, 20 + context.measureText(spot).width, top);
    };

    // ── Large aggressive orders as bubbles on the price chart ──
    let bigCache = { key: '', list: [] };
    // Thresholds of the bubbles for the crypto on screen; null while the comparison of volumes loads.
    const bigThresholds = () => {
        const config = settings.indicators.bigTrades;
        const base = cryptoBase(symbol);
        const factor = config.perSymbol && base ? loadVolumeFactor(base) : 1;
        if (factor == null) return null;
        return {
            factor,
            min: Number(config.min) > 0 ? Math.max(BIG_TRADE_FLOOR, scaledThreshold(config.min, factor)) : 0,
            huge: Number(config.huge) > 0 ? scaledThreshold(config.huge, factor) : 0
        };
    };
    let bigAlertTime = Date.now() / 1000;
    let bigAlertVersion = -1;
    let bigAlertNote = null;
    const drawBigTrades = (width) => {
        const config = settings.indicators.bigTrades;
        if (replay) return overlayNote('Bulles : indisponibles pendant le replay', width, 106);
        if (!cryptoBase(symbol)) return overlayNote('Bulles : disponibles uniquement sur les cryptos (transactions gratuites)', width, 106);
        const visible = visibleIndexes();
        if (!visible) return null;
        const { from, loading, version } = footprint.state;
        if (from == null) return overlayNote('Bulles : chargement des transactions…', width, 106);
        const seconds = INTERVAL_SECONDS[interval] ?? 60;
        const [first, last] = visible;
        const start = candles[first].time;
        const end = candles[last].time + seconds;
        const limits = bigThresholds();
        if (!limits) return overlayNote('Bulles : calcul du seuil pour cette crypto…', width, 106);
        const min = limits.min;
        if (config.alert && limits.huge > 0 && version !== bigAlertVersion) {
            bigAlertVersion = version;
            const all = footprint.bigTrades();
            let newest = bigAlertTime;
            for (let position = all.length - 1; position >= 0 && all[position][0] > bigAlertTime; position -= 1) {
                const trade = all[position];
                if (trade[0] > newest) newest = trade[0];
                if (trade[2] < limits.huge || trade[0] < Date.now() / 1000 - 30) continue;
                alertBeep(trade[3] === 0);
                bigAlertNote = { text: `${trade[3] === 1 ? 'Vente agressive' : 'Achat agressif'} de ${flowMoney(trade[2])} à ${formatQuote(trade[1])}`, until: Date.now() + 8000 };
            }
            bigAlertTime = newest;
        }
        const key = [version, start, end, min, config.count].join('|');
        if (key !== bigCache.key) {
            bigCache = { key, list: selectBigTrades(footprint.bigTrades(), start, end, min, min > 0 ? 600 : Math.max(10, Number(config.count) || 120)) };
        }
        const list = bigCache.list;
        const { plotWidth, plotHeight } = plotArea(width);
        if (list.length === 0) {
            return overlayNote(loading ? 'Bulles : chargement de l’historique des transactions…' : end <= from ? 'Bulles : aucune transaction chargée sur cette période' : 'Bulles : aucun ordre de cette taille sur la période affichée', width, 106);
        }
        const spacing = chart.timeScale().options().barSpacing;
        // Sizes follow the order itself, not the busiest order on screen: ×10 in dollars adds the same radius everywhere.
        const reference = Math.max(BIG_TRADE_FLOOR, min > 0 ? min : list[list.length - 1][2]);
        const huge = limits.huge;
        const scale = Math.max(0.25, (Number(config.scale) || 100) / 100);
        clipPlot(plotWidth, plotHeight);
        context.textAlign = 'center';
        context.lineWidth = 1;
        let index = first;
        const ordered = list.length > 1 ? [...list].sort((a, b) => a[0] - b[0]) : list;
        const placed = [];
        for (const trade of ordered) {
            while (index < last && candles[index + 1].time <= trade[0]) index += 1;
            const base = candleX(index);
            const y = candleSeries.priceToCoordinate(trade[1]);
            if (base == null || y == null) continue;
            const inside = Math.max(0, Math.min(0.999, (trade[0] - candles[index].time) / seconds));
            placed.push({ x: base + (inside - 0.5) * spacing, y, usd: trade[2], sell: trade[3] === 1, radius: Math.min(32, 5 + 8 * Math.log10(Math.max(1, trade[2] / reference))) * scale });
        }
        // Largest first, so a small bubble is never hidden under a big one.
        placed.sort((a, b) => b.radius - a.radius);
        for (const bubble of placed) {
            const tone = bubble.sell ? config.sellColor : config.buyColor;
            context.beginPath();
            context.arc(bubble.x, bubble.y, bubble.radius, 0, Math.PI * 2);
            context.fillStyle = hexToRgba(tone, config.opacity);
            context.fill();
            context.strokeStyle = tone;
            context.stroke();
            if (huge > 0 && bubble.usd >= huge) {
                context.beginPath();
                context.arc(bubble.x, bubble.y, bubble.radius + 3, 0, Math.PI * 2);
                context.lineWidth = 2;
                context.stroke();
                context.lineWidth = 1;
            }
        }
        if (config.showLabels) {
            context.font = '700 10px Inter, system-ui, sans-serif';
            context.fillStyle = '#ffffff';
            for (const bubble of placed) {
                if (bubble.radius < 10) continue;
                context.fillText(flowMoney(bubble.usd), bubble.x, bubble.y + 3.5);
            }
        }
        context.restore();
        context.textAlign = 'left';
        if (min > 0 && limits.factor < 1) {
            context.fillStyle = '#a0a5b0';
            context.fillText(`Bulles ≥ ${flowMoney(min)} (seuil adapté à cette crypto)`, 8, plotHeight - 22);
        }
        if (bigAlertNote && Date.now() < bigAlertNote.until) {
            context.font = '700 12px Inter, system-ui, sans-serif';
            context.fillStyle = '#fde68a';
            context.fillText(bigAlertNote.text, width / 2 - context.measureText(bigAlertNote.text).width / 2, 124);
            context.font = '11px Inter, system-ui, sans-serif';
        }
        if (loading) overlayNote('Bulles : chargement de l’historique des transactions…', width, 106);
        return null;
    };

    // ── Order book ladder, in its own pane beside the chart ──
    const bookPane = document.createElement('aside');
    bookPane.className = 'book-pane';
    bookPane.hidden = true;
    bookPane.setAttribute('aria-label', 'Carnet d’ordres');
    const bookHead = document.createElement('div');
    bookHead.className = 'book-pane__head';
    for (const title of ['Prix', 'Taille', 'Cumul']) {
        const cell = document.createElement('span');
        cell.textContent = title;
        bookHead.append(cell);
    }
    const bookCanvas = document.createElement('canvas');
    const bookClose = document.createElement('button');
    bookClose.type = 'button';
    bookClose.className = 'gex-pane__close';
    bookClose.textContent = '×';
    bookClose.title = 'Masquer le carnet d’ordres';
    bookClose.setAttribute('aria-label', 'Masquer le carnet d’ordres');
    bookClose.addEventListener('click', () => setIndicatorEnabled('orderBook', false));
    bookPane.append(bookHead, bookCanvas, bookClose, popButton('gex-pane__close book-pane__pop', 'book', 340, 820));
    chartHost.parentElement.after(bookPane);
    let bookKey = '';
    let bookRows = [];
    const bookAmount = (level, unit) => {
        if (unit === 'usd') return flowMoneyShort(level.usd);
        const value = level.quantity;
        return (value >= 1000 ? `${(value / 1000).toFixed(1)} k` : value >= 10 ? value.toFixed(1) : value.toFixed(3)).replace('.', ',');
    };
    const flowMoneyShort = (value) => (value >= 1e6 ? `${(value / 1e6).toFixed(2)} M` : value >= 1e3 ? `${(value / 1e3).toFixed(value >= 1e5 ? 0 : 1)} k` : String(Math.round(value))).replace('.', ',');
    const bookRowAt = (event) => {
        const y = event.clientY - bookCanvas.getBoundingClientRect().top;
        return bookRows.find((row) => y >= row.top && y < row.top + row.height) ?? null;
    };
    // A click on a level proposes a limit order there: a buy on the bid side, a sell on the ask side.
    const bookOrder = document.createElement('div');
    bookOrder.className = 'book-pane__order';
    bookOrder.hidden = true;
    const bookOrderSend = document.createElement('button');
    bookOrderSend.type = 'button';
    bookOrderSend.className = 'book-pane__send';
    bookOrderSend.dataset.noTranslate = '';
    const bookOrderCancel = document.createElement('button');
    bookOrderCancel.type = 'button';
    bookOrderCancel.className = 'book-pane__cancel';
    bookOrderCancel.textContent = '×';
    bookOrderCancel.title = 'Annuler';
    bookOrderCancel.setAttribute('aria-label', 'Annuler');
    bookOrder.append(bookOrderSend, bookOrderCancel);
    bookPane.append(bookOrder);
    let bookChoice = null;
    bookOrderCancel.addEventListener('click', () => {
        bookOrder.hidden = true;
    });
    bookOrderSend.addEventListener('click', () => {
        bookOrder.hidden = true;
        if (bookChoice) onLimitOrder?.(bookChoice.side, bookChoice.price, symbol);
    });
    bookCanvas.addEventListener('click', (event) => {
        const row = bookRowAt(event);
        if (!row || !onLimitOrder || !settings.indicators.orderBook.clickOrders) {
            bookOrder.hidden = true;
            return;
        }
        bookChoice = { side: row.side, price: row.price };
        bookOrderSend.textContent = `${row.side === 'short' ? 'Sell' : 'Buy'} limit · ${formatQuote(row.price)}`;
        bookOrderSend.dataset.side = row.side;
        bookOrder.style.top = `${Math.max(0, Math.min(bookCanvas.clientHeight - 30, row.top - 4)) + bookCanvas.offsetTop}px`;
        bookOrder.hidden = false;
    });
    bookCanvas.addEventListener('mousemove', (event) => {
        const row = bookRowAt(event);
        const title = row ? `${formatQuote(row.price)} · ${flowMoney(row.usd)} · ${row.distance >= 0 ? '+' : '−'}${Math.abs(row.distance).toFixed(2).replace('.', ',')} % du prix${row.wall ? ' · gros mur' : ''}` : '';
        if (bookCanvas.title !== title) bookCanvas.title = title;
        bookCanvas.style.cursor = row && onLimitOrder && settings.indicators.orderBook.clickOrders ? 'pointer' : '';
    });
    const drawBook = () => {
        const config = settings.indicators.orderBook;
        const wanted = `${Math.max(180, Number(config.width) || 250)}px`;
        if (bookPane.style.width !== wanted) bookPane.style.width = wanted;
        const paneWidth = bookCanvas.clientWidth;
        const paneHeight = bookCanvas.clientHeight;
        if (!paneWidth || !paneHeight) return;
        const ratio = window.devicePixelRatio || 1;
        const crypto = replay ? null : cryptoBase(symbol);
        const limits = config.showTape && crypto ? bigThresholds() : null;
        const key = [book.state.version, book.state.status, paneWidth, paneHeight, ratio, JSON.stringify(config), symbol, crypto, settings.chart.background, config.showTape ? footprint.state.version : 0, limits?.min].join('|');
        if (key === bookKey) return;
        bookKey = key;
        bookRows = [];
        if (bookCanvas.width !== Math.round(paneWidth * ratio) || bookCanvas.height !== Math.round(paneHeight * ratio)) {
            bookCanvas.width = Math.round(paneWidth * ratio);
            bookCanvas.height = Math.round(paneHeight * ratio);
        }
        const g = bookCanvas.getContext('2d');
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.clearRect(0, 0, paneWidth, paneHeight);
        const text = getComputedStyle(chartHost).color;
        const note = (message) => {
            g.font = '11px Inter, system-ui, sans-serif';
            g.fillStyle = '#a0a5b0';
            g.textAlign = 'center';
            g.fillText(message, paneWidth / 2, paneHeight / 2);
        };
        if (replay) return note('Carnet indisponible en replay');
        if (!crypto) return note('Carnet : cryptos uniquement');
        // The lower third lists the latest large trades, when asked for.
        const tapeHeight = config.showTape ? Math.max(60, Math.floor(paneHeight * 0.3)) : 0;
        const ladderHeight = paneHeight - tapeHeight;
        const middle = 28;
        const most = solo === 'book' ? 400 : Number(config.rows) || 18;
        const rows = Math.max(1, Math.min(most, Math.floor((ladderHeight - middle) / 2 / 13)));
        const ladder = book.ladder(Math.max(0, Number(config.group) || 0), rows);
        if (!ladder) return note('Carnet : connexion…');
        const rowHeight = Math.min(22, (ladderHeight - middle) / 2 / rows);
        const centre = ladderHeight / 2;
        const size = Math.max(9, Math.min(12, Math.floor(rowHeight - 3)));
        const measure = (level) => (config.unit === 'usd' ? level.usd : level.quantity);
        const mid = (ladder.bid + ladder.ask) / 2;
        let peak = 0;
        let total = 0;
        for (const side of [ladder.bids, ladder.asks]) {
            let running = 0;
            for (const level of side) {
                running += measure(level);
                level.running = running;
                if (measure(level) > peak) peak = measure(level);
            }
            if (running > total) total = running;
        }
        // A wall is a level several times larger than the usual one.
        const sorted = [...ladder.bids, ...ladder.asks].map(measure).sort((first, second) => first - second);
        const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
        const wallFactor = Math.max(0, Number(config.wallFactor) || 0);
        const drawSide = (levels, tone, direction) => {
            levels.forEach((level, order) => {
                const top = direction < 0 ? centre - middle / 2 - (order + 1) * rowHeight : centre + middle / 2 + order * rowHeight;
                const wall = wallFactor > 0 && median > 0 && measure(level) >= median * wallFactor;
                bookRows.push({ top, height: rowHeight, price: level.price, usd: level.usd, side: direction < 0 ? 'short' : 'long', distance: (level.price / mid - 1) * 100, wall });
                g.fillStyle = hexToRgba(tone, 0.1);
                g.fillRect(paneWidth * (1 - level.running / total), top, paneWidth * (level.running / total), rowHeight - 1);
                g.fillStyle = hexToRgba(tone, wall ? 0.62 : 0.34);
                g.fillRect(paneWidth * (1 - measure(level) / peak), top, paneWidth * (measure(level) / peak), rowHeight - 1);
                if (wall) {
                    g.fillStyle = tone;
                    g.fillRect(0, top, 3, rowHeight - 1);
                }
                const baseline = top + rowHeight / 2 + size * 0.36;
                g.font = `${wall ? '700 ' : ''}${size}px Inter, system-ui, sans-serif`;
                g.textAlign = 'left';
                g.fillStyle = tone;
                g.fillText(formatQuote(level.price), 8, baseline);
                g.textAlign = 'right';
                g.fillStyle = wall ? '#ffffff' : text;
                g.fillText(bookAmount(level, config.unit), paneWidth * 0.68, baseline);
                g.font = `${size}px Inter, system-ui, sans-serif`;
                g.fillStyle = '#a0a5b0';
                g.fillText(bookAmount({ usd: level.running, quantity: level.running }, config.unit), paneWidth - 8, baseline);
            });
        };
        drawSide(ladder.asks, config.askColor, -1);
        drawSide(ladder.bids, config.bidColor, 1);
        const spread = ladder.ask - ladder.bid;
        g.font = '700 13px Inter, system-ui, sans-serif';
        g.textAlign = 'left';
        g.fillStyle = text;
        g.fillText(formatQuote(mid), 8, centre + 5);
        g.font = '11px Inter, system-ui, sans-serif';
        g.textAlign = 'right';
        g.fillStyle = '#a0a5b0';
        g.fillText(`Écart ${formatQuote(spread)} · ${((spread / ladder.bid) * 100).toFixed(3).replace('.', ',')} %`, paneWidth - 8, centre + 4);
        if (tapeHeight > 0) {
            const floor = limits ? limits.min || scaledThreshold(100000, limits.factor) : null;
            g.fillStyle = hexToRgba('#a0a5b0', 0.25);
            g.fillRect(0, ladderHeight, paneWidth, 1);
            g.font = '10px Inter, system-ui, sans-serif';
            g.textAlign = 'left';
            g.fillStyle = '#a0a5b0';
            g.fillText(floor == null ? 'Transactions : chargement…' : `Transactions ≥ ${flowMoney(floor)}`, 8, ladderHeight + 13);
            if (floor != null) {
                const all = footprint.bigTrades();
                const lines = Math.floor((tapeHeight - 18) / 14);
                let line = 0;
                for (let index = all.length - 1; index >= 0 && line < lines; index -= 1) {
                    const trade = all[index];
                    if (trade[2] < floor) continue;
                    const baseline = ladderHeight + 28 + line * 14;
                    const tone = trade[3] === 1 ? config.askColor : config.bidColor;
                    g.font = '11px Inter, system-ui, sans-serif';
                    g.textAlign = 'left';
                    g.fillStyle = '#a0a5b0';
                    g.fillText(clockOf(trade[0], true), 8, baseline);
                    g.fillStyle = tone;
                    g.textAlign = 'right';
                    g.fillText(formatQuote(trade[1]), paneWidth * 0.68, baseline);
                    g.font = `${trade[2] >= floor * 5 ? '700 ' : ''}11px Inter, system-ui, sans-serif`;
                    g.fillText(flowMoney(trade[2]), paneWidth - 8, baseline);
                    line += 1;
                }
                if (line === 0) {
                    g.textAlign = 'left';
                    g.fillStyle = '#a0a5b0';
                    g.fillText(footprint.state.loading ? 'chargement…' : 'aucune pour le moment', 8, ladderHeight + 28);
                }
            }
        }
        return null;
    };

    // ── Per-candle table: volume, delta, highest and lowest running delta ──
    let statsCache = { key: '', rows: new Map() };
    const statNumber = (value) => {
        const size = Math.abs(value);
        return (size >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : size >= 1000 ? `${(value / 1000).toFixed(1)}k` : size >= 10 ? value.toFixed(0) : value.toFixed(2)).replace('.', ',');
    };
    const drawBarStats = (width) => {
        const config = settings.indicators.barStats;
        const visible = visibleIndexes();
        if (!visible) return null;
        const { plotWidth, plotHeight } = plotArea(width);
        const size = Math.max(8, Number(config.fontSize) || 10);
        const rowHeight = size + 4;
        const labels = ['Vol', 'Delta', 'Δ max', 'Δ min'];
        const top = plotHeight - labels.length * rowHeight - 4;
        const gutter = 40;
        context.save();
        context.beginPath();
        context.rect(0, top, plotWidth, plotHeight - top);
        context.clip();
        context.fillStyle = hexToRgba(settings.chart.background ?? '#101216', 0.86);
        context.fillRect(0, top, plotWidth, plotHeight - top);
        context.font = `${size}px Inter, system-ui, sans-serif`;
        context.textAlign = 'left';
        context.fillStyle = '#a0a5b0';
        labels.forEach((label, row) => context.fillText(label, 4, top + (row + 1) * rowHeight - 2));
        const spacing = chart.timeScale().options().barSpacing;
        if (spacing < size * 3.4) {
            context.fillText('zoome pour lire les valeurs de chaque bougie', gutter + 8, top + rowHeight * 2);
            context.restore();
            return null;
        }
        const seconds = INTERVAL_SECONDS[interval] ?? 86400;
        const withTrades = !replay && cryptoBase(symbol) && seconds <= 900;
        const key = [symbol, interval, withTrades ? footprint.state.version : 0].join('|');
        if (key !== statsCache.key) statsCache = { key, rows: new Map() };
        context.textAlign = 'center';
        for (let index = visible[0]; index <= visible[1]; index += 1) {
            const x = candleX(index);
            if (x == null || x < gutter + spacing / 2 || x > plotWidth) continue;
            const candle = candles[index];
            const delta = candleDelta(candle);
            let extremes = null;
            if (withTrades) {
                // The last candle keeps moving: it is read again at each change of the feed.
                extremes = index === candles.length - 1 ? null : statsCache.rows.get(candle.time);
                if (extremes === undefined || extremes === null) {
                    extremes = deltaExtremes(footprint.state.seconds, candle.time, candle.time + seconds);
                    statsCache.rows.set(candle.time, extremes ?? false);
                }
            }
            const price = candle.close || 1;
            const cells = [
                [statNumber(candle.volume ?? 0), '#d2d5dc'],
                delta == null ? ['—', '#a0a5b0'] : [statNumber(delta), delta >= 0 ? config.upColor : config.downColor],
                extremes ? [statNumber(extremes.max / price), config.upColor] : ['—', '#a0a5b0'],
                extremes ? [statNumber(extremes.min / price), config.downColor] : ['—', '#a0a5b0']
            ];
            cells.forEach(([value, tone], row) => {
                context.fillStyle = tone;
                context.fillText(value, x, top + (row + 1) * rowHeight - 2);
            });
        }
        context.restore();
        return null;
    };

    // ── Point of control and value area as they build up during the session ──
    let developingCache = { key: '', start: 0, values: [] };
    // Price alerts of this symbol: a dashed amber line with a bell at their level.
    const drawAlerts = (width) => {
        const mine = readAlerts().filter((alert) => alert.symbol === symbol);
        if (mine.length === 0 || candles.length === 0) return;
        const { plotWidth, plotHeight } = plotArea(width);
        clipPlot(plotWidth, plotHeight);
        context.font = '11px Inter, system-ui, sans-serif';
        context.textAlign = 'left';
        for (const alert of mine) {
            const y = candleSeries.priceToCoordinate(alert.price);
            if (y == null) continue;
            context.strokeStyle = '#f59e0b';
            context.lineWidth = 1;
            context.setLineDash([2, 4]);
            context.beginPath();
            context.moveTo(0, Math.round(y) + 0.5);
            context.lineTo(plotWidth, Math.round(y) + 0.5);
            context.stroke();
            const label = `Alerte ${alert.direction === 'above' ? '≥' : '≤'} ${formatQuote(alert.price)}`;
            const labelWidth = context.measureText(label).width + 10;
            context.fillStyle = 'rgba(245, 158, 11, 0.9)';
            context.fillRect(8, y - 16, labelWidth, 15);
            context.fillStyle = '#111827';
            context.fillText(label, 13, y - 5);
        }
        context.setLineDash([]);
        context.restore();
    };
    // Exercise mode: the part revealed after the answer is shaded, and the entry, stop and target are drawn as levels.
    const drawChallenge = (width) => {
        if (candles.length === 0) return;
        const { plotWidth, plotHeight } = plotArea(width);
        clipPlot(plotWidth, plotHeight);
        const startX = challenge.from != null && candles.length >= challenge.from ? candleX(challenge.from - 0.5) : null;
        if (startX != null) {
            context.fillStyle = 'rgba(148, 163, 184, 0.09)';
            context.fillRect(startX, 0, plotWidth - startX, plotHeight);
            context.strokeStyle = 'rgba(148, 163, 184, 0.6)';
            context.setLineDash([3, 3]);
            context.lineWidth = 1;
            context.beginPath();
            context.moveTo(Math.round(startX) + 0.5, 0);
            context.lineTo(Math.round(startX) + 0.5, plotHeight);
            context.stroke();
        }
        const tones = { up: '#22c55e', down: '#ef4444', flat: '#94a3b8' };
        const lineStart = Math.max(0, candleX((challenge.from ?? candles.length) - 1) ?? 0);
        context.font = '11px Inter, system-ui, sans-serif';
        context.textAlign = 'right';
        for (const line of challenge.lines) {
            const y = candleSeries.priceToCoordinate(line.price);
            if (y == null) continue;
            context.strokeStyle = context.fillStyle = tones[line.tone];
            context.setLineDash([6, 4]);
            context.lineWidth = 1.4;
            context.beginPath();
            context.moveTo(lineStart, Math.round(y) + 0.5);
            context.lineTo(plotWidth, Math.round(y) + 0.5);
            context.stroke();
            context.fillText(formatQuote(line.price), plotWidth - 6, y - 5);
        }
        context.setLineDash([]);
        context.textAlign = 'left';
        context.restore();
    };
    const drawDevelopingVa = (width) => {
        const config = settings.indicators.developingVa;
        if ((INTERVAL_SECONDS[interval] ?? 86400) >= 86400) return overlayNote('POC / VA en cours : choisis une unité de temps inférieure à 1 jour', width, 122);
        const visible = visibleIndexes();
        if (!visible) return null;
        let start = visible[0];
        const day = Math.floor(candles[start].time / 86400);
        while (start > 0 && Math.floor(candles[start - 1].time / 86400) === day) start -= 1;
        const last = candles[visible[1]];
        const key = [symbol, interval, start, visible[1], last.time, last.volume, config.valueArea].join('|');
        if (key !== developingCache.key) {
            developingCache = { key, start, values: developingValue(candles.slice(start, visible[1] + 1), Math.min(0.95, Math.max(0.4, (Number(config.valueArea) || 70) / 100))) };
        }
        const { plotWidth, plotHeight } = plotArea(width);
        clipPlot(plotWidth, plotHeight);
        context.lineWidth = Number(config.width) || 1.5;
        for (const [field, tone] of [['high', config.vaColor], ['low', config.vaColor], ['poc', config.pocColor]]) {
            context.beginPath();
            let previousDay = null;
            let previousY = null;
            developingCache.values.forEach((value, offset) => {
                const index = developingCache.start + offset;
                if (!value || index < visible[0] - 1) return;
                const x = candleX(index);
                const y = candleSeries.priceToCoordinate(value[field]);
                if (x == null || y == null) return;
                const currentDay = Math.floor(candles[index].time / 86400);
                if (currentDay !== previousDay || previousY == null) context.moveTo(x, y);
                else {
                    // Steps, not slopes: a level holds until the candle that moves it.
                    context.lineTo(x, previousY);
                    context.lineTo(x, y);
                }
                previousDay = currentDay;
                previousY = y;
            });
            context.strokeStyle = tone;
            context.stroke();
        }
        context.restore();
        return null;
    };

    // ── Market profile (TPO) of each session ──
    let tpoCache = { key: '', days: [] };
    const drawTpo = (width) => {
        const config = settings.indicators.tpo;
        const period = Number(config.period) * 60;
        if ((INTERVAL_SECONDS[interval] ?? 86400) > period) return overlayNote(`Market profile : choisis une unité de temps de ${config.period} minutes ou moins`, width, 92);
        const visible = visibleIndexes();
        if (!visible) return null;
        const shift = Number(config.start) * 3600;
        const local = (time) => time + nyOffset(time) - shift;
        const dayOf = (time) => Math.floor(local(time) / 86400);
        let [from, to] = visible;
        const firstDay = dayOf(candles[from].time);
        const lastDay = dayOf(candles[to].time);
        if (lastDay - firstDay > 30) return overlayNote('Market profile : zoome pour afficher moins de 30 séances', width, 92);
        while (from > 0 && dayOf(candles[from - 1].time) === firstDay) from -= 1;
        while (to < candles.length - 1 && dayOf(candles[to + 1].time) === lastDay) to += 1;
        const last = candles.at(-1);
        const key = [symbol, interval, from, to, candles.length, last.high, last.low, config.rows, config.valueArea, config.start, config.period].join('|');
        if (key !== tpoCache.key) {
            const days = [];
            let current = null;
            for (let index = from; index <= to; index += 1) {
                const candle = candles[index];
                const day = dayOf(candle.time);
                if (!current || current.day !== day) {
                    current = { day, first: index, last: index, high: candle.high, low: candle.low };
                    days.push(current);
                } else {
                    current.last = index;
                    if (candle.high > current.high) current.high = candle.high;
                    if (candle.low < current.low) current.low = candle.low;
                }
            }
            // One level height for every session on screen, taken from the median range, so the profiles compare.
            const ranges = days.map((day) => day.high - day.low).filter((range) => range > 0).sort((a, b) => a - b);
            const step = tpoStep(ranges[Math.floor(ranges.length / 2)] ?? 0, config.rows);
            const initialSlots = Math.max(1, Math.round(3600 / period));
            for (const day of days) {
                const bars = [];
                for (let index = day.first; index <= day.last; index += 1) {
                    const candle = candles[index];
                    bars.push({ high: candle.high, low: candle.low, open: candle.open, slot: Math.floor((local(candle.time) - day.day * 86400) / period) });
                }
                day.profile = computeTpo(bars, step, config.valueArea, initialSlots);
            }
            tpoCache = { key, days };
        }
        const { plotWidth, plotHeight } = plotArea(width);
        const half = chart.timeScale().options().barSpacing / 2;
        clipPlot(plotWidth, plotHeight);
        context.font = '10px Inter, system-ui, sans-serif';
        context.textAlign = 'center';
        tpoCache.days.forEach((day, position) => {
            const profile = day.profile;
            const left = candleX(day.first);
            const right = candleX(day.last);
            if (!profile || left == null || right == null) return;
            const x = left - half;
            const span = right - left + half * 2;
            if (x < plotWidth && x + span > 0) {
                const column = Math.min(11, (span * (config.width / 100)) / profile.maxCount);
                profile.rows.forEach((slots, row) => {
                    if (slots.length === 0) return;
                    const top = candleSeries.priceToCoordinate(profile.base + (row + 1) * profile.step);
                    const bottom = candleSeries.priceToCoordinate(profile.base + row * profile.step);
                    if (top == null || bottom == null || bottom < 0 || top > plotHeight) return;
                    const height = bottom - top;
                    const tone = row === profile.pocRow ? config.pocColor
                        : config.showSingles && slots.length === 1 ? config.singleColor
                            : row >= profile.vaLow && row <= profile.vaHigh ? config.valueColor : config.color;
                    if (column >= 7 && height >= 9) {
                        // Enough room: one letter per period, A for the first period of the session.
                        context.fillStyle = hexToRgba(tone, config.opacity);
                        slots.forEach((slot, order) => context.fillText(TPO_LETTERS[slot % TPO_LETTERS.length], x + (order + 0.5) * column, top + height / 2 + 3.5));
                    } else {
                        context.fillStyle = hexToRgba(tone, config.opacity * 0.6);
                        context.fillRect(x, top, Math.max(1, slots.length * column), Math.max(1, height - 1));
                    }
                });
                context.strokeStyle = hexToRgba('#a0a5b0', 0.35);
                context.lineWidth = 1;
                strokeLine({ x, y: 0 }, { x, y: plotHeight }, { style: 'dotted' });
                if (config.showInitial) {
                    const high = candleSeries.priceToCoordinate(profile.initialHigh);
                    const low = candleSeries.priceToCoordinate(profile.initialLow);
                    const open = candleSeries.priceToCoordinate(profile.open);
                    if (high != null && low != null) {
                        context.fillStyle = config.initialColor;
                        context.fillRect(x - 3, high, 2, Math.max(1, low - high));
                    }
                    if (open != null) {
                        context.fillStyle = config.initialColor;
                        context.beginPath();
                        context.moveTo(x - 9, open - 4);
                        context.lineTo(x - 9, open + 4);
                        context.lineTo(x - 3, open);
                        context.closePath();
                        context.fill();
                    }
                }
            }
            if (!config.extend) return;
            const next = tpoCache.days[position + 1];
            const start = x + span;
            const nextRight = next ? candleX(next.last) : null;
            const end = next && nextRight != null ? nextRight + half : plotWidth;
            if (end <= start || start > plotWidth || end < 0) return;
            context.textAlign = 'left';
            for (const [name, level, tone] of [['TPO POC', profile.poc, config.pocColor], ['TPO VAH', profile.vah, config.valueColor], ['TPO VAL', profile.val, config.valueColor]]) {
                const y = candleSeries.priceToCoordinate(level);
                if (y == null) continue;
                context.strokeStyle = hexToRgba(tone, 0.85);
                context.lineWidth = 1;
                strokeLine({ x: start, y }, { x: end, y }, { style: 'dashed' });
                context.fillStyle = tone;
                context.fillText(name, Math.min(end, plotWidth) - context.measureText(name).width - 4, y - 3);
            }
            context.textAlign = 'center';
        });
        context.restore();
        return null;
    };

    // ── GEX: gamma exposure per strike, in its own pane beside the chart (same price axis) ──
    const GEX_SCOPE_NAMES = { near: 'échéance la plus proche', week: '7 prochains jours', month: '31 prochains jours', all: 'toutes les échéances' };
    const gexPane = document.createElement('aside');
    gexPane.className = 'gex-pane';
    gexPane.hidden = true;
    gexPane.setAttribute('aria-label', 'Exposition gamma par prix d’exercice');
    const gexCanvas = document.createElement('canvas');
    const gexClose = document.createElement('button');
    gexClose.type = 'button';
    gexClose.className = 'gex-pane__close';
    gexClose.textContent = '×';
    gexClose.title = 'Masquer le GEX';
    gexClose.setAttribute('aria-label', 'Masquer le GEX');
    gexClose.addEventListener('click', () => setIndicatorEnabled('gex', false));
    gexPane.append(gexCanvas, gexClose);
    chartHost.parentElement.after(gexPane);
    let gexState = { currency: null, scope: null, data: null, loadedAt: 0, loading: false, failed: false };
    const drawGex = (width) => {
        const config = settings.indicators.gex;
        const wanted = `${Math.max(160, Number(config.width) || 240)}px`;
        if (gexPane.style.width !== wanted) gexPane.style.width = wanted;
        const paneWidth = gexPane.clientWidth;
        const paneHeight = gexPane.clientHeight;
        if (!paneWidth || !paneHeight) return null;
        const ratio = window.devicePixelRatio || 1;
        if (gexCanvas.width !== Math.round(paneWidth * ratio) || gexCanvas.height !== Math.round(paneHeight * ratio)) {
            gexCanvas.width = Math.round(paneWidth * ratio);
            gexCanvas.height = Math.round(paneHeight * ratio);
        }
        const pen = gexCanvas.getContext('2d');
        pen.setTransform(ratio, 0, 0, ratio, 0, 0);
        pen.clearRect(0, 0, paneWidth, paneHeight);
        pen.font = '11px Inter, system-ui, sans-serif';
        const base = cryptoBase(symbol);
        const write = (text, x, y, tone = '#a0a5b0', align = 'left') => {
            pen.fillStyle = tone;
            pen.textAlign = align;
            pen.fillText(text, x, y);
            pen.textAlign = 'left';
        };
        write(`GEX · ${base ?? symbol}`, 8, 16, '#e6e8ed');
        if (!OPTION_CURRENCIES.includes(base)) return write('BTC et ETH uniquement (options Deribit)', 8, 36);
        if (gexState.currency !== base || gexState.scope !== config.expiry) gexState = { currency: base, scope: config.expiry, data: null, loadedAt: 0, loading: false, failed: false };
        if (!gexState.loading && Date.now() - gexState.loadedAt > 60000) {
            const target = gexState;
            target.loading = true;
            target.loadedAt = Date.now();
            loadOptionChain(base).then((chain) => {
                target.data = computeGex(chain, target.scope);
                target.failed = false;
            }).catch((error) => {
                console.error('Unable to load the option chain:', error);
                target.failed = true;
            }).finally(() => {
                target.loading = false;
            });
        }
        const gex = gexState.data;
        write(GEX_SCOPE_NAMES[config.expiry] ?? '', 8, 30);
        if (!gex) return write(gexState.failed ? 'Deribit ne répond pas, nouvel essai dans une minute' : 'Chargement des options…', 8, 50);
        const largest = gex.rows.reduce((max, row) => Math.max(max, row.call, -row.put), 0);
        if (!(largest > 0)) return write('Aucune position ouverte sur ces échéances', 8, 50);
        const { plotWidth, plotHeight } = plotArea(width);
        const centre = paneWidth / 2;
        const reach = centre - 8;
        write('Puts', 8, 46, config.putColor);
        write('Calls', paneWidth - 8, 46, config.callColor, 'right');
        pen.save();
        pen.beginPath();
        pen.rect(0, 52, paneWidth, Math.max(0, plotHeight - 52));
        pen.clip();
        gex.rows.forEach((row, index) => {
            const y = candleSeries.priceToCoordinate(row.strike);
            if (y == null || y < 40 || y > plotHeight + 10) return;
            const neighbour = gex.rows[index + 1] ?? gex.rows[index - 1];
            const gap = neighbour ? Math.abs((candleSeries.priceToCoordinate(neighbour.strike) ?? y) - y) : 8;
            const barHeight = Math.max(2, Math.min(16, gap - 1));
            pen.fillStyle = hexToRgba(config.callColor, 0.75);
            pen.fillRect(centre, y - barHeight / 2, (row.call / largest) * reach, barHeight);
            pen.fillStyle = hexToRgba(config.putColor, 0.75);
            pen.fillRect(centre - (-row.put / largest) * reach, y - barHeight / 2, (-row.put / largest) * reach, barHeight);
        });
        pen.strokeStyle = 'rgba(170, 161, 179, 0.35)';
        pen.lineWidth = 1;
        pen.beginPath();
        pen.moveTo(centre, 52);
        pen.lineTo(centre, plotHeight);
        pen.stroke();
        const levels = [
            [candles.at(-1)?.close ?? null, '#e6e8ed', 'Cours', 'left'],
            [gex.flip, config.flipColor, `Bascule ${gex.flip == null ? '' : formatQuote(gex.flip)}`, 'left'],
            [gex.callWall, config.callColor, `Mur de calls ${gex.callWall == null ? '' : formatQuote(gex.callWall)}`, 'right'],
            [gex.putWall, config.putColor, `Mur de puts ${gex.putWall == null ? '' : formatQuote(gex.putWall)}`, 'left']
        ];
        for (const [level, tone, label, align] of levels) {
            const y = level == null ? null : candleSeries.priceToCoordinate(level);
            if (y == null) continue;
            pen.strokeStyle = tone;
            pen.setLineDash([4, 3]);
            pen.beginPath();
            pen.moveTo(0, y);
            pen.lineTo(paneWidth, y);
            pen.stroke();
            pen.setLineDash([]);
            write(label, align === 'right' ? paneWidth - 6 : 6, y - 4, tone, align);
            if (config.showLevels && label !== 'Cours') {
                context.strokeStyle = tone;
                context.lineWidth = 1;
                strokeLine({ x: 0, y }, { x: plotWidth, y }, { style: 'dashed' });
                context.fillStyle = tone;
                context.fillText(label, plotWidth * 0.3, y - 4);
            }
        }
        pen.restore();
        write(`Net ${gex.total >= 0 ? '+' : '−'}${flowMoney(Math.abs(gex.total))} pour 1 %`, 8, paneHeight - 8, gex.total >= 0 ? config.callColor : config.putColor);
        return null;
    };

    // ── Liquidity map: order book heat, price, trade pressure and liquidations, in a floating window ──
    // Colour scales of the map, from empty to the heaviest resting orders. The default follows the usual
    // order flow convention: dark blue for thin liquidity, then orange, then white for the largest walls,
    // so that the green and red of the trades never blend into it.
    const HEAT_PALETTES = {
        classic: [[0, [6, 10, 24]], [0.3, [10, 26, 66]], [0.55, [18, 62, 140]], [0.72, [30, 120, 200]], [0.83, [56, 189, 220]], [0.91, [250, 204, 21]], [0.96, [249, 115, 22]], [1, [255, 255, 255]]],
        magma: [[0, [20, 16, 40]], [0.3, [76, 29, 149]], [0.55, [192, 38, 211]], [0.78, [249, 115, 22]], [1, [254, 240, 138]]],
        grey: [[0, [10, 10, 12]], [1, [245, 245, 245]]]
    };
    const heatLevelsOf = (stops) => Array.from({ length: 32 }, (_, index) => {
        const value = index / 31;
        const upper = stops.findIndex(([stop]) => stop >= value);
        const [fromStop, fromTone] = stops[Math.max(0, upper - 1)];
        const [toStop, toTone] = stops[upper];
        const mix = toStop === fromStop ? 0 : (value - fromStop) / (toStop - fromStop);
        return `rgb(${fromTone.map((channel, position) => Math.round(channel + (toTone[position] - channel) * mix)).join(',')})`;
    });
    const HEAT_SCALES = Object.fromEntries(Object.entries(HEAT_PALETTES).map(([name, stops]) => [name, heatLevelsOf(stops)]));
    // The map lives in its own floating window: it can be moved, resized, and zoomed on its own.
    const FLOW_BOX_KEY = 'tradio-flow-window';
    // The window can go back over the whole long history (see LONG_HISTORY_DAYS in order-book.js).
    const FLOW_MAX_SPAN = 120 * 86_400;
    const FLOW_PERIODS = [[600, '10 min'], [3600, '1 h'], [6 * 3600, '6 h'], [86_400, '1 j'], [7 * 86_400, '7 j'], [30 * 86_400, '30 j'], [90 * 86_400, '90 j']];
    const flowClamp = (value, low, high) => Math.min(high, Math.max(low, value));
    const flowPane = document.createElement('section');
    flowPane.className = 'flow-window';
    flowPane.hidden = true;
    flowPane.setAttribute('aria-label', 'Carte de liquidité du carnet d’ordres');
    const flowBar = document.createElement('header');
    flowBar.className = 'flow-window__bar';
    const flowTitle = document.createElement('span');
    flowTitle.className = 'flow-window__title';
    flowTitle.textContent = 'Carte de liquidité';
    const flowName = document.createElement('span');
    flowName.className = 'flow-window__symbol';
    flowName.dataset.noTranslate = '';
    const flowPrice = document.createElement('strong');
    flowPrice.className = 'flow-window__price';
    flowPrice.dataset.noTranslate = '';
    const flowLive = document.createElement('button');
    flowLive.type = 'button';
    flowLive.className = 'flow-window__button';
    flowLive.textContent = 'Direct';
    flowLive.title = 'Revenir au direct et recentrer sur le prix';
    flowLive.hidden = true;
    const flowPeriod = document.createElement('select');
    flowPeriod.className = 'flow-window__period';
    flowPeriod.title = 'Période affichée';
    flowPeriod.setAttribute('aria-label', 'Période affichée');
    flowPeriod.append(new Option('Période', ''), ...FLOW_PERIODS.map(([seconds, label]) => new Option(label, String(seconds))));
    const flowClose = document.createElement('button');
    flowClose.type = 'button';
    flowClose.className = 'flow-window__button flow-window__button--close';
    flowClose.textContent = '×';
    flowClose.title = 'Fermer la carte de liquidité';
    flowClose.setAttribute('aria-label', 'Fermer la carte de liquidité');
    flowClose.addEventListener('click', () => setIndicatorEnabled('orderflow', false));
    flowBar.append(flowTitle, flowName, flowPrice, flowPeriod, flowLive, popButton('flow-window__button flow-window__button--close', 'flow', 1100, 700), flowClose);
    const flowBody = document.createElement('div');
    flowBody.className = 'flow-window__body';
    const flowCanvas = document.createElement('canvas');
    flowCanvas.title = 'Molette : zoom du temps · Maj + molette ou molette sur l’échelle de prix : zoom du prix · Glisser : déplacer · Double-clic : direct';
    flowBody.append(flowCanvas);
    flowPane.append(flowBar, flowBody);
    chartHost.parentElement.after(flowPane);

    const placeFlow = () => {
        let box = null;
        try {
            box = JSON.parse(localStorage.getItem(FLOW_BOX_KEY));
        } catch {
            box = null;
        }
        const width = flowClamp(Number(box?.width) || 960, 320, Math.max(320, window.innerWidth - 16));
        const height = flowClamp(Number(box?.height) || 620, 240, Math.max(240, window.innerHeight - 16));
        const left = flowClamp(Number.isFinite(box?.left) ? box.left : window.innerWidth - width - 24, 0, Math.max(0, window.innerWidth - 80));
        const top = flowClamp(Number.isFinite(box?.top) ? box.top : 96, 0, Math.max(0, window.innerHeight - 40));
        Object.assign(flowPane.style, { width: `${width}px`, height: `${height}px`, left: `${left}px`, top: `${top}px` });
    };
    let flowBoxTimer = null;
    const saveFlowBox = () => {
        window.clearTimeout(flowBoxTimer);
        flowBoxTimer = window.setTimeout(() => {
            if (flowPane.hidden) return;
            const rect = flowPane.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            try {
                localStorage.setItem(FLOW_BOX_KEY, JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) }));
            } catch {
                // The position is a comfort only.
            }
        }, 250);
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(saveFlowBox).observe(flowPane);
    flowBar.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button')) return;
        const rect = flowPane.getBoundingClientRect();
        const offsetX = event.clientX - rect.left;
        const offsetY = event.clientY - rect.top;
        flowBar.setPointerCapture(event.pointerId);
        const move = (moved) => {
            flowPane.style.left = `${flowClamp(moved.clientX - offsetX, 80 - rect.width, window.innerWidth - 80)}px`;
            flowPane.style.top = `${flowClamp(moved.clientY - offsetY, 0, window.innerHeight - 40)}px`;
        };
        const end = () => {
            flowBar.removeEventListener('pointermove', move);
            flowBar.removeEventListener('pointerup', end);
            flowBar.removeEventListener('pointercancel', end);
            saveFlowBox();
        };
        flowBar.addEventListener('pointermove', move);
        flowBar.addEventListener('pointerup', end);
        flowBar.addEventListener('pointercancel', end);
    });

    // View of the window: span and end of the time axis (end null = live), centre and half height of the price axis (mid null = follows the price).
    const flowView = { span: null, end: null, mid: null, half: null };
    let flowAutoMid = null;
    let flowLayout = null;
    const resetFlowView = () => {
        flowView.end = null;
        flowView.mid = null;
        flowAutoMid = null;
    };
    flowLive.addEventListener('click', resetFlowView);
    flowPeriod.addEventListener('change', () => {
        const seconds = Number(flowPeriod.value);
        flowPeriod.value = '';
        if (!(seconds > 0)) return;
        Object.assign(flowView, { span: seconds, end: null, mid: null, half: null });
        flowAutoMid = null;
    });
    flowCanvas.addEventListener('dblclick', resetFlowView);
    flowCanvas.addEventListener('wheel', (event) => {
        if (!flowLayout) return;
        event.preventDefault();
        const rect = flowCanvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const factor = Math.exp(Math.sign(event.deltaY) * 0.18);
        const { heatWidth, top, bottom, low, high, maxHalf, now } = flowLayout;
        // Several wheel events can arrive between two frames: start from the view, not from the last drawing.
        const span = flowView.span ?? flowLayout.span;
        const half = flowView.half ?? flowLayout.half;
        const to = flowView.end ?? flowLayout.to;
        const from = to - span;
        if (event.ctrlKey || event.shiftKey || x > heatWidth) {
            const nextHalf = flowClamp(half * factor, 0.0002, maxHalf);
            if (flowView.mid != null) {
                const price = high - ((y - top) / (bottom - top)) * (high - low);
                flowView.mid = price + (flowView.mid - price) * (nextHalf / half);
            }
            flowView.half = nextHalf;
            return;
        }
        const nextSpan = flowClamp(span * factor, 30, FLOW_MAX_SPAN);
        if (flowView.end != null) {
            const time = from + flowClamp(x / heatWidth, 0, 1) * span;
            const nextEnd = time + (to - time) * (nextSpan / span);
            flowView.end = nextEnd >= now - 1 ? null : nextEnd;
        }
        flowView.span = nextSpan;
    }, { passive: false });
    flowCanvas.addEventListener('pointerdown', (event) => {
        if (!flowLayout || event.button !== 0) return;
        const start = { x: event.clientX, y: event.clientY, end: flowLayout.to, center: (flowLayout.low + flowLayout.high) / 2, vertical: false };
        const { heatWidth, top, bottom, low, high, span } = flowLayout;
        flowCanvas.setPointerCapture(event.pointerId);
        flowCanvas.classList.add('is-dragging');
        const move = (moved) => {
            const dx = moved.clientX - start.x;
            const dy = moved.clientY - start.y;
            const now = Date.now() / 1000;
            const end = flowClamp(start.end - (dx / heatWidth) * span, now - FLOW_MAX_SPAN + span * 0.2, now);
            flowView.end = end >= now - 1 ? null : end;
            // A small vertical slip while panning in time must not stop the map from following the price.
            if (Math.abs(dy) > 6) start.vertical = true;
            if (start.vertical) flowView.mid = start.center + (dy / (bottom - top)) * (high - low);
        };
        const end = () => {
            flowCanvas.classList.remove('is-dragging');
            flowCanvas.removeEventListener('pointermove', move);
            flowCanvas.removeEventListener('pointerup', end);
            flowCanvas.removeEventListener('pointercancel', end);
        };
        flowCanvas.addEventListener('pointermove', move);
        flowCanvas.addEventListener('pointerup', end);
        flowCanvas.addEventListener('pointercancel', end);
    });

    const heatCanvas = document.createElement('canvas');
    const heatContext = heatCanvas.getContext('2d');
    let heatKey = '';
    let heatBands = false;
    // Liquidity profile of the period on screen: average resting bids and asks per row of 2 pixels.
    let heatProfile = null;
    let flowFailed = false;
    const clockFormats = new Map();
    const clockOf = (time, withSeconds = false) => {
        const zone = settings.chart.timezone === 'utc' ? 'UTC' : settings.chart.timezone === 'local' ? undefined : 'America/New_York';
        const key = `${zone}|${withSeconds}`;
        if (!clockFormats.has(key)) clockFormats.set(key, new Intl.DateTimeFormat('fr-FR', { timeZone: zone, hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) }));
        return clockFormats.get(key).format(new Date(time * 1000));
    };
    // Over several days the hour alone is not enough: the axis shows the date.
    const flowTimeLabel = (time, span) => {
        if (span < 12 * 3600) return clockOf(time, span < 900);
        const zone = settings.chart.timezone === 'utc' ? 'UTC' : settings.chart.timezone === 'local' ? undefined : 'America/New_York';
        const key = `date|${zone}|${span >= 3 * 86_400}`;
        if (!clockFormats.has(key)) {
            clockFormats.set(key, new Intl.DateTimeFormat('fr-FR', { timeZone: zone, day: 'numeric', month: 'short', ...(span >= 3 * 86_400 ? {} : { hour: '2-digit', minute: '2-digit' }) }));
        }
        return clockFormats.get(key).format(new Date(time * 1000));
    };
    const flowTick = (raw) => {
        const power = 10 ** Math.floor(Math.log10(raw));
        const ratio = raw / power;
        return (ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10) * power;
    };
    const drawFlow = () => {
        const config = settings.indicators.orderflow;
        const paneWidth = flowBody.clientWidth;
        const paneHeight = flowBody.clientHeight;
        if (!paneWidth || !paneHeight) return null;
        const ratio = window.devicePixelRatio || 1;
        if (flowCanvas.width !== Math.round(paneWidth * ratio) || flowCanvas.height !== Math.round(paneHeight * ratio)) {
            flowCanvas.width = Math.round(paneWidth * ratio);
            flowCanvas.height = Math.round(paneHeight * ratio);
        }
        const pen = flowCanvas.getContext('2d');
        pen.setTransform(ratio, 0, 0, ratio, 0, 0);
        pen.clearRect(0, 0, paneWidth, paneHeight);
        pen.font = '11px Inter, system-ui, sans-serif';
        const write = (text, x, y, tone = '#a0a5b0', align = 'left') => {
            pen.fillStyle = tone;
            pen.textAlign = align;
            pen.fillText(text, x, y);
            pen.textAlign = 'left';
        };
        const base = cryptoBase(symbol);
        if (flowName.textContent !== (base ?? symbol)) flowName.textContent = base ?? symbol;
        const idle = (text) => {
            flowLayout = null;
            if (flowPrice.textContent) flowPrice.textContent = '';
            flowLive.hidden = true;
            return write(text, 10, 22);
        };
        if (!base) return idle('Disponible uniquement sur les cryptos');
        if (replay) return idle('Indisponible en mode replay');
        const { columns, bands, book: current, status, since } = book.state;
        if (!current) return idle(status === 'error' ? 'Carnet indisponible, nouvel essai en cours…' : 'Connexion au carnet d’ordres…');
        flowPane.dataset.bid = String(current.bid);
        flowPane.dataset.ask = String(current.ask);

        // Own scales: nothing here depends on the zoom of the chart.
        const mid = (current.bid + current.ask) / 2;
        const maxHalf = 0.4;
        const axisWidth = 64;
        const ladderWidth = config.showLadder ? 54 : 0;
        const profileWidth = config.showProfile ? 60 : 0;
        const heatWidth = Math.max(80, paneWidth - axisWidth - ladderWidth - profileWidth);
        const top = 4;
        const bottom = paneHeight - 20;
        const now = Date.now() / 1000;
        const span = flowClamp(flowView.span ?? (Number(config.duration) || 10) * 60, 30, FLOW_MAX_SPAN);
        // Live, the map advances with the samples of the book so that heat, lines and bubbles stay aligned.
        // Live, a margin is kept on the right so that the latest trades are not cut by the edge.
        const liveEdge = Math.max(current.time, now - 3);
        const to = flowView.end ?? liveEdge + span * 0.06;
        const HEAT_LEVELS = HEAT_SCALES[config.palette] ?? HEAT_SCALES.classic;
        const from = to - span;
        // Like Bookmap, the live map keeps the current price in the middle and follows it at each update.
        // Over long periods the price axis widens so the prices of the whole period stay on screen around it.
        let autoCenter = null;
        let autoHalf = 0.004;
        if (flowView.end != null || span > 6 * 3600) {
            let lowest = Infinity;
            let highest = -Infinity;
            for (const list of [columns, bands]) {
                const jump = Math.max(1, Math.floor(list.length / 4000));
                for (let index = 0; index < list.length; index += jump) {
                    const item = list[index];
                    if (item.time < from || item.time > to) continue;
                    lowest = Math.min(lowest, item.bid);
                    highest = Math.max(highest, item.ask);
                }
            }
            if (highest > 0 && lowest < highest * 2) {
                if (flowView.end != null) {
                    autoCenter = (lowest + highest) / 2;
                    autoHalf = Math.max(0.004, ((highest - lowest) / 2 / autoCenter) * 1.08);
                } else {
                    autoHalf = Math.max(0.004, Math.max(highest / mid - 1, 1 - lowest / mid) * 1.06);
                }
            }
        }
        const half = flowClamp(flowView.half ?? Math.min(maxHalf, autoHalf), 0.0002, maxHalf);
        // Snapped to a price step so the heat is not redrawn for moves smaller than one level.
        flowAutoMid = current.step > 0 ? Math.round(mid / current.step) * current.step : mid;
        const center = flowView.mid ?? autoCenter ?? flowAutoMid;
        const low = center * (1 - half);
        const high = center * (1 + half);
        const xOf = (time) => ((time - from) / span) * heatWidth;
        const yOf = (price) => top + ((high - price) / (high - low)) * (bottom - top);
        flowLayout = { heatWidth, top, bottom, from, to, low, high, span, half, maxHalf, now };
        book.ensureHistory(from);
        if (config.showLiquidations) liquidations.ensureHistory(from);
        book.ensureDays(from);
        flowLive.hidden = flowView.end == null && flowView.mid == null;
        const firstAt = (time) => {
            let start = 0;
            let end = columns.length;
            while (start < end) {
                const middle = (start + end) >> 1;
                if (columns[middle].time < time) start = middle + 1;
                else end = middle;
            }
            return start;
        };
        const firstVisible = Math.max(0, firstAt(from) - 1);

        // Heat of the resting orders: redrawn only when the book or the view changes.
        let bandsShown = heatBands;
        const key = [book.state.version, heatWidth, paneHeight, span, flowView.end ?? 'live', low, high, config.contrast, config.palette, ratio].join('|');
        if (key !== heatKey) {
            heatKey = key;
            bandsShown = false;
            heatCanvas.width = Math.round(heatWidth * ratio);
            heatCanvas.height = Math.round(paneHeight * ratio);
            heatContext.setTransform(ratio, 0, 0, ratio, 0, 0);
            heatContext.clearRect(0, 0, heatWidth, paneHeight);
            // The brightest colour is given to the largest levels on screen, not to a single outlier:
            // the scale is the size that 99 % of the visible levels stay under.
            let scale = 0;
            let lastIndex = firstVisible;
            while (lastIndex < columns.length - 1 && columns[lastIndex + 1].time <= to + 1) lastIndex += 1;
            const sampled = [];
            const jump = Math.max(1, Math.floor((lastIndex - firstVisible + 1) / 80));
            for (let index = firstVisible; index <= lastIndex; index += jump) {
                const column = columns[index];
                if (!column) continue;
                const halfStep = column.step / 2;
                for (let row = 0; row < column.prices.length; row += 1) {
                    if (column.prices[row] + halfStep < low || column.prices[row] - halfStep > high) continue;
                    sampled.push(Math.abs(column.sizes[row]));
                }
            }
            const bandJump = Math.max(1, Math.floor(bands.length / 4000));
            for (let index = 0; index < bands.length; index += bandJump) {
                const column = bands[index];
                if (column.time < from || column.time > to) continue;
                for (let row = 0; row < column.prices.length; row += 1) {
                    if (column.prices[row] < low || column.prices[row] > high) continue;
                    sampled.push(Math.abs(column.sizes[row]));
                }
            }
            if (sampled.length > 0) {
                sampled.sort((first, second) => first - second);
                scale = sampled[Math.min(sampled.length - 1, Math.floor(sampled.length * 0.99))];
            }
            // A sample is kept on screen until the next one; a longer hole means the book was not being recorded.
            const hold = Math.max(8, (span / heatWidth) * 4);
            const paths = HEAT_LEVELS.map(() => new Path2D());
            const profileRows = Math.ceil(paneHeight / 2);
            const profileBids = new Float64Array(profileRows);
            const profileAsks = new Float64Array(profileRows);
            let profileSamples = 0;
            let pointer = firstVisible;
            let bandPointer = 0;
            for (let x = 0; x < heatWidth && scale > 0; x += 2) {
                const time = from + ((x + 1) / heatWidth) * span;
                if (time > liveEdge + 1) continue;
                while (pointer < columns.length - 1 && columns[pointer + 1].time <= time) pointer += 1;
                let column = columns[pointer];
                // What was recorded level by level wins; before it, the long history in bands.
                if (!column || column.time > time + 1 || time - column.time > Math.max(hold, column.hold ?? 0)) {
                    while (bandPointer < bands.length - 1 && bands[bandPointer + 1].time <= time) bandPointer += 1;
                    column = bands[bandPointer];
                    if (!column || column.time > time + 1 || time - column.time > column.hold) continue;
                    bandsShown = true;
                }
                const halfStep = column.step / 2;
                profileSamples += 1;
                for (let row = 0; row < column.prices.length; row += 1) {
                    const price = column.prices[row];
                    if (price + halfStep < low || price - halfStep > high) continue;
                    const upper = yOf(price + halfStep);
                    const lower = yOf(price - halfStep);
                    // Every pixel column is the same length of time, so the profile is a time average.
                    const target = column.sizes[row] > 0 ? profileBids : profileAsks;
                    const amount = Math.abs(column.sizes[row]);
                    for (let line = Math.max(0, Math.floor(upper / 2)); line <= Math.min(profileRows - 1, Math.floor(lower / 2)); line += 1) target[line] += amount;
                    const level = Math.min(HEAT_LEVELS.length - 1, Math.floor((amount / scale) ** config.contrast * HEAT_LEVELS.length));
                    if (level <= 0) continue;
                    paths[level].rect(x, upper, 2, Math.max(1, lower - upper));
                }
            }
            heatProfile = profileSamples > 0 ? { bids: profileBids, asks: profileAsks, samples: profileSamples, since: from, until: Math.min(to, liveEdge) } : null;
            paths.forEach((shape, level) => {
                heatContext.fillStyle = HEAT_LEVELS[level];
                heatContext.fill(shape);
            });
            heatBands = bandsShown;
        }
        pen.fillStyle = HEAT_LEVELS[0];
        pen.fillRect(0, top, heatWidth, bottom - top);
        pen.save();
        pen.beginPath();
        pen.rect(0, top, heatWidth, bottom - top);
        pen.clip();
        pen.drawImage(heatCanvas, 0, 0, heatWidth, paneHeight);

        // Best bid and best ask through time.
        let lastVisible = firstVisible;
        while (lastVisible < columns.length - 1 && columns[lastVisible + 1].time <= to + 1) lastVisible += 1;
        const stride = Math.max(1, Math.floor((lastVisible - firstVisible + 1) / heatWidth));
        const gap = Math.max(10, (span / heatWidth) * 6);
        for (const [field, tone] of [['bid', config.buyColor], ['ask', config.sellColor]]) {
            pen.beginPath();
            let previous = -Infinity;
            for (let index = firstVisible; index <= lastVisible; index += stride) {
                const column = columns[index];
                if (!column) continue;
                if (column.time - previous > Math.max(gap * stride, (column.hold ?? 0) + 5)) pen.moveTo(xOf(column.time), yOf(column[field]));
                else pen.lineTo(xOf(column.time), yOf(column[field]));
                previous = column.time;
            }
            pen.strokeStyle = hexToRgba(tone, 0.8);
            pen.lineWidth = 1;
            pen.stroke();
        }

        // Price of the long history, where nothing finer was recorded.
        const fineNear = (time) => {
            let start = 0;
            let end = columns.length;
            while (start < end) {
                const middle = (start + end) >> 1;
                if (columns[middle].time < time - 60) start = middle + 1;
                else end = middle;
            }
            return start < columns.length && columns[start].time <= time + 60;
        };
        const bandStride = Math.max(1, Math.floor(bands.length / heatWidth / 4));
        pen.beginPath();
        let previousBand = -Infinity;
        for (let index = 0; index < bands.length; index += bandStride) {
            const column = bands[index];
            if (column.time < from - 300 || column.time > to) continue;
            if (fineNear(column.time)) {
                previousBand = -Infinity;
                continue;
            }
            if (column.time - previousBand > 900 * bandStride) pen.moveTo(xOf(column.time), yOf(column.bid));
            else pen.lineTo(xOf(column.time), yOf(column.bid));
            previousBand = column.time;
        }
        pen.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        pen.lineWidth = 1;
        pen.stroke();

        // Aggressive trades grouped over a few seconds: traded price line, then one bubble per group.
        const grouping = Math.max(1, Math.round(span / 300));
        const groups = [];
        let group = null;
        const seconds = footprint.state.seconds;
        for (let second = Math.floor(from); second <= Math.floor(to); second += 1) {
            const pressure = seconds.get(second);
            if (!pressure) continue;
            const slot = Math.floor(second / grouping);
            if (!group || group.slot !== slot) {
                group = { slot, buy: 0, sell: 0, quantity: 0 };
                groups.push(group);
            }
            group.buy += pressure[0];
            group.sell += pressure[1];
            group.quantity += pressure[2];
        }
        pen.beginPath();
        let previousSlot = null;
        for (const item of groups) {
            item.x = xOf((item.slot + 0.5) * grouping);
            item.y = yOf((item.buy + item.sell) / item.quantity);
            if (previousSlot == null || item.slot - previousSlot > 30) pen.moveTo(item.x, item.y);
            else pen.lineTo(item.x, item.y);
            previousSlot = item.slot;
        }
        pen.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        pen.lineWidth = 1.2;
        pen.stroke();
        const totals = groups.map((item) => item.buy + item.sell).sort((first, second) => second - first);
        const threshold = config.bubbleMin > 0 ? config.bubbleMin : totals[Math.min(39, totals.length - 1)] ?? 0;
        if (threshold > 0) {
            // Largest first, so a small bubble is never hidden under a big one.
            for (const item of [...groups].sort((first, second) => second.buy + second.sell - first.buy - first.sell)) {
                const total = item.buy + item.sell;
                if (total < threshold) continue;
                const radius = Math.min(34, 5 + Math.sqrt(total / threshold) * 5);
                const turn = -Math.PI / 2 + (item.buy / total) * Math.PI * 2;
                // One disc per group, split between buyers and sellers.
                pen.beginPath();
                pen.moveTo(item.x, item.y);
                pen.arc(item.x, item.y, radius, -Math.PI / 2, turn);
                pen.closePath();
                pen.fillStyle = hexToRgba(config.buyColor, 0.92);
                pen.fill();
                pen.beginPath();
                pen.moveTo(item.x, item.y);
                pen.arc(item.x, item.y, radius, turn, Math.PI * 1.5);
                pen.closePath();
                pen.fillStyle = hexToRgba(config.sellColor, 0.92);
                pen.fill();
                // A dark ring then a light one: the disc stands out on dark and on bright parts of the map.
                pen.beginPath();
                pen.arc(item.x, item.y, radius + 1, 0, Math.PI * 2);
                pen.strokeStyle = 'rgba(4, 6, 12, 0.9)';
                pen.lineWidth = 2;
                pen.stroke();
                pen.beginPath();
                pen.arc(item.x, item.y, radius, 0, Math.PI * 2);
                pen.strokeStyle = 'rgba(255, 255, 255, 0.85)';
                pen.lineWidth = 1;
                pen.stroke();
                if (radius >= 14) {
                    pen.font = '700 10px Inter, system-ui, sans-serif';
                    pen.lineWidth = 3;
                    pen.strokeStyle = 'rgba(4, 6, 12, 0.85)';
                    pen.textAlign = 'center';
                    pen.strokeText(flowMoney(total), item.x, item.y + 3.5);
                    write(flowMoney(total), item.x, item.y + 3.5, '#ffffff', 'center');
                    pen.font = '11px Inter, system-ui, sans-serif';
                }
            }
        }

        // Liquidations actually received, at their time and price.
        if (config.showLiquidations) {
            for (const item of liquidations.state.events) {
                if (item.time < from || item.time > to) continue;
                const x = xOf(item.time);
                const y = yOf(item.price);
                const size = Math.min(14, 4 + Math.sqrt(item.notional / 10000) * 2);
                const tone = item.side === 'long' ? config.longColor : config.shortColor;
                pen.beginPath();
                pen.moveTo(x, y - size);
                pen.lineTo(x + size, y);
                pen.lineTo(x, y + size);
                pen.lineTo(x - size, y);
                pen.closePath();
                pen.fillStyle = hexToRgba(tone, 0.55);
                pen.fill();
                pen.strokeStyle = tone;
                pen.lineWidth = 1.5;
                pen.stroke();
            }
        }

        // Current price across the map.
        const lastClose = candles.at(-1)?.close;
        const lastPrice = lastClose >= current.bid * 0.999 && lastClose <= current.ask * 1.001 ? lastClose : mid;
        const priceY = yOf(lastPrice);
        pen.setLineDash([4, 3]);
        pen.beginPath();
        pen.moveTo(0, priceY);
        pen.lineTo(heatWidth, priceY);
        pen.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        pen.lineWidth = 1;
        pen.stroke();
        pen.setLineDash([]);
        pen.restore();

        // Time axis of the window.
        const ticks = Math.max(2, Math.floor(heatWidth / 110));
        for (let tick = 0; tick <= ticks; tick += 1) {
            const time = from + (tick / ticks) * span;
            const align = tick === 0 ? 'left' : tick === ticks ? 'right' : 'center';
            write(flowTimeLabel(time, span), flowClamp(xOf(time), 2, heatWidth - 2), bottom + 14, '#a0a5b0', align);
        }

        // Liquidity profile: the orders that rested at each price on average over the period on screen,
        // bids and asks side by side; the yellow mark is the price where the most liquidity stayed.
        if (config.showProfile) {
            const left = heatWidth;
            pen.fillStyle = 'rgba(11, 14, 20, 0.6)';
            pen.fillRect(left, top, profileWidth, bottom - top);
            if (heatProfile) {
                const first = Math.ceil(top / 2);
                const last = Math.floor(bottom / 2) - 1;
                let largest = 0;
                let busiest = -1;
                for (let line = first; line <= last; line += 1) {
                    const total = heatProfile.bids[line] + heatProfile.asks[line];
                    if (total > largest) {
                        largest = total;
                        busiest = line;
                    }
                }
                const room = profileWidth - 6;
                for (let line = first; line <= last && largest > 0; line += 1) {
                    const bid = (heatProfile.bids[line] / largest) * room;
                    const ask = (heatProfile.asks[line] / largest) * room;
                    if (bid >= 0.5) {
                        pen.fillStyle = hexToRgba(config.buyColor, 0.75);
                        pen.fillRect(left + 3, line * 2, bid, 2);
                    }
                    if (ask >= 0.5) {
                        pen.fillStyle = hexToRgba(config.sellColor, 0.75);
                        pen.fillRect(left + 3 + bid, line * 2, ask, 2);
                    }
                }
                if (busiest >= 0) {
                    pen.fillStyle = '#facc15';
                    pen.fillRect(left, busiest * 2, profileWidth, 2);
                }
            }
            write('Profil', left + profileWidth / 2, bottom + 14, '#a0a5b0', 'center');
        }

        // Current book: resting bids and asks per price level.
        if (config.showLadder && current.max > 0) {
            const left = heatWidth + profileWidth;
            pen.fillStyle = 'rgba(11, 14, 20, 0.6)';
            pen.fillRect(left, top, ladderWidth, bottom - top);
            const halfStep = current.step / 2;
            for (let row = 0; row < current.prices.length; row += 1) {
                const price = current.prices[row];
                if (price + halfStep < low || price - halfStep > high) continue;
                const upper = Math.max(top, yOf(price + halfStep));
                const lower = Math.min(bottom, yOf(price - halfStep));
                pen.fillStyle = hexToRgba(current.sizes[row] > 0 ? config.buyColor : config.sellColor, 0.8);
                pen.fillRect(left + 2, upper, (Math.abs(current.sizes[row]) / current.max) * (ladderWidth - 4), Math.max(1, lower - upper - 0.5));
            }
            write('Carnet', left + ladderWidth / 2, bottom + 14, '#a0a5b0', 'center');
        }

        // Price axis, with the current price in a tag.
        const axisLeft = paneWidth - axisWidth;
        const tickStep = flowTick((high - low) / Math.max(2, (bottom - top) / 38));
        for (let price = Math.ceil(low / tickStep) * tickStep; price <= high; price += tickStep) {
            const y = yOf(price);
            if (y < top + 8 || y > bottom - 4) continue;
            pen.fillStyle = 'rgba(255, 255, 255, 0.07)';
            pen.fillRect(0, Math.round(y), heatWidth, 1);
            write(formatQuote(price), paneWidth - 4, y + 4, '#a0a5b0', 'right');
        }
        if (priceY >= top && priceY <= bottom) {
            pen.fillStyle = '#e6e8ed';
            pen.fillRect(axisLeft, priceY - 9, axisWidth, 18);
            pen.font = '700 11px Inter, system-ui, sans-serif';
            write(formatQuote(lastPrice), paneWidth - 4, priceY + 4, '#0b0e14', 'right');
            pen.font = '11px Inter, system-ui, sans-serif';
        }
        const priceText = formatQuote(lastPrice);
        if (flowPrice.textContent !== priceText) flowPrice.textContent = priceText;

        // What the map covers: the exchange gives no history of the book, only what this browser recorded.
        const notes = [];
        if (status !== 'live') notes.push('reconnexion…');
        if (book.state.history === 'loading') notes.push('chargement de l’historique du carnet…');
        else if (heatBands) notes.push(`détail par niveau depuis ${flowTimeLabel(since, span)} · avant : carnet des futures Binance par tranches de ±0,2 à 5 %, toutes les 5 min`);
        else if (since > from + span * 0.02) notes.push(book.state.history === 'none' ? `carnet enregistré depuis ${clockOf(since)} (pas d’historique serveur pour cette crypto)` : `carnet enregistré depuis ${clockOf(since)}`);
        if (book.state.longHistory === 'loading' && from < Date.now() / 1000 - 86_400) notes.push('chargement de l’historique long…');
        if (book.state.longHistory === 'error') notes.push('historique long indisponible, nouvel essai dans 2 min');
        // Which exchanges the heat adds up, from when, and how far each one reaches.
        if (book.extras) {
            const sources = book.state.sources ?? [];
            const live = sources.map((source) => (source.reach != null ? `${source.label} jusqu’à ±${(source.reach * 100).toFixed(1).replace('.', ',')} %` : source.label)).join(' + ');
            const missing = book.extras.split('+').filter((name) => !sources.some((source) => source.label.toLowerCase() === name));
            const since = book.state.extrasSince;
            notes.push(`carnet : ${live}${since ? ` depuis ${clockOf(since)} (avant : Binance seul)` : ''}${missing.length ? ` · ${missing.join(', ')} indisponible` : ''}`);
        }
        if (threshold > 0) notes.push(`bulles ≥ ${flowMoney(threshold)}`);
        const note = notes.join(' · ');
        if (note) {
            const noteWidth = pen.measureText(note).width + 10;
            pen.fillStyle = 'rgba(11, 14, 20, 0.65)';
            pen.fillRect(4, top + 4, noteWidth, 18);
            write(note, 9, top + 17);
        }
        return null;
    };

    // ── Forced liquidations as diamonds: orange = longs closed by force, cyan = shorts ──
    const drawLiquidations = (width) => {
        const config = settings.indicators.liquidations;
        if (!cryptoBase(symbol)) return overlayNote('Liquidations : disponibles uniquement sur les cryptos', width, 110);
        if (replay) return null;
        const { plotWidth, plotHeight } = plotArea(width);
        // The recorded past is loaded as far back as the chart shows.
        const shown = chart.timeScale().getVisibleLogicalRange();
        const firstShown = candles[Math.max(0, Math.floor(shown?.from ?? 0))];
        if (firstShown) liquidations.ensureHistory(Math.min(firstShown.time, Date.now() / 1000 - 3600));
        const { events, status } = liquidations.state;
        const hourAgo = Date.now() / 1000 - 3600;
        let longs = 0;
        let shorts = 0;
        clipPlot(plotWidth, plotHeight);
        for (const item of events) {
            if (item.time >= hourAgo) {
                if (item.side === 'long') longs += item.notional;
                else shorts += item.notional;
            }
            if (item.notional < config.minSize) continue;
            const x = timeToX(item.time);
            const y = candleSeries.priceToCoordinate(item.price);
            if (x == null || y == null || x < -20 || x > plotWidth + 20) continue;
            const size = Math.min(18, 4 + Math.sqrt(item.notional / Math.max(1000, config.minSize)) * 2);
            const tone = item.side === 'long' ? config.longColor : config.shortColor;
            context.beginPath();
            if (config.bubbles) context.arc(x, y, size, 0, Math.PI * 2);
            else {
                context.moveTo(x, y - size);
                context.lineTo(x + size, y);
                context.lineTo(x, y + size);
                context.lineTo(x - size, y);
                context.closePath();
            }
            context.fillStyle = hexToRgba(tone, 0.35);
            context.fill();
            context.strokeStyle = tone;
            context.lineWidth = 1;
            context.stroke();
            if (size >= 12) {
                const label = flowMoney(item.notional);
                context.fillStyle = tone;
                context.fillText(label, x + size + 3, y + 4);
            }
        }
        context.restore();
        if (config.showTotals) {
            const recorded = RECORDED_BASES.includes(cryptoBase(symbol));
            const text = `Liquidations sur 1 h (Binance + Bybit) · longs ${flowMoney(longs)} · shorts ${flowMoney(shorts)}${status === 'live' ? '' : ' · connexion…'}${recorded ? '' : ' · reçues depuis l’ouverture de la page (pas d’historique pour cette crypto)'}`;
            context.fillStyle = '#a0a5b0';
            context.fillText(text, 8, plotHeight - 8);
        }
        return null;
    };

    // ── Named, clickable tags on the right of each position line ──
    const tagLayer = document.createElement('div');
    tagLayer.className = 'trade-tags';
    chartHost.parentElement.append(tagLayer);
    let tradeTags = [];
    let closeArmed = { id: null, timer: null };
    const signedMoney = (value) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
    const tagButton = (label, title, className, run) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `trade-tag__button ${className}`;
        button.textContent = label;
        button.title = title;
        button.setAttribute('aria-label', title);
        button.addEventListener('pointerdown', (event) => event.stopPropagation());
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            run(button);
        });
        return button;
    };
    const setLevel = (position, kind, price) => {
        const levels = { take_profit: position.take_profit_price ?? null, stop_loss: position.stop_loss_price ?? null };
        levels[kind === 'tp' ? 'take_profit' : 'stop_loss'] = price;
        position.take_profit_price = levels.take_profit;
        position.stop_loss_price = levels.stop_loss;
        onBracketsChange?.(position, levels);
        renderTradeLines();
    };
    const addLevel = (position, kind) => {
        const last = candles.at(-1)?.close;
        if (!(last > 0)) return;
        // One percent away from the current price, on the winning side for a target and the losing side for a stop.
        const direction = (position.side === 'short' ? -1 : 1) * (kind === 'tp' ? 1 : -1);
        setLevel(position, kind, roundPrice(last * (1 + direction * 0.01)));
    };
    const renderTradeTags = () => {
        tagLayer.replaceChildren();
        tradeTags = [];
        for (const line of tradeLines) {
            if (line.owner === 'draft' || !line.owner?.id) continue;
            const position = line.owner;
            const tag = document.createElement('div');
            tag.className = `trade-tag trade-tag--${line.kind}`;
            const text = document.createElement('span');
            text.className = 'trade-tag__text';
            tag.append(text);
            if (line.kind === 'entry') {
                if (position.take_profit_price == null) tag.append(tagButton('+ TP', 'Ajouter un take profit : objectif de gain, à 1 % du cours, à glisser ensuite', 'trade-tag__button--tp', () => addLevel(position, 'tp')));
                if (position.stop_loss_price == null) tag.append(tagButton('+ SL', 'Ajouter un stop loss : limite de perte, à 1 % du cours, à glisser ensuite', 'trade-tag__button--sl', () => addLevel(position, 'sl')));
                const armed = closeArmed.id === position.id;
                tag.append(tagButton(armed ? 'Confirmer la fermeture' : 'Fermer', 'Fermer cette position au prix du marché', `trade-tag__button--close${armed ? ' is-armed' : ''}`, () => {
                    if (closeArmed.id === position.id) {
                        window.clearTimeout(closeArmed.timer);
                        closeArmed = { id: null, timer: null };
                        onClosePosition?.(position);
                        return;
                    }
                    window.clearTimeout(closeArmed.timer);
                    closeArmed = { id: position.id, timer: window.setTimeout(() => { closeArmed = { id: null, timer: null }; renderTradeTags(); }, 4000) };
                    renderTradeTags();
                }));
            } else if (line.kind === 'tp' || line.kind === 'sl') {
                tag.append(tagButton('×', line.kind === 'tp' ? 'Retirer le take profit' : 'Retirer le stop loss', 'trade-tag__button--remove', () => setLevel(position, line.kind, null)));
            } else {
                continue;
            }
            tagLayer.append(tag);
            tradeTags.push({ tag, text, line });
        }
    };
    const updateTradeTags = (width) => {
        if (tradeTags.length === 0) return;
        const right = (chart.priceScale('right').width() || 0) + 6;
        const plotHeight = chart.panes()[0]?.getHeight?.() ?? chartHost.clientHeight;
        const last = candles.at(-1)?.close;
        for (const { tag, text, line } of tradeTags) {
            const price = line.priceLine.options().price;
            const y = candleSeries.priceToCoordinate(price);
            const visible = y != null && y > 10 && y < plotHeight - 10;
            if (tag.hidden === visible) tag.hidden = !visible;
            if (!visible) continue;
            tag.style.top = `${y}px`;
            tag.style.right = `${right}px`;
            const position = line.owner;
            const direction = position.side === 'short' ? -1 : 1;
            const quantity = Number(position.quantity);
            const entry = Number(position.entry_price);
            let label;
            if (line.kind === 'entry') {
                const result = direction * quantity * ((last ?? entry) - entry);
                label = `${direction < 0 ? 'Short' : 'Long'} ${Number(position.leverage)}× · ${quantity.toLocaleString('fr-FR', { maximumFractionDigits: 6 })} · ${signedMoney(result)}`;
                tag.dataset.tone = result >= 0 ? 'up' : 'down';
            } else {
                const result = direction * quantity * (price - entry);
                const other = line.kind === 'tp' ? position.stop_loss_price : position.take_profit_price;
                const reward = direction * ((line.kind === 'tp' ? price : Number(other)) - entry);
                const risk = direction * (entry - (line.kind === 'tp' ? Number(other) : price));
                const ratio = other != null && reward > 0 && risk > 0 ? ` · R/R ${(reward / risk).toFixed(2).replace('.', ',')}` : '';
                label = `${line.kind === 'tp' ? 'Take profit' : 'Stop loss'} · ${formatQuote(price)} · ${signedMoney(result)}${ratio}`;
            }
            if (text.textContent !== label) text.textContent = label;
        }
    };

    const drawOverlay = () => {
        const ratio = window.devicePixelRatio || 1;
        const width = chartHost.clientWidth;
        const height = chartHost.clientHeight;
        if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio)) {
            overlay.width = Math.round(width * ratio);
            overlay.height = Math.round(height * ratio);
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        context.font = '11px Inter, system-ui, sans-serif';
        if (settings.indicators.sessions.enabled) drawSessions(width);
        if (settings.indicators.sessionProfile.enabled) drawSessionProfile(width);
        if (settings.indicators.tpo.enabled) drawTpo(width);
        if (gexPane.hidden === settings.indicators.gex.enabled) gexPane.hidden = !settings.indicators.gex.enabled;
        if (settings.indicators.gex.enabled) drawGex(width);
        if (settings.indicators.liquidations.enabled) drawLiquidations(width);
        if (flowPane.hidden === settings.indicators.orderflow.enabled) {
            flowPane.hidden = !settings.indicators.orderflow.enabled;
            if (!flowPane.hidden) placeFlow();
        }
        if (settings.indicators.orderflow.enabled) {
            // A failure here must not stop the rest of the chart from drawing.
            try {
                drawFlow();
            } catch (error) {
                if (!flowFailed) console.error('Unable to draw the liquidity map:', error);
                flowFailed = true;
            }
        }
        context.textAlign = 'left';
        if (settings.indicators.footprint.enabled) drawFootprint(width, height);
        if (SIGNAL_KEYS.some((name) => settings.indicators[name].enabled)) drawSignals(width);
        if (settings.indicators.nakedPoc.enabled) drawNakedPoc(width);
        if (paneSeries.cvdCompare) drawCvdCompare();
        if (settings.indicators.bigTrades.enabled) {
            context.font = '11px Inter, system-ui, sans-serif';
            context.textAlign = 'left';
            drawBigTrades(width);
        }
        if (bookPane.hidden === settings.indicators.orderBook.enabled) bookPane.hidden = !settings.indicators.orderBook.enabled;
        if (settings.indicators.orderBook.enabled) drawBook();
        if (challenge) drawChallenge(width);
        else drawAlerts(width);
        if (settings.indicators.developingVa.enabled) drawDevelopingVa(width);
        if (settings.indicators.barStats.enabled) {
            context.textAlign = 'left';
            drawBarStats(width);
        }
        drawBollingerFill();
        drawCustomBands();
        if (settings.indicators.volumeProfile.enabled) drawVolumeProfile(width, height);
        if (settings.drawingsVisible) {
            for (const shape of drawings()) drawShape(shape, width, shape === selected);
        }
        if (pendingPoint && hoverPoint) drawShape({ type: activeTool, a: pendingPoint, b: hoverPoint, style: settings.tools[activeTool] }, width, false);
        updateTradeTags(width);
        requestAnimationFrame(drawOverlay);
    };

    const setTool = (tool) => {
        activeTool = tool;
        pendingPoint = null;
        overlay.style.pointerEvents = tool === 'cursor' ? 'none' : 'auto';
        overlay.style.cursor = tool === 'cursor' ? '' : 'crosshair';
        toolButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
    };

    const updateVisibilityButton = () => {
        visibilityButton.setAttribute('aria-pressed', String(!settings.drawingsVisible));
        visibilityButton.innerHTML = settings.drawingsVisible ? EYE_ICON : EYE_OFF_ICON;
        visibilityButton.title = settings.drawingsVisible ? 'Masquer les dessins' : 'Afficher les dessins';
    };

    const symbolLabel = container.querySelector('[data-chart-symbol-label]');
    const changeSymbol = (next) => {
        if (!/^[A-Z0-9][A-Z0-9.:/-]{0,19}$/.test(next) || next === symbol) return;
        drawingsBySymbol[next] = readDrawings()[next] ?? [];
        symbol = next;
        resetDrawingHistory();
        symbolLabel.textContent = next;
        select(null);
        onSymbolChange?.(symbol);
        onViewChange?.();
        refreshPanels();
        loadCandles();
    };
    // ── Watchlist and price alerts (side panel) ──
    const watchPanel = container.querySelector('[data-watch-panel]');
    const alertPanel = container.querySelector('[data-alert-panel]');
    const menuElement = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        if (tag === 'button') node.type = 'button';
        return node;
    };
    const watchPercent = (value) => (value == null ? '' : `${value > 0 ? '+' : ''}${value.toFixed(2).replace('.', ',')} %`);
    const refreshWatchQuotes = () => {
        for (const row of watchPanel.querySelectorAll('.watch-row')) {
            const item = row.dataset.symbol;
            loadQuote(item).then((quote) => {
                row.querySelector('.watch-row__price').textContent = formatQuote(quote.price);
                const change = row.querySelector('.watch-row__change');
                change.textContent = watchPercent(quote.change);
                change.classList.toggle('is-positive', quote.change > 0);
                change.classList.toggle('is-negative', quote.change < 0);
                checkAlerts({ [item]: quote.price });
            }).catch(() => {
                row.querySelector('.watch-row__price').textContent = '—';
            });
        }
    };
    const renderWatch = () => {
        const toggle = menuElement('button', 'chart-tool watch-panel__toggle', null);
        setIcon(toggle, isWatched(symbol) ? 'starFilled' : 'star', isWatched(symbol) ? `Retirer ${symbol} de la liste` : `Ajouter ${symbol} à la liste`);
        toggle.addEventListener('click', () => toggleWatched(symbol));
        const rows = readWatchlist().map((item) => {
            const row = menuElement('div', `watch-row${item === symbol ? ' is-current' : ''}`);
            row.dataset.symbol = item;
            const name = menuElement('button', 'watch-row__symbol', item);
            name.title = `Afficher ${item}`;
            name.addEventListener('click', () => changeSymbol(item));
            const remove = menuElement('button', 'watch-row__remove', '×');
            remove.title = 'Retirer de la liste';
            remove.setAttribute('aria-label', `Retirer ${item} de la liste`);
            remove.addEventListener('click', () => toggleWatched(item));
            row.append(name, menuElement('span', 'watch-row__price', '…'), menuElement('span', 'watch-row__change'), remove);
            for (const node of [name, row.children[1]]) node.dataset.noTranslate = '';
            return row;
        });
        watchPanel.replaceChildren(toggle, ...(rows.length ? rows : [menuElement('p', 'chart-menu__empty', 'Ta liste est vide.')]),
            menuElement('p', 'chart-menu__note', 'Cryptos actualisées toutes les 15 s, autres actifs toutes les 2 min.'));
        refreshWatchQuotes();
    };
    const renderAlerts = () => {
        const last = allCandles.at(-1)?.close;
        const form = menuElement('form', 'alert-form');
        const input = menuElement('input', 'chart-input');
        input.type = 'number';
        input.step = 'any';
        input.min = '0';
        input.required = true;
        input.value = last > 0 ? String(roundPrice(last)) : '';
        input.setAttribute('aria-label', `Prix de l’alerte sur ${symbol}`);
        const create = menuElement('button', 'chart-tool', `Créer l’alerte sur ${symbol}`);
        create.type = 'submit';
        const error = menuElement('p', 'chart-menu__note is-negative');
        error.hidden = true;
        form.append(input, create, error);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            try {
                addAlert(symbol, Number(input.value), allCandles.at(-1)?.close);
                askNotifications().then(() => !alertPanel.hidden && renderAlerts());
            } catch (caught) {
                error.textContent = caught.message;
                error.hidden = false;
            }
        });
        const rows = readAlerts().map((alert) => {
            const row = menuElement('div', 'watch-row');
            const name = menuElement('button', 'watch-row__symbol', alert.symbol);
            name.dataset.noTranslate = '';
            name.addEventListener('click', () => changeSymbol(alert.symbol));
            const level = menuElement('span', 'watch-row__price', `${alert.direction === 'above' ? '≥' : '≤'} ${formatQuote(alert.price)}`);
            level.dataset.noTranslate = '';
            const remove = menuElement('button', 'watch-row__remove', '×');
            remove.title = 'Supprimer l’alerte';
            remove.setAttribute('aria-label', 'Supprimer l’alerte');
            remove.addEventListener('click', () => removeAlert(alert.id));
            row.append(name, level, menuElement('span', 'watch-row__change'), remove);
            return row;
        });
        const state = notificationsState();
        const notice = state === 'default'
            ? menuElement('button', 'chart-tool', 'Activer les notifications du navigateur')
            : menuElement('p', 'chart-menu__note', state === 'granted'
                ? 'Notifications du navigateur activées.'
                : 'Notifications du navigateur indisponibles : l’alerte s’affiche seulement sur la page, avec un son.');
        if (state === 'default') notice.addEventListener('click', () => askNotifications().then(renderAlerts));
        alertPanel.replaceChildren(form, ...(rows.length ? rows : [menuElement('p', 'chart-menu__empty', 'Aucune alerte. Clic droit sur le graphique pour en poser une à un prix.')]), notice,
            menuElement('p', 'chart-menu__note', 'Vérifiées tant qu’une page Graphiques est ouverte : en continu pour les actifs affichés, toutes les 20 s pour les cryptos.'));
    };
    let watchTimer = null;
    const refreshPanels = () => {
        if (!watchPanel.hidden) renderWatch();
        if (!alertPanel.hidden) renderAlerts();
    };
    const showPanel = (view) => {
        window.clearInterval(watchTimer);
        watchPanel.hidden = view !== 'watch';
        alertPanel.hidden = view !== 'alerts';
        refreshPanels();
        if (view === 'watch') watchTimer = window.setInterval(refreshWatchQuotes, 15000);
    };
    window.addEventListener('tradio-lists-change', refreshPanels);
    // The price of the chart on screen is checked against the alerts as it moves.
    if (!challenge) {
        startAlertPolling();
        window.setInterval(() => {
            const last = allCandles.at(-1)?.close;
            if (!replay && !closeOnlySeries && last > 0) checkAlerts({ [symbol]: last });
        }, 1500);
    }
    container.querySelector('[data-chart-symbol-form]').addEventListener('submit', (event) => event.preventDefault());
    container.querySelector('[data-chart-symbol]').addEventListener('click', () => openSymbolSearch({ current: symbol, onPick: changeSymbol }));
    footprintButton?.addEventListener('click', () => setIndicatorEnabled('footprint', !settings.indicators.footprint.enabled));
    container.querySelector('[data-chart-compare]')?.addEventListener('click', () => openSymbolSearch({ current: settings.compareSymbol || symbol, onPick: setCompare }));
    intervalPicker.addEventListener('change', (event) => {
        interval = event.target.value;
        onViewChange?.();
        loadCandles();
    });
    // One button per family in the side bar; the other tools of the family open in a menu beside it.
    const TOOL_GROUPS = [
        ['Lignes', ['trend', 'ray', 'hline', 'hray', 'vline', 'cross', 'arrow', 'channel']],
        ['Formes et texte', ['rect', 'ellipse', 'text', 'pricelabel']],
        ['Mesures', ['fib', 'measure', 'vprofile', 'avwap']],
        ['Positions', ['longpos', 'shortpos']]
    ];
    const sidebar = container.querySelector('.chart-sidebar');
    let openToolMenu = null;
    const closeToolMenu = () => {
        if (!openToolMenu) return;
        openToolMenu.menu.hidden = true;
        openToolMenu.caret.setAttribute('aria-expanded', 'false');
        openToolMenu = null;
    };
    if (sidebar) {
        for (const [label, tools] of TOOL_GROUPS) {
            const buttons = tools.map((tool) => sidebar.querySelector(`[data-tool="${tool}"]`)).filter(Boolean);
            if (buttons.length < 2) continue;
            const group = document.createElement('div');
            group.className = 'chart-tool-group';
            const menu = document.createElement('div');
            menu.className = 'chart-tool-menu';
            menu.hidden = true;
            menu.setAttribute('role', 'group');
            menu.setAttribute('aria-label', label);
            const caret = document.createElement('button');
            caret.type = 'button';
            caret.className = 'chart-tool-group__caret';
            caret.textContent = '›';
            caret.title = `${label} : autres outils`;
            caret.setAttribute('aria-label', `${label} : autres outils`);
            caret.setAttribute('aria-expanded', 'false');
            buttons[0].before(group);
            group.append(buttons[0], caret, menu);
            buttons.slice(1).forEach((button) => menu.append(button));
            const setFace = (button) => {
                if (button.parentElement === group) return;
                buttons.forEach((item) => item !== button && menu.append(item));
                group.prepend(button);
            };
            buttons.forEach((button) => button.addEventListener('click', () => {
                setFace(button);
                closeToolMenu();
            }));
            caret.addEventListener('click', () => {
                const wasOpen = openToolMenu?.menu === menu;
                closeToolMenu();
                if (wasOpen) return;
                menu.hidden = false;
                caret.setAttribute('aria-expanded', 'true');
                const rect = group.getBoundingClientRect();
                menu.style.left = `${rect.right + 6}px`;
                menu.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - menu.offsetHeight - 8))}px`;
                openToolMenu = { menu, caret };
            });
        }
        // Families replace the separators that used to split the long list.
        sidebar.querySelectorAll('.chart-sidebar__separator').forEach((separator) => {
            const next = separator.nextElementSibling;
            if (!next || next.classList.contains('chart-sidebar__separator') || next.classList.contains('chart-tool-group')) separator.remove();
        });
        document.addEventListener('pointerdown', (event) => {
            if (openToolMenu && !event.target.closest?.('.chart-tool-group')) closeToolMenu();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeToolMenu();
        });
        sidebar.addEventListener('scroll', closeToolMenu);
    }

    toolButtons.forEach((button) => {
        button.addEventListener('click', () => setTool(button.dataset.tool));
        if (TOOL_DEFS[button.dataset.tool]) {
            const openDefaults = (event) => {
                event.preventDefault();
                const type = button.dataset.tool;
                openSettingsDialog({ title: `${TOOL_DEFS[type].label} · réglages`, params: TOOL_DEFS[type].params, values: settings.tools[type], onChange: persist });
            };
            button.addEventListener('dblclick', openDefaults);
            button.addEventListener('contextmenu', openDefaults);
        }
    });
    visibilityButton.addEventListener('click', () => {
        settings.drawingsVisible = !settings.drawingsVisible;
        persist();
        updateVisibilityButton();
        if (!settings.drawingsVisible) select(null);
    });
    container.querySelector('[data-clear-drawings]').addEventListener('click', () => {
        drawingsBySymbol[symbol] = [];
        saveDrawings();
        select(null);
    });
    settingsButton.addEventListener('click', () => openSettingsDialog({
        title: CHART_DEF.label,
        params: CHART_DEF.params,
        values: settings.chart,
        onChange: () => {
            persist();
            applyChartSettings();
        }
    }));
    container.querySelector('[data-more-menu]')?.addEventListener('click', (event) => {
        if (event.target.closest('button')) event.currentTarget.open = false;
    });

    symbolLabel.textContent = symbol;
    setPicker(intervalPicker, interval);
    replayButton.addEventListener('click', toggleReplay);
    replayPlayButton.addEventListener('click', playReplay);
    container.querySelector('[data-replay-step]').addEventListener('click', () => {
        pauseReplay();
        stepReplay();
    });
    container.querySelector('[data-replay-exit]').addEventListener('click', exitReplay);
    container.querySelector('[data-replay-speed]').addEventListener('change', () => {
        if (replay?.timer) {
            pauseReplay();
            playReplay();
        }
    });
    updateReplayUi();
    const engineSelect = container.querySelector('[data-chart-engine]');
    if (engineSelect) {
        engineSelect.value = chartEngine;
        engineSelect.addEventListener('change', () => {
            try {
                localStorage.setItem(ENGINE_KEY, engineSelect.value);
            } catch {}
            const address = new URL(window.location.href);
            address.searchParams.delete('engine');
            address.searchParams.set('symbol', symbol);
            window.location.href = address.toString();
        });
    }
    typePicker.addEventListener('change', (event) => {
        settings.chart.type = event.target.value;
        persist();
        applyChartSettings();
    });
    // Layout templates: a named copy of the appearance and indicator settings.
    const templateList = container.querySelector('[data-template-list]');
    const renderTemplates = () => {
        if (!templateList) return;
        templateList.replaceChildren();
        // Ready-made workspaces: a time unit and the tools that go with it.
        const applyInterval = (value) => {
            if (!value || intervalPicker.value === value || ![...intervalPicker.options].some((option) => option.value === value)) return;
            intervalPicker.value = value;
            intervalPicker.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const heading = document.createElement('p');
        heading.className = 'chart-menu__empty';
        heading.textContent = 'Espaces de travail prêts à l’emploi';
        templateList.append(heading);
        for (const [name, unit, keys] of WORKSPACES) {
            const preset = document.createElement('button');
            preset.type = 'button';
            preset.className = 'chart-menu__action';
            preset.textContent = name;
            preset.title = 'Change l’unité de temps et les indicateurs affichés';
            preset.addEventListener('click', () => {
                for (const key of Object.keys(INDICATOR_DEFS)) settings.indicators[key].enabled = keys.includes(key);
                persist();
                applyChartSettings();
                renderIndicators();
                renderIndicatorList();
                applyInterval(unit);
            });
            templateList.append(preset);
        }
        const mine = document.createElement('p');
        mine.className = 'chart-menu__heading';
        mine.textContent = 'Mes modèles';
        templateList.append(mine);
        const names = Object.keys(settings.templates);
        if (names.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'chart-menu__empty';
            empty.textContent = 'Aucun modèle enregistré.';
            templateList.append(empty);
        }
        for (const name of names) {
            const row = document.createElement('div');
            row.className = 'chart-menu__row';
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'chart-menu__action';
            apply.textContent = name;
            apply.title = 'Appliquer ce modèle';
            apply.addEventListener('click', () => {
                const template = settings.templates[name];
                Object.assign(settings.chart, structuredClone(template.chart));
                for (const [key, value] of Object.entries(template.indicators)) {
                    if (settings.indicators[key]) Object.assign(settings.indicators[key], structuredClone(value));
                }
                persist();
                applyChartSettings();
                renderIndicators();
                renderIndicatorList();
                applyInterval(template.interval);
            });
            row.append(apply, iconButton('close', `Supprimer le modèle ${name}`, () => {
                delete settings.templates[name];
                persist();
                renderTemplates();
            }));
            templateList.append(row);
        }
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'chart-menu__action chart-menu__action--save';
        save.textContent = 'Enregistrer la mise en page actuelle…';
        save.addEventListener('click', () => {
            const name = (window.prompt('Nom du modèle :') ?? '').trim().slice(0, 40);
            if (!name) return;
            settings.templates[name] = { chart: structuredClone(settings.chart), indicators: structuredClone(settings.indicators), interval };
            persist();
            renderTemplates();
        });
        templateList.append(save);
    };
    renderTemplates();
    select(null);
    setTool('cursor');
    updateVisibilityButton();
    renderIndicatorList();
    applyChartSettings();
    requestAnimationFrame(drawOverlay);
    loadCandles();

    return {
        get symbol() {
            return symbol;
        },
        get interval() {
            return interval;
        },
        get replayPrice() {
            return replay ? candles.at(-1)?.close ?? null : null;
        },
        get tool() {
            return activeTool;
        },
        setTool,
        showPanel,
        get closeOnly() {
            return closeOnlySeries;
        },
        get lastPrice() {
            return allCandles.at(-1)?.close ?? null;
        },
        setPositions(nextPositions) {
            positions = nextPositions;
            renderTradeLines();
        },
        setOrders(nextOrders) {
            orders = nextOrders;
            renderTradeLines();
        },
        setDraft(nextDraft) {
            draft = nextDraft;
            renderTradeLines();
        }
    };
};
