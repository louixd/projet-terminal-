import { supabase } from './supabase.js';
import { createMarketChart } from './market-chart.js';
import { renderHistoryCharts } from './history-charts.js';
import { pullWorkspace, scheduleWorkspacePush } from './workspace-sync.js';
import { tradeStatistics } from './history-charts.js';
import { openOptionsPanel } from './options-panel.js';
import { createReplayAccount, FEE_RATE } from './replay-trading.js';
import { createChartShell } from './chart-shell.js';

const authNotice = document.getElementById('paper-auth-notice');
const content = document.getElementById('paper-content');
const orderForm = document.getElementById('paper-order-form');
const symbolInput = document.getElementById('paper-symbol');
const quantityInput = document.getElementById('paper-quantity');
const leverageInput = document.getElementById('paper-leverage');
const buyButton = document.getElementById('paper-buy-button');
const limitPriceInput = document.getElementById('paper-limit-price');
const takeProfitInput = document.getElementById('paper-take-profit');
const stopLossInput = document.getElementById('paper-stop-loss');
const estimatedTotal = document.getElementById('paper-estimated-total');
const message = document.getElementById('paper-message');
const positionsList = document.getElementById('paper-positions');
const pendingOrdersList = document.getElementById('paper-pending-orders');
const pendingOrdersSection = document.getElementById('paper-pending-orders-section');
const pendingOrderCount = document.getElementById('paper-pending-order-count');
const tradesList = document.getElementById('paper-trades');
const positionCount = document.getElementById('paper-position-count');
const panel = document.getElementById('paper-panel');
const panelTitle = document.getElementById('paper-mode-title');
const buyTrigger = document.getElementById('open-buy-panel');
const sellTrigger = document.getElementById('open-sell-panel');
const closePanelButton = document.getElementById('close-paper-panel');
const sideButtons = [...document.querySelectorAll('[data-side]')];
const typeButtons = [...document.querySelectorAll('[data-order-type]')];
const limitCaption = document.getElementById('paper-limit-caption');
const orderHint = document.getElementById('paper-order-hint');
const estimatedMargin = document.getElementById('paper-estimated-margin');
const rewardElement = document.getElementById('paper-reward');
const riskElement = document.getElementById('paper-risk');
const ratioElement = document.getElementById('paper-rr');
const historyDialog = document.getElementById('trade-history');
const historyBody = document.getElementById('trade-history-body');
const historyStats = document.getElementById('trade-history-stats');
const historyEmpty = document.getElementById('trade-history-empty');
let orderSide = 'long';
let orderType = 'market';

const formatCurrency = new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: 2
});
const formatQuantity = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });
let isAuthenticated = false;
let lastPanelTrigger = buyTrigger;

const syncDraft = () => {
    if (panel.hidden || orderForm.hidden) {
        marketChart.setDraft(null);
        return;
    }
    marketChart.setDraft({
        symbol: symbolInput.value.trim().toUpperCase(),
        side: orderSide,
        isLimit: orderType !== 'market',
        orderType,
        limit: Number(limitPriceInput.value),
        tp: Number(takeProfitInput.value),
        sl: Number(stopLossInput.value)
    });
};

await pullWorkspace();
let replayAccount = null;

const primaryChartElement = document.getElementById('market-chart');
const chartTemplate = primaryChartElement.innerHTML;
const chartPanel = primaryChartElement.parentElement;
const quickTrade = document.getElementById('chart-quick');
primaryChartElement.querySelector('[data-chart-ohlc]').after(quickTrade);
const LAYOUT_KEY = 'tradio-chart-layout';
// Extra charts open on cryptos: they load without any data key.
const EXTRA_SYMBOLS = ['ETH/USD', 'SOL/USD', 'XRP/USD'];
const extraCharts = [];

// ── Where each chart was left (symbol and interval), restored on the next visit ──
const VIEW_KEY = 'tradio-chart-view';
const VIEW_INTERVALS = ['1s', '5s', '15s', '1min', '3min', '5min', '15min', '30min', '1h', '4h', '1day', '1week', '1month'];
let savedView = [];
try {
    const stored = JSON.parse(localStorage.getItem(VIEW_KEY));
    if (Array.isArray(stored)) {
        savedView = stored.slice(0, 4).map((view) => ({
            symbol: /^[A-Z0-9][A-Z0-9.:/-]{0,19}$/.test(view?.symbol ?? '') ? view.symbol : null,
            interval: VIEW_INTERVALS.includes(view?.interval) ? view.interval : null
        }));
    }
} catch {}
// Embedded in an exercise, the page must not overwrite the layout and the view saved for the real chart.
const exerciseMode = new URLSearchParams(window.location.search).has('challenge');
function saveView() {
    if (exerciseMode) return;
    try {
        localStorage.setItem(VIEW_KEY, JSON.stringify([marketChart, ...extraCharts.map((item) => item.chart)].map((chart) => ({ symbol: chart.symbol, interval: chart.interval }))));
        scheduleWorkspacePush();
    } catch {}
}

// ── Notifications at the bottom left: a position closed without the user asking ──
const toastHost = document.createElement('div');
toastHost.className = 'trade-toasts';
toastHost.setAttribute('role', 'status');
toastHost.setAttribute('aria-live', 'polite');
document.body.append(toastHost);
function showToast(title, text, tone) {
    const toast = document.createElement('div');
    toast.className = `trade-toast trade-toast--${tone}`;
    const heading = document.createElement('strong');
    heading.textContent = title;
    const body = document.createElement('span');
    body.textContent = text;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'trade-toast__close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Fermer la notification');
    close.addEventListener('click', () => toast.remove());
    toast.append(heading, body, close);
    toastHost.append(toast);
    window.setTimeout(() => toast.remove(), 12000);
}
// A price alert reached while the page is open.
window.addEventListener('tradio-alert', (event) => {
    const { alert, price } = event.detail;
    showToast(`Alerte de prix · ${alert.symbol}`, `${alert.direction === 'above' ? 'Au-dessus de' : 'Sous'} ${formatCurrency.format(alert.price)} · cours ${formatCurrency.format(price)}`, alert.direction === 'above' ? 'up' : 'down');
});
let knownPositions = null;
const closedByUser = new Set();
function notifyClosedPositions(portfolio) {
    const open = new Map((portfolio.positions ?? []).map((position) => [position.id, position]));
    for (const [id, previous] of knownPositions ?? []) {
        if (open.has(id) || closedByUser.delete(id)) continue;
        const trade = (portfolio.history ?? []).find((item) => item.id === id);
        const exit = Number(trade?.exit_price);
        const near = (level) => level != null && exit > 0 && Math.abs(exit - Number(level)) / exit < 0.002;
        let title = 'Position fermée';
        let tone = 'neutral';
        if (trade?.status === 'liquidated') [title, tone] = ['Position liquidée', 'down'];
        else if (near(previous.take_profit_price)) [title, tone] = ['Take profit touché', 'up'];
        else if (near(previous.stop_loss_price)) [title, tone] = ['Stop loss touché', 'down'];
        else if (near(previous.limit_exit_price)) title = 'Sortie limite exécutée';
        const parts = [`${previous.side === 'short' ? 'Short' : 'Long'} ${previous.symbol}`];
        if (exit > 0) parts.push(`sortie à ${formatCurrency.format(exit)}`);
        if (trade?.realized_pnl != null) parts.push(`P&L ${formatPnl(trade.realized_pnl)}`);
        showToast(title, parts.join(' · '), tone);
    }
    knownPositions = open;
}
const bracketsHandler = (position, levels) => {
    if (!isAuthenticated && !replayAccount) {
        openLoginPrompt();
        return;
    }
    submitTrade({
        action: 'set_brackets',
        position_id: position.id,
        take_profit: levels.take_profit,
        stop_loss: levels.stop_loss
    }, { disabled: false }).finally(() => loadPortfolio().catch(() => {}));
};

// The name of a resting order, as traders write it: buy limit, sell stop…
const orderLabel = (side, type) => `${side === 'short' ? 'Sell' : 'Buy'} ${type === 'stop' ? 'stop' : 'limit'}`;

