import { supabase } from './supabase.js';

// Games page: guess the next move (in the browser), the daily challenge and the duels (both scored by the server).
const byId = (id) => document.getElementById(id);
const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};
const signed = (value, digits, unit) => `${value > 0 ? '+' : ''}${value.toFixed(digits).replace('.', ',')} ${unit}`;
const tone = (node, value) => {
    node.classList.toggle('is-positive', value > 0);
    node.classList.toggle('is-negative', value < 0);
};
const dateOnly = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const priceFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 });

async function arena(body) {
    const { data, error } = await supabase.functions.invoke('arena', { body });
    if (error) {
        let message = 'Les exercices sont indisponibles pour le moment.';
        if (error.context instanceof Response) {
            try {
                const payload = await error.context.clone().json();
                if (typeof payload?.error === 'string') message = payload.error;
            } catch {
                // Keep the generic message.
            }
        }
        throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
}

// ── Chart ──
// candles: [open, high, low, close]. hiddenFrom greys the background of the revealed part; lines are price levels.
function drawChart(canvas, candles, { hiddenFrom = null, lines = [], line = false } = {}) {
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    context.scale(ratio, ratio);
    context.clearRect(0, 0, width, height);
    if (candles.length === 0) return;

    const style = getComputedStyle(document.documentElement);
    const color = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    const up = color('--up', '#26a69a');
    const down = color('--down', '#ef5350');
    const muted = color('--muted', '#888');
    const border = color('--border', '#333');

    const padding = 12;
    const axis = 58;
    let low = Math.min(...candles.map((candle) => candle[2]), ...lines.map((level) => level.price));
    let high = Math.max(...candles.map((candle) => candle[1]), ...lines.map((level) => level.price));
    if (high === low) { high += 1; low -= 1; }
    const y = (price) => padding + (high - price) / (high - low) * (height - 2 * padding);
    const step = (width - axis) / candles.length;

    if (hiddenFrom != null && hiddenFrom < candles.length) {
        context.globalAlpha = 0.1;
        context.fillStyle = muted;
        context.fillRect(hiddenFrom * step, 0, width - axis - hiddenFrom * step, height);
        context.globalAlpha = 1;
    }
    context.font = '11px system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.strokeStyle = border;
    context.fillStyle = muted;
    context.lineWidth = 1;
    for (let index = 0; index <= 4; index += 1) {
        const price = low + (high - low) * index / 4;
        context.globalAlpha = 0.5;
        context.beginPath();
        context.moveTo(0, Math.round(y(price)) + 0.5);
        context.lineTo(width - axis, Math.round(y(price)) + 0.5);
        context.stroke();
        context.globalAlpha = 1;
        context.fillText(price.toFixed(price >= 1000 ? 0 : 2), width - axis + 6, y(price));
    }

    if (line) {
        context.strokeStyle = color('--accent', '#8b5cf6');
        context.lineWidth = 2;
        context.beginPath();
        candles.forEach((candle, index) => {
            const x = (index + 0.5) * step;
            if (index === 0) context.moveTo(x, y(candle[3]));
            else context.lineTo(x, y(candle[3]));
        });
        context.stroke();
    } else {
        const body = Math.max(1, Math.floor(step * 0.7));
        candles.forEach((candle, index) => {
            const x = Math.round((index + 0.5) * step);
            const rising = candle[3] >= candle[0];
            context.strokeStyle = context.fillStyle = rising ? up : down;
            context.beginPath();
            context.moveTo(x + 0.5, y(candle[1]));
            context.lineTo(x + 0.5, y(candle[2]));
            context.stroke();
            const top = y(Math.max(candle[0], candle[3]));
            context.fillRect(x - Math.floor(body / 2), top, body, Math.max(1, y(Math.min(candle[0], candle[3])) - top));
        });
    }

    for (const level of lines) {
        const levelColor = level.tone === 'up' ? up : level.tone === 'down' ? down : muted;
        context.strokeStyle = levelColor;
        context.setLineDash([5, 4]);
        context.beginPath();
        context.moveTo((level.from ?? 0) * step, Math.round(y(level.price)) + 0.5);
        context.lineTo(width - axis, Math.round(y(level.price)) + 0.5);
        context.stroke();
        context.setLineDash([]);
        context.fillStyle = levelColor;
        context.fillText(level.price.toFixed(level.price >= 1000 ? 0 : 2), width - axis + 6, y(level.price));
    }
}

// ── Interactive chart ──
// The exercises show the real chart page in a frame: zoom, drawing tools and indicators, on anonymous candles.
// Candles are [open, high, low, close, volume]; revealFrom is the index where the part hidden before the answer starts.
const frames = new Map();
// A frame may announce itself before or after its first chart is asked for: both orders are handled.
const readyWindows = new WeakSet();
function showInFrame(frame, payload) {
    if (!frame.getAttribute('src')) frame.src = './graphique.html?challenge=1';
    frames.set(frame, { type: 'tradio-challenge', ...payload });
    // The frame stays blank until its chart is ready, instead of showing a half-loaded page.
    frame.classList.toggle('game-frame--loading', !readyWindows.has(frame.contentWindow));
    if (readyWindows.has(frame.contentWindow)) frame.contentWindow.postMessage(frames.get(frame), window.location.origin);
}
window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.data?.type !== 'tradio-challenge-ready') return;
    readyWindows.add(event.source);
    for (const [frame, payload] of frames) {
        if (frame.contentWindow !== event.source) continue;
        frame.classList.remove('game-frame--loading');
        event.source.postMessage(payload, window.location.origin);
    }
});

