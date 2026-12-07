// User-written indicators (JavaScript).
//
// Security model: the user's code never runs in this page. It runs in a Web Worker created inside an
// <iframe sandbox="allow-scripts"> (opaque origin, so no cookies, no localStorage, no Supabase session),
// under a Content-Security-Policy that forbids every network request. The worker receives candles and
// input values, and returns plain data that is validated here before anything is drawn.

export const MAX_CODE_LENGTH = 20000;
export const MAX_INDICATORS = 10;
const TIME_LIMIT = 2000;
const MAX_PLOTS = 12;
const MAX_MARKERS = 500;
const COLOR = /^#[0-9a-f]{6}$/i;

export const TEMPLATE = `indicator({
  name: 'Mon croisement de moyennes',
  pane: 'price',
  inputs: {
    fast: { type: 'number', label: 'Période rapide', default: 9, min: 1, max: 500 },
    slow: { type: 'number', label: 'Période lente', default: 21, min: 1, max: 500 },
    color: { type: 'color', label: 'Couleur', default: '#8b5cf6' }
  },
  calculate({ candles, inputs, ta }) {
    const closes = candles.map((candle) => candle.close);
    return {
      plots: [
        { type: 'line', values: ta.sma(closes, inputs.fast), color: inputs.color },
        { type: 'line', values: ta.sma(closes, inputs.slow), color: '#aaa1b3' }
      ]
    };
  }
});
`;

// Runs inside the worker, before the user's code. Kept on few lines: RUNTIME_LINES is used to map error lines.
const RUNTIME = `'use strict';
for (const __k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker']) { try { Object.defineProperty(self, __k, { value: undefined, writable: false, configurable: false }); } catch (e) {} }
const __defs = [];
const indicator = (definition) => { __defs.push(definition); };
const ta = (() => {
  const smooth = (values, period, alpha) => { const out = new Array(values.length).fill(null); let prev = null; let seed = []; for (let i = 0; i < values.length; i++) { const v = values[i]; if (v == null) continue; if (prev == null) { seed.push(v); if (seed.length === period) prev = seed.reduce((a, b) => a + b, 0) / period; } else prev = alpha * v + (1 - alpha) * prev; if (prev != null) out[i] = prev; } return out; };
  const windowed = (values, period, fn) => values.map((_, i) => { if (i < period - 1) return null; const part = values.slice(i - period + 1, i + 1); return part.some((v) => v == null) ? null : fn(part); });
  const sma = (values, period) => windowed(values, period, (part) => part.reduce((a, b) => a + b, 0) / period);
  const ema = (values, period) => smooth(values, period, 2 / (period + 1));
  const rma = (values, period) => smooth(values, period, 1 / period);
  const stdev = (values, period) => windowed(values, period, (part) => { const mean = part.reduce((a, b) => a + b, 0) / period; return Math.sqrt(part.reduce((a, b) => a + (b - mean) ** 2, 0) / period); });
  const highest = (values, period) => windowed(values, period, (part) => Math.max(...part));
  const lowest = (values, period) => windowed(values, period, (part) => Math.min(...part));
  const change = (values) => values.map((v, i) => (i === 0 || v == null || values[i - 1] == null ? null : v - values[i - 1]));
  const rsi = (values, period) => { const diff = change(values); const up = rma(diff.map((d) => (d == null ? null : Math.max(d, 0))), period); const down = rma(diff.map((d) => (d == null ? null : Math.max(-d, 0))), period); return up.map((u, i) => (u == null ? null : down[i] === 0 ? 100 : 100 - 100 / (1 + u / down[i]))); };
  const atr = (candles, period) => rma(candles.map((c, i) => (i === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close)))), period);
  const crossover = (a, b) => a.map((v, i) => i > 0 && v != null && b[i] != null && a[i - 1] != null && b[i - 1] != null && a[i - 1] <= b[i - 1] && v > b[i]);
  const crossunder = (a, b) => crossover(b, a);
  return { sma, ema, rma, stdev, highest, lowest, change, rsi, atr, crossover, crossunder };
})();
`;
const RUNTIME_LINES = RUNTIME.split('\n').length - 1;

