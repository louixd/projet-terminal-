// Frame of the chart page: one top bar, one drawing bar and one side panel, shared by every chart on screen.
// Each chart brings its own controls; only those of the active chart are shown.
import { setIcon, iconMarkup } from './icons.js';

const INTERVALS = [
    ['Secondes', [['1s', '1s', '1 seconde'], ['5s', '5s', '5 secondes'], ['15s', '15s', '15 secondes']]],
    ['Minutes', [['1min', '1m', '1 minute'], ['3min', '3m', '3 minutes'], ['5min', '5m', '5 minutes'], ['15min', '15m', '15 minutes'], ['30min', '30m', '30 minutes']]],
    ['Heures', [['1h', '1h', '1 heure'], ['4h', '4h', '4 heures']]],
    ['Jours', [['1day', '1J', '1 jour'], ['1week', '1S', '1 semaine'], ['1month', '1M', '1 mois']]]
];
const ALL_INTERVALS = INTERVALS.flatMap(([, rows]) => rows);
export const INTERVAL_LABELS = Object.fromEntries(ALL_INTERVALS.map(([value, short]) => [value, short]));
const PINNED_KEY = 'tradio-chart-intervals';
const PINNED_DEFAULT = ['1min', '5min', '15min', '1h', '4h', '1day'];
const PINNED_EVENT = 'tradio-intervals-change';
const PANEL_KEY = 'tradio-chart-panel';
const PANEL_TITLES = { watch: 'Liste de surveillance', alerts: 'Alertes de prix' };
const MOVED = [['toolbar', '.chart-toolbar'], ['tools', '.chart-sidebar'], ['state', '.chart-state'], ['side', '[data-watch-panel]'], ['side', '[data-alert-panel]']];

const readPinned = () => {
    try {
        const stored = JSON.parse(localStorage.getItem(PINNED_KEY));
        if (Array.isArray(stored)) return stored.filter((value) => INTERVAL_LABELS[value]);
    } catch {}
    return PINNED_DEFAULT;
};
const togglePinned = (value) => {
    const pinned = readPinned();
    const next = pinned.includes(value) ? pinned.filter((item) => item !== value) : [...pinned, value];
    try {
        localStorage.setItem(PINNED_KEY, JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event(PINNED_EVENT));
};

const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
};
const choose = (select, value) => {
    if (select.value === value) return;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
};

const setUpIntervals = (toolbar) => {
    const select = toolbar.querySelector('[data-chart-interval]');
    const pinnedHost = toolbar.querySelector('[data-interval-pinned]');
    const list = toolbar.querySelector('[data-interval-list]');
    const current = toolbar.querySelector('[data-interval-current]');
    const menu = toolbar.querySelector('[data-interval-menu]');
    const mark = () => {
        for (const button of toolbar.querySelectorAll('[data-interval]')) button.setAttribute('aria-pressed', String(button.dataset.interval === select.value));
        // The chosen time unit stays readable even when it is not one of the pinned buttons.
        current.textContent = INTERVAL_LABELS[select.value] ?? '';
        menu.classList.toggle('is-pinned', readPinned().includes(select.value));
    };
    const choice = (className, value, label) => {
        const button = make('button', className, label);
        button.dataset.interval = value;
        button.addEventListener('click', () => {
            choose(select, value);
            menu.open = false;
        });
        return button;
    };
    const render = () => {
        const pinned = readPinned();
        pinnedHost.replaceChildren(...ALL_INTERVALS.filter(([value]) => pinned.includes(value)).map(([value, short, long]) => {
            const button = choice('chart-tool', value, short);
            button.title = long;
            return button;
        }));
        list.replaceChildren(...INTERVALS.flatMap(([heading, rows]) => [
            make('p', 'menu-heading', heading),
            ...rows.map(([value, , long]) => {
                const row = make('div', 'interval-menu__row');
                const star = make('button', 'interval-menu__pin');
                const on = pinned.includes(value);
                setIcon(star, on ? 'starFilled' : 'star');
                star.title = on ? 'Retirer de la barre' : 'Ajouter à la barre';
                star.setAttribute('aria-label', star.title);
                star.setAttribute('aria-pressed', String(on));
                star.addEventListener('click', () => togglePinned(value));
                row.append(choice('menu-item', value, long), star);
                return row;
            })
        ]));
        mark();
    };
    select.addEventListener('change', mark);
    select.addEventListener('tradio-sync', mark);
    window.addEventListener(PINNED_EVENT, render);
    render();
};

