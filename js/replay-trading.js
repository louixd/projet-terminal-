// Local practice account used while the chart is in replay mode.
// Same rules as the server engine (margin, leverage, liquidation, fees, spread), run against replayed candles.
export const FEE_RATE = 0.0005;
export const SPREAD_RATE = 0.0002;
const INITIAL_BALANCE = 100000;

const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const directionOf = (side) => (side === 'short' ? -1 : 1);
const liquidationPrice = (side, entry, leverage) => (side === 'short'
    ? round(entry * (1 + 1 / leverage), 6)
    : leverage > 1 ? round(entry * (1 - 1 / leverage), 6) : null);
const bracketsValid = (side, reference, takeProfit, stopLoss) => (side === 'short'
    ? (takeProfit == null || takeProfit < reference) && (stopLoss == null || stopLoss > reference)
    : (takeProfit == null || takeProfit > reference) && (stopLoss == null || stopLoss < reference));
const BRACKET_ERROR = 'Niveaux de sortie invalides : en long, TP au-dessus et SL en dessous de l’entrée ; en short, l’inverse';

export const createReplayAccount = () => {
    let cash = INITIAL_BALANCE;
    let positions = [];
    let pending = [];
    let closed = [];
    let trades = [];
    let nextId = 1;
    let clock = Date.now();

    const stamp = () => new Date(clock * 1000).toISOString();
    const id = () => `replay-${nextId++}`;

    const open = ({ symbol, side, quantity, leverage, takeProfit, stopLoss }, price, prepaid = 0) => {
        const direction = directionOf(side);
        const fill = round(price * (1 + direction * SPREAD_RATE / 2), 6);
        if (!bracketsValid(side, fill, takeProfit, stopLoss)) throw new Error(BRACKET_ERROR);
        const margin = round(quantity * fill / leverage);
        const fee = round(quantity * fill * FEE_RATE);
        if (margin < 0.01) throw new Error('La marge doit être d’au moins un centime');
        if (cash + prepaid < margin + fee) throw new Error('Liquidités virtuelles insuffisantes (marge + frais)');
        cash = round(cash + prepaid - margin - fee);
        const position = {
            id: id(), symbol, side, quantity, leverage, entry_price: fill, current_price: fill, margin_locked: margin, fees_paid: fee,
            take_profit_price: takeProfit ?? null, stop_loss_price: stopLoss ?? null, limit_exit_price: null, opened_at: stamp()
        };
        positions.push(position);
        trades.unshift({ id: id(), position_id: position.id, symbol, action: side === 'short' ? 'short' : 'buy', quantity, leverage, price: fill, realized_pnl: null, created_at: stamp() });
        return { status: 'filled', side, symbol, price: fill, margin, fee, position_id: position.id };
    };

    const close = (position, marketPrice, exact = false) => {
        const direction = directionOf(position.side);
        const liquidation = liquidationPrice(position.side, position.entry_price, position.leverage);
        let status = 'closed';
        let action = position.side === 'short' ? 'cover' : 'sell';
        let exit;
        if (liquidation != null && direction * (marketPrice - liquidation) <= 0) {
            exit = liquidation;
            status = 'liquidated';
            action = 'liquidation';
        } else {
            exit = exact ? round(marketPrice, 6) : round(marketPrice * (1 - direction * SPREAD_RATE / 2), 6);
        }
        const gross = round(direction * position.quantity * (exit - position.entry_price));
        const fee = round(position.quantity * exit * FEE_RATE);
        const cashReturn = Math.max(0, round(position.margin_locked + gross - fee));
        const net = round(cashReturn - position.margin_locked - position.fees_paid);
        cash = round(cash + cashReturn);
        positions = positions.filter((item) => item !== position);
        closed.unshift({
            id: position.id, symbol: position.symbol, side: position.side, status, quantity: position.quantity, leverage: position.leverage,
            entry_price: position.entry_price, exit_price: exit, invested: position.margin_locked, exposure: round(position.quantity * position.entry_price),
            fees_paid: round(position.fees_paid + fee), realized_pnl: net, return_percent: round((net / position.margin_locked) * 100),
            opened_at: position.opened_at, closed_at: stamp()
        });
        trades.unshift({ id: id(), position_id: position.id, symbol: position.symbol, action, quantity: position.quantity, leverage: position.leverage, price: exit, realized_pnl: net, created_at: stamp() });
        return { status, side: position.side, price: exit, realized_pnl: net };
    };

    const findPosition = (positionId) => {
        const position = positions.find((item) => item.id === positionId);
        if (!position) throw new Error('Position ouverte introuvable');
        return position;
    };

    return {
        setClock(time) {
            clock = time;
        },
        placeOrder({ symbol, side, quantity, leverage, limitPrice, takeProfit, stopLoss, orderType = 'limit' }, price) {
            if (!(quantity > 0) || !(leverage >= 1 && leverage <= 10) || !(price > 0) || !['long', 'short'].includes(side)) throw new Error('Ordre simulé invalide');
            const order = { symbol, side, quantity: round(quantity, 6), leverage, takeProfit, stopLoss };
            const direction = directionOf(side);
            // A limit order waits for a better price, a stop order for the price to break through its level.
            const stop = orderType === 'stop';
            if (limitPrice == null || (stop ? direction * (price - limitPrice) >= 0 : direction * (price - limitPrice) <= 0)) return open(order, price);
            if (!bracketsValid(side, limitPrice, takeProfit, stopLoss)) throw new Error(BRACKET_ERROR);
            const reserved = round(order.quantity * limitPrice / leverage);
            if (cash < reserved) throw new Error('Liquidités virtuelles insuffisantes');
            cash = round(cash - reserved);
            pending.push({ id: id(), ...order, limit_price: limitPrice, take_profit_price: takeProfit ?? null, stop_loss_price: stopLoss ?? null, reserved_margin: reserved, order_type: stop ? 'stop' : 'limit', created_at: stamp() });
            return { status: 'pending', side, symbol, limit_price: limitPrice, order_type: stop ? 'stop' : 'limit' };
        },
        cancelOrder(orderId) {
            const order = pending.find((item) => item.id === orderId);
            if (!order) throw new Error('Ordre limite introuvable');
            cash = round(cash + order.reserved_margin);
            pending = pending.filter((item) => item !== order);
            return { status: 'cancelled' };
        },
        closePosition(positionId, price) {
            return close(findPosition(positionId), price);
        },
        setBrackets(positionId, takeProfit, stopLoss) {
            const position = findPosition(positionId);
            // On an open position the stop may cross the entry to lock in a gain: only the order of the two levels matters.
            if (takeProfit != null && stopLoss != null && directionOf(position.side) * (takeProfit - stopLoss) <= 0) {
                throw new Error('Niveaux de sortie invalides : en long, le TP doit rester au-dessus du SL ; en short, en dessous');
            }
            position.take_profit_price = takeProfit ?? null;
            position.stop_loss_price = stopLoss ?? null;
            return { status: 'updated' };
        },
        setLimitExit(positionId, limitPrice) {
            findPosition(positionId).limit_exit_price = limitPrice ?? null;
            return { status: limitPrice == null ? 'cancelled' : 'pending', limit_exit_price: limitPrice };
        },
        // Applies one replayed candle: fills limit orders, then checks stops, targets and liquidations.
        onCandle(symbol, candle) {
            clock = candle.time;
            for (const order of pending.filter((item) => item.symbol === symbol)) {
                const buying = order.side !== 'short';
                const touched = order.order_type === 'stop'
                    ? (buying ? candle.high >= order.limit_price : candle.low <= order.limit_price)
                    : (buying ? candle.low <= order.limit_price : candle.high >= order.limit_price);
                if (!touched) continue;
                pending = pending.filter((item) => item !== order);
                try {
                    open({ symbol, side: order.side, quantity: order.quantity, leverage: order.leverage, takeProfit: order.take_profit_price, stopLoss: order.stop_loss_price }, order.limit_price, order.reserved_margin);
                } catch {
                    cash = round(cash + order.reserved_margin);
                }
            }
            for (const position of positions.filter((item) => item.symbol === symbol)) {
                const direction = directionOf(position.side);
                const adverse = direction === 1 ? candle.low : candle.high;
                const favourable = direction === 1 ? candle.high : candle.low;
                const liquidation = liquidationPrice(position.side, position.entry_price, position.leverage);
                // When a candle touches both the stop and the target, the stop is assumed to be hit first.
                if (liquidation != null && direction * (adverse - liquidation) <= 0) close(position, liquidation);
                else if (position.stop_loss_price != null && direction * (adverse - position.stop_loss_price) <= 0) close(position, position.stop_loss_price, true);
                else if (position.take_profit_price != null && direction * (favourable - position.take_profit_price) >= 0) close(position, position.take_profit_price, true);
                else if (position.limit_exit_price != null && direction * (favourable - position.limit_exit_price) >= 0) close(position, position.limit_exit_price, true);
                else position.current_price = candle.close;
            }
        },
        snapshot() {
            const openValue = positions.reduce((sum, position) => sum + position.margin_locked + directionOf(position.side) * position.quantity * (position.current_price - position.entry_price), 0);
            const reserved = pending.reduce((sum, order) => sum + order.reserved_margin, 0);
            const pnls = closed.map((trade) => trade.realized_pnl);
            return {
                initial_balance: INITIAL_BALANCE,
                cash_balance: cash,
                equity: round(cash + openValue + reserved),
                last_snapshot_at: null,
                positions: positions.map((position) => ({
                    ...position,
                    unrealized_pnl: round(directionOf(position.side) * position.quantity * (position.current_price - position.entry_price)),
                    liquidation_price: liquidationPrice(position.side, position.entry_price, position.leverage)
                })),
                pending_orders: pending.map((order) => ({ ...order })),
                trades: trades.slice(0, 25),
                history: closed.slice(0, 100),
                stats: {
                    closed_count: closed.length,
                    win_count: pnls.filter((pnl) => pnl > 0).length,
                    total_realized: round(pnls.reduce((sum, pnl) => sum + pnl, 0)),
                    total_fees: round(closed.reduce((sum, trade) => sum + trade.fees_paid, 0)),
                    best_trade: pnls.length ? Math.max(...pnls) : null,
                    worst_trade: pnls.length ? Math.min(...pnls) : null
                }
            };
        }
    };
};