// ── Tabs ──
const tabs = [...document.querySelectorAll('[data-game]')];
const started = new Set();
const starters = {};
function showGame(name) {
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab.dataset.game === name));
    for (const panel of document.querySelectorAll('.game')) panel.hidden = panel.id !== `game-${name}`;
    if (!started.has(name)) {
        started.add(name);
        starters[name]();
    }
    window.dispatchEvent(new Event('resize'));
}
for (const tab of tabs) tab.addEventListener('click', () => showGame(tab.dataset.game));

// ── Guess the next move ──
const GUESS_KEY = 'tradio-guess-score';
const GUESS_PAIRS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'LINK', 'AVAX', 'LTC'];
const GUESS_INTERVALS = [['15m', 15, '15 minutes', '15min'], ['1h', 60, '1 heure', '1h'], ['4h', 240, '4 heures', '4h']];
const GUESS_VISIBLE = 100;
const GUESS_HIDDEN = 20;
const guessChart = byId('guess-chart');
const guessStatus = byId('guess-status');
const guessUp = byId('guess-up');
const guessDown = byId('guess-down');
const guessNext = byId('guess-next');
let guessRound = null;
let guessScore = { right: 0, total: 0, streak: 0, best: 0 };
try {
    const saved = JSON.parse(localStorage.getItem(GUESS_KEY));
    if (saved && ['right', 'total', 'streak', 'best'].every((key) => Number.isInteger(saved[key]) && saved[key] >= 0)) guessScore = saved;
} catch {
    // Start from zero.
}

function renderGuessScore() {
    byId('guess-score').textContent = `${guessScore.right} / ${guessScore.total}`;
    byId('guess-streak').textContent = String(guessScore.streak);
    byId('guess-best').textContent = String(guessScore.best);
}

function renderGuess() {
    if (!guessRound) return;
    const entry = guessRound.candles[GUESS_VISIBLE - 1][3];
    showInFrame(guessChart, {
        round: guessRound.id,
        interval: guessRound.interval,
        candles: guessRound.answered ? guessRound.candles : guessRound.candles.slice(0, GUESS_VISIBLE),
        revealFrom: guessRound.answered ? GUESS_VISIBLE : null,
        lines: guessRound.answered ? [{ price: entry }] : []
    });
}

