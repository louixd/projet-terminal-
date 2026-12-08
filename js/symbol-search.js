import { supabase } from './supabase.js';

export const CATEGORIES = [
    ['all', 'Tout'],
    ['stock', 'Actions'],
    ['fund', 'ETF'],
    ['index', 'Indices'],
    ['crypto', 'Crypto'],
    ['forex', 'Forex'],
    ['commodity', 'Matières premières']
];

export const CATALOG = [
    ['AAPL', 'Apple Inc.', 'stock', 'NASDAQ'],
    ['MSFT', 'Microsoft Corporation', 'stock', 'NASDAQ'],
    ['NVDA', 'NVIDIA Corporation', 'stock', 'NASDAQ'],
    ['AMZN', 'Amazon.com Inc.', 'stock', 'NASDAQ'],
    ['GOOGL', 'Alphabet Inc. (classe A)', 'stock', 'NASDAQ'],
    ['META', 'Meta Platforms Inc.', 'stock', 'NASDAQ'],
    ['TSLA', 'Tesla Inc.', 'stock', 'NASDAQ'],
    ['AMD', 'Advanced Micro Devices', 'stock', 'NASDAQ'],
    ['NFLX', 'Netflix Inc.', 'stock', 'NASDAQ'],
    ['JPM', 'JPMorgan Chase & Co.', 'stock', 'NYSE'],
    ['V', 'Visa Inc.', 'stock', 'NYSE'],
    ['KO', 'Coca-Cola Company', 'stock', 'NYSE'],
    ['SPY', 'SPDR S&P 500 ETF', 'fund', 'NYSE Arca'],
    ['QQQ', 'Invesco QQQ (Nasdaq 100)', 'fund', 'NASDAQ'],
    ['DIA', 'SPDR Dow Jones ETF', 'fund', 'NYSE Arca'],
    ['IWM', 'iShares Russell 2000 ETF', 'fund', 'NYSE Arca'],
    ['GLD', 'SPDR Gold Shares', 'fund', 'NYSE Arca'],
    // Real index levels come from FRED as daily closes; the ETFs that track them add intraday candles and volume.
    ['SPX', 'S&P 500 (clôtures quotidiennes)', 'index', 'FRED'],
    ['NDX', 'Nasdaq 100 (clôtures quotidiennes)', 'index', 'FRED'],
    ['IXIC', 'Nasdaq Composite (clôtures quotidiennes)', 'index', 'FRED'],
    ['DJI', 'Dow Jones (clôtures quotidiennes)', 'index', 'FRED'],
    ['VIX', 'VIX, volatilité du S&P 500 (clôtures quotidiennes)', 'index', 'FRED'],
    ['N225', 'Nikkei 225 (clôtures quotidiennes)', 'index', 'FRED'],
    ['SPY', 'S&P 500 (via l’ETF SPY)', 'index', 'NYSE Arca'],
    ['QQQ', 'Nasdaq 100 (via l’ETF QQQ)', 'index', 'NASDAQ'],
    ['DIA', 'Dow Jones (via l’ETF DIA)', 'index', 'NYSE Arca'],
    ['IWM', 'Russell 2000 (via l’ETF IWM)', 'index', 'NYSE Arca'],
    ['EFA', 'Actions internationales (via l’ETF EFA)', 'index', 'NYSE Arca'],
    ['EEM', 'Marchés émergents (via l’ETF EEM)', 'index', 'NYSE Arca'],
    ['BTC/USD', 'Bitcoin / Dollar', 'crypto', 'Crypto'],
    ['ETH/USD', 'Ethereum / Dollar', 'crypto', 'Crypto'],
    ['SOL/USD', 'Solana / Dollar', 'crypto', 'Crypto'],
    ['XRP/USD', 'XRP / Dollar', 'crypto', 'Crypto'],
    ['BNB/USD', 'BNB / Dollar', 'crypto', 'Crypto'],
    ['DOGE/USD', 'Dogecoin / Dollar', 'crypto', 'Crypto'],
    ['ADA/USD', 'Cardano / Dollar', 'crypto', 'Crypto'],
    ['EUR/USD', 'Euro / Dollar', 'forex', 'Forex'],
    ['GBP/USD', 'Livre sterling / Dollar', 'forex', 'Forex'],
    ['USD/JPY', 'Dollar / Yen', 'forex', 'Forex'],
    ['AUD/USD', 'Dollar australien / Dollar', 'forex', 'Forex'],
    ['USD/CHF', 'Dollar / Franc suisse', 'forex', 'Forex'],
    ['XAU/USD', 'Or / Dollar', 'commodity', 'Matières premières'],
    ['XAG/USD', 'Argent / Dollar', 'commodity', 'Matières premières'],
    ['WTI/USD', 'Pétrole WTI / Dollar', 'commodity', 'Matières premières']
].map(([symbol, name, type, exchange]) => ({ symbol, name, type, exchange }));