// Right-click on the chart: a limit or stop order at that price, with the quantity and leverage of the ticket.
const limitOrderHandler = (side, price, symbol, type = 'limit') => {
    if (!isAuthenticated && !replayAccount) {
        openLoginPrompt();
        return;
    }
    submitTrade({
        action: 'order', side, symbol,
        quantity: quantityInput.value,
        leverage: leverageInput.value,
        limit_price: price, take_profit: null, stop_loss: null,
        ...(type === 'stop' ? { order_type: 'stop' } : {}),
        ...(activeAccount && !replayAccount ? { account_id: activeAccount } : {})
    }, { disabled: false });
};

// A pending order dragged on the chart is cancelled, then placed again at the new price.
const orderMoveHandler = async (order, price) => {
    const cancelled = await submitTrade({ action: 'cancel_limit', order_id: order.id }, { disabled: false });
    if (cancelled === false) {
        loadPortfolio().catch(() => {});
        return;
    }
    await submitTrade({
        action: 'order', side: order.side, symbol: order.symbol,
        quantity: order.quantity, leverage: order.leverage, limit_price: price,
        ...(order.order_type === 'stop' ? { order_type: 'stop' } : {}),
        take_profit: order.take_profit_price ?? null, stop_loss: order.stop_loss_price ?? null,
        ...(activeAccount && !replayAccount ? { account_id: activeAccount } : {})
    }, { disabled: false });
};

async function setTrailing(positionId, distance, breakevenAt, button) {
    button.disabled = true;
    const { error } = await supabase.rpc('set_paper_position_trailing', {
        p_position_id: positionId,
        p_trail_distance: distance ? Number(distance) : null,
        p_breakeven_at: breakevenAt ? Number(breakevenAt) : null
    });
    if (error) setMessage(error.message, 'error');
    else setMessage(distance || breakevenAt ? 'Stop automatique enregistré.' : 'Stop automatique désactivé.', 'success');
    button.disabled = false;
    loadPortfolio().catch(() => {});
}

const closeHandler = (position) => {
    if (!isAuthenticated && !replayAccount) {
        openLoginPrompt();
        return;
    }
    submitTrade({ action: 'sell', position_id: position.id }, { disabled: false }).finally(() => loadPortfolio().catch(() => {}));
};

const requestedSymbol = (new URLSearchParams(window.location.search).get('symbol') ?? '').trim().toUpperCase();
const startSymbol = /^[A-Z0-9][A-Z0-9.:/-]{0,19}$/.test(requestedSymbol) ? requestedSymbol : savedView[0]?.symbol ?? 'BTC/USD';
symbolInput.value = startSymbol;

const marketChart = createMarketChart({
    container: primaryChartElement,
    initialSymbol: startSymbol,
    initialInterval: savedView[0]?.interval ?? '1day',
    onViewChange: saveView,
    onSymbolChange: (symbol) => {
        symbolInput.value = symbol;
        syncDraft();
    },
    onDraftChange: ({ tp, sl }) => {
        takeProfitInput.value = tp ?? '';
        stopLossInput.value = sl ?? '';
        updateEstimatedTotal();
    },
    onBracketsChange: bracketsHandler,
    onClosePosition: closeHandler,
    onLimitOrder: limitOrderHandler,
    onOrderMove: orderMoveHandler,
    onRiskTool: (plan) => useRiskPlan(plan),
    onReplayStart: (candle) => startReplaySession(candle),
    onReplayStep: (candle) => {
        if (!replayAccount) return;
        replayAccount.onCandle(marketChart.symbol, candle);
        renderPortfolio(replayAccount.snapshot());
    },
    onReplayEnd: () => endReplaySession()
});
const shell = createChartShell({
    ticket: panel,
    openTicket: (trigger) => openPanel(orderSide === 'short' ? 'sell' : 'buy', trigger),
    closeTicket: () => closePanel(),
    remember: !exerciseMode
});
shell.mount(primaryChartElement, marketChart);
shell.restorePanel();
const currentPrice = () => (replayAccount ? marketChart.replayPrice : marketChart.lastPrice);

let lastPositions = [];
// A market order is drawn at the live price as soon as it is sent, then moved to the price the server filled it at.
let provisionalPosition = null;
let lastOrders = [];
let lastEquity = 100000;
let lastCash = 100000;
const showPositions = () => {
    const shown = provisionalPosition ? [...lastPositions, provisionalPosition] : lastPositions;
    for (const chart of [marketChart, ...extraCharts.map((item) => item.chart)]) {
        chart.setPositions(shown);
        chart.setOrders(lastOrders);
    }
};
const applyLayout = (count) => {
    const layout = !exerciseMode && [1, 2, 3, 4].includes(count) ? count : 1;
    while (extraCharts.length < layout - 1) {
        const element = document.createElement('div');
        element.className = 'market-chart';
        element.innerHTML = chartTemplate;
        chartPanel.append(element);
        const chart = createMarketChart({ container: element, initialSymbol: savedView[extraCharts.length + 1]?.symbol ?? EXTRA_SYMBOLS[extraCharts.length], initialInterval: savedView[extraCharts.length + 1]?.interval ?? '1day', onViewChange: saveView, onBracketsChange: bracketsHandler, onClosePosition: closeHandler, onLimitOrder: limitOrderHandler, onOrderMove: orderMoveHandler, onRiskTool: (plan) => useRiskPlan(plan) });
        chart.setPositions(lastPositions);
        chart.setOrders(lastOrders);
        shell.mount(element, chart);
        extraCharts.push({ element, chart });
    }
    extraCharts.forEach((item, index) => {
        item.element.hidden = index >= layout - 1;
    });
    chartPanel.dataset.layout = String(layout);
    if (extraCharts.some((item) => item.element.hidden && shell.isActive(item.element))) shell.activate(primaryChartElement);
    shell.setLayout(layout);
    document.querySelectorAll('button[data-layout]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.layout) === layout)));
    if (exerciseMode) return;
    try {
        localStorage.setItem(LAYOUT_KEY, String(layout));
        scheduleWorkspacePush();
    } catch {}
};
document.querySelectorAll('button[data-layout]').forEach((button) => button.addEventListener('click', () => applyLayout(Number(button.dataset.layout))));
let savedLayout = 1;
try {
    savedLayout = Number(localStorage.getItem(LAYOUT_KEY)) || 1;
} catch {}
applyLayout(savedLayout);

for (const input of [symbolInput, limitPriceInput, takeProfitInput, stopLossInput]) {
    input.addEventListener('input', syncDraft);
}

function setOrderMode(side, type) {
    orderSide = side;
    orderType = type;
    sideButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.side === side)));
    typeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.orderType === type)));
    const isLimit = type !== 'market';
    const isStop = type === 'stop';
    limitPriceInput.readOnly = !isLimit;
    limitPriceInput.required = isLimit;
    if (!isLimit && currentPrice() && marketChart.symbol === symbolInput.value.trim().toUpperCase()) {
        limitPriceInput.value = currentPrice().toFixed(2);
    }
    panelTitle.textContent = side === 'long' ? 'Long · achat' : 'Short · vente à découvert';
    limitCaption.textContent = isStop
        ? (side === 'long' ? 'Buy stop · prix de déclenchement, au-dessus du cours (USD)' : 'Sell stop · prix de déclenchement, en dessous du cours (USD)')
        : isLimit
        ? (side === 'long' ? 'Buy limit · prix maximum d’achat (USD)' : 'Sell limit · prix minimum de vente (USD)')
        : 'Prix d’entrée estimé (dernier cours, USD)';
    buyButton.textContent = isStop
        ? (side === 'long' ? 'Placer le buy stop' : 'Placer le sell stop')
        : isLimit
        ? (side === 'long' ? 'Placer le buy limit' : 'Placer le sell limit')
        : (side === 'long' ? 'Acheter au marché (long)' : 'Vendre au marché (short)');
    buyButton.className = `paper-button ${side === 'long' ? 'paper-button--buy' : 'paper-button--sell'}`;
    orderHint.textContent = isStop
        ? (side === 'long'
            ? 'Buy stop : l’ordre achète au marché dès que le cours monte jusqu’à ton prix, pour suivre une cassure. La marge est réservée en attendant.'
            : 'Sell stop : l’ordre ouvre un short au marché dès que le cours descend jusqu’à ton prix. La marge est réservée en attendant.')
        : isLimit
        ? (side === 'long'
            ? 'Buy limit : l’ordre s’exécute quand le cours descend à ta limite ou en dessous. La marge est réservée en attendant.'
            : 'Sell limit : l’ordre ouvre un short quand le cours monte à ta limite ou au-dessus. La marge est réservée en attendant.')
        : (side === 'long'
            ? 'Long : tu gagnes si le cours monte. TP au-dessus de l’entrée, SL en dessous.'
            : 'Short : tu gagnes si le cours baisse. TP en dessous de l’entrée, SL au-dessus.');
    updateEstimatedTotal();
    syncDraft();
}

