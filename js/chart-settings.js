const STORAGE_KEY = 'tradio-chart-settings-v2';

const LINE_STYLES = [
    { value: 'solid', label: 'Continue' },
    { value: 'dashed', label: 'Tirets' },
    { value: 'dotted', label: 'Pointillés' }
];
const PRICE_SOURCES = [
    { value: 'close', label: 'Clôture' },
    { value: 'open', label: 'Ouverture' },
    { value: 'high', label: 'Plus haut' },
    { value: 'low', label: 'Plus bas' },
    { value: 'hl2', label: '(H + B) / 2' }
];

const color = (key, label, defaultValue) => ({ key, label, type: 'color', default: defaultValue });
const number = (key, label, defaultValue, min, max, step = 1) => ({ key, label, type: 'number', default: defaultValue, min, max, step });
const select = (key, label, defaultValue, options) => ({ key, label, type: 'select', default: defaultValue, options });
const toggle = (key, label, defaultValue) => ({ key, label, type: 'checkbox', default: defaultValue });
const lineWidth = (defaultValue = 2) => number('width', 'Épaisseur', defaultValue, 1, 5);
const lineStyle = (defaultValue = 'solid') => select('style', 'Style de ligne', defaultValue, LINE_STYLES);

export const CHART_DEF = {
    label: 'Apparence du graphique',
    params: [
        color('background', 'Fond', '#15111b'),
        color('up', 'Bougie haussière', '#34d399'),
        color('down', 'Bougie baissière', '#f87171'),
        toggle('wicks', 'Mèches colorées', true),
        toggle('grid', 'Grille', true),
        toggle('priceLine', 'Ligne du dernier cours', true)
    ]
};

export const INDICATOR_DEFS = {
    volume: {
        label: 'Volume',
        enabled: true,
        summary: () => '',
        params: [
            number('height', 'Hauteur (% du graphique)', 18, 5, 50),
            number('opacity', 'Opacité', 0.45, 0.1, 1, 0.05),
            toggle('candleColors', 'Couleurs des bougies', true),
            color('upColor', 'Volume haussier', '#34d399'),
            color('downColor', 'Volume baissier', '#f87171')
        ]
    },
    volumeProfile: {
        label: 'Volume profile',
        enabled: true,
        summary: (values) => `${values.rows} niveaux · VA ${values.valueArea} %`,
        params: [
            number('rows', 'Nombre de niveaux', 30, 10, 120),
            number('width', 'Largeur (% du graphique)', 22, 5, 60),
            select('side', 'Position', 'right', [{ value: 'right', label: 'Droite' }, { value: 'left', label: 'Gauche' }]),
            number('valueArea', 'Value area (%)', 70, 10, 100),
            number('opacity', 'Opacité', 0.3, 0.05, 1, 0.05),
            color('upColor', 'Volume acheteur', '#34d399'),
            color('downColor', 'Volume vendeur', '#f87171'),
            toggle('showPoc', 'Afficher le POC', true),
            color('pocColor', 'Couleur du POC', '#facc15')
        ]
    },
    sma: {
        label: 'Moyenne mobile simple',
        enabled: false,
        summary: (values) => `${values.period} ${values.source}`,
        params: [number('period', 'Période', 20, 2, 400), select('source', 'Source', 'close', PRICE_SOURCES), color('color', 'Couleur', '#f59e0b'), lineWidth()]
    },
    ema: {
        label: 'Moyenne mobile exponentielle',
        enabled: false,
        summary: (values) => `${values.period} ${values.source}`,
        params: [number('period', 'Période', 50, 2, 400), select('source', 'Source', 'close', PRICE_SOURCES), color('color', 'Couleur', '#38bdf8'), lineWidth()]
    },
    bollinger: {
        label: 'Bandes de Bollinger',
        enabled: false,
        summary: (values) => `${values.period} · ${values.deviation}σ`,
        params: [
            number('period', 'Période', 20, 2, 400),
            number('deviation', 'Écart-type', 2, 0.5, 5, 0.1),
            color('color', 'Couleur', '#a78bfa'),
            lineWidth(1),
            toggle('fill', 'Remplissage', true),
            number('fillOpacity', 'Opacité du remplissage', 0.08, 0, 0.5, 0.01)
        ]
    }
};

