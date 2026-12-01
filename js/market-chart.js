import { createChart, CrosshairMode, LineStyle } from 'https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.mjs';
import { supabase } from './supabase.js';
import { CHART_DEF, INDICATOR_DEFS, TOOL_DEFS, loadSettings, saveSettings, openSettingsDialog } from './chart-settings.js';

const DRAWINGS_KEY = 'tradio-chart-drawings';
const HIT_TOLERANCE = 7;
const DASHES = { solid: [], dashed: [6, 4], dotted: [2, 3] };

const readDrawings = () => {
    try {
        const stored = JSON.parse(localStorage.getItem(DRAWINGS_KEY));
        return stored && typeof stored === 'object' ? stored : {};
    } catch {
        return {};
    }
};
const writeDrawings = (drawings) => {
    try {
        localStorage.setItem(DRAWINGS_KEY, JSON.stringify(drawings));
    } catch {
        // Stockage indisponible : les dessins restent en mémoire.
    }
};

const hexToRgba = (hex, alpha) => {
    const value = parseInt(String(hex).slice(1), 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};
const isLightColor = (hex) => {
    const value = parseInt(String(hex).slice(1), 16);
    return (0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255)) > 150;
};

const priceOf = (candle, source) => (source === 'hl2' ? (candle.high + candle.low) / 2 : candle[source] ?? candle.close);
const movingAverage = (candles, period, source = 'close') => {
    const result = [];
    let sum = 0;
    candles.forEach((candle, index) => {
        sum += priceOf(candle, source);
        if (index >= period) sum -= priceOf(candles[index - period], source);
        if (index >= period - 1) result.push({ time: candle.time, value: sum / period });
    });
    return result;
};
const exponentialAverage = (candles, period, source = 'close') => {
    const factor = 2 / (period + 1);
    let previous = candles.length ? priceOf(candles[0], source) : 0;
    return candles.map((candle) => {
        previous = priceOf(candle, source) * factor + previous * (1 - factor);
        return { time: candle.time, value: previous };
    }).slice(period - 1);
};
const bollingerBands = (candles, period, deviations) => {
    const middle = movingAverage(candles, period);
    const upper = [];
    const lower = [];
    middle.forEach((point, index) => {
        const window = candles.slice(index, index + period);
        const deviation = Math.sqrt(window.reduce((sum, candle) => sum + (candle.close - point.value) ** 2, 0) / period);
        upper.push({ time: point.time, value: point.value + deviations * deviation });
        lower.push({ time: point.time, value: point.value - deviations * deviation });
    });
    return { middle, upper, lower };
};
const distanceToSegment = (point, a, b) => {
    const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / lengthSquared));
    return Math.hypot(point.x - (a.x + ratio * (b.x - a.x)), point.y - (a.y + ratio * (b.y - a.y)));
};
const computeProfile = (list, rows, valueAreaPercent) => {
    if (list.length === 0) return null;
    const low = Math.min(...list.map((candle) => candle.low));
    const high = Math.max(...list.map((candle) => candle.high));
    const step = (high - low) / rows || 1;
    const buckets = Array.from({ length: rows }, () => ({ up: 0, down: 0 }));
    for (const candle of list) {
        const first = Math.min(rows - 1, Math.floor((candle.low - low) / step));
        const last = Math.min(rows - 1, Math.floor((candle.high - low) / step));
        const share = (candle.volume || 1) / (last - first + 1);
        for (let row = first; row <= last; row += 1) buckets[row][candle.close >= candle.open ? 'up' : 'down'] += share;
    }
    const totals = buckets.map((bucket) => bucket.up + bucket.down);
    const maxVolume = Math.max(...totals) || 1;
    const pocIndex = totals.indexOf(maxVolume);
    const inValueArea = new Set([pocIndex]);
    const target = totals.reduce((sum, value) => sum + value, 0) * (valueAreaPercent / 100);
    let covered = totals[pocIndex];
    let [below, above] = [pocIndex - 1, pocIndex + 1];
    while (covered < target && (below >= 0 || above < rows)) {
        const row = below < 0 || (above < rows && totals[above] >= totals[below]) ? above++ : below--;
        inValueArea.add(row);
        covered += totals[row];
    }
    return {
        low, high, step, buckets, maxVolume, pocIndex, inValueArea,
        poc: low + (pocIndex + 0.5) * step,
        val: low + Math.min(...inValueArea) * step,
        vah: low + (Math.max(...inValueArea) + 1) * step
    };
};
const parseFibLevels =(text) => String(text).split(',').map(Number).filter(Number.isFinite);
const lineStyleOf = (style) => ({ solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted }[style] ?? LineStyle.Solid);