function openPanel(mode, trigger) {
    lastPanelTrigger = trigger;
    panel.hidden = false;
    panel.setAttribute('aria-hidden', 'false');
    setOrderMode(mode === 'sell' ? 'short' : 'long', orderType);
    closePanelButton.focus();
}

function useRiskPlan(plan) {
    symbolInput.value = plan.symbol;
    quantityInput.value = String(Math.max(0.000001, Number(plan.quantity.toFixed(6))));
    limitPriceInput.value = plan.entry.toFixed(2);
    takeProfitInput.value = plan.target.toFixed(2);
    stopLossInput.value = plan.stop.toFixed(2);
    panel.hidden = false;
    panel.setAttribute('aria-hidden', 'false');
    setOrderMode(plan.side, 'limit');
}

sideButtons.forEach((button) => button.addEventListener('click', () => setOrderMode(button.dataset.side, orderType)));
typeButtons.forEach((button) => button.addEventListener('click', () => setOrderMode(orderSide, button.dataset.orderType)));

function closePanel() {
    panel.hidden = true;
    panel.setAttribute('aria-hidden', 'true');
    syncDraft();
    lastPanelTrigger.focus();
}

buyTrigger.addEventListener('click', () => (oneClick ? quickOrder('long') : openPanel('buy', buyTrigger)));
sellTrigger.addEventListener('click', () => (oneClick ? quickOrder('short') : openPanel('sell', sellTrigger)));
closePanelButton.addEventListener('click', closePanel);
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) closePanel();
});

function updateEstimatedTotal() {
    const entry = Number(limitPriceInput.value);
    const quantity = Number(quantityInput.value);
    const leverage = Number(leverageInput.value) || 1;
    const takeProfit = Number(takeProfitInput.value);
    const stopLoss = Number(stopLossInput.value);
    const valid = Number.isFinite(entry * quantity) && entry > 0 && quantity > 0;
    const direction = orderSide === 'short' ? -1 : 1;
    const reward = valid && takeProfit > 0 ? direction * (takeProfit - entry) * quantity : null;
    const risk = valid && stopLoss > 0 ? direction * (entry - stopLoss) * quantity : null;
    estimatedTotal.textContent = valid ? formatCurrency.format(entry * quantity) : '—';
    estimatedMargin.textContent = valid ? formatCurrency.format((entry * quantity) / leverage) : '—';
    document.getElementById('paper-estimated-fees').textContent = valid ? formatCurrency.format(entry * quantity * FEE_RATE * 2) : '—';
    rewardElement.textContent = reward == null ? '—' : reward > 0 ? `+${formatCurrency.format(reward)}` : 'TP du mauvais côté';
    riskElement.textContent = risk == null ? '—' : risk > 0 ? `-${formatCurrency.format(risk)}` : 'SL du mauvais côté';
    ratioElement.textContent = reward > 0 && risk > 0 ? `1 : ${(reward / risk).toFixed(2).replace('.', ',')}` : '—';
}

for (const input of [limitPriceInput, quantityInput, leverageInput, takeProfitInput, stopLossInput]) {
    input.addEventListener('input', updateEstimatedTotal);
    input.addEventListener('change', updateEstimatedTotal);
}

function setMessage(text, kind = '') {
    message.textContent = text;
    message.className = `paper-message${kind ? ` paper-message--${kind}` : ''}`;
}

function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function formatPnl(value) {
    const amount = Number(value);
    return `${amount > 0 ? '+' : ''}${formatCurrency.format(amount)}`;
}

function setPnlClass(element, value) {
    const amount = Number(value);
    element.classList.toggle('is-positive', amount > 0);
    element.classList.toggle('is-negative', amount < 0);
}

function renderPositions(positions) {
    positionsList.replaceChildren();
    positionCount.textContent = String(positions.length);

    if (positions.length === 0) {
        positionsList.append(makeElement('li', 'paper-empty', 'Aucune position ouverte.'));
        return;
    }

    for (const position of positions) {
        const row = makeElement('li', 'paper-position');
        const top = makeElement('div', 'paper-position__top');
        const symbol = makeElement('span', 'paper-position__symbol', position.symbol);
        const isShort = position.side === 'short';
        const sideBadge = makeElement('span', `paper-side paper-side--${isShort ? 'short' : 'long'}`, isShort ? 'Short' : 'Long');
        const leverage = makeElement('span', 'paper-position__leverage', `${position.leverage}×`);
        top.append(symbol, sideBadge, leverage);

        const bottom = makeElement('div', 'paper-position__bottom');
        const details = makeElement('div', 'paper-position__details');
        details.append(
            makeElement('span', '', `${formatQuantity.format(Number(position.quantity))} unité(s) · entrée ${formatCurrency.format(Number(position.entry_price))}`),
            makeElement('span', '', `Cours ${formatCurrency.format(Number(position.current_price))} · liquidation ${position.liquidation_price == null ? 'aucune' : formatCurrency.format(Number(position.liquidation_price))}`),
            makeElement('span', '', `Marge investie ${formatCurrency.format(Number(position.margin_locked))}`)
        );
        if (position.trail_distance != null) details.append(makeElement('span', '', `Stop suiveur à ${formatCurrency.format(Number(position.trail_distance))} du cours`));
        if (position.breakeven_at != null) details.append(makeElement('span', '', `Point mort à ${formatCurrency.format(Number(position.breakeven_at))}`));
        const pnl = makeElement('span', 'paper-position__pnl', formatPnl(position.unrealized_pnl));
        setPnlClass(pnl, position.unrealized_pnl);

        const bracketsForm = makeElement('form', 'paper-position-levels');
        const takeProfit = makePriceInput('Take profit · USD', position.take_profit_price);
        const stopLoss = makePriceInput('Stop loss · USD', position.stop_loss_price);
        const saveBrackets = makeElement('button', 'paper-button paper-button--secondary', 'Enregistrer TP / SL');
        saveBrackets.type = 'submit';
        bracketsForm.append(takeProfit.label, stopLoss.label, saveBrackets);
        bracketsForm.addEventListener('submit', (event) => {
            event.preventDefault();
            submitTrade({
                action: 'set_brackets',
                position_id: position.id,
                take_profit: takeProfit.input.value || null,
                stop_loss: stopLoss.input.value || null
            }, saveBrackets);
        });

        const sellLimitForm = makeElement('form', 'paper-position-levels paper-position-levels--sell');
        const sellLimit = makePriceInput(isShort ? 'Racheter à ce prix ou moins · USD' : 'Vendre à ce prix ou plus · USD', position.limit_exit_price);
        const placeSellLimit = makeElement('button', 'paper-button paper-button--secondary', 'Enregistrer la sortie limite');
        placeSellLimit.type = 'submit';
        sellLimitForm.append(
            sellLimit.label,
            makeElement('span', 'paper-order-hint', 'Laisser vide annule la sortie limite en attente.'),
            placeSellLimit
        );
        sellLimitForm.addEventListener('submit', (event) => {
            event.preventDefault();
            submitTrade({
                action: 'sell_limit',
                position_id: position.id,
                limit_price: sellLimit.input.value || null
            }, placeSellLimit);
        });

        const sellButton = makeElement('button', 'paper-button paper-button--sell', 'Fermer au marché');
        sellButton.type = 'button';
        sellButton.setAttribute('aria-label', `Fermer la position ${position.symbol} au marché`);
        sellButton.addEventListener('click', () => submitTrade({
            action: 'sell',
            position_id: position.id
        }, sellButton));

        bottom.append(details, pnl);
        row.append(top, bottom, bracketsForm);
        // The replay account runs in the browser and has neither partial closes nor automatic stops.
        // A server that does not know them yet does not send the field, and the controls stay hidden.
        if (!replayAccount && 'trail_distance' in position) {
            const trailForm = makeElement('form', 'paper-position-levels');
            const trail = makePriceInput('Stop suiveur · distance en USD', position.trail_distance);
            const breakeven = makePriceInput('Point mort quand le cours atteint · USD', position.breakeven_at);
            const saveTrail = makeElement('button', 'paper-button paper-button--secondary', 'Enregistrer le stop automatique');
            saveTrail.type = 'submit';
            trailForm.append(
                trail.label, breakeven.label,
                makeElement('span', 'paper-order-hint', 'Le stop suit le cours à cette distance sans jamais reculer. Au seuil de point mort, il passe au prix d’entrée. Laisser vide désactive.'),
                saveTrail
            );
            trailForm.addEventListener('submit', (event) => {
                event.preventDefault();
                setTrailing(position.id, trail.input.value, breakeven.input.value, saveTrail);
            });

            const parts = makeElement('div', 'paper-position-parts');
            parts.append(makeElement('span', '', 'Clôture partielle'));
            for (const share of [25, 50, 75]) {
                const partButton = makeElement('button', 'paper-button paper-button--secondary', `${share} %`);
                partButton.type = 'button';
                partButton.title = 'Fermer cette part de la position au marché';
                partButton.addEventListener('click', () => submitTrade({ action: 'sell', position_id: position.id, fraction: share / 100 }, partButton));
                parts.append(partButton);
            }
            row.append(trailForm, parts);
        }
        row.append(sellLimitForm, sellButton);
        positionsList.append(row);
    }
}

