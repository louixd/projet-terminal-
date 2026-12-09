import { OPTION_CURRENCIES, GEX_SCOPES, loadOptionChain, computeGex, termStructure, putCallRatios, loadVolatilityIndex, loadOptionTrades, watchOptionTrades } from './options-data.js';

const UP = '#34d399';
const DOWN = '#f87171';
const ACCENT = '#a78bfa';
const MAX_TRADES = 500;
const money = (value) => {
    const size = Math.abs(value);
    const text = size >= 1e9 ? `${(size / 1e9).toFixed(2)} Md$` : size >= 1e6 ? `${(size / 1e6).toFixed(size >= 1e7 ? 1 : 2)} M$` : size >= 1e3 ? `${(size / 1e3).toFixed(size >= 1e5 ? 0 : 1)} k$` : `${size.toFixed(0)} $`;
    return `${value < 0 ? '−' : ''}${text.replace('.', ',')}`;
};
const price = (value) => (value == null ? '—' : Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 0 }));
const decimal = (value, digits = 2) => (value == null ? '—' : value.toFixed(digits).replace('.', ','));
const newYorkTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const expiryDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit' });

let dialog = null;
let state = { currency: 'BTC', scope: 'month', minimum: 0, type: 'all', chain: null, index: [], trades: [], stopFeed: null, timer: null, token: 0 };

const prepare = (canvas) => {
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.font = '11px Inter, system-ui, sans-serif';
    return { context, width, height, text: getComputedStyle(canvas).color };
};
const empty = (canvas, message) => {
    const { context, width, height, text } = prepare(canvas);
    context.fillStyle = text;
    context.fillText(message, (width - context.measureText(message).width) / 2, height / 2);
};

const drawLine = (canvas, points, { color, label, unit = '' }) => {
    if (points.length < 2) return empty(canvas, 'Données indisponibles');
    const { context, width, height, text } = prepare(canvas);
    const left = 38;
    const bottom = height - 20;
    const low = Math.min(...points.map((point) => point.value));
    const high = Math.max(...points.map((point) => point.value));
    const span = high - low || 1;
    const x = (index) => left + (index / (points.length - 1)) * (width - left - 8);
    const y = (value) => 10 + (1 - (value - low) / span) * (bottom - 18);
    context.fillStyle = text;
    context.globalAlpha = 0.75;
    for (const value of [low, (low + high) / 2, high]) context.fillText(`${decimal(value, 1)}${unit}`, 2, y(value) + 4);
    const every = Math.ceil(points.length / 5);
    const labelled = points.length <= 14 ? points.map((_, index) => index).filter((index) => index % every === 0) : [0, Math.floor(points.length / 2), points.length - 1];
    for (const index of labelled) {
        const caption = label(points[index]);
        context.fillText(caption, Math.min(width - context.measureText(caption).width - 2, Math.max(left, x(index) - context.measureText(caption).width / 2)), height - 5);
    }
    context.globalAlpha = 1;
    context.beginPath();
    points.forEach((point, index) => (index ? context.lineTo(x(index), y(point.value)) : context.moveTo(x(index), y(point.value))));
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.stroke();
    if (points.length <= 14) {
        context.fillStyle = color;
        points.forEach((point, index) => {
            context.beginPath();
            context.arc(x(index), y(point.value), 3, 0, Math.PI * 2);
            context.fill();
        });
    }
};

