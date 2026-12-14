// Clean full screen for the chart page: the chart alone, with each bar brought back on demand.
const KEY = 'tradio-chart-full';
const PARTS = [
    ['toolbar', 'Barre d’outils'],
    ['tools', 'Dessins'],
    ['info', 'Infos'],
    ['orders', 'Achat / vente']
];
const root = document.documentElement;
const button = document.querySelector('[data-chart-full]');

let shown = {};
try {
    shown = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
} catch {}

const bar = document.createElement('div');
bar.className = 'full-bar';
bar.setAttribute('role', 'toolbar');
bar.setAttribute('aria-label', 'Plein écran');
bar.hidden = true;

const applyParts = () => {
    for (const [part] of PARTS) {
        root.toggleAttribute(`data-full-${part}`, Boolean(shown[part]));
        bar.querySelector(`[data-part="${part}"]`)?.setAttribute('aria-pressed', String(Boolean(shown[part])));
    }
};

for (const [part, label] of PARTS) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'full-bar__button';
    toggle.dataset.part = part;
    toggle.textContent = label;
    toggle.addEventListener('click', () => {
        shown[part] = !shown[part];
        try {
            localStorage.setItem(KEY, JSON.stringify(shown));
        } catch {}
        applyParts();
    });
    bar.append(toggle);
}
const exit = document.createElement('button');
exit.type = 'button';
exit.className = 'full-bar__button full-bar__button--exit';
exit.textContent = '✕ Quitter';
exit.title = 'Quitter le plein écran (Maj + F)';
bar.append(exit);
document.body.append(bar);

let wake = 0;
const isOn = () => root.classList.contains('chart-full');
const setFull = (on) => {
    root.classList.toggle('chart-full', on);
    bar.hidden = !on;
    button?.setAttribute('aria-pressed', String(on));
    applyParts();
    window.clearTimeout(wake);
    if (on) {
        // The bar stays readable for a moment, then fades until the pointer comes back to it.
        bar.classList.add('is-awake');
        wake = window.setTimeout(() => bar.classList.remove('is-awake'), 3500);
        if (!document.fullscreenElement) root.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
    }
    // Charts size themselves from their box: tell them it changed.
    window.dispatchEvent(new Event('resize'));
};

button?.addEventListener('click', () => setFull(!isOn()));
exit.addEventListener('click', () => setFull(false));
// Leaving the browser's full screen with Escape also brings the page back.
document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && isOn()) setFull(false);
});
document.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'f' || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input, select, textarea, dialog, [contenteditable]')) return;
    event.preventDefault();
    setFull(!isOn());
});