function makePriceInput(labelText, value) {
    const label = makeElement('label', 'paper-level-input');
    label.append(makeElement('span', '', labelText));
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0.000001';
    input.max = '1000000';
    input.step = '0.000001';
    input.inputMode = 'decimal';
    input.value = value == null ? '' : String(value);
    input.placeholder = 'Facultatif';
    label.append(input);
    return { label, input };
}

function renderPendingOrders(orders) {
    pendingOrdersList.replaceChildren();
    pendingOrderCount.textContent = String(orders.length);
    pendingOrdersSection.hidden = orders.length === 0;

    for (const order of orders) {
        const row = makeElement('li', 'paper-position');
        const details = makeElement('div', 'paper-position__details');
        details.append(
            makeElement('strong', 'paper-position__symbol', `${order.symbol} · ${orderLabel(order.side, order.order_type).toLowerCase()} (${order.side === 'short' ? 'short' : 'long'}) · ${order.leverage}×`),
            makeElement('span', '', `${formatQuantity.format(Number(order.quantity))} unité(s) à ${formatCurrency.format(Number(order.limit_price))}`),
            makeElement('span', '', `Marge réservée : ${formatCurrency.format(Number(order.reserved_margin))}`)
        );
        const cancel = makeElement('button', 'paper-button paper-button--sell', 'Annuler l’ordre');
        cancel.type = 'button';
        cancel.addEventListener('click', () => submitTrade({
            action: 'cancel_limit',
            order_id: order.id
        }, cancel));
        row.append(details, cancel);
        pendingOrdersList.append(row);
    }
}

function renderTrades(trades) {
    tradesList.replaceChildren();
    if (trades.length === 0) {
        tradesList.append(makeElement('li', 'paper-empty', 'Ton historique apparaîtra ici.'));
        return;
    }

    const actionLabels = {
        buy: 'Ouverture long',
        sell: 'Clôture long',
        short: 'Ouverture short',
        cover: 'Clôture short',
        liquidation: 'Liquidation'
    };

    for (const trade of trades) {
        const row = makeElement('li', 'paper-trade');
        const details = makeElement('span', 'paper-trade__details');
        const action = actionLabels[trade.action] ?? trade.action;
        const date = new Intl.DateTimeFormat('fr-FR', {
            dateStyle: 'short',
            timeStyle: 'short'
        }).format(new Date(trade.created_at));
        details.append(
            makeElement('strong', '', `${action} · ${trade.symbol}`),
            makeElement('span', '', `${formatQuantity.format(Number(trade.quantity))} unité(s) · ${date}`)
        );
        const pnl = trade.realized_pnl == null
            ? ''
            : formatPnl(trade.realized_pnl);
        const pnlElement = makeElement('span', 'paper-trade__pnl', pnl);
        if (pnl) setPnlClass(pnlElement, trade.realized_pnl);
        row.append(details, pnlElement);
        tradesList.append(row);
    }
}

function renderPortfolio(portfolio) {
    const initialBalance = Number(portfolio.initial_balance);
    const cashBalance = Number(portfolio.cash_balance);
    const equity = Number(portfolio.equity);
    const totalPnl = equity - initialBalance;

    document.getElementById('paper-equity').textContent = formatCurrency.format(equity);
    document.getElementById('paper-cash').textContent = formatCurrency.format(cashBalance);
    const pnlElement = document.getElementById('paper-total-pnl');
    pnlElement.textContent = formatPnl(totalPnl);
    setPnlClass(pnlElement, totalPnl);

    const snapshotTime = portfolio.last_snapshot_at;
    document.getElementById('paper-updated-at').textContent = snapshotTime
        ? `Dernière mise à jour : ${new Intl.DateTimeFormat('fr-FR', {
            dateStyle: 'short',
            timeStyle: 'short'
        }).format(new Date(snapshotTime))}`
        : 'Cours et ordres vérifiés en continu tant que cette page est ouverte.';

    renderPositions(portfolio.positions ?? []);
    notifyClosedPositions(portfolio);
    lastPositions = portfolio.positions ?? [];
    // Once the server has confirmed the order, the portfolio holds the real position.
    if (provisionalPosition?.confirmed) provisionalPosition = null;
    showPositions();
    lastOrders = portfolio.pending_orders ?? [];
    lastEquity = Number.isFinite(equity) ? equity : lastEquity;
    lastCash = Number.isFinite(cashBalance) ? cashBalance : lastCash;
    showPositions();
    renderPendingOrders(lastOrders);
    heldSymbols = [...new Set([...lastPositions, ...(portfolio.pending_orders ?? [])].map((item) => String(item.symbol)))];
    renderTrades(portfolio.trades ?? []);
    historyData = { history: portfolio.history ?? [], stats: portfolio.stats ?? {}, initialBalance };
    renderHistory(historyData.history, historyData.stats);
    renderHistoryGraphs();
}

const formatDateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
function formatDuration(from, to) {
    const minutes = Math.max(0, Math.round((new Date(to) - new Date(from)) / 60000));
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
    return `${Math.floor(minutes / 1440)} j ${Math.floor((minutes % 1440) / 60)} h`;
}

let historyData = { history: [], stats: {}, initialBalance: 100000 };
function renderHistoryGraphs() {
    const charts = document.getElementById('trade-history-charts');
    const hasTrades = historyData.history.length > 0;
    charts.hidden = !hasTrades;
    if (!historyDialog.open) return;
    const curve = renderHistoryCharts({
        equityHost: document.getElementById('trade-history-equity'),
        pnlHost: document.getElementById('trade-history-pnl'),
        history: historyData.history,
        initialBalance: historyData.initialBalance,
        totalRealized: historyData.stats.total_realized
    });
    document.getElementById('trade-history-drawdown').textContent = hasTrades ? `Repli maximal : ${curve.drawdown.toFixed(2).replace('.', ',')} %` : '';
}

