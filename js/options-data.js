// Option chain, trades and implied volatility from Deribit's public API (free, no key). BTC and ETH only.
const API = 'https://www.deribit.com/api/v2/public/';
const SOCKET = 'wss://www.deribit.com/ws/api/v2';
const MONTHS = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
const YEAR = 365 * 86400 * 1000;
const CACHE_TIME = 60 * 1000;
export const OPTION_CURRENCIES = ['BTC', 'ETH'];
export const GEX_SCOPES = [
    { value: 'near', label: 'Échéance la plus proche' },
    { value: 'week', label: '7 prochains jours' },
    { value: 'month', label: '31 prochains jours' },
    { value: 'all', label: 'Toutes les échéances' }
];

const call = async (method, params) => {
    const response = await fetch(`${API}${method}?${new URLSearchParams(params)}`);
    if (!response.ok) throw new Error(`Deribit ${response.status}`);
    const body = await response.json();
    if (body.error) throw new Error(body.error.message ?? 'Deribit');
    return body.result;
};

// BTC-18DEC26-50000-C → expiry (08:00 UTC), strike, call or put.
export const parseInstrument = (name) => {
    const match = /^[A-Z]+-(\d{1,2})([A-Z]{3})(\d{2})-(\d+)-([CP])$/.exec(name ?? '');
    if (!match || !(match[2] in MONTHS)) return null;
    return { expiry: Date.UTC(2000 + Number(match[3]), MONTHS[match[2]], Number(match[1]), 8), strike: Number(match[4]), type: match[5] };
};

const density = (value) => Math.exp(-value * value / 2) / Math.sqrt(2 * Math.PI);
// Black-Scholes gamma with a zero rate: change of delta for a one-dollar move of the underlying.
export const gammaOf = (spot, strike, years, volatility) => {
    if (!(years > 0) || !(volatility > 0) || !(spot > 0)) return 0;
    const spread = volatility * Math.sqrt(years);
    return density((Math.log(spot / strike) + volatility * volatility * years / 2) / spread) / (spot * spread);
};

const chains = new Map();
export const loadOptionChain = (currency) => {
    const cached = chains.get(currency);
    if (cached && Date.now() - cached.time < CACHE_TIME) return cached.promise;
    const promise = call('get_book_summary_by_currency', { currency, kind: 'option' }).then((rows) => {
        const now = Date.now();
        const contracts = [];
        let spot = 0;
        for (const row of rows) {
            const parsed = parseInstrument(row.instrument_name);
            if (!parsed || parsed.expiry <= now) continue;
            spot = spot || Number(row.estimated_delivery_price) || Number(row.underlying_price);
            contracts.push({
                ...parsed,
                name: row.instrument_name,
                openInterest: Number(row.open_interest) || 0,
                volume: Number(row.volume) || 0,
                volatility: (Number(row.mark_iv) || 0) / 100,
                forward: Number(row.underlying_price) || spot
            });
        }
        return { currency, time: now, spot, contracts, expiries: [...new Set(contracts.map((contract) => contract.expiry))].sort((first, second) => first - second) };
    });
    chains.set(currency, { time: Date.now(), promise });
    promise.catch(() => chains.delete(currency));
    return promise;
};

const inScope = (chain, scope) => {
    const limit = { week: 7, month: 31 }[scope];
    const nearest = chain.expiries[0];
    if (scope === 'all') return () => true;
    if (!limit) return (contract) => contract.expiry === nearest;
    const until = Math.max(nearest, chain.time + limit * 86400 * 1000);
    return (contract) => contract.expiry <= until;
};