const TYPE_LABELS = Object.fromEntries(CATEGORIES);
const RECENT_KEY = 'tradio-recent-symbols';
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9.:/-]{0,19}$/;

const readRecent = () => {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
        return Array.isArray(list) ? list.filter((item) => SYMBOL_PATTERN.test(item?.symbol ?? '')).slice(0, 8) : [];
    } catch {
        return [];
    }
};

const rememberSymbol = (item) => {
    const next = [item, ...readRecent().filter((entry) => entry.symbol !== item.symbol)].slice(0, 8);
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
};

const normaliseType = (type = '') => {
    const value = type.toLowerCase();
    if (value.includes('crypto') || value.includes('digital')) return 'crypto';
    if (value.includes('index')) return 'index';
    if (value.includes('etf') || value.includes('fund')) return 'fund';
    if (value.includes('physical') || value.includes('commodit')) return 'commodity';
    if (value.includes('forex') || value.includes('currency')) return 'forex';
    return 'stock';
};

const searchRemote = async (query) => {
    const { data, error } = await supabase.functions.invoke('market-candles', { body: { action: 'search', query } });
    if (error || !Array.isArray(data?.results)) return [];
    return data.results.map((item) => ({ ...item, type: normaliseType(item.type) }));
};

// Every crypto listed on Binance against USDT, loaded once on first search.
let binancePairs = null;
const loadBinancePairs = () => {
    binancePairs ??= fetch('https://api.binance.com/api/v3/ticker/price')
        .then((response) => (response.ok ? response.json() : []))
        .then((rows) => rows
            .map((row) => row.symbol)
            .filter((pair) => pair.endsWith('USDT') && !/(UP|DOWN|BULL|BEAR)USDT$/.test(pair))
            .map((pair) => pair.slice(0, -4))
            .filter((base) => /^[A-Z0-9]{2,10}$/.test(base))
            .sort()
            .map((base) => ({ symbol: `${base}/USD`, name: `${base} / Dollar`, type: 'crypto', exchange: 'Binance' })))
        .catch(() => []);
    return binancePairs;
};

let dialog;