function renderHistory(history, stats) {
    historyBody.replaceChildren();
    historyStats.replaceChildren();
    historyEmpty.hidden = history.length > 0;
    historyEmpty.textContent = 'Aucun trade clôturé pour le moment.';
    const closedCount = Number(stats.closed_count ?? 0);
    const extra = tradeStatistics(history);
    const statItems = [
        ['Trades clôturés', String(closedCount)],
        ['Taux de réussite', closedCount ? `${Math.round((Number(stats.win_count ?? 0) / closedCount) * 100)} %` : '—'],
        ['P&L réalisé', closedCount ? formatPnl(stats.total_realized) : '—', stats.total_realized],
        ['Meilleur trade', stats.best_trade == null ? '—' : formatPnl(stats.best_trade), stats.best_trade],
        ['Pire trade', stats.worst_trade == null ? '—' : formatPnl(stats.worst_trade), stats.worst_trade],
        ['Frais payés', closedCount ? formatCurrency.format(Number(stats.total_fees ?? 0)) : '—'],
        ['Ratio gain / perte', extra.profitFactor == null ? '—' : extra.profitFactor.toFixed(2).replace('.', ',')],
        ['Gain moyen', extra.averageWin == null ? '—' : formatPnl(extra.averageWin), extra.averageWin],
        ['Perte moyenne', extra.averageLoss == null ? '—' : formatPnl(extra.averageLoss), extra.averageLoss],
        ['Espérance par trade', extra.expectancy == null ? '—' : formatPnl(extra.expectancy), extra.expectancy],
        ['Série gagnante max', extra.count ? String(extra.winStreak) : '—'],
        ['Série perdante max', extra.count ? String(extra.lossStreak) : '—']
    ];
    for (const [label, value, pnl] of statItems) {
        const item = makeElement('div', 'trade-history__stat');
        const valueElement = makeElement('dd', '', value);
        if (pnl != null) setPnlClass(valueElement, pnl);
        item.append(makeElement('dt', '', label), valueElement);
        historyStats.append(item);
    }
    const outcomes = { closed: 'Clôturé', liquidated: 'Liquidé' };
    for (const trade of history) {
        const row = document.createElement('tr');
        const cell = (text, className) => row.append(makeElement('td', className ?? '', text));
        const isShort = trade.side === 'short';
        cell(trade.symbol, 'trade-history__symbol');
        const sideCell = makeElement('td');
        sideCell.append(makeElement('span', `paper-side paper-side--${isShort ? 'short' : 'long'}`, isShort ? 'Short' : 'Long'));
        row.append(sideCell);
        cell(formatQuantity.format(Number(trade.quantity)));
        cell(`${Number(trade.leverage)}×`);
        cell(formatCurrency.format(Number(trade.entry_price)));
        cell(trade.exit_price == null ? '—' : formatCurrency.format(Number(trade.exit_price)));
        cell(formatCurrency.format(Number(trade.invested)));
        cell(formatCurrency.format(Number(trade.exposure)));
        cell(formatCurrency.format(Number(trade.fees_paid ?? 0)));
        const pnlCell = makeElement('td', 'trade-history__pnl', formatPnl(trade.realized_pnl ?? 0));
        setPnlClass(pnlCell, trade.realized_pnl ?? 0);
        const returnCell = makeElement('td', 'trade-history__pnl', trade.return_percent == null ? '—' : `${Number(trade.return_percent) > 0 ? '+' : ''}${Number(trade.return_percent).toFixed(2).replace('.', ',')} %`);
        setPnlClass(returnCell, trade.return_percent ?? 0);
        row.append(pnlCell, returnCell);
        cell(formatDateTime.format(new Date(trade.opened_at)));
        cell(trade.closed_at ? formatDateTime.format(new Date(trade.closed_at)) : '—');
        cell(trade.closed_at ? formatDuration(trade.opened_at, trade.closed_at) : '—');
        cell(outcomes[trade.status] ?? trade.status);
        historyBody.append(row);
    }
}

document.getElementById('open-history').addEventListener('click', () => {
    if (!isAuthenticated && !replayAccount) {
        historyEmpty.hidden = false;
        historyEmpty.textContent = 'Connecte-toi pour voir l’historique de tes trades.';
    }
    historyDialog.showModal();
    renderHistoryGraphs();
});
document.getElementById('open-options')?.addEventListener('click', () => openOptionsPanel(marketChart.symbol));
document.getElementById('close-history').addEventListener('click', () => historyDialog.close());
historyDialog.addEventListener('click', (event) => {
    if (event.target === historyDialog) historyDialog.close();
});

// Symbols with an open position or a pending order: the server re-prices them and runs stops, targets and limit orders.
let heldSymbols = [];
let refreshTick = 0;
async function refreshMarket() {
    if (replayAccount || document.hidden || heldSymbols.length === 0) return;
    refreshTick += 1;
    // Stocks, forex and ETFs go through a quota-limited provider: once a minute is enough. Crypto is checked every tick.
    const cryptoOnly = heldSymbols.every((symbol) => /^[A-Z0-9]{2,10}\/USDT?$/.test(symbol));
    if (!cryptoOnly && refreshTick % 4 !== 0) return;
    const { data, error } = await supabase.functions.invoke('paper-trade', { body: { action: 'refresh' } });
    if (error) return;
    if (data?.closed_positions > 0) setMessage('Une position vient d’être clôturée (take profit, stop loss ou liquidation).', 'success');
    else if (data?.filled_orders > 0) setMessage('Un ordre limite vient d’être exécuté.', 'success');
}

// ── Account the ticket trades on: the demo account, or one of the user's active prop firm accounts ──
const ACCOUNT_KEY = 'tradio-account';
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const accountField = document.getElementById('paper-account-field');
const accountSelect = document.getElementById('paper-account');
const accountRules = document.getElementById('paper-account-rules');
const accountLabel = document.getElementById('account-label');
const resetAccountButton = document.getElementById('paper-reset-account');
const PHASE_LABELS = { evaluation: 'Évaluation', funded: 'Financé' };
const accountSize = (size) => (size >= 1e6 ? `${size / 1e6} M$` : `${size / 1e3} k$`);
const accountName = (account) => `Prop ${accountSize(Number(account.account_size))} · ${PHASE_LABELS[account.phase] ?? account.phase}`;
let propAccounts = [];
let accountOptions = '';
let activeAccount = [new URLSearchParams(window.location.search).get('account'), localStorage.getItem(ACCOUNT_KEY)]
    .find((value) => ACCOUNT_ID.test(value ?? '')) ?? null;

function syncAccountUi() {
    const account = replayAccount ? null : propAccounts.find((item) => item.id === activeAccount);
    accountField.hidden = Boolean(replayAccount) || propAccounts.length === 0;
    accountRules.hidden = !account;
    resetAccountButton.hidden = Boolean(account);
    accountLabel.textContent = account ? accountName(account) : 'Compte démo';
    if (!account) return;
    const parts = [];
    if (account.target_equity != null) parts.push(`Objectif ${formatCurrency.format(Number(account.target_equity))}`);
    parts.push(`Limite de perte ${formatCurrency.format(Number(account.loss_floor))}`);
    if (account.phase === 'funded') parts.push(`Jours qualifiants ${Math.min(Number(account.payout.qualifying_days), Number(account.qualifying_needed))}/${account.qualifying_needed}`);
    accountRules.textContent = parts.join(' · ');
}

function selectAccount(id) {
    activeAccount = id || null;
    try {
        if (activeAccount) localStorage.setItem(ACCOUNT_KEY, activeAccount);
        else localStorage.removeItem(ACCOUNT_KEY);
    } catch {}
    knownPositions = null;
    accountSelect.value = activeAccount ?? '';
    syncAccountUi();
}

async function loadAccounts() {
    const { data, error } = await supabase.rpc('get_prop_overview');
    if (error) {
        // Without the list the ticket falls back to the demo account rather than target an unknown one.
        activeAccount = null;
        return;
    }
    propAccounts = (data?.accounts ?? []).filter((account) => account.status === 'active');
    if (activeAccount && !propAccounts.some((account) => account.id === activeAccount)) {
        const lost = (data?.accounts ?? []).find((account) => account.id === activeAccount);
        if (lost?.status === 'failed') showToast('Compte prop firm perdu', 'Limite de perte atteinte.', 'down');
        else if (lost?.status === 'live') showToast('Compte prop firm terminé', 'Cinq retraits effectués.', 'up');
        selectAccount(null);
    }
    const signature = propAccounts.map((account) => `${account.id}:${account.phase}`).join('|');
    if (signature !== accountOptions) {
        accountOptions = signature;
        accountSelect.replaceChildren(
            new Option('Compte démo · 100 k$', ''),
            ...propAccounts.map((account) => new Option(accountName(account), account.id))
        );
    }
    accountSelect.value = activeAccount ?? '';
    syncAccountUi();
}

accountSelect.addEventListener('change', () => {
    selectAccount(accountSelect.value);
    setMessage('');
    loadPortfolio().catch(() => {});
});

async function loadPortfolio() {
    if (replayAccount) return;
    const { data, error } = await (activeAccount
        ? supabase.rpc('get_paper_portfolio', { p_account_id: activeAccount })
        : supabase.rpc('get_paper_portfolio'));
    if (error) throw error;
    if (!replayAccount) renderPortfolio(data);
}

