// Reading tools computed from the footprint (real trades filed by candle and price row) and from candles.
// Everything here is a pure calculation: no network, no drawing. A signal is only looked for in a closed
// candle, so it never appears and then vanishes while the candle is still being built.
// `rows` is a Map(price row → [bought, sold]), the two sides being the aggressive ones.

const MULTIPLES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const ROWS_PER_CANDLE = 10;

// Smallest price move of a market, read from the decimals of its candles: 45676.43 → 0.01, 0.00000385 → 0.00000001.
export const priceTick = (candles) => {
    let decimals = 0;
    for (const candle of candles.slice(-200)) {
        for (const price of [candle.high, candle.low, candle.close]) {
            const [digits, exponent] = String(price).split('e');
            decimals = Math.max(decimals, (digits.split('.')[1]?.length ?? 0) - Number(exponent ?? 0));
        }
    }
    return 10 ** -decimals;
};

// Height of a price row, in fine footprint steps: an ordinary candle is split into about ten rows, none of them
// smaller than the smallest price move (a row between two possible prices would always be empty).
export const rowMultiple = (candles, step) => {
    const ranges = candles.map((candle) => candle.high - candle.low).filter((range) => range > 0).sort((first, second) => first - second);
    if (ranges.length === 0 || !(step > 0)) return 1;
    const wanted = (ranges[Math.floor(ranges.length / 2)] / ROWS_PER_CANDLE / step) * 0.75;
    const least = priceTick(candles) / step - 1e-6;
    return MULTIPLES.find((multiple) => multiple >= wanted && multiple >= least) ?? MULTIPLES.at(-1);
};

export const readRows = (rows) => {
    const flow = { bought: 0, sold: 0, low: Infinity, high: -Infinity, topBuy: { row: null, volume: 0 }, topSell: { row: null, volume: 0 } };
    for (const [row, [bought, sold]] of rows) {
        flow.bought += bought;
        flow.sold += sold;
        if (row < flow.low) flow.low = row;
        if (row > flow.high) flow.high = row;
        if (bought > flow.topBuy.volume) flow.topBuy = { row, volume: bought };
        if (sold > flow.topSell.volume) flow.topSell = { row, volume: sold };
    }
    return flow;
};

// The trades kept for a candle must add up to the volume published for it: a gap in the feed is not read as a signal.
export const isComplete = (flow, volume) => volume > 0 && Math.abs(flow.bought + flow.sold - volume) <= volume * 0.01;

// Runs of at least `stack` consecutive rows where one side outweighs the other `ratio` times. The comparison is
// diagonal, as in the footprint: buyers of a row against sellers of the row below. Rows that barely traded are skipped.
export const findStacks = (rows, flow, { ratio, stack, minShare }) => {
    const floor = ((flow.bought + flow.sold) / (2 * rows.size)) * (minShare / 100);
    const found = [];
    for (const side of ['buy', 'sell']) {
        let first = null;
        for (let row = flow.low; row <= flow.high + 1; row += 1) {
            const own = rows.get(row)?.[side === 'buy' ? 0 : 1] ?? 0;
            const opposite = side === 'buy' ? rows.get(row - 1)?.[1] : rows.get(row + 1)?.[0];
            const dominant = own > 0 && own >= floor && opposite !== undefined && own >= ratio * opposite;
            if (dominant && first == null) first = row;
            if (!dominant && first != null) {
                if (row - first >= stack) found.push({ side, low: first, high: row - 1 });
                first = null;
            }
        }
    }
    return found;
};

// Index of the candle that ends a zone, or null while it still stands. 'touch': the price has left the zone, then
// comes back to it. 'cross': a candle closes beyond its far side. Breaking a zone always ends it.
export const zoneEnd = ({ side, bottom, top }, candles, start, mode) => {
    const broken = (candle) => (side === 'buy' ? candle.close < bottom : candle.close > top);
    const outside = (candle) => (side === 'buy' ? candle.close > top : candle.close < bottom);
    let left = outside(candles[start]);
    for (let index = start + 1; index < candles.length; index += 1) {
        const candle = candles[index];
        if (broken(candle)) return index;
        if (mode === 'touch' && left && candle.low <= top && candle.high >= bottom) return index;
        if (outside(candle)) left = true;
    }
    return null;
};