export const openSymbolSearch = ({ current, onPick }) => {
    dialog?.remove();
    dialog = document.createElement('dialog');
    dialog.className = 'chart-dialog symbol-search';
    dialog.innerHTML = `
        <header class="chart-dialog__header">
            <h2>Recherche de symbole</h2>
            <button class="chart-dialog__close" type="button" aria-label="Fermer">×</button>
        </header>
        <div class="symbol-search__field">
            <input type="search" placeholder="Symbole ou nom (ex. AAPL, Bitcoin, EUR/USD)" autocomplete="off" spellcheck="false" aria-label="Rechercher un symbole">
        </div>
        <div class="symbol-search__tabs" role="tablist"></div>
        <ul class="symbol-search__list" role="listbox" aria-label="Résultats"></ul>
        <p class="symbol-search__hint">Entrée pour charger le symbole saisi · Échap pour fermer</p>`;
    document.body.append(dialog);

    const input = dialog.querySelector('input');
    const tabs = dialog.querySelector('.symbol-search__tabs');
    const list = dialog.querySelector('.symbol-search__list');
    let category = 'all';
    let remote = [];
    let cryptos = [];
    loadBinancePairs().then((list) => {
        cryptos = list;
        render();
    });
    let timer;
    let requestId = 0;

    const pick = (item) => {
        rememberSymbol(item);
        dialog.close();
        onPick(item.symbol);
    };

    const row = (item, extra = '') => {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `symbol-search__item${item.symbol === current ? ' is-current' : ''}${extra}`;
        button.innerHTML = '<strong></strong><span class="symbol-search__name"></span><span class="symbol-search__meta"></span>';
        button.querySelector('strong').textContent = item.symbol;
        button.querySelector('.symbol-search__name').textContent = item.name ?? '';
        button.querySelector('.symbol-search__meta').textContent = [TYPE_LABELS[item.type], item.exchange].filter(Boolean).join(' · ');
        button.addEventListener('click', () => pick(item));
        li.append(button);
        return li;
    };

    const heading = (text) => {
        const li = document.createElement('li');
        li.className = 'symbol-search__heading';
        li.textContent = text;
        return li;
    };

    const render = () => {
        const query = input.value.trim().toUpperCase();
        const matches = (item) => (category === 'all' || item.type === category)
            && (!query || item.symbol.includes(query) || item.name?.toUpperCase().includes(query));
        const items = [];
        const seen = new Set();
        const add = (item) => {
            if (seen.has(item.symbol) || !matches(item)) return;
            seen.add(item.symbol);
            items.push(item);
        };
        list.replaceChildren();

        if (query && SYMBOL_PATTERN.test(query)) {
            list.append(row({ symbol: query, name: 'Utiliser ce symbole', type: null, exchange: 'Recherche perso' }, ' symbol-search__item--custom'));
        }
        if (!query) {
            const recent = readRecent().filter(matches);
            if (recent.length) {
                list.append(heading('Récents'));
                recent.forEach((item) => {
                    seen.add(item.symbol);
                    list.append(row(item));
                });
                list.append(heading('Populaires'));
            }
        }
        CATALOG.forEach(add);
        remote.forEach(add);
        // The full crypto list is long: show it when searching or on the Crypto tab, best matches first.
        if (query || category === 'crypto') {
            const pool = query ? [...cryptos.filter((item) => item.symbol.startsWith(query)), ...cryptos.filter((item) => !item.symbol.startsWith(query))] : cryptos;
            pool.slice(0, 400).forEach(add);
            items.splice(120);
        }
        items.forEach((item) => list.append(row(item)));
        if (!list.children.length) list.append(heading('Aucun résultat'));
    };

    for (const [key, label] of CATEGORIES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.role = 'tab';
        button.className = 'symbol-search__tab';
        button.textContent = label;
        button.setAttribute('aria-selected', String(key === category));
        button.addEventListener('click', () => {
            category = key;
            tabs.querySelectorAll('button').forEach((tab) => tab.setAttribute('aria-selected', String(tab === button)));
            render();
        });
        tabs.append(button);
    }

    input.addEventListener('input', () => {
        remote = [];
        render();
        clearTimeout(timer);
        const query = input.value.trim();
        if (query.length < 2) return;
        timer = setTimeout(async () => {
            const id = ++requestId;
            const results = await searchRemote(query).catch(() => []);
            if (id !== requestId) return;
            remote = results;
            render();
        }, 300);
    });
    input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const query = input.value.trim().toUpperCase();
        if (SYMBOL_PATTERN.test(query)) {
            const known = [...CATALOG, ...remote].find((item) => item.symbol === query);
            pick(known ?? { symbol: query, name: '', type: null, exchange: 'Recherche perso' });
        }
    });
    dialog.querySelector('.chart-dialog__close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    const self = dialog;
    dialog.addEventListener('close', () => self.remove());

    render();
    dialog.showModal();
    input.focus();
};
