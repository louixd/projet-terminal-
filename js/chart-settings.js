import { scheduleWorkspacePush } from './workspace-sync.js';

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
        select('type', 'Type de graphique', 'candles', [
            { value: 'candles', label: 'Bougies' },
            { value: 'hollow', label: 'Bougies creuses' },
            { value: 'heikin', label: 'Heikin Ashi' },
            { value: 'bars', label: 'Barres' },
            { value: 'line', label: 'Ligne' },
            { value: 'area', label: 'Aire' }
        ]),
        color('background', 'Fond', '#101216'),
        toggle('gradient', 'Fond en dégradé', false),
        color('backgroundBottom', 'Bas du dégradé', '#1f2229'),
        color('up', 'Corps haussier', '#34d399'),
        color('down', 'Corps baissier', '#f87171'),
        color('borderUp', 'Bordure haussière', '#34d399'),
        color('borderDown', 'Bordure baissière', '#f87171'),
        color('wickUp', 'Mèche haussière', '#34d399'),
        color('wickDown', 'Mèche baissière', '#f87171'),
        toggle('grid', 'Grille', true),
        toggle('priceLine', 'Ligne du dernier cours', true),
        select('scale', 'Échelle des prix', 'normal', [
            { value: 'normal', label: 'Normale' },
            { value: 'log', label: 'Logarithmique' },
            { value: 'percent', label: 'Pourcentage' }
        ]),
        select('crosshair', 'Réticule', 'normal', [
            { value: 'normal', label: 'Libre' },
            { value: 'magnet', label: 'Aimanté sur les bougies' }
        ]),
        select('timezone', 'Fuseau horaire', 'ny', [
            { value: 'ny', label: 'New York (sessions US)' },
            { value: 'local', label: 'Heure locale' },
            { value: 'utc', label: 'UTC' }
        ])
    ]
};