// Gamma exposure per strike, in dollars of hedging for a 1 % move. Usual convention:
// market makers are assumed short calls and long puts, so calls count positive and puts negative.
export const computeGex = (chain, scope = 'near') => {
    const keep = inScope(chain, scope);
    const contracts = chain.contracts.filter((contract) => keep(contract) && contract.openInterest > 0);
    const exposure = (contract, spot) => gammaOf(spot, contract.strike, (contract.expiry - chain.time) / YEAR, contract.volatility) * contract.openInterest * spot * spot * 0.01;
    const strikes = new Map();
    for (const contract of contracts) {
        const row = strikes.get(contract.strike) ?? { strike: contract.strike, call: 0, put: 0 };
        const value = exposure(contract, contract.forward);
        if (contract.type === 'C') row.call += value;
        else row.put -= value;
        strikes.set(contract.strike, row);
    }
    const rows = [...strikes.values()].sort((first, second) => first.strike - second.strike).map((row) => ({ ...row, net: row.call + row.put }));
    const totalAt = (spot) => contracts.reduce((sum, contract) => sum + (contract.type === 'C' ? 1 : -1) * exposure(contract, spot), 0);
    // Gamma flip: the price nearest to spot where the total exposure changes sign.
    let flip = null;
    let previous = null;
    for (let step = -80; step <= 80; step += 1) {
        const price = chain.spot * (1 + step * 0.005);
        const total = totalAt(price);
        if (previous && Math.sign(total) !== Math.sign(previous.total) && total !== 0) {
            const crossing = previous.price + (price - previous.price) * (Math.abs(previous.total) / (Math.abs(previous.total) + Math.abs(total)));
            if (flip == null || Math.abs(crossing - chain.spot) < Math.abs(flip - chain.spot)) flip = crossing;
        }
        previous = { price, total };
    }
    const callWall = rows.reduce((best, row) => (row.call > (best?.call ?? 0) ? row : best), null);
    const putWall = rows.reduce((best, row) => (row.put < (best?.put ?? 0) ? row : best), null);
    return {
        rows,
        spot: chain.spot,
        total: rows.reduce((sum, row) => sum + row.net, 0),
        max: rows.reduce((max, row) => Math.max(max, row.call - row.put), 0),
        flip,
        callWall: callWall?.strike ?? null,
        putWall: putWall?.strike ?? null
    };
};

// One point per expiry: at-the-money implied volatility and open interest on each side.
export const termStructure = (chain) => chain.expiries.map((expiry) => {
    const contracts = chain.contracts.filter((contract) => contract.expiry === expiry);
    const forward = contracts[0]?.forward ?? chain.spot;
    const nearest = contracts.reduce((best, contract) => (contract.volatility > 0 && Math.abs(contract.strike - forward) < Math.abs((best?.strike ?? Infinity) - forward) ? contract : best), null);
    const atTheMoney = contracts.filter((contract) => contract.strike === nearest?.strike && contract.volatility > 0);
    return {
        expiry,
        volatility: atTheMoney.length ? (atTheMoney.reduce((sum, contract) => sum + contract.volatility, 0) / atTheMoney.length) * 100 : null,
        calls: contracts.reduce((sum, contract) => sum + (contract.type === 'C' ? contract.openInterest : 0), 0),
        puts: contracts.reduce((sum, contract) => sum + (contract.type === 'P' ? contract.openInterest : 0), 0)
    };
});

export const putCallRatios = (chain) => {
    const sum = (type, field) => chain.contracts.reduce((total, contract) => total + (contract.type === type ? contract[field] : 0), 0);
    const ratio = (field) => (sum('C', field) > 0 ? sum('P', field) / sum('C', field) : null);
    return { openInterest: ratio('openInterest'), volume: ratio('volume') };
};

// Deribit's volatility index (the crypto counterpart of the VIX), hourly over the last 30 days.
export const loadVolatilityIndex = async (currency) => {
    const end = Date.now();
    const result = await call('get_volatility_index_data', { currency, start_timestamp: end - 30 * 86400 * 1000, end_timestamp: end, resolution: 3600 });
    return (result.data ?? []).map((row) => ({ time: row[0], value: Number(row[4]) }));
};

const toTrade = (row) => {
    const parsed = parseInstrument(row.instrument_name);
    if (!parsed) return null;
    const amount = Number(row.amount) || 0;
    return {
        ...parsed,
        id: String(row.trade_id),
        name: row.instrument_name,
        time: Number(row.timestamp),
        side: row.direction === 'sell' ? 'sell' : 'buy',
        amount,
        premium: Number(row.price) * amount * Number(row.index_price),
        notional: amount * Number(row.index_price),
        volatility: Number(row.iv) || null,
        spot: Number(row.index_price),
        block: row.block_trade_id != null,
        liquidation: row.liquidation != null
    };
};

export const loadOptionTrades = async (currency, count = 300) => {
    const result = await call('get_last_trades_by_currency', { currency, kind: 'option', count, sorting: 'desc' });
    return (result.trades ?? []).map(toTrade).filter(Boolean);
};

// Live option trades; returns a function that closes the stream.
export const watchOptionTrades = (currency, onTrades) => {
    let socket = null;
    let retry = null;
    let closed = false;
    const open = () => {
        socket = new WebSocket(SOCKET);
        socket.addEventListener('open', () => socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'public/subscribe', params: { channels: [`trades.option.${currency}.100ms`] } })));
        socket.addEventListener('message', (event) => {
            try {
                const rows = JSON.parse(event.data).params?.data;
                if (Array.isArray(rows)) onTrades(rows.map(toTrade).filter(Boolean));
            } catch {}
        });
        socket.addEventListener('close', () => {
            if (!closed) retry = window.setTimeout(open, 5000);
        });
    };
    open();
    return () => {
        closed = true;
        window.clearTimeout(retry);
        socket?.close();
    };
};