const RUNTIME_END = `
;self.onmessage = (event) => {
  try {
    const def = __defs[0];
    if (!def || typeof def.calculate !== 'function') throw new Error('Le fichier doit appeler indicator({ ... }) avec une fonction calculate.');
    const meta = { name: def.name, pane: def.pane, inputs: def.inputs };
    if (event.data.mode === 'describe') { self.postMessage({ ok: true, meta: JSON.parse(JSON.stringify(meta)) }); return; }
    const c = event.data.columns;
    const candles = new Array(c.time.length);
    for (let i = 0; i < candles.length; i++) candles[i] = { time: c.time[i], open: c.open[i], high: c.high[i], low: c.low[i], close: c.close[i], volume: c.volume[i] };
    const result = def.calculate({ candles, inputs: event.data.inputs, ta });
    self.postMessage({ ok: true, meta: JSON.parse(JSON.stringify(meta)), result: JSON.parse(JSON.stringify(result ?? null)) });
  } catch (error) {
    self.postMessage({ ok: false, error: String((error && error.message) || error) });
  }
};
`;

// Document loaded in the sandboxed iframe: it only starts a worker from the source it is given and relays the answer.
const SANDBOX_DOCUMENT = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:">
</head><body><script>
addEventListener('message', (event) => {
  const { id, source, payload, limit } = event.data;
  let done = false;
  let worker = null;
  let url = null;
  const finish = (message) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (worker) worker.terminate();
    if (url) URL.revokeObjectURL(url);
    parent.postMessage({ id, ...message }, '*');
  };
  const timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), limit);
  try {
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = (message) => finish(message.data);
    worker.onerror = (error) => { error.preventDefault(); finish({ ok: false, error: error.message || 'Erreur dans le script', line: error.lineno }); };
    worker.postMessage(payload);
  } catch (error) {
    finish({ ok: false, error: String(error && error.message || error) });
  }
});
parent.postMessage({ ready: true }, '*');
</scr` + `ipt></body></html>`;

let frame = null;
let frameReady = null;
let nextId = 1;
const pending = new Map();

const ensureFrame = () => {
    if (frameReady) return frameReady;
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.display = 'none';
    frame.srcdoc = SANDBOX_DOCUMENT;
    frameReady = new Promise((resolve) => {
        const onReady = (event) => {
            if (event.source !== frame.contentWindow || !event.data?.ready) return;
            window.removeEventListener('message', onReady);
            resolve();
        };
        window.addEventListener('message', onReady);
    });
    document.body.append(frame);
    return frameReady;
};
const resetFrame = () => {
    frame?.remove();
    frame = null;
    frameReady = null;
};

window.addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow) return;
    const entry = pending.get(event.data?.id);
    if (!entry) return;
    pending.delete(event.data.id);
    window.clearTimeout(entry.timer);
    entry.resolve(event.data);
});

const toColumns = (candles) => {
    const columns = { time: new Float64Array(candles.length), open: new Float64Array(candles.length), high: new Float64Array(candles.length), low: new Float64Array(candles.length), close: new Float64Array(candles.length), volume: new Float64Array(candles.length) };
    candles.forEach((candle, index) => {
        columns.time[index] = candle.time;
        columns.open[index] = candle.open;
        columns.high[index] = candle.high;
        columns.low[index] = candle.low;
        columns.close[index] = candle.close;
        columns.volume[index] = candle.volume ?? 0;
    });
    return columns;
};

const explain = (answer) => {
    if (answer.error === 'timeout') return `Le calcul dépasse ${TIME_LIMIT / 1000} secondes et a été arrêté (boucle infinie ?).`;
    const line = Number.isFinite(answer.line) && answer.line > RUNTIME_LINES ? ` (ligne ${answer.line - RUNTIME_LINES})` : '';
    return `${String(answer.error ?? 'Erreur inconnue').replace(/^Uncaught /, '')}${line}`;
};

const callSandbox = async (code, payload) => {
    if (typeof code !== 'string' || code.trim() === '') return { ok: false, error: 'Le code est vide.' };
    if (code.length > MAX_CODE_LENGTH) return { ok: false, error: `Le code dépasse ${MAX_CODE_LENGTH} caractères.` };
    await ensureFrame();
    const id = nextId++;
    const answer = await new Promise((resolve) => {
        // Safety net: if the sandbox itself stops answering, rebuild it.
        const timer = window.setTimeout(() => {
            pending.delete(id);
            resetFrame();
            resolve({ ok: false, error: 'timeout' });
        }, TIME_LIMIT + 1500);
        pending.set(id, { resolve, timer });
        frame.contentWindow.postMessage({ id, source: `${RUNTIME}${code}\n${RUNTIME_END}`, payload, limit: TIME_LIMIT }, '*');
    });
    return answer.ok ? answer : { ok: false, error: explain(answer) };
};

const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, max);

// Turns whatever the script declared into a safe description: name, pane and typed inputs.
export const sanitizeMeta = (meta) => {
    const inputs = [];
    const declared = meta?.inputs && typeof meta.inputs === 'object' ? Object.entries(meta.inputs).slice(0, 12) : [];
    for (const [key, raw] of declared) {
        if (!/^[A-Za-z_]\w{0,30}$/.test(key) || !raw || typeof raw !== 'object') continue;
        const label = cleanText(raw.label ?? key, 60);
        if (raw.type === 'number') {
            const min = Number.isFinite(raw.min) ? raw.min : -1e9;
            const max = Number.isFinite(raw.max) ? raw.max : 1e9;
            const fallback = Number.isFinite(raw.default) ? raw.default : 0;
            inputs.push({ key, label, type: 'number', default: Math.min(max, Math.max(min, fallback)), min, max, step: Number.isFinite(raw.step) && raw.step > 0 ? raw.step : 1 });
        } else if (raw.type === 'color') {
            inputs.push({ key, label, type: 'color', default: COLOR.test(raw.default) ? raw.default : '#8b5cf6' });
        } else if (raw.type === 'boolean') {
            inputs.push({ key, label, type: 'checkbox', default: Boolean(raw.default) });
        } else if (raw.type === 'select' && Array.isArray(raw.options) && raw.options.length > 0) {
            const options = raw.options.slice(0, 20).map((option) => ({ value: cleanText(option?.value ?? option, 40), label: cleanText(option?.label ?? option?.value ?? option, 40) }));
            inputs.push({ key, label, type: 'select', default: options.some((option) => option.value === raw.default) ? raw.default : options[0].value, options });
        } else if (raw.type === 'text') {
            inputs.push({ key, label, type: 'text', default: cleanText(raw.default, 100) });
        }
    }
    return { name: cleanText(meta?.name, 60).trim() || 'Indicateur sans nom', pane: meta?.pane === 'separate' ? 'separate' : 'price', inputs };
};

export const inputValues = (meta, saved = {}) => Object.fromEntries(meta.inputs.map((input) => {
    const value = saved[input.key];
    if (input.type === 'number') return [input.key, Number.isFinite(Number(value)) && value !== '' && value != null ? Math.min(input.max, Math.max(input.min, Number(value))) : input.default];
    if (input.type === 'color') return [input.key, COLOR.test(value) ? value : input.default];
    if (input.type === 'checkbox') return [input.key, typeof value === 'boolean' ? value : input.default];
    if (input.type === 'select') return [input.key, input.options.some((option) => option.value === value) ? value : input.default];
    return [input.key, typeof value === 'string' ? value.slice(0, 100) : input.default];
}));

const series = (values, length, label) => {
    if (!Array.isArray(values)) throw new Error(`${label} : « values » doit être un tableau.`);
    if (values.length !== length) throw new Error(`${label} : ${values.length} valeurs reçues, ${length} attendues (une par bougie).`);
    return values.map((value) => (typeof value === 'number' && Number.isFinite(value) ? value : null));
};
const color = (value, fallback = '#8b5cf6') => (COLOR.test(value) ? value : fallback);

// Checks and normalises what calculate() returned. Throws a readable error when the shape is wrong.
export const validateResult = (result, length) => {
    if (!result || !Array.isArray(result.plots)) throw new Error('calculate() doit renvoyer un objet { plots: [...] }.');
    if (result.plots.length > MAX_PLOTS) throw new Error(`Trop de tracés : ${result.plots.length} (maximum ${MAX_PLOTS}).`);
    return result.plots.map((plot, index) => {
        const label = `Tracé ${index + 1}`;
        if (!plot || typeof plot !== 'object') throw new Error(`${label} : objet attendu.`);
        const title = cleanText(plot.title, 40);
        if (plot.type === 'line') return { type: 'line', title, values: series(plot.values, length, label), color: color(plot.color), width: Math.min(4, Math.max(1, Math.round(Number(plot.width) || 2))) };
        if (plot.type === 'histogram') return { type: 'histogram', title, values: series(plot.values, length, label), color: color(plot.color), negativeColor: COLOR.test(plot.negativeColor) ? plot.negativeColor : null };
        if (plot.type === 'band') return { type: 'band', title, upper: series(plot.upper, length, `${label} (upper)`), lower: series(plot.lower, length, `${label} (lower)`), color: color(plot.color), opacity: Math.min(0.6, Math.max(0.02, Number(plot.opacity) || 0.12)) };
        if (plot.type === 'hline') {
            if (!Number.isFinite(plot.value)) throw new Error(`${label} : « value » doit être un nombre.`);
            return { type: 'hline', title, value: plot.value, color: color(plot.color, '#aaa1b3') };
        }
        if (plot.type === 'markers') {
            if (!Array.isArray(plot.markers)) throw new Error(`${label} : « markers » doit être un tableau.`);
            if (plot.markers.length > MAX_MARKERS) throw new Error(`${label} : trop de marqueurs (maximum ${MAX_MARKERS}).`);
            return {
                type: 'markers',
                markers: plot.markers.filter((marker) => Number.isInteger(marker?.index) && marker.index >= 0 && marker.index < length).map((marker) => ({
                    index: marker.index,
                    position: marker.position === 'above' ? 'aboveBar' : 'belowBar',
                    shape: ['arrowUp', 'arrowDown', 'circle', 'square'].includes(marker.shape) ? marker.shape : 'circle',
                    color: color(marker.color),
                    text: cleanText(marker.text, 20)
                }))
            };
        }
        throw new Error(`${label} : type « ${cleanText(plot.type, 20)} » inconnu (line, histogram, band, hline ou markers).`);
    });
};

// Reads name, pane and inputs without running the calculation.
export const describeIndicator = async (code) => {
    const answer = await callSandbox(code, { mode: 'describe' });
    return answer.ok ? { ok: true, meta: sanitizeMeta(answer.meta) } : answer;
};

// Runs the calculation in the sandbox and returns validated plots.
export const runIndicator = async ({ code, candles, inputs }) => {
    const answer = await callSandbox(code, { mode: 'calculate', columns: toColumns(candles), inputs });
    if (!answer.ok) return answer;
    try {
        const meta = sanitizeMeta(answer.meta);
        return { ok: true, meta, plots: validateResult(answer.result, candles.length) };
    } catch (error) {
        return { ok: false, error: error.message };
    }
};

// Editor dialog: a plain monospace text area, a status line, and the actions.
export const openIndicatorEditor = ({ code, isNew, onTest, onSave, onExport, onDelete, onClose }) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'chart-dialog indicator-editor';
    dialog.innerHTML = `
        <header class="chart-dialog__header">
            <h2>${isNew ? 'Nouvel indicateur' : 'Modifier l’indicateur'}</h2>
            <button class="chart-dialog__close" type="button" data-action="close" aria-label="Fermer">×</button>
        </header>
        <div class="indicator-editor__body">
            <textarea class="indicator-editor__code" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Code JavaScript de l’indicateur" maxlength="${MAX_CODE_LENGTH}"></textarea>
            <p class="indicator-editor__status" role="status" aria-live="polite"></p>
        </div>
        <footer class="indicator-editor__actions">
            <a class="indicator-editor__help" href="./aide-indicateurs.html" target="_blank" rel="noopener">Aide et exemples</a>
            <span class="indicator-editor__spacer"></span>
            ${isNew ? '' : '<button class="paper-button paper-button--sell" type="button" data-action="delete">Supprimer</button><button class="paper-button paper-button--secondary" type="button" data-action="export">Exporter en .js</button>'}
            <button class="paper-button paper-button--secondary" type="button" data-action="test">Tester</button>
            <button class="paper-button paper-button--buy" type="button" data-action="save">Enregistrer</button>
        </footer>`;
    document.body.append(dialog);
    const area = dialog.querySelector('textarea');
    const status = dialog.querySelector('.indicator-editor__status');
    let saved = false;
    area.value = code;
    const setStatus = (text, kind = '') => {
        status.textContent = text;
        status.dataset.kind = kind;
    };
    const run = async (handler, working) => {
        setStatus(working);
        const outcome = await handler(area.value);
        setStatus(outcome.message, outcome.ok ? 'ok' : 'error');
        return outcome;
    };
    // Tab inserts two spaces instead of leaving the field.
    area.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab' || event.shiftKey) return;
        event.preventDefault();
        area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
    });
    dialog.addEventListener('click', async (event) => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'close') dialog.close();
        if (action === 'test') await run(onTest, 'Test en cours…');
        if (action === 'save') {
            const outcome = await run(onSave, 'Vérification et enregistrement…');
            if (outcome.ok) {
                saved = true;
                dialog.close();
            }
        }
        if (action === 'export') onExport(area.value);
        if (action === 'delete' && window.confirm('Supprimer définitivement cet indicateur ?')) {
            saved = true;
            onDelete();
            dialog.close();
        }
    });
    dialog.addEventListener('close', () => {
        dialog.remove();
        onClose?.(saved);
    });
    dialog.showModal();
    area.focus();
};