async function newGuess() {
    guessRound = null;
    guessNext.hidden = true;
    guessUp.hidden = guessDown.hidden = false;
    guessUp.disabled = guessDown.disabled = true;
    guessStatus.className = 'game-status';
    guessStatus.textContent = 'Chargement du graphique…';
    try {
        const pair = GUESS_PAIRS[Math.floor(Math.random() * GUESS_PAIRS.length)];
        const [interval, minutes, label, chartInterval] = GUESS_INTERVALS[Math.floor(Math.random() * GUESS_INTERVALS.length)];
        const from = Date.UTC(2021, 0, 1);
        const end = from + Math.random() * (Date.now() - 30 * 24 * 3600 * 1000 - from);
        const total = GUESS_VISIBLE + GUESS_HIDDEN;
        const response = await fetch(`https://api.binance.com/api/v3/klines?symbol=${pair}USDT&interval=${interval}&endTime=${Math.floor(end)}&limit=${total}`);
        if (!response.ok) throw new Error('Market data unavailable');
        const rows = await response.json();
        if (!Array.isArray(rows) || rows.length < total) throw new Error('Market data incomplete');
        const scale = 100 / Number(rows[0][1]);
        // Volumes are kept as a share of the largest one, so they cannot give the asset away.
        const topVolume = Math.max(...rows.map((row) => Number(row[5]))) || 1;
        guessRound = {
            pair: `${pair}/USD`, label, minutes, answered: false,
            id: `guess-${Date.now()}`, interval: chartInterval,
            from: Number(rows[0][0]), to: Number(rows[rows.length - 1][0]),
            candles: rows.map((row) => [...[1, 2, 3, 4].map((column) => Number(row[column]) * scale), Number(row[5]) / topVolume * 1000])
        };
        renderGuess();
        guessStatus.textContent = 'Analyse le graphique, puis réponds.';
        guessUp.disabled = guessDown.disabled = false;
    } catch (error) {
        console.error('Unable to load a chart for the guessing game:', error);
        guessStatus.textContent = 'Impossible de charger un graphique. Réessaie.';
        guessUp.hidden = guessDown.hidden = true;
        guessNext.hidden = false;
    }
}

function answerGuess(choice) {
    if (!guessRound || guessRound.answered) return;
    guessRound.answered = true;
    const entry = guessRound.candles[GUESS_VISIBLE - 1][3];
    const last = guessRound.candles[guessRound.candles.length - 1][3];
    const move = (last / entry - 1) * 100;
    const right = (choice === 'up') === (last > entry);
    guessScore.total += 1;
    guessScore.right += right ? 1 : 0;
    guessScore.streak = right ? guessScore.streak + 1 : 0;
    guessScore.best = Math.max(guessScore.best, guessScore.streak);
    localStorage.setItem(GUESS_KEY, JSON.stringify(guessScore));
    renderGuessScore();
    renderGuess();

    const verdict = element('strong', right ? 'is-positive' : 'is-negative', right ? 'Bonne réponse.' : 'Raté.');
    const detail = element('span', '', ` ${guessRound.pair} · ${signed(move, 2, '%')} · ${dateOnly.format(guessRound.from)} – ${dateOnly.format(guessRound.to)} · `);
    detail.dataset.noTranslate = '';
    guessStatus.replaceChildren(verdict, detail, element('span', '', `bougies de ${guessRound.label}`));
    guessUp.hidden = guessDown.hidden = true;
    guessNext.hidden = false;
    guessNext.focus();
}

guessUp.addEventListener('click', () => answerGuess('up'));
guessDown.addEventListener('click', () => answerGuess('down'));
guessNext.addEventListener('click', newGuess);
starters.guess = () => {
    renderGuessScore();
    newGuess();
};

// ── Daily challenge ──
const dailyChart = byId('daily-chart');
const dailyStatus = byId('daily-status');
const dailyForm = byId('daily-form');
const dailySide = byId('daily-side');
const dailyStop = byId('daily-stop');
const dailyTarget = byId('daily-target');
let dailyView = null;
let session = null;
const share = (value) => `${String(Number((value * 100).toFixed(2))).replace('.', ',')} %`;