export const TOOL_DEFS = {
    hline: {
        label: 'Ligne horizontale',
        params: [color('color', 'Couleur', '#a78bfa'), lineWidth(1), lineStyle('dashed'), toggle('showPrice', 'Afficher le prix', true)]
    },
    trend: {
        label: 'Ligne de tendance',
        params: [
            color('color', 'Couleur', '#a78bfa'),
            lineWidth(2),
            lineStyle(),
            select('extend', 'Prolonger', 'none', [{ value: 'none', label: 'Non' }, { value: 'right', label: 'À droite' }, { value: 'both', label: 'Des deux côtés' }])
        ]
    },
    rect: {
        label: 'Rectangle',
        params: [color('color', 'Couleur', '#8b5cf6'), lineWidth(1), number('fillOpacity', 'Opacité du remplissage', 0.15, 0, 1, 0.05)]
    },
    fib: {
        label: 'Retracement de Fibonacci',
        params: [
            color('color', 'Couleur', '#a78bfa'),
            color('keyColor', 'Couleur du 0,618', '#f59e0b'),
            lineWidth(1),
            { key: 'levels', label: 'Niveaux (séparés par des virgules)', type: 'text', default: '0, 0.236, 0.382, 0.5, 0.618, 0.786, 1' },
            toggle('showPrices', 'Afficher les prix', true),
            toggle('fill', 'Remplissage entre niveaux', true),
            toggle('extend', 'Prolonger à droite', false)
        ]
    },
    vprofile: {
        label: 'Volume profile à plage fixe',
        params: [
            number('rows', 'Nombre de niveaux', 24, 5, 120),
            number('width', 'Largeur (% de la plage)', 40, 10, 100),
            number('valueArea', 'Value area (%)', 70, 10, 100),
            number('opacity', 'Opacité', 0.35, 0.05, 1, 0.05),
            color('upColor', 'Volume acheteur', '#34d399'),
            color('downColor', 'Volume vendeur', '#f87171'),
            color('color', 'Couleur de la plage', '#8b5cf6'),
            toggle('showPoc', 'Afficher le POC', true),
            color('pocColor', 'Couleur du POC', '#facc15'),
            toggle('extendPoc', 'Prolonger le POC à droite', false),
            toggle('showValueArea', 'Afficher VAH / VAL', true)
        ]
    }
};

export const defaultsOf = (definition) => Object.fromEntries(definition.params.map((param) => [param.key, param.default]));

export const loadSettings = () => {
    let stored = {};
    try {
        stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    } catch {
        stored = {};
    }
    const merge = (definitions, saved = {}, withEnabled) => Object.fromEntries(Object.entries(definitions).map(([key, definition]) => [
        key,
        { ...(withEnabled ? { enabled: definition.enabled } : {}), ...defaultsOf(definition), ...saved[key] }
    ]));
    return {
        chart: { ...defaultsOf(CHART_DEF), ...stored.chart },
        indicators: merge(INDICATOR_DEFS, stored.indicators, true),
        tools: merge(TOOL_DEFS, stored.tools, false),
        drawingsVisible: stored.drawingsVisible ?? true
    };
};

export const saveSettings = (settings) => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Stockage indisponible : les réglages restent valables pour la session.
    }
};

let dialog;

const ensureDialog = () => {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.className = 'chart-dialog';
    document.body.append(dialog);
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    return dialog;
};

export const openSettingsDialog = ({ title, params, values, onChange, onReset, extraActions = [] }) => {
    const element = ensureDialog();
    element.replaceChildren();

    const form = document.createElement('form');
    form.method = 'dialog';
    form.className = 'chart-dialog__form';

    const header = document.createElement('header');
    header.className = 'chart-dialog__header';
    const heading = document.createElement('h2');
    heading.textContent = title;
    const close = document.createElement('button');
    close.className = 'chart-dialog__close';
    close.value = 'close';
    close.setAttribute('aria-label', 'Fermer');
    close.textContent = '×';
    header.append(heading, close);

    const fields = document.createElement('div');
    fields.className = 'chart-dialog__fields';

    const renderFields = () => {
        fields.replaceChildren();
        for (const param of params) {
            const label = document.createElement('label');
            label.className = `chart-dialog__field chart-dialog__field--${param.type}`;
            const caption = document.createElement('span');
            caption.textContent = param.label;
            let input;
            if (param.type === 'select') {
                input = document.createElement('select');
                for (const option of param.options) input.add(new Option(option.label, option.value));
            } else {
                input = document.createElement('input');
                input.type = param.type;
                if (param.type === 'number') Object.assign(input, { min: param.min, max: param.max, step: param.step });
            }
            input.className = 'chart-input';
            if (param.type === 'checkbox') input.checked = Boolean(values[param.key]);
            else input.value = values[param.key];
            input.addEventListener('input', () => {
                let value = param.type === 'checkbox' ? input.checked : input.value;
                if (param.type === 'number') {
                    value = Number(value);
                    if (!Number.isFinite(value) || value < param.min || value > param.max) return;
                }
                values[param.key] = value;
                onChange(values);
            });
            if (param.type === 'checkbox') label.append(input, caption);
            else label.append(caption, input);
            fields.append(label);
        }
    };
    renderFields();

    const footer = document.createElement('footer');
    footer.className = 'chart-dialog__footer';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'chart-tool';
    reset.textContent = 'Valeurs par défaut';
    reset.addEventListener('click', () => {
        Object.assign(values, Object.fromEntries(params.map((param) => [param.key, param.default])));
        onReset?.(values);
        onChange(values);
        renderFields();
    });
    footer.append(reset);
    for (const action of extraActions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `chart-tool ${action.danger ? 'chart-tool--danger' : ''}`;
        button.textContent = action.label;
        button.addEventListener('click', () => {
            action.run();
            element.close();
        });
        footer.append(button);
    }
    const done = document.createElement('button');
    done.className = 'chart-tool chart-tool--primary';
    done.value = 'close';
    done.textContent = 'OK';
    footer.append(done);

    form.append(header, fields, footer);
    element.append(form);
    element.showModal();
};
