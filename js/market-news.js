import { supabase } from './supabase.js';

// Headlines and economic calendar of the Markets page. Both come from the market-news function; when it does
// not answer, the headlines fall back to the MarketWatch feed, the only free one that browsers may read directly.
const FALLBACK_FEED = 'https://feeds.content.dowjones.io/public/rss/mw_topstories';
const NEWS_LIMIT = 25;

const newsList = document.getElementById('market-news');
const newsTabs = document.getElementById('market-news-tabs');
const calendarBody = document.getElementById('market-calendar');
const calendarTabs = document.getElementById('market-calendar-tabs');
const calendarNote = document.getElementById('market-calendar-note');

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};

// Dates follow the language of the page, which the translation layer keeps in the lang attribute.
const locale = () => ({ en: 'en-GB', es: 'es-ES' })[document.documentElement.lang?.slice(0, 2)] ?? 'fr-FR';

const ago = (time) => {
    const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
    if (minutes < 60) return `il y a ${minutes} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `il y a ${hours} h`;
    return new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
};

let news = [];
let newsTopic = 'all';
let calendar = [];
let calendarImpact = 'high';

const renderNews = () => {
    const items = news.filter((item) => newsTopic === 'all' || item.topic === newsTopic).slice(0, NEWS_LIMIT);
    if (items.length === 0) {
        newsList.replaceChildren(element('li', 'card__empty', 'Aucune actualité disponible pour le moment.'));
        return;
    }
    newsList.replaceChildren(...items.map((item) => {
        const row = element('li', 'news-item');
        const link = element('a', 'news-item__title', item.title);
        link.href = item.link;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.dataset.noTranslate = '';
        const meta = element('span', 'news-item__meta');
        const source = element('span', '', item.source);
        source.dataset.noTranslate = '';
        meta.append(source, document.createTextNode(' · '), element('time', '', ago(item.time)));
        meta.lastChild.dateTime = new Date(item.time).toISOString();
        row.append(link, meta);
        return row;
    }));
};

const IMPACT_ORDER = { High: 3, Medium: 2, Low: 1 };
const IMPACT_LABEL = { High: 'Fort', Medium: 'Moyen', Low: 'Faible', Holiday: 'Férié' };
const renderCalendar = () => {
    const minimum = calendarImpact === 'high' ? 3 : calendarImpact === 'medium' ? 2 : 0;
    const items = calendar.filter((item) => (IMPACT_ORDER[item.impact] ?? 0) >= minimum);
    if (items.length === 0) {
        const row = element('tr');
        const cell = element('td', '', calendar.length ? 'Aucune annonce de ce niveau cette semaine.' : 'Calendrier indisponible pour le moment.');
        cell.colSpan = 6;
        row.append(cell);
        calendarBody.replaceChildren(row);
        return;
    }
    const now = Date.now();
    const next = items.find((item) => item.time >= now);
    let lastDay = '';
    calendarBody.replaceChildren(...items.flatMap((item) => {
        const rows = [];
        const date = new Date(item.time);
        const day = date.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
        if (day !== lastDay) {
            lastDay = day;
            const heading = element('tr', 'calendar-day');
            const cell = element('th', '', day);
            cell.dataset.noTranslate = '';
            cell.colSpan = 6;
            cell.scope = 'colgroup';
            heading.append(cell);
            rows.push(heading);
        }
        const row = element('tr', `${item.time < now ? 'is-past' : ''}${item === next ? ' is-next' : ''}`.trim());
        const impact = element('td');
        impact.append(element('span', `impact impact--${String(item.impact).toLowerCase()}`, IMPACT_LABEL[item.impact] ?? item.impact));
        const title = element('td', '', item.title);
        title.dataset.noTranslate = '';
        const currency = element('td', '', item.country);
        currency.dataset.noTranslate = '';
        row.append(
            element('td', 'num', date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })),
            currency, title, impact,
            element('td', 'num', item.forecast || '—'),
            element('td', 'num', item.previous || '—')
        );
        rows.push(row);
        return rows;
    }));
};

const setupTabs = (host, options, current, onPick) => {
    host.replaceChildren(...options.map(([value, label]) => {
        const tab = element('button', 'tab', label);
        tab.type = 'button';
        tab.setAttribute('aria-pressed', String(value === current));
        tab.addEventListener('click', () => {
            host.querySelectorAll('.tab').forEach((item) => item.setAttribute('aria-pressed', String(item === tab)));
            onPick(value);
        });
        return tab;
    }));
};

const readFallback = async () => {
    const response = await fetch(FALLBACK_FEED);
    if (!response.ok) return [];
    const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');
    return [...xml.querySelectorAll('item')].map((item) => ({
        title: item.querySelector('title')?.textContent?.trim() ?? '',
        link: item.querySelector('link')?.textContent?.trim() ?? '',
        source: 'MarketWatch',
        topic: 'markets',
        time: Date.parse(item.querySelector('pubDate')?.textContent ?? '')
    })).filter((item) => item.title && /^https:\/\//.test(item.link) && Number.isFinite(item.time));
};

const load = async () => {
    try {
        const { data, error } = await supabase.functions.invoke('market-news');
        if (error || !data) throw error ?? new Error('market-news');
        news = Array.isArray(data.news) ? data.news : [];
        calendar = Array.isArray(data.calendar) ? data.calendar : [];
        calendarNote.hidden = true;
    } catch {
        news = await readFallback().catch(() => []);
        calendarNote.hidden = false;
    }
    renderNews();
    renderCalendar();
};

new MutationObserver(() => {
    if (calendar.length) renderCalendar();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

setupTabs(newsTabs, [['all', 'Tout'], ['crypto', 'Crypto'], ['markets', 'Marchés']], newsTopic, (value) => {
    newsTopic = value;
    renderNews();
});
setupTabs(calendarTabs, [['high', 'Impact fort'], ['medium', 'Moyen et fort'], ['all', 'Tout']], calendarImpact, (value) => {
    calendarImpact = value;
    renderCalendar();
});
load();
// Headlines are refreshed every five minutes, and the relative times with them.
window.setInterval(() => {
    if (!document.hidden) load();
}, 5 * 60_000);