const setUpTypes = (toolbar) => {
    const select = toolbar.querySelector('[data-chart-type]');
    const list = toolbar.querySelector('[data-type-list]');
    const current = toolbar.querySelector('[data-type-current]');
    const menu = toolbar.querySelector('[data-type-menu]');
    list.replaceChildren(...[...select.options].map((option) => {
        const button = make('button', 'menu-item');
        button.dataset.type = option.value;
        button.innerHTML = iconMarkup(option.value);
        button.append(make('span', '', option.textContent));
        button.addEventListener('click', () => {
            choose(select, option.value);
            menu.open = false;
        });
        return button;
    }));
    const mark = () => {
        setIcon(current, select.value);
        for (const button of list.children) button.setAttribute('aria-pressed', String(button.dataset.type === select.value));
    };
    select.addEventListener('change', mark);
    select.addEventListener('tradio-sync', mark);
    mark();
};

// One menu at a time: a click elsewhere or Escape closes the open one.
const closeMenus = (except) => {
    for (const menu of document.querySelectorAll('details.chart-menu[open]')) if (menu !== except) menu.open = false;
};
document.addEventListener('click', (event) => {
    const path = event.composedPath();
    if (path.some((node) => node.localName === 'dialog')) return;
    closeMenus(path.find((node) => node.matches?.('details.chart-menu')));
});
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = document.querySelector('details.chart-menu[open]');
    if (!open) return;
    open.open = false;
    open.querySelector('summary').focus();
});

export const createChartShell = ({ ticket, openTicket, closeTicket, remember = true }) => {
    const slot = (name) => document.querySelector(`[data-slot="${name}"]`);
    const dock = document.querySelector('[data-side-dock]');
    const title = dock.querySelector('[data-side-title]');
    const layoutFace = document.querySelector('[data-layout-current]');
    const panelButtons = [...document.querySelectorAll('[data-panel]')];
    const mounted = [];
    let active = null;
    let view = null;

    const markPanels = () => {
        for (const button of panelButtons) {
            const { panel } = button.dataset;
            button.setAttribute('aria-pressed', String(panel === 'orders' ? !ticket.hidden : panel === view));
        }
    };
    const showPanel = (next) => {
        view = PANEL_TITLES[next] ? next : null;
        dock.hidden = !view;
        title.textContent = PANEL_TITLES[view] ?? '';
        for (const item of mounted) item.chart.showPanel(item === active ? view : null);
        if (view && !ticket.hidden) closeTicket();
        markPanels();
        if (!remember) return;
        try {
            localStorage.setItem(PANEL_KEY, view ?? '');
        } catch {}
    };
    const activate = (element) => {
        const next = mounted.find((item) => item.element === element);
        if (!next || next === active) return;
        const tool = active?.chart.tool ?? 'cursor';
        active?.chart.setTool('cursor');
        active = next;
        // The tool picked in the drawing bar is used on the chart that is clicked next.
        if (tool !== 'cursor') active.chart.setTool(tool);
        for (const item of mounted) {
            item.element.classList.toggle('is-active', item === active);
            for (const part of item.parts) part.classList.toggle('is-idle', item !== active);
            item.chart.showPanel(item === active ? view : null);
        }
    };

    for (const button of panelButtons) {
        button.addEventListener('click', () => {
            const { panel } = button.dataset;
            if (panel !== 'orders') return showPanel(panel === view ? null : panel);
            if (!ticket.hidden) return closeTicket();
            openTicket(button);
        });
    }
    dock.querySelector('[data-side-close]').addEventListener('click', () => showPanel(null));
    // The ticket and the side panel share the same place: opening one closes the other.
    new MutationObserver(() => {
        if (!ticket.hidden && view) showPanel(null);
        markPanels();
    }).observe(ticket, { attributes: true, attributeFilter: ['hidden'] });

    return {
        mount(element, chart) {
            const toolbar = element.querySelector('.chart-toolbar');
            setUpIntervals(toolbar);
            setUpTypes(toolbar);
            const parts = MOVED.map(([name, selector]) => {
                const part = element.querySelector(selector);
                part.classList.add('is-idle');
                slot(name).append(part);
                return part;
            });
            mounted.push({ element, chart, parts });
            element.addEventListener('pointerdown', () => activate(element), true);
            if (!active) activate(element);
        },
        activate,
        isActive: (element) => active?.element === element,
        restorePanel() {
            let stored = null;
            try {
                stored = localStorage.getItem(PANEL_KEY);
            } catch {}
            if (stored && remember && window.innerWidth > 1100) showPanel(stored);
        },
        setLayout(layout) {
            const button = document.querySelector(`button[data-layout="${layout}"]`);
            if (button) layoutFace.replaceChildren(button.querySelector('svg').cloneNode(true));
            layoutFace.parentElement.open = false;
        }
    };
};