const drawGex = (canvas, gex) => {
    // Keep the strikes around the current price: the far ones carry almost no gamma.
    const rows = gex.rows.filter((row) => row.strike > gex.spot * 0.75 && row.strike < gex.spot * 1.25);
    if (rows.length === 0 || !(gex.max > 0)) return empty(canvas, 'Aucune position ouverte sur cette échéance');
    const { context, width, height, text } = prepare(canvas);
    const bottom = height - 20;
    const middle = bottom / 2 + 4;
    const band = (width - 8) / rows.length;
    const scale = (bottom / 2 - 8) / Math.max(...rows.map((row) => Math.max(row.call, -row.put)));
    rows.forEach((row, index) => {
        const x = 4 + index * band;
        context.fillStyle = UP;
        context.fillRect(x, middle - row.call * scale, Math.max(1, band - 1), row.call * scale);
        context.fillStyle = DOWN;
        context.fillRect(x, middle, Math.max(1, band - 1), -row.put * scale);
    });
    const xOf = (value) => {
        const index = rows.findIndex((row) => row.strike >= value);
        if (index <= 0) return index === 0 ? 4 : width - 4;
        return 4 + (index - 1 + (value - rows[index - 1].strike) / (rows[index].strike - rows[index - 1].strike) + 0.5) * band;
    };
    const mark = (value, color, caption, top) => {
        if (value == null) return;
        const x = xOf(value);
        context.strokeStyle = color;
        context.setLineDash([4, 3]);
        context.beginPath();
        context.moveTo(x, 4);
        context.lineTo(x, bottom);
        context.stroke();
        context.setLineDash([]);
        context.fillStyle = color;
        context.fillText(caption, Math.min(width - context.measureText(caption).width - 2, x + 4), top);
    };
    mark(gex.spot, text, `Cours ${price(gex.spot)}`, 12);
    mark(gex.flip, '#facc15', `Bascule ${price(gex.flip)}`, 26);
    context.fillStyle = text;
    context.globalAlpha = 0.75;
    const every = Math.max(1, Math.ceil(rows.length / 8));
    rows.forEach((row, index) => {
        if (index % every === 0) context.fillText(price(row.strike), 4 + index * band, height - 5);
    });
    context.globalAlpha = 1;
};

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};

const renderStats = () => {
    const host = dialog.querySelector('[data-options-stats]');
    host.replaceChildren();
    const { chain, index } = state;
    if (!chain) return;
    const gex = computeGex(chain, state.scope);
    const ratios = putCallRatios(chain);
    const last = index.at(-1)?.value ?? null;
    const dayAgo = index.at(-25)?.value ?? null;
    const items = [
        ['Cours', price(chain.spot)],
        ['Volatilité implicite (DVOL)', last == null ? '—' : `${decimal(last, 1)} %${dayAgo ? ` (${last >= dayAgo ? '+' : '−'}${decimal(Math.abs(last - dayAgo), 1)} en 24 h)` : ''}`],
        ['Puts / calls (positions ouvertes)', decimal(ratios.openInterest)],
        ['Puts / calls (volume 24 h)', decimal(ratios.volume)],
        ['GEX net pour 1 %', money(gex.total), gex.total],
        ['Bascule du gamma', price(gex.flip)],
        ['Mur de calls', price(gex.callWall)],
        ['Mur de puts', price(gex.putWall)]
    ];
    for (const [label, value, tone] of items) {
        const item = element('div', 'options-panel__stat');
        const valueElement = element('dd', tone == null ? '' : tone >= 0 ? 'is-up' : 'is-down', value);
        item.append(element('dt', '', label), valueElement);
        host.append(item);
    }
    const regime = dialog.querySelector('[data-options-regime]');
    regime.textContent = gex.flip == null
        ? ''
        : chain.spot >= gex.flip
            ? 'Cours au-dessus de la bascule : gamma positif, les couvertures amortissent en principe les mouvements.'
            : 'Cours sous la bascule : gamma négatif, les couvertures amplifient en principe les mouvements.';
    drawGex(dialog.querySelector('[data-options-gex]'), gex);
    drawLine(dialog.querySelector('[data-options-term]'), termStructure(chain).filter((point) => point.volatility != null).map((point) => ({ value: point.volatility, expiry: point.expiry })), {
        color: ACCENT,
        unit: ' %',
        label: (point) => expiryDate.format(new Date(point.expiry)).replace(/ \d{2}$/, '')
    });
    drawLine(dialog.querySelector('[data-options-index]'), index, { color: '#38bdf8', unit: ' %', label: (point) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(point.time)) });
};