function dailyLines() {
    const entry = dailyView.candles[dailyView.candles.length - 1][3];
    const choice = dailyView.entry ?? { side: dailySide.value, stop: Number(dailyStop.value), target: Number(dailyTarget.value) };
    const direction = choice.side === 'short' ? -1 : 1;
    const from = dailyView.candles.length - 1;
    return [
        { price: entry, from },
        { price: entry * (1 - direction * choice.stop), tone: 'down', from },
        { price: entry * (1 + direction * choice.target), tone: 'up', from }
    ];
}

function renderDaily() {
    if (!dailyView) return;
    const candles = dailyView.reveal ? [...dailyView.candles, ...dailyView.reveal.candles] : dailyView.candles;
    showInFrame(dailyChart, {
        round: `daily-${dailyView.day ?? ''}`,
        interval: '15min',
        candles,
        revealFrom: dailyView.reveal ? dailyView.candles.length : null,
        lines: dailyLines().map(({ price, tone: lineTone }) => ({ price, tone: lineTone }))
    });
}

function showDaily(view) {
    dailyView = view;
    dailyChart.hidden = false;
    if (dailyStop.options.length === 0) {
        dailyStop.replaceChildren(...view.stops.map((value) => new Option(share(value), String(value))));
        dailyTarget.replaceChildren(...view.targets.map((value) => new Option(share(value), String(value))));
        dailyStop.value = String(view.stops[1]);
        dailyTarget.value = String(view.targets[1]);
    }
    dailyForm.hidden = Boolean(view.entry) || !session;
    byId('daily-guest').hidden = Boolean(session);
    byId('daily-board-card').hidden = !view.board;
    dailyStatus.className = 'game-status';

    if (view.entry) {
        const result = element('strong', view.entry.result_r > 0 ? 'is-positive' : view.entry.result_r < 0 ? 'is-negative' : '', signed(view.entry.result_r, 2, 'R'));
        result.dataset.noTranslate = '';
        const detail = element('span', '', ` · ${view.reveal.pair} · ${dateOnly.format(new Date(view.reveal.from))} – ${dateOnly.format(new Date(view.reveal.to))}`);
        detail.dataset.noTranslate = '';
        dailyStatus.replaceChildren(element('span', '', 'Ton résultat du jour : '), result, detail);
        byId('daily-board').replaceChildren(...view.board.map((row) => {
            const line = document.createElement('tr');
            const name = element('td', '', row.username ?? 'Anonyme');
            if (row.username) name.dataset.noTranslate = '';
            const score = element('td', row.result_r > 0 ? 'is-positive' : row.result_r < 0 ? 'is-negative' : '', signed(row.result_r, 2, 'R'));
            score.dataset.noTranslate = '';
            line.append(element('td', '', String(row.rank)), name, element('td', '', row.side === 'short' ? 'Short' : 'Long'), score);
            return line;
        }));
    } else {
        dailyStatus.textContent = session
            ? 'Choisis ton sens, ton stop et ton objectif. Un seul essai.'
            : 'Connecte-toi pour répondre et voir le classement.';
    }
    renderDaily();
}

for (const field of [dailySide, dailyStop, dailyTarget]) field.addEventListener('change', renderDaily);
dailyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!window.confirm('Valider cette réponse ? Tu n’as qu’un seul essai par jour.')) return;
    const button = dailyForm.querySelector('button');
    button.disabled = true;
    try {
        showDaily(await arena({ action: 'daily_answer', side: dailySide.value, stop: Number(dailyStop.value), target: Number(dailyTarget.value) }));
    } catch (error) {
        dailyStatus.className = 'game-status is-negative';
        dailyStatus.textContent = error.message;
    } finally {
        button.disabled = false;
    }
});
starters.daily = async () => {
    try {
        showDaily(await arena({ action: 'daily_get' }));
    } catch (error) {
        dailyStatus.className = 'game-status is-negative';
        dailyStatus.textContent = error.message;
    }
};

// ── Duels ──
const POLL_MS = 3000;
const duelLobby = byId('duel-lobby');
const duelRoom = byId('duel-room');
const duelMessage = byId('duel-message');
const duelChart = byId('duel-chart');
const POSITIONS = { long: 'Long', short: 'Short', flat: 'Aucune' };
let duel = null;
let duelPrices = [];
let duelTimer = null;
let duelClock = null;
let clockOffset = 0;