// Families of the indicator window, in display order.
export const INDICATOR_GROUPS = [
    ['trend', 'Tendance', ['sma', 'ema', 'vwap', 'bollinger', 'supertrend', 'donchian', 'keltner']],
    ['oscillators', 'Oscillateurs', ['rsi', 'macd', 'stochastic', 'atr']],
    ['volume', 'Volume et profils', ['volume', 'obv', 'volumeProfile', 'sessionProfile', 'tpo', 'developingVa', 'nakedPoc']],
    ['flow', 'Order flow', ['footprint', 'stacks', 'absorption', 'unfinished', 'delta', 'cvd', 'cvdCompare', 'barStats', 'bigTrades', 'orderBook', 'orderflow']],
    ['derivatives', 'Dérivés et options', ['liquidations', 'openInterest', 'funding', 'longShort', 'gex']],
    ['levels', 'Niveaux et séances', ['levels', 'sessions']]
];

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
            color('downColor', 'Volume baissier', '#f87171'),
            toggle('showMa', 'Moyenne mobile du volume', false),
            number('maPeriod', 'Période de la moyenne', 20, 2, 200),
            color('maColor', 'Couleur de la moyenne', '#f59e0b')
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
        params: [number('period', 'Période', 20, 2, 400), select('source', 'Source', 'close', PRICE_SOURCES), color('color', 'Couleur', '#f59e0b'), lineWidth(), lineStyle()]
    },
    ema: {
        label: 'Moyenne mobile exponentielle',
        enabled: false,
        summary: (values) => `${values.period} ${values.source}`,
        params: [number('period', 'Période', 50, 2, 400), select('source', 'Source', 'close', PRICE_SOURCES), color('color', 'Couleur', '#38bdf8'), lineWidth(), lineStyle()]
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
    },
    vwap: {
        label: 'VWAP',
        enabled: false,
        summary: (values) => ({ session: 'séance', week: 'semaine', month: 'mois' }[values.anchor] ?? ''),
        params: [
            select('anchor', 'Ancrage', 'session', [{ value: 'session', label: 'Séance (jour)' }, { value: 'week', label: 'Semaine' }, { value: 'month', label: 'Mois' }]),
            color('color', 'Couleur', '#f472b6'),
            lineWidth(),
            lineStyle()
        ]
    },
    rsi: {
        label: 'RSI',
        enabled: false,
        pane: true,
        summary: (values) => `${values.period}`,
        params: [
            number('period', 'Période', 14, 2, 100),
            color('color', 'Couleur', '#a78bfa'),
            number('overbought', 'Surachat', 70, 50, 100),
            number('oversold', 'Survente', 30, 0, 50),
            color('levelColor', 'Couleur des niveaux', '#a0a5b0'),
            lineWidth(1)
        ]
    },
    macd: {
        label: 'MACD',
        enabled: false,
        pane: true,
        summary: (values) => `${values.fast} ${values.slow} ${values.signal}`,
        params: [
            number('fast', 'Moyenne rapide', 12, 2, 100),
            number('slow', 'Moyenne lente', 26, 3, 200),
            number('signal', 'Signal', 9, 2, 50),
            color('color', 'Ligne MACD', '#38bdf8'),
            color('signalColor', 'Ligne signal', '#f59e0b'),
            color('upColor', 'Histogramme positif', '#34d399'),
            color('downColor', 'Histogramme négatif', '#f87171'),
            lineWidth(1)
        ]
    },
    stochastic: {
        label: 'Stochastique',
        enabled: false,
        pane: true,
        summary: (values) => `${values.kPeriod} ${values.smooth} ${values.dPeriod}`,
        params: [
            number('kPeriod', 'Période %K', 14, 2, 100),
            number('smooth', 'Lissage %K', 3, 1, 20),
            number('dPeriod', 'Période %D', 3, 1, 20),
            color('color', 'Couleur %K', '#38bdf8'),
            color('dColor', 'Couleur %D', '#f59e0b'),
            lineWidth(1)
        ]
    },
    footprint: {
        label: 'Order flow · Footprint (achats × ventes par prix)',
        short: 'Footprint',
        enabled: false,
        summary: (values) => `${values.history} min · cryptos`,
        params: [
            number('history', 'Historique chargé à l’ouverture (minutes)', 180, 5, 480, 5),
            number('tick', 'Palier de prix (0 = automatique)', 0, 0, 100000, 0.0001),
            toggle('showImbalance', 'Surligner les déséquilibres', true),
            number('imbalance', 'Seuil de déséquilibre (×)', 3, 1.5, 10, 0.5),
            toggle('showPoc', 'Encadrer le niveau le plus échangé (POC)', true),
            toggle('showTotals', 'Afficher delta et volume sous la bougie', true),
            color('buyColor', 'Achats agressifs', '#34d399'),
            color('sellColor', 'Ventes agressives', '#f87171'),
            color('pocColor', 'Couleur du POC', '#facc15'),
            toggle('showRangePoc', 'Tracer le POC des bougies affichées (ligne)', true),
            number('fontSize', 'Taille du texte en pixels (0 = automatique)', 0, 0, 22),
            toggle('customText', 'Utiliser une couleur de texte personnalisée', false),
            color('textColor', 'Couleur du texte', '#ffffff'),
            number('opacity', 'Opacité du fond des bougies', 0.88, 0.3, 1, 0.02)
        ]
    },
    stacks: {
        label: 'Order flow · Déséquilibres empilés (zones, cryptos)',
        short: 'Déséquilibres empilés',
        enabled: false,
        summary: (values) => `≥ ${values.stack} · × ${String(values.ratio).replace('.', ',')}`,
        params: [
            number('stack', 'Déséquilibres à la suite pour former une zone', 3, 2, 10),
            number('ratio', 'Seuil de déséquilibre (×)', 3, 1.5, 10, 0.5),
            number('minShare', 'Volume minimal d’une ligne (% d’une ligne moyenne)', 50, 0, 200, 5),
            number('tick', 'Palier de prix (0 = automatique)', 0, 0, 100000, 0.0001),
            select('until', 'Fin de la zone', 'touch', [
                { value: 'touch', label: 'Au premier retour du prix' },
                { value: 'cross', label: 'Quand une bougie clôture au-delà' }
            ]),
            toggle('showEnded', 'Garder la trace des zones terminées', true),
            number('history', 'Historique des transactions chargé (minutes)', 180, 10, 720, 10),
            number('opacity', 'Opacité', 0.22, 0.05, 0.8, 0.01),
            color('buyColor', 'Acheteurs dominants', '#34d399'),
            color('sellColor', 'Vendeurs dominants', '#f87171')
        ]
    },
    absorption: {
        label: 'Order flow · Absorption (cryptos)',
        short: 'Absorption',
        enabled: false,
        summary: (values) => `× ${String(values.factor).replace('.', ',')}`,
        params: [
            number('factor', 'Volume du niveau : fois le plus gros niveau habituel', 1.5, 1, 10, 0.1),
            number('lookback', 'Bougies servant de référence', 20, 5, 100),
            number('confirm', 'Bougies suivantes qui doivent tenir le niveau', 1, 0, 10),
            number('tick', 'Palier de prix (0 = automatique)', 0, 0, 100000, 0.0001),
            toggle('showVolume', 'Afficher le montant absorbé', true),
            number('history', 'Historique des transactions chargé (minutes)', 180, 10, 720, 10),
            color('buyColor', 'Ventes absorbées', '#2dd4bf'),
            color('sellColor', 'Achats absorbés', '#f472b6')
        ]
    },
    unfinished: {
        label: 'Order flow · Enchères non terminées (cryptos)',
        short: 'Enchères non terminées',
        enabled: false,
        summary: (values) => `${values.minShare} %`,
        params: [
            number('minShare', 'Volume minimal de chaque côté à l’extrême (% d’une ligne moyenne)', 25, 5, 200, 5),
            number('tick', 'Palier de prix (0 = automatique)', 0, 0, 100000, 0.0001),
            number('history', 'Historique des transactions chargé (minutes)', 180, 10, 720, 10),
            color('highColor', 'Plus haut non terminé', '#fb923c'),
            color('lowColor', 'Plus bas non terminé', '#38bdf8'),
            lineWidth(1)
        ]
    },
    nakedPoc: {
        label: 'POC jamais retestés des séances passées',
        short: 'POC non retestés',
        enabled: false,
        summary: (values) => `${values.sessions} séances`,
        params: [
            number('sessions', 'Séances passées prises en compte', 20, 2, 60),
            select('start', 'Début de la séance (heure de New York)', '0', [
                { value: '0', label: 'Minuit' },
                { value: '9.5', label: '9 h 30 (ouverture de Wall Street)' },
                { value: '18', label: '18 h (ouverture des futures)' }
            ]),
            toggle('showTested', 'Garder la trace des POC déjà retestés', false),
            color('color', 'Couleur', '#facc15'),
            lineWidth(1)
        ]
    },
    bigTrades: {
        label: 'Order flow · Bulles des gros ordres sur le graphique (cryptos)',
        short: 'Bulles gros ordres',
        enabled: false,
        summary: (values) => (Number(values.min) > 0 ? `≥ ${Math.round(values.min / 1000)} k$` : 'auto'),
        params: [
            number('min', 'Taille minimale d’un ordre en USD (0 = automatique)', 100000, 0, 100000000, 10000),
            number('huge', 'Très gros ordre en USD (bulle cerclée, 0 = aucun)', 1000000, 0, 1000000000, 50000),
            toggle('perSymbol', 'Adapter les seuils à chaque crypto (ils sont réglés pour le Bitcoin)', true),
            toggle('alert', 'Son quand un très gros ordre passe', false),
            number('count', 'Nombre de bulles en mode automatique', 120, 10, 600, 10),
            number('history', 'Historique des transactions chargé (minutes)', 120, 10, 720, 10),
            number('scale', 'Taille des bulles (%)', 100, 25, 400, 5),
            number('opacity', 'Opacité', 0.5, 0.1, 1, 0.05),
            toggle('showLabels', 'Afficher le montant dans les grosses bulles', true),
            color('buyColor', 'Achats agressifs', '#34d399'),
            color('sellColor', 'Ventes agressives', '#f87171')
        ]
    },
    orderBook: {
        label: 'Order flow · Carnet d’ordres (panneau à côté du graphique, cryptos)',
        short: 'Carnet d’ordres',
        enabled: false,
        summary: (values) => `± ${values.rows}`,
        params: [
            number('rows', 'Niveaux affichés de chaque côté', 18, 5, 40),
            number('group', 'Palier de prix (0 = automatique)', 0, 0, 100000, 0.0001),
            select('unit', 'Unité des tailles', 'usd', [
                { value: 'usd', label: 'Dollars' },
                { value: 'base', label: 'Quantité de l’actif' }
            ]),
            number('width', 'Largeur du panneau (px)', 250, 180, 420, 10),
            toggle('showTape', 'Afficher les dernières grosses transactions sous le carnet', true),
            number('wallFactor', 'Gros mur : taille par rapport au niveau habituel (0 = aucun)', 4, 0, 50, 0.5),
            toggle('clickOrders', 'Clic sur un niveau : proposer un ordre limite', true),
            color('bidColor', 'Ordres d’achat', '#34d399'),
            color('askColor', 'Ordres de vente', '#f87171')
        ]
    },
    orderflow: {
        label: 'Order flow · Carte de liquidité (fenêtre séparée)',
        short: 'Carte de liquidité',
        enabled: false,
        summary: (values) => `${values.duration} min · cryptos`,
        params: [
            number('duration', 'Durée affichée à l’ouverture (minutes)', 10, 1, 720),
            number('history', 'Historique des transactions chargé pour les bulles (minutes)', 120, 10, 480, 10),
            number('depth', 'Profondeur enregistrée en direct (± % du cours)', 4, 0.5, 5, 0.1),
            select('palette', 'Couleurs de la carte', 'classic', [
                { value: 'classic', label: 'Bleu, orange, blanc (habituel en order flow)' },
                { value: 'magma', label: 'Violet, orange, jaune' },
                { value: 'grey', label: 'Niveaux de gris' }
            ]),
            number('contrast', 'Contraste de la carte (plus bas = plus lumineux)', 0.5, 0.2, 2, 0.05),
            number('bubbleMin', 'Taille minimale d’une bulle en USD (0 = automatique)', 0, 0, 100000000, 1000),
            color('buyColor', 'Achats agressifs', '#22e584'),
            color('sellColor', 'Ventes agressives', '#ff4d5e'),
            toggle('coinbase', 'Ajouter le carnet de Coinbase (paire en USD, carnet complet)', false),
            toggle('bybit', 'Ajouter le carnet de Bybit (spot, 1 000 niveaux de chaque côté)', false),
            toggle('showProfile', 'Afficher le profil de liquidité de la période', true),
            toggle('showLadder', 'Afficher le carnet actuel à droite', true),
            toggle('showLiquidations', 'Afficher les liquidations réelles (Binance et Bybit)', true),
            color('longColor', 'Longs liquidés', '#fb923c'),
            color('shortColor', 'Shorts liquidés', '#22d3ee')
        ]
    },
    barStats: {
        label: 'Order flow · Tableau par bougie (volume, delta, delta max / min)',
        short: 'Tableau par bougie',
        enabled: false,
        summary: () => '',
        params: [
            number('fontSize', 'Taille du texte (px)', 10, 8, 14, 1),
            color('upColor', 'Delta positif', '#34d399'),
            color('downColor', 'Delta négatif', '#f87171')
        ]
    },
    developingVa: {
        label: 'POC et zone de valeur en cours de séance',
        short: 'POC / VA en cours',
        enabled: false,
        summary: (values) => `VA ${values.valueArea} %`,
        params: [
            number('valueArea', 'Value area (%)', 70, 40, 95, 1),
            color('pocColor', 'POC', '#facc15'),
            color('vaColor', 'Haut et bas de la zone de valeur', '#60a5fa'),
            number('width', 'Épaisseur', 1.5, 1, 4, 0.5)
        ]
    },
    liquidations: {
        label: 'Liquidations réelles (Binance et Bybit, contrats perpétuels)',
        short: 'Liquidations',
        enabled: false,
        summary: (values) => `≥ ${Math.round(values.minSize / 1000)} k$ · cryptos`,
        params: [
            number('minSize', 'Liquidation minimale affichée (USD)', 10000, 0, 10000000, 1000),
            toggle('bubbles', 'Afficher en bulles, comme les gros ordres', true),
            color('longColor', 'Longs liquidés', '#fb923c'),
            color('shortColor', 'Shorts liquidés', '#22d3ee'),
            toggle('showTotals', 'Afficher le total de la dernière heure', true)
        ]
    },
    gex: {
        label: 'Options · GEX (panneau à côté du graphique, BTC et ETH)',
        short: 'GEX',
        enabled: false,
        summary: (values) => GEX_SCOPE_LABELS[values.expiry] ?? '',
        params: [
            select('expiry', 'Échéances prises en compte', 'month', [
                { value: 'near', label: 'Échéance la plus proche' },
                { value: 'week', label: '7 prochains jours' },
                { value: 'month', label: '31 prochains jours' },
                { value: 'all', label: 'Toutes les échéances' }
            ]),
            number('width', 'Largeur du panneau (px)', 240, 160, 480, 10),
            toggle('showLevels', 'Tracer aussi bascule et murs sur le graphique', false),
            color('callColor', 'Gamma des calls', '#34d399'),
            color('putColor', 'Gamma des puts', '#f87171'),
            color('flipColor', 'Bascule du gamma', '#facc15')
        ]
    },
    sessionProfile: {
        label: 'Volume profile par séance',
        enabled: false,
        summary: (values) => `${values.rows} niveaux · VA ${values.valueArea} %`,
        params: [
            select('start', 'Début de la séance (heure de New York)', '0', [
                { value: '0', label: 'Minuit' },
                { value: '9.5', label: '9 h 30 (ouverture de Wall Street)' },
                { value: '18', label: '18 h (ouverture des futures)' }
            ]),
            number('rows', 'Nombre de niveaux', 24, 8, 80),
            number('width', 'Largeur (% de la séance)', 45, 10, 100),
            number('valueArea', 'Value area (%)', 70, 10, 100),
            number('opacity', 'Opacité', 0.3, 0.05, 1, 0.05),
            color('upColor', 'Volume acheteur', '#34d399'),
            color('downColor', 'Volume vendeur', '#f87171'),
            toggle('showPoc', 'Afficher le POC de chaque séance', true),
            color('pocColor', 'Couleur du POC', '#facc15'),
            toggle('extend', 'Reporter POC, VAH et VAL sur la séance suivante', true)
        ]
    },
    tpo: {
        label: 'Market profile (TPO)',
        enabled: false,
        summary: (values) => `${values.period} min · VA ${values.valueArea} %`,
        params: [
            select('start', 'Début de la séance (heure de New York)', '0', [
                { value: '0', label: 'Minuit' },
                { value: '9.5', label: '9 h 30 (ouverture de Wall Street)' },
                { value: '18', label: '18 h (ouverture des futures)' }
            ]),
            select('period', 'Durée d’une lettre', '30', [
                { value: '15', label: '15 minutes' },
                { value: '30', label: '30 minutes' },
                { value: '60', label: '1 heure' }
            ]),
            number('rows', 'Niveaux de prix par séance', 40, 10, 120),
            number('width', 'Largeur maximale (% de la séance)', 80, 10, 100),
            number('valueArea', 'Value area (%)', 70, 10, 100),
            number('opacity', 'Opacité', 0.85, 0.1, 1, 0.05),
            color('color', 'Lettres hors value area', '#8b8496'),
            color('valueColor', 'Lettres de la value area', '#60a5fa'),
            color('pocColor', 'POC (niveau le plus fréquenté)', '#facc15'),
            toggle('showSingles', 'Surligner les single prints', true),
            color('singleColor', 'Single prints', '#fb923c'),
            toggle('showInitial', 'Afficher l’initial balance (1re heure) et l’ouverture', true),
            color('initialColor', 'Initial balance et ouverture', '#f472b6'),
            toggle('extend', 'Reporter POC, VAH et VAL sur la séance suivante', false)
        ]
    },
    sessions: {
        label: 'Sessions (Asie, Londres, New York)',
        short: 'Sessions',
        enabled: false,
        summary: () => 'heure de New York',
        params: [
            toggle('showBadge', 'Afficher la session en cours', true),
            toggle('showBands', 'Colorer le fond de chaque session', true),
            toggle('showRange', 'Encadrer le plus haut et le plus bas', true),
            number('opacity', 'Opacité du fond', 0.06, 0.02, 0.4, 0.01),
            color('asiaColor', 'Asie (19 h – 3 h)', '#38bdf8'),
            color('londonColor', 'Londres (3 h – 9 h 30)', '#facc15'),
            color('nyColor', 'New York (9 h 30 – 16 h)', '#a78bfa')
        ]
    },
    atr: {
        label: 'ATR',
        enabled: false,
        pane: true,
        summary: (values) => `${values.period}`,
        params: [number('period', 'Période', 14, 2, 100), color('color', 'Couleur', '#f87171'), lineWidth(1)]
    },
    delta: {
        label: 'Order flow · Delta par bougie (cryptos)',
        short: 'Delta',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [color('upColor', 'Achats dominants', '#34d399'), color('downColor', 'Ventes dominantes', '#f87171'), number('opacity', 'Opacité', 0.7, 0.1, 1, 0.05)]
    },
    cvd: {
        label: 'Order flow · Delta cumulé, CVD (cryptos)',
        short: 'CVD',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [
            select('reset', 'Remise à zéro', 'day', [{ value: 'none', label: 'Jamais' }, { value: 'day', label: 'Chaque jour' }, { value: 'week', label: 'Chaque semaine' }]),
            color('color', 'Couleur', '#38bdf8'),
            lineWidth(2)
        ]
    },
    cvdCompare: {
        label: 'Order flow · CVD comptant et perpétuels (cryptos)',
        short: 'CVD comptant / perpétuels',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [
            select('reset', 'Remise à zéro', 'day', [{ value: 'none', label: 'Jamais' }, { value: 'day', label: 'Chaque jour' }, { value: 'week', label: 'Chaque semaine' }]),
            select('scale', 'Échelle', 'own', [
                { value: 'own', label: 'Une par courbe (compare les formes)' },
                { value: 'same', label: 'La même (compare les tailles)' }
            ]),
            color('spotColor', 'Comptant (Binance)', '#38bdf8'),
            color('perpColor', 'Perpétuels (Binance)', '#f59e0b'),
            lineWidth(2)
        ]
    },
    openInterest: {
        label: 'Order flow · Open interest (futures Binance)',
        short: 'Open interest',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [color('color', 'Couleur', '#f59e0b'), lineWidth(2)]
    },
    funding: {
        label: 'Order flow · Taux de financement en % (futures Binance)',
        short: 'Financement',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [color('upColor', 'Les longs paient', '#34d399'), color('downColor', 'Les shorts paient', '#f87171'), number('opacity', 'Opacité', 0.7, 0.1, 1, 0.05)]
    },
    longShort: {
        label: 'Order flow · Ratio long / short des comptes (futures Binance)',
        short: 'Ratio long / short',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [color('color', 'Couleur', '#c084fc'), lineWidth(2)]
    },
    obv: {
        label: 'OBV (volume cumulé selon le sens)',
        short: 'OBV',
        enabled: false,
        pane: true,
        summary: () => '',
        params: [color('color', 'Couleur', '#2dd4bf'), lineWidth(2)]
    },
    levels: {
        label: 'Niveaux automatiques (veille, jour, semaine)',
        short: 'Niveaux auto',
        enabled: false,
        summary: () => '',
        params: [
            toggle('showDay', 'Plus haut et plus bas de la veille', true),
            toggle('showOpen', 'Ouverture du jour', true),
            toggle('showWeek', 'Plus haut et plus bas de la semaine précédente', true),
            color('color', 'Veille', '#facc15'),
            color('openColor', 'Ouverture du jour', '#a0a5b0'),
            color('weekColor', 'Semaine précédente', '#fb923c'),
            lineWidth(1)
        ]
    },
    supertrend: {
        label: 'Supertrend',
        enabled: false,
        summary: (values) => `${values.period} · ${values.multiplier}`,
        params: [
            number('period', 'Période de l’ATR', 10, 2, 100),
            number('multiplier', 'Multiplicateur', 3, 0.5, 10, 0.1),
            color('upColor', 'Tendance haussière', '#34d399'),
            color('downColor', 'Tendance baissière', '#f87171'),
            lineWidth(2)
        ]
    },
    donchian: {
        label: 'Canal de Donchian',
        enabled: false,
        summary: (values) => `${values.period}`,
        params: [number('period', 'Période', 20, 2, 200), color('color', 'Couleur', '#60a5fa'), lineWidth(1)]
    },
    keltner: {
        label: 'Canal de Keltner',
        enabled: false,
        summary: (values) => `${values.period} · ${values.multiplier}`,
        params: [
            number('period', 'Période de la moyenne', 20, 2, 200),
            number('atrPeriod', 'Période de l’ATR', 10, 2, 100),
            number('multiplier', 'Multiplicateur', 2, 0.5, 10, 0.1),
            color('color', 'Couleur', '#e879f9'),
            lineWidth(1)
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
        params: [color('color', 'Bordure', '#8b5cf6'), color('fillColor', 'Remplissage', '#8b5cf6'), lineWidth(1), lineStyle(), number('fillOpacity', 'Opacité du remplissage', 0.15, 0, 1, 0.05)]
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
    },
    ray: {
        label: 'Rayon',
        params: [color('color', 'Couleur', '#a78bfa'), lineWidth(2), lineStyle()]
    },
    hray: {
        label: 'Rayon horizontal',
        params: [color('color', 'Couleur', '#a78bfa'), lineWidth(1), lineStyle(), toggle('showPrice', 'Afficher le prix', true)]
    },
    cross: {
        label: 'Ligne croisée',
        params: [color('color', 'Couleur', '#a78bfa'), lineWidth(1), lineStyle('dashed'), toggle('showPrice', 'Afficher le prix', true)]
    },
    channel: {
        label: 'Canal parallèle',
        params: [
            color('color', 'Couleur', '#38bdf8'),
            lineWidth(2),
            lineStyle(),
            toggle('middle', 'Ligne médiane', true),
            toggle('fill', 'Remplissage', true),
            number('fillOpacity', 'Opacité du remplissage', 0.1, 0, 1, 0.05),
            select('extend', 'Prolonger', 'none', [{ value: 'none', label: 'Non' }, { value: 'right', label: 'À droite' }, { value: 'both', label: 'Des deux côtés' }])
        ]
    },
    ellipse: {
        label: 'Ellipse',
        params: [color('color', 'Bordure', '#f472b6'), color('fillColor', 'Remplissage', '#f472b6'), lineWidth(1), lineStyle(), number('fillOpacity', 'Opacité du remplissage', 0.15, 0, 1, 0.05)]
    },
    pricelabel: {
        label: 'Étiquette de prix',
        params: [color('color', 'Fond', '#8b5cf6'), color('textColor', 'Texte', '#ffffff'), number('size', 'Taille', 12, 8, 30)]
    },
    vline: {
        label: 'Ligne verticale',
        params: [color('color', 'Couleur', '#a78bfa'), lineWidth(1), lineStyle('dashed'), toggle('showDate', 'Afficher la date', true)]
    },
    arrow: {
        label: 'Flèche',
        params: [color('color', 'Couleur', '#facc15'), lineWidth(2), lineStyle()]
    },
    text: {
        label: 'Texte',
        params: [
            { key: 'text', label: 'Texte', type: 'text', default: 'Note' },
            color('color', 'Couleur', '#eceef2'),
            number('size', 'Taille', 14, 8, 40),
            toggle('background', 'Fond', true)
        ]
    },
    avwap: {
        label: 'VWAP ancré',
        params: [color('color', 'Couleur', '#f472b6'), lineWidth(2), lineStyle(), toggle('showLabel', 'Afficher la valeur', true)]
    },
    measure: {
        label: 'Règle (prix et durée)',
        params: [color('upColor', 'Couleur hausse', '#34d399'), color('downColor', 'Couleur baisse', '#f87171'), number('fillOpacity', 'Opacité', 0.18, 0, 1, 0.05)]
    },
    longpos: {
        label: 'Position longue',
        params: [
            number('account', 'Taille du compte (USD)', 100000, 100, 100000000, 100),
            number('risk', 'Risque par trade (%)', 1, 0.1, 100, 0.1),
            color('profitColor', 'Zone de gain', '#34d399'),
            color('lossColor', 'Zone de perte', '#f87171'),
            number('fillOpacity', 'Opacité', 0.2, 0.05, 1, 0.05)
        ]
    },
    shortpos: {
        label: 'Position courte',
        params: [
            number('account', 'Taille du compte (USD)', 100000, 100, 100000000, 100),
            number('risk', 'Risque par trade (%)', 1, 0.1, 100, 0.1),
            color('profitColor', 'Zone de gain', '#34d399'),
            color('lossColor', 'Zone de perte', '#f87171'),
            number('fillOpacity', 'Opacité', 0.2, 0.05, 1, 0.05)
        ]
    }
};

