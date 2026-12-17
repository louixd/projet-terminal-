// Candles of Binance perpetual contracts, with the volume bought aggressively in each one (free public data).
// They follow the candles of the chart: same interval, loaded back to the same date, then refreshed every few seconds.
const API = 'https://fapi.binance.com/fapi/v1/klines';
const PAGE = 1500;
const MAX_PAGES = 40;
const PAGE_PAUSE = 150;
const REFRESH = 5000;
// Cheap coins are quoted by the thousand on the futures market (1000PEPEUSDT): sizes are brought back to one coin.
const CONTRACTS = [['', 1], ['1000', 1000]];

export const createPerpetualCandles = (onChange) => {
    let key = '';
    let session = 0;
    let timer = null;
    let candles = new Map();
    let contract = null;
    let oldest = null;
    let newest = null;
    let complete = false;
    let loading = false;
    let refreshing = false;
    let missing = false;
    let frozen = false;

    const stop = () => {
        if (!key) return;
        session += 1;
        window.clearInterval(timer);
        timer = null;
        key = '';
        candles = new Map();
        contract = null;
        oldest = null;
        newest = null;
        complete = false;
        loading = false;
        refreshing = false;
        missing = false;
    };

    const read = async ([prefix, size], base, interval, query) => {
        const response = await fetch(`${API}?symbol=${prefix}${base}USDT&interval=${interval}${query}`);
        // 400: this contract does not exist.
        if (response.status === 400) return null;
        if (!response.ok) throw new Error(`perpetual candles ${response.status}`);
        return (await response.json()).map((row) => ({ time: Math.floor(row[0] / 1000), volume: Number(row[5]) * size, takerBuy: Number(row[9]) * size }));
    };
    const store = (list) => {
        for (const candle of list) candles.set(candle.time, candle);
        if (list.length === 0) return;
        oldest = Math.min(oldest ?? Infinity, list[0].time);
        newest = Math.max(newest ?? 0, list.at(-1).time);
    };

    const loadBack = async (base, interval, target) => {
        const current = session;
        loading = true;
        try {
            if (!contract) {
                for (const candidate of CONTRACTS) {
                    const list = await read(candidate, base, interval, `&limit=${PAGE}`);
                    if (current !== session) return;
                    if (!list) continue;
                    contract = candidate;
                    complete = list.length < PAGE;
                    store(list);
                    break;
                }
                missing = !contract;
                onChange();
            }
            for (let page = 0; contract && !complete && oldest > target && page < MAX_PAGES; page += 1) {
                await new Promise((resolve) => window.setTimeout(resolve, PAGE_PAUSE));
                const list = await read(contract, base, interval, `&limit=${PAGE}&endTime=${oldest * 1000 - 1}`);
                if (current !== session) return;
                complete = !list || list.length < PAGE;
                store(list ?? []);
                onChange();
            }
        } catch (error) {
            console.error('Unable to load the perpetual candles:', error);
            // Leave the service alone for a moment before another attempt.
            await new Promise((resolve) => window.setTimeout(resolve, 15000));
        } finally {
            if (current === session) loading = false;
        }
    };

    const refresh = async (base, interval, seconds) => {
        if (frozen || refreshing || !contract || newest == null || document.hidden) return;
        const current = session;
        refreshing = true;
        try {
            // Everything since the last candle known, so a pause (tab in the background) leaves no hole.
            const limit = Math.min(PAGE, Math.ceil((Date.now() / 1000 - newest) / seconds) + 2);
            const list = await read(contract, base, interval, `&limit=${limit}`);
            if (current !== session) return;
            store(list ?? []);
            onChange();
        } catch (error) {
            console.error('Unable to refresh the perpetual candles:', error);
        } finally {
            if (current === session) refreshing = false;
        }
    };

    return {
        stop,
        get missing() {
            return missing;
        },
        at: (time) => candles.get(time),
        follow(base, interval, seconds, target, paused) {
            frozen = paused;
            const wanted = `${base}:${interval}`;
            if (wanted !== key) {
                stop();
                key = wanted;
                timer = window.setInterval(() => refresh(base, interval, seconds), REFRESH);
            }
            if (!loading && !missing && (!contract || (!complete && oldest > target))) loadBack(base, interval, target);
        }
    };
};