// Shown when a guest tries anything that touches the demo account. A native <dialog> traps focus and closes on Escape.
let loginPrompt = null;
function openLoginPrompt() {
    if (!loginPrompt) {
        loginPrompt = document.createElement('dialog');
        loginPrompt.className = 'chart-dialog login-prompt';
        loginPrompt.setAttribute('aria-labelledby', 'login-prompt-title');
        loginPrompt.innerHTML = `
            <header class="chart-dialog__header">
                <h2 id="login-prompt-title">Connecte-toi pour passer un ordre</h2>
                <button class="chart-dialog__close" type="button" data-close aria-label="Fermer">×</button>
            </header>
            <p class="login-prompt__text">Les graphiques, les indicateurs et le replay sont libres d’accès. Pour ouvrir une position sur ton compte démo de 100 000 $, il te faut un compte gratuit.</p>
            <footer class="login-prompt__actions">
                <button class="paper-button paper-button--secondary" type="button" data-close>Plus tard</button>
                <a class="paper-button paper-button--secondary" data-register href="./register.html">Créer un compte</a>
                <a class="paper-button paper-button--buy" data-login href="./login.html">Se connecter</a>
            </footer>`;
        document.body.append(loginPrompt);
        loginPrompt.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => loginPrompt.close()));
        loginPrompt.addEventListener('click', (event) => {
            if (event.target === loginPrompt) loginPrompt.close();
        });
    }
    // After signing in, come back to this page on the same symbol.
    const back = `graphique.html?symbol=${encodeURIComponent(marketChart.symbol)}`;
    loginPrompt.querySelector('[data-login]').href = `./login.html?next=${encodeURIComponent(back)}`;
    if (!loginPrompt.open) loginPrompt.showModal();
    loginPrompt.querySelector('[data-login]').focus();
}

const EMPTY_PORTFOLIO = { initial_balance: 100000, cash_balance: 100000, equity: 100000, positions: [], pending_orders: [], trades: [], history: [], stats: {} };
const replayNotice = document.getElementById('paper-replay-notice');

function startReplaySession(candle) {
    knownPositions = null;
    replayAccount = createReplayAccount();
    replayAccount.setClock(candle.time);
    replayNotice.hidden = false;
    authNotice.hidden = true;
    content.hidden = false;
    setMessage('');
    renderPortfolio(replayAccount.snapshot());
    setOrderMode(orderSide, orderType);
    syncAccountUi();
}

function endReplaySession() {
    knownPositions = null;
    replayAccount = null;
    replayNotice.hidden = true;
    content.hidden = false;
    authNotice.hidden = isAuthenticated;
    syncAccountUi();
    setMessage('');
    renderPortfolio(EMPTY_PORTFOLIO);
    if (isAuthenticated) loadPortfolio().catch(() => {});
    setOrderMode(orderSide, orderType);
}

function submitReplayTrade(order, button) {
    const price = marketChart.replayPrice;
    const number = (value) => (value === null || value === undefined || value === '' ? null : Number(value));
    try {
        let result;
        let text;
        if (order.action === 'order') {
            const symbol = String(order.symbol).trim().toUpperCase();
            if (symbol !== marketChart.symbol) throw new Error(`En replay, les ordres portent sur le symbole rejoué (${marketChart.symbol}).`);
            result = replayAccount.placeOrder({
                symbol, side: order.side, quantity: Number(order.quantity), leverage: Number(order.leverage),
                limitPrice: number(order.limit_price), takeProfit: number(order.take_profit), stopLoss: number(order.stop_loss),
                orderType: order.order_type === 'stop' ? 'stop' : 'limit'
            }, price);
            text = result.status === 'pending'
                ? `${orderLabel(result.side, result.order_type)} ${symbol} en attente à ${formatCurrency.format(result.limit_price)}.`
                : `${result.side === 'short' ? 'Short' : 'Long'} ${symbol} ouvert à ${formatCurrency.format(result.price)}.`;
        } else if (order.action === 'set_brackets') {
            replayAccount.setBrackets(order.position_id, number(order.take_profit), number(order.stop_loss));
            text = 'Niveaux TP / SL enregistrés.';
        } else if (order.action === 'sell_limit') {
            result = replayAccount.setLimitExit(order.position_id, number(order.limit_price));
            text = result.status === 'cancelled' ? 'Sortie limite annulée.' : `Sortie limite enregistrée à ${formatCurrency.format(result.limit_exit_price)}.`;
        } else if (order.action === 'cancel_limit') {
            replayAccount.cancelOrder(order.order_id);
            text = 'Ordre limite annulé; la marge réservée est libérée.';
        } else {
            result = replayAccount.closePosition(order.position_id, price);
            text = `Position fermée à ${formatCurrency.format(result.price)} · P&L ${formatPnl(result.realized_pnl)}.`;
        }
        renderPortfolio(replayAccount.snapshot());
        setMessage(text, 'success');
    } catch (error) {
        renderPortfolio(replayAccount.snapshot());
        setMessage(error instanceof Error ? error.message : 'La transaction simulée a échoué.', 'error');
    }
    if (button) button.disabled = false;
}

document.getElementById('paper-reset-account').addEventListener('click', async (event) => {
    if (replayAccount) {
        if (!window.confirm('Remettre le compte d’entraînement du replay à 100 000 $ ?')) return;
        replayAccount = createReplayAccount();
        renderPortfolio(replayAccount.snapshot());
        setMessage('Compte d’entraînement remis à 100 000 $.', 'success');
        return;
    }
    if (!isAuthenticated) {
        openLoginPrompt();
        return;
    }
    if (!window.confirm('Réinitialiser le compte démo ? Toutes les positions, tous les ordres et tout l’historique seront supprimés définitivement, et le solde reviendra à 100 000 $.')) return;
    event.currentTarget.disabled = true;
    const button = event.currentTarget;
    const { error } = await supabase.rpc('reset_paper_account');
    button.disabled = false;
    if (error) {
        setMessage(error.message, 'error');
        return;
    }
    setMessage('Compte démo remis à 100 000 $.', 'success');
    loadPortfolio().catch(() => {});
});

async function getFunctionError(error, data) {
    if (typeof data?.error === 'string') return data.error;
    if (error?.context instanceof Response) {
        try {
            const responseBody = await error.context.clone().json();
            if (typeof responseBody?.error === 'string') return responseBody.error;
        } catch {
            return error.message;
        }
    }
    return error?.message ?? 'La transaction simulée a échoué.';
}