export const defaultsOf = (definition) => Object.fromEntries(definition.params.map((param) => [param.key, param.default]));

// ── Colour choice: ready-made swatches first, then the user's own colours (picker or #code) ──
const COLOR_PRESETS = [
    '#ffffff', '#d1d4dc', '#9598a1', '#5d606b', '#2a2e39', '#101216', '#0b0e14', '#000000',
    '#26a69a', '#34d399', '#22c55e', '#2dd4bf', '#38bdf8', '#60a5fa', '#2962ff', '#8b5cf6',
    '#ef5350', '#f87171', '#f23645', '#fb923c', '#f59e0b', '#facc15', '#f472b6', '#a78bfa'
];
const CUSTOM_COLORS_KEY = 'tradio-chart-colors';
const HEX_COLOR = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const normaliseColor = (value) => {
    const match = HEX_COLOR.exec(String(value).trim());
    if (!match) return null;
    const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join('') : match[1];
    return `#${digits.toLowerCase()}`;
};
const readCustomColors = () => {
    try {
        const stored = JSON.parse(localStorage.getItem(CUSTOM_COLORS_KEY));
        return Array.isArray(stored) ? stored.map(normaliseColor).filter(Boolean).slice(0, 16) : [];
    } catch {
        return [];
    }
};
const writeCustomColors = (colors) => {
    try {
        localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(colors));
    } catch {}
    scheduleWorkspacePush();
};
const colorField = (param, initial, onPick) => {
    let current = normaliseColor(initial) ?? param.default;
    const field = document.createElement('div');
    field.className = 'chart-dialog__field chart-dialog__field--color';
    const caption = document.createElement('span');
    caption.textContent = param.label;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'color-field__current';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', `${param.label} : changer la couleur`);
    const panel = document.createElement('div');
    panel.className = 'color-field__panel';
    panel.hidden = true;
    const paintToggle = () => {
        toggle.style.setProperty('--swatch', current);
        toggle.textContent = current;
    };
    const render = () => {
        panel.replaceChildren();
        const custom = readCustomColors();
        const grid = (title, colors) => {
            if (colors.length === 0) return;
            const heading = document.createElement('span');
            heading.className = 'color-field__title';
            heading.textContent = title;
            const list = document.createElement('div');
            list.className = 'color-field__grid';
            for (const tone of colors) {
                const swatch = document.createElement('button');
                swatch.type = 'button';
                swatch.className = 'color-field__swatch';
                swatch.style.background = tone;
                swatch.title = tone;
                swatch.setAttribute('aria-label', tone);
                swatch.setAttribute('aria-pressed', String(tone === current));
                swatch.addEventListener('click', () => pick(tone));
                list.append(swatch);
            }
            panel.append(heading, list);
        };
        grid('Couleurs prédéfinies', COLOR_PRESETS);
        grid('Mes couleurs', custom);
        const row = document.createElement('div');
        row.className = 'color-field__custom';
        const picker = document.createElement('input');
        picker.type = 'color';
        picker.value = current;
        picker.setAttribute('aria-label', 'Choisir une couleur personnalisée');
        const code = document.createElement('input');
        code.type = 'text';
        code.className = 'chart-input';
        code.value = current;
        code.maxLength = 7;
        code.placeholder = '#8b5cf6';
        code.spellcheck = false;
        code.setAttribute('aria-label', 'Code de couleur, par exemple #8b5cf6');
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'chart-tool';
        const saved = custom.includes(current);
        save.textContent = saved ? 'Retirer de mes couleurs' : 'Ajouter à mes couleurs';
        save.disabled = !saved && COLOR_PRESETS.includes(current);
        picker.addEventListener('input', () => pick(picker.value, false));
        picker.addEventListener('change', render);
        code.addEventListener('input', () => {
            const value = normaliseColor(code.value);
            code.classList.toggle('is-invalid', !value);
            if (value) pick(value, false);
        });
        code.addEventListener('change', render);
        save.addEventListener('click', () => {
            writeCustomColors(saved ? custom.filter((tone) => tone !== current) : [current, ...custom].slice(0, 16));
            render();
        });
        row.append(picker, code, save);
        panel.append(row);
    };
    const pick = (value, redraw = true) => {
        current = value;
        paintToggle();
        onPick(value);
        if (redraw) render();
    };
    toggle.addEventListener('click', () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) render();
    });
    paintToggle();
    field.append(caption, toggle, panel);
    return field;
};

