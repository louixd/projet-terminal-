// Order books of other exchanges, added to the Binance book of the liquidity map when chosen in its settings.
// Both feeds are public and need no account: Coinbase sends its whole book, Bybit the 1,000 nearest levels per side.

export const EXTRA_SOURCES = {
    coinbase: {
        label: 'Coinbase',
        url: 'wss://advanced-trade-ws.coinbase.com',
        subscribe: (base) => [
            { type: 'subscribe', product_ids: [`${base}-USD`], channel: 'level2' },
            // Without a heartbeat subscription Coinbase may close a quiet connection.
            { type: 'subscribe', product_ids: [`${base}-USD`], channel: 'heartbeats' }
        ]
    },
    bybit: {
        label: 'Bybit',
        url: 'wss://stream.bybit.com/v5/public/spot',
        subscribe: (base) => [{ op: 'subscribe', args: [`orderbook.1000.${base}USDT`] }],
        ping: { op: 'ping' }
    }
};

const apply = (side, price, quantity) => {
    const size = Number(quantity);
    if (size === 0) side.delete(Number(price));
    else side.set(Number(price), size);
};

export const openExtraBook = (name, base) => {
    const source = EXTRA_SOURCES[name];
    const book = { name, label: source.label, bids: new Map(), asks: new Map(), ready: false, updated: 0, failed: false };
    let socket = null;
    let pinger = null;
    let closed = false;
    let sequence = null;
    let retries = 0;

    const reset = () => {
        book.bids = new Map();
        book.asks = new Map();
        book.ready = false;
        sequence = null;
    };
    const restart = () => {
        socket?.close();
    };
    const onCoinbase = (message) => {
        if (message.type === 'error') {
            book.failed = true;
            return;
        }
        if (typeof message.sequence_num === 'number') {
            // Messages are numbered on the connection: a hole means one was lost, so start over.
            if (sequence != null && message.sequence_num !== sequence + 1) {
                restart();
                return;
            }
            sequence = message.sequence_num;
        }
        if (message.channel !== 'l2_data') return;
        for (const event of message.events ?? []) {
            if (event.type === 'snapshot') {
                book.bids = new Map();
                book.asks = new Map();
                book.ready = true;
            } else if (!book.ready) continue;
            for (const update of event.updates ?? []) apply(update.side === 'bid' ? book.bids : book.asks, update.price_level, update.new_quantity);
        }
        if (book.ready) book.updated = Date.now();
    };
    const onBybit = (message) => {
        if (message.op === 'subscribe' && message.success === false) {
            book.failed = true;
            return;
        }
        if (!message.topic || !message.data) return;
        if (message.type === 'snapshot') {
            book.bids = new Map();
            book.asks = new Map();
            book.ready = true;
        } else if (!book.ready) return;
        for (const [price, quantity] of message.data.b ?? []) apply(book.bids, price, quantity);
        for (const [price, quantity] of message.data.a ?? []) apply(book.asks, price, quantity);
        book.updated = Date.now();
    };

    const connect = () => {
        if (closed) return;
        reset();
        socket = new WebSocket(source.url);
        socket.onopen = () => {
            for (const message of source.subscribe(base)) socket.send(JSON.stringify(message));
            if (source.ping) pinger = window.setInterval(() => socket?.readyState === 1 && socket.send(JSON.stringify(source.ping)), 20_000);
        };
        socket.onmessage = (event) => {
            let message;
            try {
                message = JSON.parse(event.data);
            } catch {
                return;
            }
            if (name === 'coinbase') onCoinbase(message);
            else onBybit(message);
            if (book.ready) retries = 0;
        };
        socket.onclose = () => {
            window.clearInterval(pinger);
            pinger = null;
            book.ready = false;
            if (closed || book.failed) return;
            retries += 1;
            window.setTimeout(connect, Math.min(60_000, 4000 * retries));
        };
    };
    connect();

    book.close = () => {
        closed = true;
        window.clearInterval(pinger);
        if (socket) {
            socket.onclose = null;
            socket.close();
        }
        socket = null;
    };
    // Best bid and ask, or null while the book is not usable.
    book.top = () => {
        if (!book.ready || Date.now() - book.updated > 15_000 || book.bids.size === 0 || book.asks.size === 0) return null;
        let bid = -Infinity;
        let ask = Infinity;
        for (const price of book.bids.keys()) if (price > bid) bid = price;
        for (const price of book.asks.keys()) if (price < ask) ask = price;
        return bid < ask ? { bid, ask } : null;
    };
    return book;
};