async function submitTrade(order, button) {
    // The line drawn while an order is on its way is not a position yet: nothing can act on it.
    if (order.position_id === 'provisional') return;
    if (order.action === 'sell' && order.position_id) closedByUser.add(order.position_id);
    if (replayAccount) {
        submitReplayTrade(order, button);
        return true;
    }
    if (!isAuthenticated) {
        openLoginPrompt();
        return;
    }

    let succeeded = false;
    button.disabled = true;
    const symbol = String(order.symbol ?? '').trim().toUpperCase();
    const livePrice = Number(currentPrice());
    const instant = order.action === 'order' && !order.limit_price && symbol === marketChart.symbol && livePrice > 0;
    if (instant) {
        provisionalPosition = { id: 'provisional', symbol, side: order.side ?? 'long', entry_price: livePrice, quantity: order.quantity, leverage: order.leverage };
        showPositions();
        setMessage(`Ordre envoyé au cours de ${formatCurrency.format(livePrice)}…`);
    } else {
        setMessage('Vérification du cours et enregistrement…');
    }
    try {
        const { data, error } = await supabase.functions.invoke('paper-trade', { body: order });
        if (error) throw new Error(await getFunctionError(error, data));
        if (data?.error) throw new Error(data.error);

        const executedOrder = data?.order;
        if (provisionalPosition) {
            if (Number(executedOrder?.price) > 0) provisionalPosition.entry_price = Number(executedOrder.price);
            provisionalPosition.confirmed = true;
            showPositions();
        }
        let resultMessage;
        if (order.action === 'order') {
            const sideLabel = executedOrder.side === 'short' ? 'Short' : 'Long';
            resultMessage = executedOrder.status === 'pending'
                ? `${orderLabel(executedOrder.side, executedOrder.order_type)} ${executedOrder.symbol} en attente à ${formatCurrency.format(Number(executedOrder.limit_price))}.`
                : `${sideLabel} ${executedOrder.symbol} ouvert à ${formatCurrency.format(Number(executedOrder.price))}.`;
        } else if (order.action === 'sell_limit') {
            if (executedOrder.status === 'cancelled') {
                resultMessage = 'Sortie limite annulée.';
            } else if (executedOrder.status === 'pending') {
                resultMessage = `Sortie limite enregistrée à ${formatCurrency.format(Number(executedOrder.limit_exit_price))}.`;
            } else {
                resultMessage = `Position fermée à ${formatCurrency.format(Number(executedOrder.price))} · P&L ${formatPnl(executedOrder.realized_pnl)}.`;
            }
        } else if (order.action === 'set_brackets') {
            resultMessage = executedOrder.brackets_triggered
                ? `Un seuil était déjà atteint. Position fermée à ${formatCurrency.format(Number(executedOrder.price))}.`
                : 'Niveaux TP / SL enregistrés.';
        } else if (order.action === 'cancel_limit') {
            resultMessage = 'Ordre limite annulé; la marge réservée est libérée.';
        } else if (executedOrder.partial) {
            resultMessage = `Clôture partielle à ${formatCurrency.format(Number(executedOrder.price))} · P&L ${formatPnl(executedOrder.realized_pnl)}.`;
        } else {
            resultMessage = `Position fermée à ${formatCurrency.format(Number(executedOrder.price))} · P&L ${formatPnl(executedOrder.realized_pnl)}.`;
        }
        setMessage(resultMessage, 'success');
        succeeded = true;

        try {
            await loadPortfolio();
        } catch (refreshError) {
            console.error('Paper order succeeded, but the portfolio could not refresh:', refreshError);
            setMessage(`${resultMessage} Actualisation du portefeuille impossible; recharge la page.`, 'error');
        }
    } catch (error) {
        console.error('Paper trade request failed:', error);
        if (provisionalPosition) {
            provisionalPosition = null;
            showPositions();
        }
        setMessage(error instanceof Error ? error.message : 'La transaction simulée a échoué.', 'error');
    } finally {
        button.disabled = false;
    }
    return succeeded;
}

// Position size from the risk the trader accepts: the loss at the stop equals that share of the account.
const riskPercentInput = document.getElementById('paper-risk-percent');
const RISK_KEY = 'tradio-risk-percent';
const savedRisk = Number(localStorage.getItem(RISK_KEY));
if (savedRisk > 0 && savedRisk <= 100) riskPercentInput.value = String(savedRisk);
document.getElementById('paper-size-button').addEventListener('click', () => {
    const entry = Number(limitPriceInput.value) || Number(currentPrice());
    const stop = Number(stopLossInput.value);
    const risk = Number(riskPercentInput.value);
    if (!(entry > 0)) return setMessage('Cours indisponible : impossible de calculer la quantité.', 'error');
    if (!(stop > 0)) return setMessage('Saisis d’abord un stop loss : la quantité dépend de la distance jusqu’au stop.', 'error');
    if ((orderSide === 'short') !== (stop > entry)) return setMessage('Le stop loss doit être sous l’entrée en long, au-dessus en short.', 'error');
    if (!(risk > 0 && risk <= 100)) return setMessage('Saisis un risque entre 0,01 et 100 %.', 'error');
    try {
        localStorage.setItem(RISK_KEY, String(risk));
    } catch {}
    const riskAmount = lastEquity * risk / 100;
    const wanted = riskAmount / Math.abs(entry - stop);
    // The margin and the fees must fit in the available cash.
    const affordable = lastCash * (Number(leverageInput.value) || 1) / entry * 0.99;
    const quantity = Math.floor(Math.min(wanted, affordable) * 1e6) / 1e6;
    if (!(quantity > 0)) return setMessage('Liquidités insuffisantes pour ouvrir cette position.', 'error');
    quantityInput.value = String(quantity);
    quantityInput.dispatchEvent(new Event('input', { bubbles: true }));
    setMessage(wanted > affordable
        ? `Quantité limitée par la marge disponible : ${formatQuantity.format(quantity)}.`
        : `Quantité calculée : ${formatQuantity.format(quantity)} pour un risque de ${formatCurrency.format(riskAmount)}.`, 'success');
});

orderForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitTrade({
        action: 'order',
        side: orderSide,
        symbol: symbolInput.value,
        quantity: quantityInput.value,
        leverage: leverageInput.value,
        limit_price: orderType !== 'market' ? limitPriceInput.value : null,
        ...(orderType === 'stop' ? { order_type: 'stop' } : {}),
        take_profit: takeProfitInput.value || null,
        stop_loss: stopLossInput.value || null,
        ...(activeAccount && !replayAccount ? { account_id: activeAccount } : {})
    }, buyButton);
});

setOrderMode('long', 'market');
const QUICK_HALF_SPREAD = 0.0001;
const quickBid = quickTrade.querySelector('[data-quick-bid]');
const quickAsk = quickTrade.querySelector('[data-quick-ask]');
const quickSpread = quickTrade.querySelector('[data-quick-spread]');
const quickDigits = (value) => (value >= 100 ? 2 : value >= 1 ? 4 : 6);
const quickFormat = (value, digits) => value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const QUICK_TITLES = { sell: sellTrigger.title, buy: buyTrigger.title };
const INDEX_NOTICE = 'Indice en clôtures quotidiennes : non négociable sur le compte démo. Choisis un ETF, par exemple SPY ou QQQ.';
const updateQuickTrade = () => {
    const price = Number(currentPrice());
    const blocked = !replayAccount && marketChart.closeOnly;
    const valid = !blocked && Number.isFinite(price) && price > 0;
    if (sellTrigger.disabled !== blocked) {
        sellTrigger.disabled = blocked;
        buyTrigger.disabled = blocked;
        sellTrigger.title = blocked ? INDEX_NOTICE : QUICK_TITLES.sell;
        buyTrigger.title = blocked ? INDEX_NOTICE : QUICK_TITLES.buy;
        if (blocked && !panel.hidden && marketChart.symbol === symbolInput.value.trim().toUpperCase()) setMessage(INDEX_NOTICE, 'error');
    }
    const digits = valid ? quickDigits(price) : 2;
    const bid = price * (1 - QUICK_HALF_SPREAD);
    const ask = price * (1 + QUICK_HALF_SPREAD);
    const texts = valid ? [quickFormat(bid, digits), quickFormat(ask, digits), quickFormat(ask - bid, digits)] : ['—', '—', ''];
    [quickBid, quickAsk, quickSpread].forEach((element, index) => {
        if (element.textContent !== texts[index]) element.textContent = texts[index];
    });
};
updateQuickTrade();
window.setInterval(updateQuickTrade, 500);