export const createMarketChart = ({ container, onSymbolChange, onBracketsChange, onDraftChange }) => {
    const settings = loadSettings();
    const drawingsBySymbol = readDrawings();

    const chartHost = container.querySelector('[data-chart-host]');
    const overlay = container.querySelector('[data-chart-overlay]');
    const statusElement = container.querySelector('[data-chart-status]');
    const legend = container.querySelector('[data-chart-legend]');
    const indicatorList = container.querySelector('[data-indicator-list]');
    const selectionGroup = container.querySelector('[data-selection-actions]');
    const visibilityButton = container.querySelector('[data-toggle-drawings]');
    const context = overlay.getContext('2d');

    const chart = createChart(chartHost, {
        autoSize: true,
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderVisible: false },
        timeScale: { borderVisible: false, timeVisible: true, rightOffset: 8 }
    });
    const candleSeries = chart.addCandlestickSeries();
    const volumeSeries = chart.addHistogramSeries({ priceScaleId: 'volume', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    const lineOptions = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    const smaSeries = chart.addLineSeries(lineOptions);
    const emaSeries = chart.addLineSeries(lineOptions);
    const bollingerSeries = [0, 1, 2].map(() => chart.addLineSeries(lineOptions));

    let symbol = 'AAPL';
    let interval = '1day';
    let candles = [];
    let bands = null;
    let positions = [];
    let draft = null;
    let tradeLines = [];
    let dragging = null;
    let activeTool = 'cursor';
    let pendingPoint = null;
    let hoverPoint = null;
    let selected = null;

    const persist = () => saveSettings(settings);
    const drawings = () => {
        drawingsBySymbol[symbol] ??= [];
        for (const shape of drawingsBySymbol[symbol]) shape.style ??= { ...settings.tools[shape.type] };
        return drawingsBySymbol[symbol];
    };
    const setStatus = (text) => {
        statusElement.textContent = text;
        statusElement.hidden = !text;
    };

    const applyChartSettings = () => {
        const { background, up, down, wicks, grid, priceLine } = settings.chart;
        const light = isLightColor(background);
        const gridColor = grid ? (light ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)') : 'transparent';
        chart.applyOptions({
            layout: { background: { type: 'solid', color: background }, textColor: light ? '#1f2937' : '#aaa1b3' },
            grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } }
        });
        container.style.setProperty('--chart-background', background);
        candleSeries.applyOptions({
            upColor: up,
            downColor: down,
            borderUpColor: up,
            borderDownColor: down,
            wickUpColor: wicks ? up : '#aaa1b3',
            wickDownColor: wicks ? down : '#aaa1b3',
            priceLineVisible: priceLine
        });
        renderIndicators();
        renderTradeLines();
    };

    const renderIndicators = () => {
        const { volume, sma, ema, bollinger } = settings.indicators;
        chart.priceScale('volume').applyOptions({ scaleMargins: { top: 1 - volume.height / 100, bottom: 0 } });
        volumeSeries.setData(volume.enabled ? candles.map((candle) => {
            const rising = candle.close >= candle.open;
            const base = volume.candleColors ? (rising ? settings.chart.up : settings.chart.down) : (rising ? volume.upColor : volume.downColor);
            return { time: candle.time, value: candle.volume, color: hexToRgba(base, volume.opacity) };
        }) : []);

        for (const [series, config, compute] of [[smaSeries, sma, movingAverage], [emaSeries, ema, exponentialAverage]]) {
            series.applyOptions({ color: config.color, lineWidth: config.width });
            series.setData(config.enabled && candles.length >= config.period ? compute(candles, config.period, config.source) : []);
        }

        bands = bollinger.enabled && candles.length >= bollinger.period ? bollingerBands(candles, bollinger.period, bollinger.deviation) : null;
        ['upper', 'middle', 'lower'].forEach((key, index) => {
            bollingerSeries[index].applyOptions({ color: bollinger.color, lineWidth: bollinger.width, lineStyle: key === 'middle' ? LineStyle.Dashed : LineStyle.Solid });
            bollingerSeries[index].setData(bands ? bands[key] : []);
        });
        renderLegend();
    };

    const iconButton = (text, label, onClick) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chart-icon-button';
        button.textContent = text;
        button.title = label;
        button.setAttribute('aria-label', label);
        button.addEventListener('click', onClick);
        return button;
    };

    const openIndicatorSettings = (key) => openSettingsDialog({
        title: INDICATOR_DEFS[key].label,
        params: INDICATOR_DEFS[key].params,
        values: settings.indicators[key],
        onChange: () => {
            persist();
            renderIndicators();
        }
    });

    const setIndicatorEnabled = (key, enabled) => {
        settings.indicators[key].enabled = enabled;
        persist();
        renderIndicators();
        renderIndicatorList();
    };

    const renderLegend = () => {
        legend.replaceChildren();
        for (const [key, definition] of Object.entries(INDICATOR_DEFS)) {
            const config = settings.indicators[key];
            if (!config.enabled) continue;
            const row = document.createElement('div');
            row.className = 'chart-legend__row';
            const swatch = document.createElement('span');
            swatch.className = 'chart-legend__swatch';
            swatch.style.background = config.color ?? config.upColor ?? settings.chart.up;
            const name = document.createElement('span');
            name.textContent = `${definition.label} ${definition.summary(config)}`.trim();
            row.append(
                swatch,
                name,
                iconButton('⚙', `Paramètres : ${definition.label}`, () => openIndicatorSettings(key)),
                iconButton('×', `Retirer : ${definition.label}`, () => setIndicatorEnabled(key, false))
            );
            legend.append(row);
        }
    };

    const renderIndicatorList = () => {
        indicatorList.replaceChildren();
        for (const [key, definition] of Object.entries(INDICATOR_DEFS)) {
            const row = document.createElement('div');
            row.className = 'chart-menu__row';
            const label = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = settings.indicators[key].enabled;
            checkbox.addEventListener('change', () => setIndicatorEnabled(key, checkbox.checked));
            label.append(checkbox, ` ${definition.label}`);
            row.append(label, iconButton('⚙', `Paramètres : ${definition.label}`, () => openIndicatorSettings(key)));
            indicatorList.append(row);
        }
    };

    const loadCandles = async () => {
        setStatus(`Chargement de ${symbol}…`);
        const { data, error } = await supabase.functions.invoke('market-candles', { body: { symbol, interval } });
        if (error || data?.error || !Array.isArray(data?.candles) || data.candles.length === 0) {
            let reason = data?.error;
            if (!reason && error?.context instanceof Response) {
                reason = await error.context.clone().json().then((body) => body?.error).catch(() => null);
            }
            candles = [];
            candleSeries.setData([]);
            renderIndicators();
            setStatus(reason ?? `Impossible de charger les cotations de ${symbol}.`);
            return;
        }
        candles = data.candles;
        candleSeries.setData(candles);
        renderIndicators();
        chart.timeScale().fitContent();
        setStatus('');
        renderTradeLines();
    };

    const removeTradeLines = () => {
        for (const line of tradeLines) candleSeries.removePriceLine(line.priceLine);
        tradeLines = [];
    };
    const addTradeLine = (definition) => {
        const priceLine = candleSeries.createPriceLine({
            price: definition.price,
            color: definition.color,
            lineWidth: 2,
            lineStyle: definition.kind === 'entry' || definition.kind === 'limit' ? LineStyle.Solid : LineStyle.Dashed,
            axisLabelVisible: true,
            title: definition.title
        });
        tradeLines.push({ ...definition, priceLine });
    };
    const renderTradeLines = () => {
        if (dragging) return;
        removeTradeLines();
        const { up, down } = settings.chart;
        for (const position of positions.filter((item) => item.symbol === symbol)) {
            addTradeLine({ kind: 'entry', owner: position, price: Number(position.entry_price), color: '#f2eef6', title: `Entrée ${position.leverage}× · glisser = TP/SL` });
            if (position.take_profit_price != null) addTradeLine({ kind: 'tp', owner: position, price: Number(position.take_profit_price), color: up, title: 'TP' });
            if (position.stop_loss_price != null) addTradeLine({ kind: 'sl', owner: position, price: Number(position.stop_loss_price), color: down, title: 'SL' });
        }
        if (draft?.symbol === symbol && draft.limit > 0) {
            addTradeLine({ kind: 'limit', owner: 'draft', price: draft.limit, color: '#8b5cf6', title: 'Ordre limite · glisser = TP/SL' });
            if (draft.tp > 0) addTradeLine({ kind: 'tp', owner: 'draft', price: draft.tp, color: up, title: 'TP (ordre)' });
            if (draft.sl > 0) addTradeLine({ kind: 'sl', owner: 'draft', price: draft.sl, color: down, title: 'SL (ordre)' });
        }
    };

    const localPoint = (event) => {
        const bounds = chartHost.getBoundingClientRect();
        return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const indexOfTime = (time) => {
        let low = 0;
        let high = candles.length - 1;
        while (low <= high) {
            const middle = (low + high) >> 1;
            if (candles[middle].time === time) return middle;
            if (candles[middle].time < time) low = middle + 1;
            else high = middle - 1;
        }
        return -1;
    };
    const pointFromLogical = (logical, price) => {
        const index = Math.max(0, Math.min(candles.length - 1, Math.round(logical)));
        return { time: candles[index]?.time, offset: Math.round(logical) - index, price };
    };
    const logicalOf = (point) => {
        const index = indexOfTime(point.time);
        return index < 0 ? null : index + (point.offset ?? 0);
    };
    const pointFromEvent = (event) => {
        const { x, y } = localPoint(event);
        const logical = chart.timeScale().coordinateToLogical(x);
        const price = candleSeries.coordinateToPrice(y);
        return logical == null || price == null || candles.length === 0 ? null : pointFromLogical(logical, price);
    };
    const toScreen = (point) => {
        const logical = logicalOf(point);
        if (logical == null) return null;
        const x = chart.timeScale().logicalToCoordinate(logical);
        const y = candleSeries.priceToCoordinate(point.price);
        return x == null || y == null ? null : { x, y };
    };

    const rangeProfile = (shape) => {
        const [first, last] = [logicalOf(shape.a), logicalOf(shape.b)].sort((left, right) => left - right);
        if (first == null || last == null) return null;
        const list = candles.slice(Math.max(0, Math.round(first)), Math.min(candles.length, Math.round(last) + 1));
        return computeProfile(list, shape.style.rows, shape.style.valueArea);
    };

    const handlesOf = (shape) => {
        const a = toScreen(shape.a);
        const b = shape.b && toScreen(shape.b);
        if (!a) return [];
        if (shape.type === 'hline') return [{ key: 'a', x: chartHost.clientWidth / 2, y: a.y }];
        if (!b) return [];
        if (shape.type === 'vprofile') {
            const profile = rangeProfile(shape);
            const middle = profile ? candleSeries.priceToCoordinate((profile.low + profile.high) / 2) : (a.y + b.y) / 2;
            return [{ key: 'a', x: a.x, y: middle ?? a.y }, { key: 'b', x: b.x, y: middle ?? b.y }];
        }
        return [{ key: 'a', ...a }, { key: 'b', ...b }];
    };

    const findTradeLineAt = (y) => {
        let closest = null;
        for (const line of tradeLines) {
            const lineY = candleSeries.priceToCoordinate(line.priceLine.options().price);
            const distance = lineY == null ? Infinity : Math.abs(lineY - y);
            if (distance <= HIT_TOLERANCE && (!closest || distance < closest.distance)) closest = { line, distance };
        }
        return closest?.line ?? null;
    };

    const hitDrawing = (point) => {
        if (!settings.drawingsVisible) return null;
        const width = chartHost.clientWidth;
        for (const shape of [...drawings()].reverse()) {
            const a = toScreen(shape.a);
            if (!a) continue;
            if (shape.type === 'hline' && Math.abs(point.y - a.y) <= HIT_TOLERANCE) return shape;
            const b = shape.b && toScreen(shape.b);
            if (!b) continue;
            const [left, right, top, bottom] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
            if (shape.type === 'trend') {
                const [start, end] = extendSegment(a, b, shape.style.extend, width);
                if (distanceToSegment(point, start, end) <= HIT_TOLERANCE) return shape;
            } else if (shape.type === 'vprofile') {
                const profile = rangeProfile(shape);
                const profileTop = profile && candleSeries.priceToCoordinate(profile.high);
                const profileBottom = profile && candleSeries.priceToCoordinate(profile.low);
                if (profileTop != null && point.x >= left - HIT_TOLERANCE && point.x <= right + HIT_TOLERANCE
                    && point.y >= profileTop - HIT_TOLERANCE && point.y <= profileBottom + HIT_TOLERANCE) {
                    return shape;
                }
            } else if (point.x >= left - HIT_TOLERANCE && point.x <= (shape.type === 'fib' && shape.style.extend ? width : right) + HIT_TOLERANCE
                && point.y >= top - HIT_TOLERANCE && point.y <= bottom + HIT_TOLERANCE) {
                return shape;
            }
        }
        return null;
    };

    const select = (shape) => {
        selected = shape;
        selectionGroup.hidden = !shape;
    };

    const openDrawingSettings = (shape) => openSettingsDialog({
        title: TOOL_DEFS[shape.type].label,
        params: TOOL_DEFS[shape.type].params,
        values: shape.style,
        onChange: () => writeDrawings(drawingsBySymbol),
        extraActions: [
            { label: 'Définir par défaut', run: () => { settings.tools[shape.type] = { ...shape.style }; persist(); } },
            { label: 'Supprimer', danger: true, run: () => deleteDrawing(shape) }
        ]
    });

    const deleteDrawing = (shape) => {
        drawingsBySymbol[symbol] = drawings().filter((item) => item !== shape);
        writeDrawings(drawingsBySymbol);
        if (selected === shape) select(null);
    };

    const roundPrice = (price) => Math.round(price * 100) / 100;

    const commitTradeDrag = () => {
        const { line, kind } = dragging;
        const price = roundPrice(line.priceLine.options().price);
        if (line.origin && Math.abs(price - line.origin) < line.origin * 0.001) return;
        if (line.owner === 'draft') {
            draft = { ...draft, [kind]: price };
            onDraftChange?.({ tp: draft.tp || null, sl: draft.sl || null });
            return;
        }
        const position = line.owner;
        const levels = { take_profit: position.take_profit_price ?? null, stop_loss: position.stop_loss_price ?? null };
        levels[kind === 'tp' ? 'take_profit' : 'stop_loss'] = price;
        position.take_profit_price = levels.take_profit;
        position.stop_loss_price = levels.stop_loss;
        onBracketsChange?.(position, levels);
    };

    const startDrag = (event, state) => {
        event.preventDefault();
        event.stopPropagation();
        chart.applyOptions({ handleScroll: false, handleScale: false });
        dragging = { ...state, pointerId: event.pointerId };
        chartHost.setPointerCapture(event.pointerId);
    };

    chartHost.addEventListener('pointerdown', (event) => {
        if (activeTool !== 'cursor' || event.button !== 0) return;
        const point = localPoint(event);
        const line = findTradeLineAt(point.y);
        if (line) {
            select(null);
            let target = line;
            if (line.kind === 'entry' || line.kind === 'limit') {
                const priceLine = candleSeries.createPriceLine({ price: line.price, color: '#8b5cf6', lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' });
                target = { ...line, origin: line.price, priceLine };
                tradeLines.push(target);
            }
            startDrag(event, { type: 'trade', line: target, kind: target.origin ? null : line.kind });
            return;
        }
        const handle = handleAt(point);
        if (handle) {
            startDrag(event, { type: 'handle', shape: selected, key: handle.key });
            return;
        }
        const shape = hitDrawing(point);
        select(shape);
        if (shape) {
            const start = pointFromEvent(event);
            if (start) startDrag(event, { type: 'drawing', shape, start, original: { a: { ...shape.a }, b: shape.b && { ...shape.b } } });
        }
    }, true);

    const handleAt = (point) => (selected && settings.drawingsVisible
        ? handlesOf(selected).find((handle) => Math.hypot(handle.x - point.x, handle.y - point.y) <= HIT_TOLERANCE + 2)
        : null);

    chartHost.addEventListener('pointermove', (event) => {
        const point = localPoint(event);
        if (!dragging) {
            if (activeTool === 'cursor') {
                const handle = handleAt(point);
                chartHost.style.cursor = handle
                    ? (selected.type === 'vprofile' ? 'ew-resize' : 'grab')
                    : findTradeLineAt(point.y) ? 'ns-resize' : hitDrawing(point) ? 'move' : '';
            }
            return;
        }
        if (dragging.type === 'handle') {
            const current = pointFromEvent(event);
            if (current) dragging.shape[dragging.key] = current;
            return;
        }
        if (dragging.type === 'drawing') {
            const current = pointFromEvent(event);
            if (!current) return;
            const deltaLogical = logicalOf(current) - logicalOf(dragging.start);
            const deltaPrice = current.price - dragging.start.price;
            const move = (original) => pointFromLogical(logicalOf(original) + deltaLogical, original.price + deltaPrice);
            dragging.shape.a = move(dragging.original.a);
            if (dragging.original.b) dragging.shape.b = move(dragging.original.b);
            return;
        }
        const price = candleSeries.coordinateToPrice(point.y);
        if (price == null || price <= 0) return;
        const { line } = dragging;
        if (line.origin) dragging.kind = price > line.origin ? 'tp' : 'sl';
        line.priceLine.applyOptions({
            price,
            color: dragging.kind === 'tp' ? settings.chart.up : settings.chart.down,
            title: `${dragging.kind.toUpperCase()} ${roundPrice(price)}`
        });
    });

    const endDrag = () => {
        if (!dragging) return;
        chart.applyOptions({ handleScroll: true, handleScale: true });
        if (chartHost.hasPointerCapture(dragging.pointerId)) chartHost.releasePointerCapture(dragging.pointerId);
        const finished = dragging;
        dragging = null;
        if (finished.type === 'drawing' || finished.type === 'handle') writeDrawings(drawingsBySymbol);
        else {
            dragging = finished;
            if (finished.kind) commitTradeDrag();
            dragging = null;
            renderTradeLines();
        }
    };
    chartHost.addEventListener('pointerup', endDrag);
    chartHost.addEventListener('pointercancel', endDrag);
    chartHost.addEventListener('dblclick', (event) => {
        const shape = hitDrawing(localPoint(event));
        if (shape) openDrawingSettings(shape);
    });

    overlay.addEventListener('pointermove', (event) => {
        hoverPoint = pointFromEvent(event);
    });
    let pressStart = null;
    overlay.addEventListener('pointerdown', (event) => {
        const point = pointFromEvent(event);
        if (!point || event.button !== 0) return;
        if (activeTool !== 'hline' && !pendingPoint) {
            pendingPoint = point;
            pressStart = localPoint(event);
            overlay.setPointerCapture(event.pointerId);
            return;
        }
        finishDrawing(point);
    });
    overlay.addEventListener('pointerup', (event) => {
        if (!pressStart || !pendingPoint) return;
        const end = localPoint(event);
        const moved = Math.hypot(end.x - pressStart.x, end.y - pressStart.y) > 6;
        pressStart = null;
        const point = pointFromEvent(event);
        if (moved && point) finishDrawing(point);
    });

    const finishDrawing = (point) => {
        const shape = { type: activeTool, a: activeTool === 'hline' ? point : pendingPoint, b: activeTool === 'hline' ? null : point, style: { ...settings.tools[activeTool] } };
        pendingPoint = null;
        pressStart = null;
        drawings().push(shape);
        writeDrawings(drawingsBySymbol);
        settings.drawingsVisible = true;
        persist();
        updateVisibilityButton();
        setTool('cursor');
        select(shape);
    };
    document.addEventListener('keydown', (event) => {
        if (event.target.closest?.('input, select, textarea, dialog')) return;
        if (event.key === 'Escape') {
            if (pendingPoint) pendingPoint = null;
            else setTool('cursor');
            select(null);
        }
        if ((event.key === 'Delete' || event.key === 'Backspace') && selected) deleteDrawing(selected);
    });

    const strokeLine = (from, to, style) => {
        context.setLineDash(DASHES[style.style] ?? []);
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
        context.setLineDash([]);
    };

    const extendSegment = (a, b, extend, width) => {
        if (!extend || extend === 'none' || a.x === b.x) return [a, b];
        const slope = (b.y - a.y) / (b.x - a.x);
        const [left, right] = a.x < b.x ? [a, b] : [b, a];
        const end = { x: width, y: right.y + slope * (width - right.x) };
        const start = extend === 'both' ? { x: 0, y: left.y - slope * left.x } : left;
        return [start, end];
    };

    const drawVolumeProfile = (width, height) => {
        const config = settings.indicators.volumeProfile;
        const range = chart.timeScale().getVisibleLogicalRange();
        if (!range || candles.length === 0) return;
        const profile = computeProfile(candles.slice(Math.max(0, Math.floor(range.from)), Math.min(candles.length, Math.ceil(range.to) + 1)), config.rows, config.valueArea);
        if (!profile) return;
        const { low, step, buckets, maxVolume, pocIndex, inValueArea } = profile;

        const scaleWidth = chart.priceScale('right').width() || 0;
        const plotWidth = width - scaleWidth;
        const maxWidth = plotWidth * (config.width / 100);
        buckets.forEach((bucket, row) => {
            const top = candleSeries.priceToCoordinate(low + (row + 1) * step);
            const bottom = candleSeries.priceToCoordinate(low + row * step);
            if (top == null || bottom == null || bottom < 0 || top > height) return;
            const barHeight = Math.max(1, bottom - top - 1);
            const upWidth = (bucket.up / maxVolume) * maxWidth;
            const downWidth = (bucket.down / maxVolume) * maxWidth;
            const alpha = Math.min(1, config.opacity * (inValueArea.has(row) ? 1.6 : 0.8));
            const start = config.side === 'right' ? plotWidth - 4 - upWidth - downWidth : 4;
            context.fillStyle = hexToRgba(config.upColor, alpha);
            context.fillRect(start, top, upWidth, barHeight);
            context.fillStyle = hexToRgba(config.downColor, alpha);
            context.fillRect(start + upWidth, top, downWidth, barHeight);
        });
        if (config.showPoc) {
            const pocY = candleSeries.priceToCoordinate(low + (pocIndex + 0.5) * step);
            if (pocY != null) {
                context.strokeStyle = config.pocColor;
                context.lineWidth = 1;
                strokeLine({ x: 0, y: pocY }, { x: plotWidth, y: pocY }, { style: 'dashed' });
                context.fillStyle = config.pocColor;
                context.fillText('POC', config.side === 'right' ? 6 : plotWidth - 30, pocY - 4);
            }
        }
    };

    const drawBollingerFill = () => {
        const config = settings.indicators.bollinger;
        if (!bands || !config.fill) return;
        const timeScale = chart.timeScale();
        const upper = bands.upper.map((point) => ({ x: timeScale.timeToCoordinate(point.time), y: candleSeries.priceToCoordinate(point.value) })).filter((point) => point.x != null && point.y != null);
        const lower = bands.lower.map((point) => ({ x: timeScale.timeToCoordinate(point.time), y: candleSeries.priceToCoordinate(point.value) })).filter((point) => point.x != null && point.y != null);
        if (upper.length < 2) return;
        context.beginPath();
        upper.forEach((point, index) => (index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y)));
        [...lower].reverse().forEach((point) => context.lineTo(point.x, point.y));
        context.closePath();
        context.fillStyle = hexToRgba(config.color, config.fillOpacity);
        context.fill();
    };

    const drawRangeProfile = (shape, a, b, width) => {
        const style = shape.style;
        const profile = rangeProfile(shape);
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        if (!profile) return;
        const top = candleSeries.priceToCoordinate(profile.high);
        const bottom = candleSeries.priceToCoordinate(profile.low);
        if (top == null || bottom == null) return;
        context.fillStyle = hexToRgba(style.color, 0.06);
        context.fillRect(left, top, right - left, bottom - top);
        context.strokeStyle = hexToRgba(style.color, 0.6);
        context.lineWidth = 1;
        strokeLine({ x: left, y: top }, { x: left, y: bottom }, { style: 'solid' });
        strokeLine({ x: right, y: top }, { x: right, y: bottom }, { style: 'solid' });

        const maxWidth = (right - left) * (style.width / 100);
        profile.buckets.forEach((bucket, row) => {
            const rowTop = candleSeries.priceToCoordinate(profile.low + (row + 1) * profile.step);
            const rowBottom = candleSeries.priceToCoordinate(profile.low + row * profile.step);
            if (rowTop == null || rowBottom == null) return;
            const alpha = Math.min(1, style.opacity * (profile.inValueArea.has(row) ? 1.6 : 0.8));
            const upWidth = (bucket.up / profile.maxVolume) * maxWidth;
            const downWidth = (bucket.down / profile.maxVolume) * maxWidth;
            const barHeight = Math.max(1, rowBottom - rowTop - 1);
            context.fillStyle = hexToRgba(style.upColor, alpha);
            context.fillRect(left, rowTop, upWidth, barHeight);
            context.fillStyle = hexToRgba(style.downColor, alpha);
            context.fillRect(left + upWidth, rowTop, downWidth, barHeight);
        });

        const levelLine = (price, color, label, extend) => {
            const y = candleSeries.priceToCoordinate(price);
            if (y == null) return;
            context.strokeStyle = color;
            strokeLine({ x: left, y }, { x: extend ? width : right, y }, { style: label === 'POC' ? 'solid' : 'dashed' });
            context.fillStyle = color;
            context.fillText(`${label} ${price.toFixed(2)}`, right + 4, y + 4);
        };
        if (style.showValueArea) {
            levelLine(profile.vah, hexToRgba(style.color, 0.9), 'VAH', false);
            levelLine(profile.val, hexToRgba(style.color, 0.9), 'VAL', false);
        }
        if (style.showPoc) levelLine(profile.poc, style.pocColor, 'POC', style.extendPoc);
    };

    const drawShape = (shape, width, isSelected) => {
        const style = shape.style;
        const a = toScreen(shape.a);
        if (!a) return;
        context.strokeStyle = style.color;
        context.fillStyle = style.color;
        context.lineWidth = style.width;
        if (shape.type === 'hline') {
            strokeLine({ x: 0, y: a.y }, { x: width, y: a.y }, style);
            if (style.showPrice) context.fillText(shape.a.price.toFixed(2), 6, a.y - 4);
        } else {
            const b = toScreen(shape.b);
            if (!b) return;
            if (shape.type === 'trend') {
                const [start, end] = extendSegment(a, b, style.extend, width);
                strokeLine(start, end, style);
            } else if (shape.type === 'rect') {
                context.fillStyle = hexToRgba(style.color, style.fillOpacity);
                context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
                context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
            } else if (shape.type === 'fib') {
                const left = Math.min(a.x, b.x);
                const right = style.extend ? width : Math.max(a.x, b.x);
                const levels = parseFibLevels(style.levels).sort((first, second) => first - second);
                let previousY = null;
                levels.forEach((level, index) => {
                    const price = shape.b.price + (shape.a.price - shape.b.price) * level;
                    const y = candleSeries.priceToCoordinate(price);
                    if (y == null) return;
                    const levelColor = Math.abs(level - 0.618) < 1e-6 ? style.keyColor : style.color;
                    if (style.fill && previousY != null) {
                        context.fillStyle = hexToRgba(levelColor, index % 2 ? 0.08 : 0.04);
                        context.fillRect(left, previousY, right - left, y - previousY);
                    }
                    context.strokeStyle = levelColor;
                    strokeLine({ x: left, y }, { x: right, y }, { style: 'solid' });
                    context.fillStyle = levelColor;
                    context.fillText(style.showPrices ? `${level} (${price.toFixed(2)})` : String(level), left + 4, y - 3);
                    previousY = y;
                });
                context.strokeStyle = hexToRgba(style.color, 0.5);
                strokeLine(a, b, { style: 'dashed' });
            } else if (shape.type === 'vprofile') {
                drawRangeProfile(shape, a, b, width);
            }
        }
        if (isSelected) {
            context.fillStyle = '#15111b';
            context.strokeStyle = '#a78bfa';
            context.lineWidth = 2;
            for (const handle of handlesOf(shape)) {
                context.beginPath();
                context.arc(handle.x, handle.y, 4.5, 0, Math.PI * 2);
                context.fill();
                context.stroke();
            }
        }
    };

    const drawOverlay = () => {
        const ratio = window.devicePixelRatio || 1;
        const width = chartHost.clientWidth;
        const height = chartHost.clientHeight;
        if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio)) {
            overlay.width = Math.round(width * ratio);
            overlay.height = Math.round(height * ratio);
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        context.font = '11px Inter, system-ui, sans-serif';
        drawBollingerFill();
        if (settings.indicators.volumeProfile.enabled) drawVolumeProfile(width, height);
        if (settings.drawingsVisible) {
            for (const shape of drawings()) drawShape(shape, width, shape === selected);
        }
        if (pendingPoint && hoverPoint) drawShape({ type: activeTool, a: pendingPoint, b: hoverPoint, style: settings.tools[activeTool] }, width, false);
        requestAnimationFrame(drawOverlay);
    };

    const setTool = (tool) => {
        activeTool = tool;
        pendingPoint = null;
        overlay.style.pointerEvents = tool === 'cursor' ? 'none' : 'auto';
        overlay.style.cursor = tool === 'cursor' ? '' : 'crosshair';
        container.querySelectorAll('[data-tool]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
    };

    const updateVisibilityButton = () => {
        visibilityButton.setAttribute('aria-pressed', String(!settings.drawingsVisible));
        visibilityButton.textContent = settings.drawingsVisible ? 'Masquer' : 'Afficher';
    };

    const symbolInput = container.querySelector('[data-chart-symbol]');
    container.querySelector('[data-chart-symbol-form]').addEventListener('submit', (event) => {
        event.preventDefault();
        const next = symbolInput.value.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9.:/-]{0,19}$/.test(next)) return;
        symbol = next;
        symbolInput.value = next;
        select(null);
        onSymbolChange?.(symbol);
        loadCandles();
    });
    container.querySelector('[data-chart-interval]').addEventListener('change', (event) => {
        interval = event.target.value;
        loadCandles();
    });
    container.querySelectorAll('[data-tool]').forEach((button) => {
        button.addEventListener('click', () => setTool(button.dataset.tool));
        if (TOOL_DEFS[button.dataset.tool]) {
            button.addEventListener('contextmenu', (event) => {
                event.preventDefault();
                const type = button.dataset.tool;
                openSettingsDialog({ title: `${TOOL_DEFS[type].label} · par défaut`, params: TOOL_DEFS[type].params, values: settings.tools[type], onChange: persist });
            });
        }
    });
    container.querySelector('[data-tool-defaults]').addEventListener('click', () => {
        const type = TOOL_DEFS[activeTool] ? activeTool : 'trend';
        openSettingsDialog({ title: `${TOOL_DEFS[type].label} · par défaut`, params: TOOL_DEFS[type].params, values: settings.tools[type], onChange: persist });
    });
    visibilityButton.addEventListener('click', () => {
        settings.drawingsVisible = !settings.drawingsVisible;
        persist();
        updateVisibilityButton();
        if (!settings.drawingsVisible) select(null);
    });
    container.querySelector('[data-clear-drawings]').addEventListener('click', () => {
        drawingsBySymbol[symbol] = [];
        writeDrawings(drawingsBySymbol);
        select(null);
    });
    container.querySelector('[data-edit-selection]').addEventListener('click', () => selected && openDrawingSettings(selected));
    container.querySelector('[data-delete-selection]').addEventListener('click', () => selected && deleteDrawing(selected));
    container.querySelector('[data-chart-settings]').addEventListener('click', () => openSettingsDialog({
        title: CHART_DEF.label,
        params: CHART_DEF.params,
        values: settings.chart,
        onChange: () => {
            persist();
            applyChartSettings();
        }
    }));
    document.addEventListener('click', (event) => {
        for (const menu of container.querySelectorAll('.chart-menu[open]')) {
            if (!menu.contains(event.target) && !event.target.closest('dialog')) menu.open = false;
        }
    });

    select(null);
    setTool('cursor');
    updateVisibilityButton();
    renderIndicatorList();
    applyChartSettings();
    requestAnimationFrame(drawOverlay);
    loadCandles();

    return {
        get symbol() {
            return symbol;
        },
        get lastPrice() {
            return candles.at(-1)?.close ?? null;
        },
        setPositions(nextPositions) {
            positions = nextPositions;
            renderTradeLines();
        },
        setDraft(nextDraft) {
            draft = nextDraft;
            renderTradeLines();
        }
    };
};