// A bought call or a sold put bets on a rise; a bought put or a sold call bets on a fall.
const bullish = (trade) => (trade.type === 'C') === (trade.side === 'buy');
const renderFlow = () => {
    const body = dialog.querySelector('[data-options-flow]');
    const trades = state.trades.filter((trade) => trade.premium >= state.minimum && (state.type === 'all' || trade.type === state.type));
    body.replaceChildren();
    for (const trade of trades.slice(0, 150)) {
        const row = element('tr', bullish(trade) ? 'is-up' : 'is-down');
        const cell = (text, className) => row.append(element('td', className, text));
        cell(newYorkTime.format(new Date(trade.time)));
        cell(`${price(trade.strike)} ${trade.type === 'C' ? 'Call' : 'Put'}`, 'options-panel__contract');
        cell(expiryDate.format(new Date(trade.expiry)));
        cell(trade.side === 'buy' ? 'Achat' : 'Vente');
        cell(decimal(trade.amount, 1));
        cell(money(trade.premium), trade.premium >= 100000 ? 'options-panel__big' : '');
        cell(trade.volatility == null ? '—' : `${decimal(trade.volatility, 1)} %`);
        cell(trade.block ? 'Bloc' : trade.liquidation ? 'Liquidation' : trade.premium >= 100000 ? 'Grosse prime' : '');
        body.append(row);
    }
    dialog.querySelector('[data-options-flow-empty]').hidden = trades.length > 0;
    const sum = (filter) => state.trades.reduce((total, trade) => total + (filter(trade) ? trade.premium : 0), 0);
    const rising = sum(bullish);
    const falling = sum((trade) => !bullish(trade));
    const summary = dialog.querySelector('[data-options-flow-summary]');
    summary.replaceChildren();
    const share = rising + falling > 0 ? Math.round((rising / (rising + falling)) * 100) : 50;
    const bar = element('span', 'options-panel__balance');
    bar.style.setProperty('--share', `${share}%`);
    summary.append(
        element('span', 'is-up', `Primes haussières ${money(rising)}`),
        bar,
        element('span', 'is-down', `Primes baissières ${money(falling)}`),
        element('span', 'options-panel__count', `${state.trades.length} transactions · calls ${money(sum((trade) => trade.type === 'C'))} · puts ${money(sum((trade) => trade.type === 'P'))}`)
    );
};

const addTrades = (trades) => {
    const known = new Set(state.trades.map((trade) => trade.id));
    state.trades = [...trades.filter((trade) => !known.has(trade.id)), ...state.trades].sort((first, second) => second.time - first.time).slice(0, MAX_TRADES);
    renderFlow();
};

const setStatus = (text) => {
    dialog.querySelector('[data-options-status]').textContent = text;
};

const refresh = async () => {
    const token = state.token;
    try {
        const [chain, index] = await Promise.all([loadOptionChain(state.currency), loadVolatilityIndex(state.currency).catch(() => state.index)]);
        if (token !== state.token) return;
        state.chain = chain;
        state.index = index;
        renderStats();
        setStatus(`Deribit · mis à jour à ${newYorkTime.format(new Date())} (New York)`);
    } catch (error) {
        if (token !== state.token) return;
        console.error('Unable to load the option chain:', error);
        setStatus('Deribit ne répond pas pour le moment. Nouvel essai dans une minute.');
    }
};

const stop = () => {
    state.token += 1;
    state.stopFeed?.();
    state.stopFeed = null;
    window.clearInterval(state.timer);
};

