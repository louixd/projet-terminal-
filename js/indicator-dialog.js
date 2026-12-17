// Indicator window: search, families and one switch per indicator.
import { setIcon } from './icons.js';

const ALL = 'all';
const SHOWN = 'shown';
const plain = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
};
const iconButton = (icon, label, onClick) => {
    const button = make('button', 'chart-icon-button');
    setIcon(button, icon);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    return button;
};

// `groups` lists the families in order; `entries` returns the rows as they stand now.
export const openIndicatorDialog = ({ groups, entries, onCreate, onImport }) => {
    const dialog = make('dialog', 'chart-dialog indicator-dialog');
    dialog.setAttribute('aria-labelledby', 'indicator-dialog-title');
    const header = make('header', 'chart-dialog__header');
    const title = make('h2', '', 'Indicateurs');
    title.id = 'indicator-dialog-title';
    const close = make('button', 'chart-dialog__close', '×');
    close.setAttribute('aria-label', 'Fermer');
    close.addEventListener('click', () => dialog.close());
    header.append(title, close);
    const search = make('input', 'indicator-dialog__search');
    search.type = 'search';
    search.placeholder = 'Rechercher un indicateur';
    search.setAttribute('aria-label', 'Rechercher un indicateur');
    const tabs = make('div', 'indicator-dialog__tabs');
    const list = make('div', 'indicator-dialog__list');
    const empty = make('p', 'indicator-dialog__empty');
    const footer = make('footer', 'indicator-dialog__footer');
    const create = make('button', 'chart-tool', 'Nouvel indicateur…');
    create.addEventListener('click', onCreate);
    const importer = make('button', 'chart-tool', 'Importer un fichier .js…');
    importer.addEventListener('click', onImport);
    footer.append(create, importer);
    const body = make('div', 'indicator-dialog__body');
    body.append(tabs, list);
    dialog.append(header, search, body, footer);

    let family = ALL;
    let rows = [];
    let headings = [];
    let known = null;
    const count = make('span', 'indicator-dialog__count');
    count.dataset.noTranslate = '';

    const filter = () => {
        const query = plain(search.value.trim());
        for (const { entry, row } of rows) {
            const inFamily = query || family === ALL || (family === SHOWN ? entry.enabled : entry.group === family);
            // The rendered text is searched too, so that the translated names are found.
            row.hidden = !inFamily || Boolean(query && !plain(`${entry.name} ${entry.detail ?? ''} ${row.textContent}`).includes(query));
        }
        for (const { id, heading } of headings) heading.hidden = !rows.some(({ entry, row }) => entry.group === id && !row.hidden);
        empty.hidden = rows.some(({ row }) => !row.hidden);
        empty.textContent = query ? 'Aucun indicateur ne correspond.' : family === SHOWN ? 'Aucun indicateur affiché.' : 'Aucun indicateur personnel.';
        for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(!query && tab.dataset.family === family));
        count.textContent = rows.filter(({ entry }) => entry.enabled).length;
    };
    const makeRow = (entry) => {
        const row = make('div', 'indicator-dialog__row');
        const label = make('label', 'indicator-dialog__label');
        const checkbox = make('input');
        checkbox.type = 'checkbox';
        checkbox.checked = entry.enabled;
        checkbox.addEventListener('change', () => entry.toggle(checkbox.checked));
        const name = make('span', 'indicator-dialog__name', entry.name);
        if (entry.own) name.dataset.noTranslate = '';
        label.append(checkbox, name);
        if (entry.detail) label.append(make('span', 'indicator-dialog__detail', entry.detail));
        row.append(label);
        if (entry.edit) row.append(iconButton('edit', `Modifier le code : ${entry.name}`, entry.edit));
        row.append(iconButton('gear', `Paramètres : ${entry.name}`, entry.settings));
        return { entry, row, checkbox };
    };
    const refresh = () => {
        const next = entries();
        const key = next.map((entry) => `${entry.id}:${entry.name}`).join('|');
        if (key === known) {
            // Same rows: only the switches move, so the keyboard focus stays where it is.
            next.forEach((entry, index) => {
                rows[index].entry = entry;
                rows[index].checkbox.checked = entry.enabled;
            });
        } else {
            known = key;
            rows = next.map(makeRow);
            headings = groups.map(([id, label]) => ({ id, heading: make('p', 'menu-heading', label) }));
            list.replaceChildren(...headings.flatMap(({ id, heading }) => [heading, ...rows.filter(({ entry }) => entry.group === id).map(({ row }) => row)]), empty);
        }
        filter();
    };
    for (const [id, label] of [[ALL, 'Tous'], [SHOWN, 'Affichés'], ...groups]) {
        const tab = make('button', 'indicator-dialog__tab');
        tab.dataset.family = id;
        tab.append(make('span', '', label));
        if (id === SHOWN) tab.append(count);
        tab.addEventListener('click', () => {
            family = id;
            search.value = '';
            filter();
            list.scrollTop = 0;
        });
        tabs.append(tab);
    }
    search.addEventListener('input', filter);
    dialog.addEventListener('click', (event) => event.target === dialog && dialog.close());
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    refresh();
    dialog.showModal();
    search.focus();
    return {
        refresh,
        get open() {
            return dialog.open;
        }
    };
};
