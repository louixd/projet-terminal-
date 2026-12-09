import { createChart, AreaSeries, HistogramSeries, LineSeries } from 'https://unpkg.com/lightweight-charts@5.0.8/dist/lightweight-charts.standalone.production.mjs';

const UP = '#34d399';
const DOWN = '#f87171';
const ACCENT = '#a78bfa';
const charts = new WeakMap();

const baseOptions = {
    autoSize: true,
    layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#aaa1b3', attributionLogo: false },
    grid: { vertLines: { color: 'rgba(148, 163, 184, 0.08)' }, horzLines: { color: 'rgba(148, 163, 184, 0.08)' } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: true },
    handleScroll: false,
    handleScale: false
};

const mount = (host) => {
    charts.get(host)?.remove();
    const chart = createChart(host, baseOptions);
    charts.set(host, chart);
    return chart;
};

// Lightweight Charts needs strictly increasing times: trades closed in the same second are spaced by one second.
const uniqueTimes = (points) => {
    let previous = -Infinity;
    return points.map((point) => {
        const time = Math.max(point.time, previous + 1);
        previous = time;
        return { ...point, time };
    });
};

export const buildEquityCurve = (history, initialBalance, totalRealized) => {
    const closed = history
        .filter((trade) => trade.closed_at && trade.realized_pnl != null)
        .map((trade) => ({ time: Math.floor(new Date(trade.closed_at).getTime() / 1000), pnl: Number(trade.realized_pnl), opened: Math.floor(new Date(trade.opened_at).getTime() / 1000) }))
        .sort((first, second) => first.time - second.time);
    if (closed.length === 0) return { equity: [], pnl: [], drawdown: 0, start: Number(initialBalance) };
    const listedTotal = closed.reduce((sum, trade) => sum + trade.pnl, 0);
    const start = Number(initialBalance) + (Number(totalRealized ?? listedTotal) - listedTotal);
    let balance = start;
    let peak = start;
    let drawdown = 0;
    const equity = [{ time: Math.min(closed[0].opened, closed[0].time - 1), value: start }];
    const pnl = [];
    for (const trade of closed) {
        balance += trade.pnl;
        peak = Math.max(peak, balance);
        drawdown = Math.max(drawdown, peak > 0 ? ((peak - balance) / peak) * 100 : 0);
        equity.push({ time: trade.time, value: Math.round(balance * 100) / 100 });
        pnl.push({ time: trade.time, value: trade.pnl, color: trade.pnl >= 0 ? UP : DOWN });
    }
    return { equity: uniqueTimes(equity), pnl: uniqueTimes(pnl), drawdown, start };
};

// Figures a trader checks beyond the win rate, from the closed trades in chronological order.
export const tradeStatistics = (history) => {
    const results = history
        .filter((trade) => trade.closed_at && trade.realized_pnl != null)
        .sort((first, second) => new Date(first.closed_at) - new Date(second.closed_at))
        .map((trade) => Number(trade.realized_pnl));
    const wins = results.filter((value) => value > 0);
    const losses = results.filter((value) => value < 0);
    const sum = (list) => list.reduce((total, value) => total + value, 0);
    let winStreak = 0;
    let lossStreak = 0;
    let run = 0;
    for (const value of results) {
        run = value > 0 ? Math.max(1, run + 1) : value < 0 ? Math.min(-1, run - 1) : 0;
        winStreak = Math.max(winStreak, run);
        lossStreak = Math.max(lossStreak, -run);
    }
    return {
        count: results.length,
        profitFactor: losses.length ? sum(wins) / -sum(losses) : null,
        averageWin: wins.length ? sum(wins) / wins.length : null,
        averageLoss: losses.length ? sum(losses) / losses.length : null,
        expectancy: results.length ? sum(results) / results.length : null,
        winStreak,
        lossStreak
    };
};

export const renderHistoryCharts = ({ equityHost, pnlHost, history, initialBalance, totalRealized }) => {
    const curve = buildEquityCurve(history, initialBalance, totalRealized);
    if (curve.equity.length === 0) {
        charts.get(equityHost)?.remove();
        charts.get(pnlHost)?.remove();
        charts.delete(equityHost);
        charts.delete(pnlHost);
        return curve;
    }
    const rising = curve.equity.at(-1).value >= curve.start;
    const equityChart = mount(equityHost);
    const area = equityChart.addSeries(AreaSeries, {
        lineColor: rising ? UP : DOWN,
        topColor: rising ? 'rgba(52, 211, 153, 0.28)' : 'rgba(248, 113, 113, 0.28)',
        bottomColor: 'rgba(21, 17, 27, 0)',
        lineWidth: 2,
        priceLineVisible: false
    });
    area.setData(curve.equity);
    const baseline = equityChart.addSeries(LineSeries, { color: ACCENT, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    baseline.setData([{ time: curve.equity[0].time, value: curve.start }, { time: curve.equity.at(-1).time, value: curve.start }]);
    equityChart.timeScale().fitContent();

    const pnlChart = mount(pnlHost);
    const bars = pnlChart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });
    bars.setData(curve.pnl);
    pnlChart.timeScale().fitContent();
    return curve;
};