// ── Quick orders: one click, close everything, reverse ──
const ONE_CLICK_KEY = 'tradio-one-click';
const oneClickButton = document.getElementById('quick-one-click');
let oneClick = false;
try {
    oneClick = localStorage.getItem(ONE_CLICK_KEY) === '1';
} catch {}
oneClickButton.setAttribute('aria-pressed', String(oneClick));
oneClickButton.addEventListener('click', () => {
    oneClick = !oneClick;
    oneClickButton.setAttribute('aria-pressed', String(oneClick));
    try {
        localStorage.setItem(ONE_CLICK_KEY, oneClick ? '1' : '0');
    } catch {}
});
const accountPart = () => (activeAccount && !replayAccount ? { account_id: activeAccount } : {});
const needsLogin = () => {
    if (isAuthenticated || replayAccount) return false;
    openLoginPrompt();
    return true;
};
// The result of an order sent without the ticket is shown as a notification.
const reportQuick = (succeeded) => showToast(succeeded ? 'Ordre exécuté' : 'Ordre refusé', message.textContent, succeeded ? 'up' : 'down');
async function quickOrder(side) {
    if (needsLogin() || buyTrigger.disabled) return;
    const succeeded = await submitTrade({
        action: 'order', side, symbol: marketChart.symbol,
        quantity: quantityInput.value, leverage: leverageInput.value,
        limit_price: null, take_profit: null, stop_loss: null,
        ...accountPart()
    }, { disabled: false });
    reportQuick(succeeded);
}
const openPositions = () => lastPositions.filter((position) => position.id !== 'provisional');
async function flattenAll() {
    if (needsLogin()) return;
    const open = openPositions();
    if (open.length === 0) return showToast('Aucune position ouverte', 'Il n’y a rien à clôturer sur ce compte.', 'down');
    if (!window.confirm(`Clôturer ${open.length} position${open.length > 1 ? 's' : ''} au marché ?`)) return;
    let closed = 0;
    for (const position of open) {
        if (await submitTrade({ action: 'sell', position_id: position.id }, { disabled: false })) closed += 1;
    }
    showToast(closed === open.length ? 'Positions clôturées' : 'Clôture incomplète', `${closed} sur ${open.length} clôturée${closed > 1 ? 's' : ''}.`, closed === open.length ? 'up' : 'down');
    loadPortfolio().catch(() => {});
}
async function reversePosition() {
    if (needsLogin()) return;
    const position = openPositions().find((item) => item.symbol === marketChart.symbol);
    if (!position) return showToast('Aucune position sur cet actif', 'Il n’y a rien à inverser.', 'down');
    const side = position.side === 'short' ? 'long' : 'short';
    if (!window.confirm(`Clôturer la position ${position.symbol} et en ouvrir une de même taille dans l’autre sens ?`)) return;
    if (!(await submitTrade({ action: 'sell', position_id: position.id }, { disabled: false }))) return reportQuick(false);
    const succeeded = await submitTrade({
        action: 'order', side, symbol: position.symbol,
        quantity: String(position.quantity), leverage: String(position.leverage ?? 1),
        limit_price: null, take_profit: null, stop_loss: null,
        ...accountPart()
    }, { disabled: false });
    reportQuick(succeeded);
}
document.getElementById('quick-flatten').addEventListener('click', flattenAll);
document.getElementById('quick-reverse').addEventListener('click', reversePosition);

// ── Keyboard shortcuts, each one can be changed in the help window ──
const HOTKEYS_KEY = 'tradio-hotkeys';
const stepInterval = (direction) => {
    const picker = document.querySelector('.chart-toolbar:not(.is-idle) [data-chart-interval]');
    const next = picker.selectedIndex + direction;
    if (next < 0 || next >= picker.options.length) return;
    picker.selectedIndex = next;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
};
const HOTKEY_ACTIONS = [
    ['buy', 'Acheter', 'b', () => buyTrigger.click()],
    ['sell', 'Vendre', 's', () => sellTrigger.click()],
    ['flatten', 'Clôturer toutes les positions', 'x', flattenAll],
    ['reverse', 'Inverser la position', 'i', reversePosition],
    ['longer', 'Unité de temps supérieure', '+', () => stepInterval(1)],
    ['shorter', 'Unité de temps inférieure', '-', () => stepInterval(-1)]
];
let hotkeys = Object.fromEntries(HOTKEY_ACTIONS.map(([id, , key]) => [id, key]));
try {
    const stored = JSON.parse(localStorage.getItem(HOTKEYS_KEY) ?? 'null');
    if (stored && typeof stored === 'object') {
        for (const [id] of HOTKEY_ACTIONS) if (typeof stored[id] === 'string') hotkeys[id] = stored[id];
    }
} catch {}
const saveHotkeys = () => {
    try {
        localStorage.setItem(HOTKEYS_KEY, JSON.stringify(hotkeys));
    } catch {}
};
const keyName = (key) => (key === '' ? '—' : key === ' ' ? 'Espace' : key.length === 1 ? key.toUpperCase() : key);
let capturing = null;
document.addEventListener('keydown', (event) => {
    if (exerciseMode || capturing || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.target.closest?.('input, select, textarea, dialog, [contenteditable]')) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const action = HOTKEY_ACTIONS.find(([id]) => hotkeys[id] !== '' && hotkeys[id] === key);
    if (!action) return;
    event.preventDefault();
    action[3]();
});
const helpButton = document.querySelector('[data-chart-help]');
helpButton?.addEventListener('click', () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'chart-dialog hotkey-dialog';
    const header = document.createElement('header');
    header.className = 'chart-dialog__header';
    const title = document.createElement('h2');
    title.textContent = 'Aide et raccourcis clavier';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'chart-dialog__close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Fermer');
    close.addEventListener('click', () => dialog.close());
    header.append(title, close);
    const hint = document.createElement('p');
    hint.className = 'hotkey-dialog__hint';
    hint.textContent = helpButton.dataset.hint ?? '';
    const list = document.createElement('div');
    list.className = 'hotkey-dialog__list';
    const render = () => {
        list.replaceChildren();
        for (const [id, label] of HOTKEY_ACTIONS) {
            const name = document.createElement('span');
            name.textContent = label;
            const key = document.createElement('button');
            key.type = 'button';
            key.className = 'hotkey-dialog__key';
            key.dataset.noTranslate = '';
            key.textContent = capturing === id ? '…' : keyName(hotkeys[id]);
            key.title = 'Cliquer puis appuyer sur la nouvelle touche (Échap : annuler, Suppr : aucun raccourci)';
            key.addEventListener('click', () => {
                capturing = id;
                render();
            });
            list.append(name, key);
        }
        const fixed = document.createElement('span');
        fixed.textContent = 'Plein écran épuré';
        const fixedKey = document.createElement('span');
        fixedKey.className = 'hotkey-dialog__key hotkey-dialog__key--fixed';
        fixedKey.textContent = 'Maj + F';
        list.append(fixed, fixedKey);
    };
    const capture = (event) => {
        if (!capturing) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key !== 'Escape' && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
            const key = event.key === 'Delete' || event.key === 'Backspace' ? '' : event.key.length === 1 ? event.key.toLowerCase() : event.key;
            // A key serves one action only.
            for (const [other] of HOTKEY_ACTIONS) if (key !== '' && hotkeys[other] === key) hotkeys[other] = '';
            hotkeys[capturing] = key;
            saveHotkeys();
        } else if (event.key !== 'Escape') return;
        capturing = null;
        render();
    };
    dialog.addEventListener('keydown', capture, true);
    const footer = document.createElement('footer');
    footer.className = 'chart-dialog__footer';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'chart-tool';
    reset.textContent = 'Rétablir les raccourcis par défaut';
    reset.addEventListener('click', () => {
        hotkeys = Object.fromEntries(HOTKEY_ACTIONS.map(([id, , key]) => [id, key]));
        saveHotkeys();
        render();
    });
    footer.append(reset);
    dialog.append(header, hint, list, footer);
    dialog.addEventListener('close', () => {
        capturing = null;
        dialog.remove();
    });
    document.body.append(dialog);
    render();
    dialog.showModal();
});
window.setInterval(() => {
    if (panel.hidden || orderType !== 'market') return;
    const sameSymbol = marketChart.symbol === symbolInput.value.trim().toUpperCase();
    const next = sameSymbol && currentPrice() ? currentPrice().toFixed(2) : '';
    if (limitPriceInput.value === next) return;
    limitPriceInput.value = next;
    updateEstimatedTotal();
    syncDraft();
}, 1500);

const { data: { session }, error: sessionError } = await supabase.auth.getSession();
if (sessionError) {
    authNotice.hidden = false;
    authNotice.textContent = 'Impossible de vérifier la session. Recharge la page ou reconnecte-toi.';
    console.error('Unable to verify the paper trading session:', sessionError);
} else if (!session) {
    // Guests can explore everything and fill the ticket; sending an order opens the sign-in prompt.
    authNotice.hidden = false;
    content.hidden = false;
    renderPortfolio(EMPTY_PORTFOLIO);
} else {
    isAuthenticated = true;
    content.hidden = false;
    try {
        await loadAccounts();
        await loadPortfolio();
    } catch (error) {
        console.error('Unable to load the paper portfolio:', error);
        setMessage(error instanceof Error ? error.message : 'Impossible de charger le portefeuille.', 'error');
    }

    window.setInterval(async () => {
        try {
            await refreshMarket().catch(() => {});
            if (propAccounts.length > 0) await loadAccounts();
            await loadPortfolio();
        } catch (error) {
            console.error('Unable to refresh the paper portfolio:', error);
        }
    }, 15 * 1000);
}