function showDuelMessage(text) {
    duelMessage.hidden = !text;
    duelMessage.textContent = text ?? '';
}

function stopDuelLoops() {
    clearTimeout(duelTimer);
    clearInterval(duelClock);
    duelTimer = duelClock = null;
}

function renderClock() {
    if (!duel?.end_at || duel.status !== 'live') {
        byId('duel-timer').textContent = '';
        return;
    }
    const left = Math.max(0, Math.round((Date.parse(duel.end_at) - (Date.now() + clockOffset)) / 1000));
    byId('duel-timer').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
}

function renderDuel() {
    const mine = duel.me === 'host' ? duel.host_result : duel.guest_result;
    const theirs = duel.me === 'host' ? duel.guest_result : duel.host_result;
    const opponent = duel.me === 'host' ? duel.guest : duel.host;
    byId('duel-title').textContent = `${duel.symbol} · ${duel.minutes} min`;
    byId('duel-waiting').hidden = duel.status !== 'waiting';
    byId('duel-live').hidden = duel.status === 'waiting';
    byId('duel-buttons').hidden = duel.status !== 'live';
    byId('duel-back').hidden = duel.status !== 'finished';
    byId('duel-share').textContent = duel.code;
    const state = byId('duel-state');
    state.className = 'game-status';

    if (duel.status === 'waiting') state.textContent = 'En attente d’un adversaire…';
    else if (duel.status === 'live') state.textContent = 'Duel en cours.';
    else {
        const outcome = duel.winner === 'draw' ? 'Égalité.' : duel.winner === duel.me ? 'Tu as gagné le duel.' : 'Tu as perdu le duel.';
        state.textContent = outcome;
        state.classList.toggle('is-positive', duel.winner === duel.me);
        state.classList.toggle('is-negative', duel.winner !== duel.me && duel.winner !== 'draw');
    }
    if (duel.status === 'waiting') return;

    const price = duel.status === 'live' ? duel.price : duel.end_price;
    byId('duel-price').textContent = priceFormat.format(price);
    byId('duel-me-name').textContent = (duel.me === 'host' ? duel.host : duel.guest) ?? 'Moi';
    byId('duel-them-name').textContent = opponent ?? 'Adversaire';
    for (const [id, value] of [['duel-me-result', mine], ['duel-them-result', theirs]]) {
        byId(id).textContent = signed(value, 3, '%');
        tone(byId(id), value);
    }
    byId('duel-position').textContent = duel.status === 'live' ? POSITIONS[duel.my_position] : '—';
    for (const button of byId('duel-buttons').querySelectorAll('button')) button.disabled = button.dataset.position === duel.my_position;
    drawChart(duelChart, duelPrices.map((value) => [value, value, value, value]), { line: true, lines: [{ price: duel.start_price }] });
}

function enterDuel(next) {
    const changed = duel?.id !== next.id;
    duel = next;
    if (changed) duelPrices = [];
    clockOffset = Date.parse(next.server_now) - Date.now();
    if (next.status !== 'waiting') {
        if (duelPrices.length === 0) duelPrices.push(next.start_price);
        duelPrices.push(next.status === 'live' ? next.price : next.end_price);
    }
    duelLobby.hidden = true;
    duelRoom.hidden = false;
    showDuelMessage(null);
    renderDuel();
    renderClock();
    stopDuelLoops();
    if (next.status === 'finished') return;
    duelClock = setInterval(renderClock, 500);
    duelTimer = setTimeout(pollDuel, POLL_MS);
}

async function pollDuel() {
    if (!duel) return;
    try {
        const { duel: next } = await arena({ action: 'duel_state', duel_id: duel.id });
        if (next.status === 'cancelled') return leaveDuel();
        enterDuel(next);
    } catch (error) {
        console.error('Unable to refresh the duel:', error);
        duelTimer = setTimeout(pollDuel, POLL_MS * 2);
    }
}

async function leaveDuel() {
    stopDuelLoops();
    duel = null;
    duelRoom.hidden = true;
    duelLobby.hidden = false;
    await loadLobby();
}