const start = (currency) => {
    stop();
    state = { ...state, currency, chain: null, index: [], trades: [] };
    const token = state.token;
    dialog.querySelectorAll('[data-options-currency]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.optionsCurrency === currency)));
    dialog.querySelector('[data-options-stats]').replaceChildren();
    renderFlow();
    setStatus('Chargement des options…');
    refresh();
    state.timer = window.setInterval(refresh, 60 * 1000);
    loadOptionTrades(currency).then((trades) => {
        if (token === state.token) addTrades(trades);
    }).catch((error) => console.error('Unable to load the option trades:', error));
    state.stopFeed = watchOptionTrades(currency, (trades) => {
        if (token === state.token) addTrades(trades);
    });
};

const build = () => {
    dialog = element('dialog', 'chart-dialog options-panel');
    dialog.setAttribute('aria-labelledby', 'options-panel-title');
    dialog.innerHTML = `
        <header class="chart-dialog__header">
            <h2 id="options-panel-title">Options : flux, gamma et volatilité</h2>
            <div class="options-panel__switch" role="group" aria-label="Actif">
                ${OPTION_CURRENCIES.map((currency) => `<button class="chart-tool" type="button" data-options-currency="${currency}">${currency}</button>`).join('')}
            </div>
            <button class="chart-dialog__close" type="button" data-close aria-label="Fermer">×</button>
        </header>
        <div class="options-panel__scroll">
            <dl class="options-panel__stats" data-options-stats></dl>
            <p class="options-panel__note" data-options-regime></p>
            <div class="options-panel__charts">
                <figure>
                    <figcaption>GEX par prix d’exercice
                        <select data-options-scope aria-label="Échéances prises en compte">${GEX_SCOPES.map((scope) => `<option value="${scope.value}">${scope.label}</option>`).join('')}</select>
                    </figcaption>
                    <canvas data-options-gex></canvas>
                </figure>
                <figure><figcaption>Volatilité implicite par échéance</figcaption><canvas data-options-term></canvas></figure>
                <figure><figcaption>DVOL sur 30 jours</figcaption><canvas data-options-index></canvas></figure>
            </div>
            <div class="options-panel__flow-header">
                <h3>Flux d’options en direct</h3>
                <label>Prime minimale
                    <select data-options-minimum>
                        <option value="0">Toutes</option><option value="10000">10 k$</option><option value="50000">50 k$</option><option value="100000">100 k$</option><option value="500000">500 k$</option>
                    </select>
                </label>
                <label>Type
                    <select data-options-type><option value="all">Calls et puts</option><option value="C">Calls</option><option value="P">Puts</option></select>
                </label>
            </div>
            <p class="options-panel__summary" data-options-flow-summary></p>
            <table class="trade-history__table options-panel__table">
                <thead><tr><th>Heure (NY)</th><th>Contrat</th><th>Échéance</th><th>Sens</th><th>Taille</th><th>Prime</th><th>IV</th><th>Remarque</th></tr></thead>
                <tbody data-options-flow></tbody>
            </table>
            <p class="options-panel__note" data-options-flow-empty hidden>Aucune transaction ne correspond à ces filtres pour le moment.</p>
            <p class="options-panel__note">Le GEX suppose que les teneurs de marché sont vendeurs de calls et acheteurs de puts : c’est la convention habituelle, pas une donnée mesurée. Vert = pari haussier (call acheté ou put vendu), rouge = pari baissier.</p>
        </div>
        <footer class="options-panel__status" data-options-status></footer>`;
    document.body.append(dialog);
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', stop);
    dialog.querySelectorAll('[data-options-currency]').forEach((button) => button.addEventListener('click', () => start(button.dataset.optionsCurrency)));
    dialog.querySelector('[data-options-scope]').value = state.scope;
    dialog.querySelector('[data-options-scope]').addEventListener('change', (event) => {
        state.scope = event.target.value;
        renderStats();
    });
    dialog.querySelector('[data-options-minimum]').addEventListener('change', (event) => {
        state.minimum = Number(event.target.value);
        renderFlow();
    });
    dialog.querySelector('[data-options-type]').addEventListener('change', (event) => {
        state.type = event.target.value;
        renderFlow();
    });
    window.addEventListener('resize', () => {
        if (dialog.open && state.chain) renderStats();
    });
};

export const openOptionsPanel = (symbol) => {
    if (!dialog) build();
    const base = String(symbol ?? '').split('/')[0];
    if (!dialog.open) dialog.showModal();
    start(OPTION_CURRENCIES.includes(base) ? base : state.currency);
};