// Absorption: the busiest row of one side is unusually heavy, sits at the end of the candle that side was pushing
// to, and the price still closed on the other side of it. `usual` is the ordinary size of that busiest row.
const EDGE = 0.25;
export const findAbsorption = (flow, usual, candle, rowSize, factor) => {
    const edge = Math.max(1, Math.round((flow.high - flow.low) * EDGE));
    const found = [];
    const { topSell, topBuy } = flow;
    if (topSell.row != null && usual.sold > 0 && topSell.volume >= factor * usual.sold && topSell.row - flow.low <= edge && candle.close >= (topSell.row + 1) * rowSize) {
        found.push({ side: 'sell', row: topSell.row, volume: topSell.volume });
    }
    if (topBuy.row != null && usual.bought > 0 && topBuy.volume >= factor * usual.bought && flow.high - topBuy.row <= edge && candle.close <= topBuy.row * rowSize) {
        found.push({ side: 'buy', row: topBuy.row, volume: topBuy.volume });
    }
    return found;
};
// The level held: none of the following candles closed beyond the absorbed row.
export const absorptionHeld = (signal, following, rowSize) => following.every((candle) => (
    signal.side === 'sell' ? candle.close >= signal.row * rowSize : candle.close <= (signal.row + 1) * rowSize
));

// Unfinished auction: at the very end of the candle the two sides were still trading, each for at least `minShare` %
// of an ordinary row. A finished one dries up: the last row is thin, or a single side is left.
export const findUnfinished = (rows, flow, minShare) => {
    const floor = ((flow.bought + flow.sold) / (2 * rows.size)) * (minShare / 100);
    const busy = (row) => Math.min(...rows.get(row)) >= floor;
    return { high: rows.size > 2 && busy(flow.high), low: rows.size > 2 && busy(flow.low) };
};

// Price step of the profile of a session: 1, 2 or 5 times a power of ten, about 0.02 % of the price.
const profileStep = (price) => {
    const raw = price * 0.0002;
    const power = 10 ** Math.floor(Math.log10(raw));
    const unit = raw / power;
    return (unit < 1.5 ? 1 : unit < 3.5 ? 2 : unit < 7.5 ? 5 : 10) * power;
};
// Most traded price of each finished session, with the first candle that came back to it (null: never retested).
// Candles give no detail below their own range, so the volume of each one is spread evenly between its low and its high.
export const sessionPocs = (candles, sessionOf) => {
    const tick = priceTick(candles);
    const sessions = [];
    for (let index = 0; index < candles.length; index += 1) {
        const id = sessionOf(candles[index].time);
        if (sessions.at(-1)?.id === id) sessions.at(-1).last = index;
        else sessions.push({ id, first: index, last: index });
    }
    // The first session is usually cut by the start of the history, and the last one is still running.
    return sessions.slice(1, -1).flatMap(({ id, first, last }) => {
        const step = Math.max(tick, profileStep(candles[first].close));
        const bins = new Map();
        for (let index = first; index <= last; index += 1) {
            const { low, high, volume } = candles[index];
            if (!(volume > 0)) continue;
            const from = Math.floor(low / step + 1e-6);
            const to = Math.max(from, Math.floor(high / step + 1e-6));
            for (let key = from; key <= to; key += 1) bins.set(key, (bins.get(key) ?? 0) + volume / (to - from + 1));
        }
        if (bins.size === 0) return [];
        const [row] = [...bins].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
        // A row one tick high is a price in itself; a taller one is summed up by its middle.
        const price = step === tick ? row * step : (row + 0.5) * step;
        let tested = null;
        for (let index = last + 1; index < candles.length && tested == null; index += 1) {
            if (candles[index].low <= price && candles[index].high >= price) tested = candles[index].time;
        }
        return [{ id, price, from: candles[last].time, tested }];
    });
};
