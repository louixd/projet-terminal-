import { renderHistoryCharts } from './history-charts.js';

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 });
const priceFormat = (value) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: Math.abs(Number(value)) < 10 ? 5 : 2 }).format(Number(value));
const quantity = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const signed = (value) => `${Number(value) > 0 ? '+' : ''}${currency.format(Number(value))}`;
const pnlClass = (value) => (Number(value) > 0 ? 'is-positive' : Number(value) < 0 ? 'is-negative' : '');

const cell = (text, className) => {
    const node = document.createElement('td');
    if (className) node.className = className;
    node.textContent = text;
    return node;
};
const sideCell = (side) => {
    const node = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = `badge badge--${side === 'short' ? 'short' : 'long'}`;
    badge.textContent = side === 'short' ? 'Short' : 'Long';
    node.append(badge);
    return node;
};
const symbolCell = (symbol) => {
    const node = document.createElement('td');
    const link = document.createElement('a');
    link.className = 'table__link';
    link.href = `./graphique.html?symbol=${encodeURIComponent(symbol)}`;
    link.textContent = symbol;
    node.append(link);
    return node;
};
const emptyRow = (host, columns, text) => {
    const row = document.createElement('tr');
    const node = cell(text);
    node.colSpan = columns;
    node.style.textAlign = 'left';
    row.append(node);
    host.append(row);
};
const setMetric = (id, text, value) => {
    const node = document.getElementById(id);
    node.textContent = text;
    node.className = value === undefined ? '' : pnlClass(value);
};

export const renderDashboard = (portfolio) => {
    const initial = Number(portfolio.initial_balance);
    const equity = Number(portfolio.equity);
    const positions = portfolio.positions ?? [];
    const history = portfolio.history ?? [];
    const stats = portfolio.stats ?? {};
    const unrealized = positions.reduce((sum, position) => sum + Number(position.unrealized_pnl ?? 0), 0);
    const closedCount = Number(stats.closed_count ?? 0);

    setMetric('dashboard-equity', currency.format(equity));
    setMetric('dashboard-cash', currency.format(Number(portfolio.cash_balance)));
    setMetric('dashboard-pnl', `${signed(equity - initial)} (${(((equity - initial) / initial) * 100).toFixed(2).replace('.', ',')} %)`, equity - initial);
    setMetric('dashboard-unrealized', signed(unrealized), unrealized);
    setMetric('dashboard-winrate', closedCount ? `${Math.round((Number(stats.win_count ?? 0) / closedCount) * 100)} % · ${closedCount} trade(s)` : '—');
    setMetric('dashboard-fees', currency.format(Number(stats.total_fees ?? 0)));

    const positionsBody = document.getElementById('dashboard-positions');
    positionsBody.replaceChildren();
    if (positions.length === 0) emptyRow(positionsBody, 8, 'Aucune position ouverte.');
    for (const position of positions) {
        const row = document.createElement('tr');
        row.append(
            symbolCell(position.symbol),
            sideCell(position.side),
            cell(quantity.format(Number(position.quantity))),
            cell(`${Number(position.leverage)}×`),
            cell(priceFormat(position.entry_price)),
            cell(priceFormat(position.current_price)),
            cell(currency.format(Number(position.margin_locked))),
            cell(signed(position.unrealized_pnl), pnlClass(position.unrealized_pnl))
        );
        positionsBody.append(row);
    }

    const historyBody = document.getElementById('dashboard-history');
    historyBody.replaceChildren();
    if (history.length === 0) emptyRow(historyBody, 9, 'Aucun trade clôturé pour le moment.');
    for (const trade of history.slice(0, 10)) {
        const row = document.createElement('tr');
        row.append(
            symbolCell(trade.symbol),
            sideCell(trade.side),
            cell(priceFormat(trade.entry_price)),
            cell(trade.exit_price == null ? '—' : priceFormat(trade.exit_price)),
            cell(currency.format(Number(trade.invested))),
            cell(currency.format(Number(trade.fees_paid ?? 0))),
            cell(signed(trade.realized_pnl ?? 0), pnlClass(trade.realized_pnl)),
            cell(trade.return_percent == null ? '—' : `${Number(trade.return_percent) > 0 ? '+' : ''}${Number(trade.return_percent).toFixed(2).replace('.', ',')} %`, pnlClass(trade.return_percent)),
            cell(trade.closed_at ? dateTime.format(new Date(trade.closed_at)) : '—')
        );
        historyBody.append(row);
    }

    const hasTrades = history.length > 0;
    document.getElementById('dashboard-equity-chart').hidden = !hasTrades;
    document.getElementById('dashboard-pnl-chart').hidden = !hasTrades;
    document.getElementById('dashboard-chart-empty').hidden = hasTrades;
    const curve = renderHistoryCharts({
        equityHost: document.getElementById('dashboard-equity-chart'),
        pnlHost: document.getElementById('dashboard-pnl-chart'),
        history,
        initialBalance: initial,
        totalRealized: stats.total_realized
    });
    document.getElementById('dashboard-drawdown').textContent = hasTrades ? `Repli maximal : ${curve.drawdown.toFixed(2).replace('.', ',')} %` : '';
};