async function loadLobby() {
    const { open, mine } = await arena({ action: 'duel_list' });
    const running = mine.find((row) => row.status === 'live' || row.status === 'waiting');
    if (running && !duel) {
        const { duel: current } = await arena({ action: 'duel_state', duel_id: running.id });
        if (current.status === 'live' || current.status === 'waiting') return enterDuel(current);
    }
    byId('duel-open').replaceChildren(...open.map((row) => {
        const line = element('div', 'game-list__row');
        const label = element('span', '', `${row.host ?? '—'} · ${row.symbol} · ${row.minutes} min`);
        label.dataset.noTranslate = '';
        const button = element('button', 'button', 'Rejoindre');
        button.type = 'button';
        button.addEventListener('click', () => joinDuel(row.code));
        line.append(label, button);
        return line;
    }));
    byId('duel-open-empty').hidden = open.length > 0;
    const finished = mine.filter((row) => row.status === 'finished');
    byId('duel-history').replaceChildren(...finished.map((row) => {
        const line = document.createElement('tr');
        const cells = [row.symbol, row.opponent ?? '—', signed(row.my_result, 3, '%'), signed(row.their_result, 3, '%')].map((text) => {
            const cell = element('td', '', text);
            cell.dataset.noTranslate = '';
            return cell;
        });
        tone(cells[2], row.my_result);
        const outcome = element('td', row.outcome === 'won' ? 'is-positive' : row.outcome === 'lost' ? 'is-negative' : '', { won: 'Gagné', lost: 'Perdu', draw: 'Égalité' }[row.outcome]);
        line.append(...cells, outcome);
        return line;
    }));
    byId('duel-history-empty').hidden = finished.length > 0;
}

async function joinDuel(code) {
    try {
        enterDuel((await arena({ action: 'duel_join', code })).duel);
    } catch (error) {
        showDuelMessage(error.message);
    }
}

byId('duel-create').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
        enterDuel((await arena({ action: 'duel_create', symbol: byId('duel-symbol').value, minutes: Number(byId('duel-minutes').value) })).duel);
    } catch (error) {
        showDuelMessage(error.message);
    }
});
byId('duel-join').addEventListener('submit', (event) => {
    event.preventDefault();
    joinDuel(byId('duel-code').value.trim().toUpperCase());
});
byId('duel-cancel').addEventListener('click', async () => {
    try {
        await arena({ action: 'duel_cancel', duel_id: duel.id });
    } catch (error) {
        console.error('Unable to cancel the duel:', error);
    }
    leaveDuel().catch((error) => showDuelMessage(error.message));
});
byId('duel-leave').addEventListener('click', () => leaveDuel().catch((error) => showDuelMessage(error.message)));
byId('duel-buttons').addEventListener('click', async (event) => {
    const position = event.target.closest('button')?.dataset.position;
    if (!position || !duel) return;
    try {
        const { duel: next } = await arena({ action: 'duel_move', duel_id: duel.id, position });
        enterDuel(next);
    } catch (error) {
        const state = byId('duel-state');
        state.className = 'game-status is-negative';
        state.textContent = error.message;
    }
});
starters.duel = async () => {
    if (!session) {
        byId('duel-guest').hidden = false;
        return;
    }
    duelLobby.hidden = false;
    try {
        await loadLobby();
    } catch (error) {
        showDuelMessage(error.message);
    }
};

// Polling stops while the page is hidden and resumes when it comes back.
document.addEventListener('visibilitychange', () => {
    if (!duel || duel.status === 'finished') return;
    stopDuelLoops();
    if (!document.hidden) pollDuel();
});

let resizeFrame = 0;
window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
        // The exercise charts live in their own frames and resize themselves.
        if (duel && duel.status !== 'waiting') renderDuel();
    });
});

try {
    session = (await supabase.auth.getSession()).data.session;
} catch (error) {
    console.error('Unable to read the session:', error);
}
const requested = new URLSearchParams(location.search).get('jeu');
showGame(['guess', 'daily', 'duel'].includes(requested) ? requested : 'guess');
