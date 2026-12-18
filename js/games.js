import { supabase } from './supabase.js';

// Games page: guess the next move (in the browser), and the daily challenge (scored by the server).
const byId = (id) => document.getElementById(id);
const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};
const signed = (value, digits, unit) => `${value > 0 ? '+' : ''}${value.toFixed(digits).replace('.', ',')} ${unit}`;
const dateOnly = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });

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

try {
    session = (await supabase.auth.getSession()).data.session;
} catch (error) {
    console.error('Unable to read the session:', error);
}
const requested = new URLSearchParams(location.search).get('jeu');
showGame(['guess', 'daily'].includes(requested) ? requested : 'guess');