const GEX_SCOPE_LABELS = { near: 'échéance proche', week: '7 jours', month: '31 jours', all: 'toutes échéances' };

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
    // The former default background, saved with the settings, follows the current one.
    if (stored.chart?.background === '#15111b') stored.chart.background = CHART_DEF.params.find((param) => param.key === 'background').default;
    return {
        chart: { ...defaultsOf(CHART_DEF), ...stored.chart, ...(stored.zoneVersion === 2 ? {} : { timezone: 'ny' }) },
        zoneVersion: 2,
        indicators: merge(INDICATOR_DEFS, stored.indicators, true),
        tools: merge(TOOL_DEFS, stored.tools, false),
        drawingsVisible: stored.drawingsVisible ?? true,
        legendCollapsed: stored.legendCollapsed ?? false,
        compareSymbol: typeof stored.compareSymbol === 'string' ? stored.compareSymbol : '',
        customIndicators: Array.isArray(stored.customIndicators) ? stored.customIndicators.filter((entry) => entry && typeof entry.code === 'string').slice(0, 10) : [],
        templates: stored.templates && typeof stored.templates === 'object' ? stored.templates : {}
    };
};

export const saveSettings = (settings) => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        scheduleWorkspacePush();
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
            if (param.type === 'color') {
                fields.append(colorField(param, values[param.key], (value) => {
                    values[param.key] = value;
                    onChange(values);
                }));
                continue;
            }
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
