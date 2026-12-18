// Training page: guess whether the price ends higher or lower, on a real chart with its dates and asset hidden.
const byId = (id) => document.getElementById(id);
const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};
const signed = (value, digits, unit) => `${value > 0 ? '+' : ''}${value.toFixed(digits).replace('.', ',')} ${unit}`;
const dateOnly = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });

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
    frame.classList.toggle('exercise-frame--loading', !readyWindows.has(frame.contentWindow));
    if (readyWindows.has(frame.contentWindow)) frame.contentWindow.postMessage(frames.get(frame), window.location.origin);
}
window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.data?.type !== 'tradio-challenge-ready') return;
    readyWindows.add(event.source);
    for (const [frame, payload] of frames) {
        if (frame.contentWindow !== event.source) continue;
        frame.classList.remove('exercise-frame--loading');
        event.source.postMessage(payload, window.location.origin);
    }
});

// ── Higher or lower ──
const GUESS_PAIRS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'LINK', 'AVAX', 'LTC'];
const GUESS_INTERVALS = [['15m', 15, '15 minutes', '15min'], ['1h', 60, '1 heure', '1h'], ['4h', 240, '4 heures', '4h']];
const GUESS_VISIBLE = 100;
const GUESS_HIDDEN = 20;
const guessChart = byId('exercise-chart');
const guessStatus = byId('exercise-status');
const guessUp = byId('exercise-up');
const guessDown = byId('exercise-down');
const guessNext = byId('exercise-next');
let guessRound = null;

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
        console.error('Unable to load a chart for the exercise:', error);
        guessStatus.textContent = 'Impossible de charger un graphique. Réessaie.';
        guessUp.hidden = guessDown.hidden = true;
        guessNext.hidden = false;
    }
}

// Shows what the price did next and the choice made, without any score.
function answerGuess(choice) {
    if (!guessRound || guessRound.answered) return;
    guessRound.answered = true;
    const entry = guessRound.candles[GUESS_VISIBLE - 1][3];
    const last = guessRound.candles[guessRound.candles.length - 1][3];
    const move = (last / entry - 1) * 100;
    renderGuess();

    const outcome = element('strong', move > 0 ? 'is-positive' : move < 0 ? 'is-negative' : '', move > 0 ? 'Hausse' : move < 0 ? 'Baisse' : 'Stable');
    const detail = element('span', '', ` ${signed(move, 2, '%')} · ${guessRound.pair} · ${dateOnly.format(guessRound.from)} – ${dateOnly.format(guessRound.to)} · `);
    detail.dataset.noTranslate = '';
    const separator = element('span', '', ' · ');
    separator.dataset.noTranslate = '';
    guessStatus.replaceChildren(outcome, detail, element('span', '', `bougies de ${guessRound.label}`), separator,
        element('span', '', choice === 'up' ? 'Ton choix : plus haut' : 'Ton choix : plus bas'));
    guessUp.hidden = guessDown.hidden = true;
    guessNext.hidden = false;
    guessNext.focus();
}

guessUp.addEventListener('click', () => answerGuess('up'));
guessDown.addEventListener('click', () => answerGuess('down'));
guessNext.addEventListener('click', newGuess);
newGuess();
