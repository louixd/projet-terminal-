// Tradio's own chart engine: candles, bars, lines, areas and histograms drawn on a single canvas,
// with panes, a time scale, price scales, a crosshair, price lines and markers.
//
// It exposes the same small set of functions that js/market-chart.js uses from Lightweight Charts
// (createChart, addSeries, timeScale(), priceScale(), series.priceToCoordinate…), so the page can run
// on either engine without any other change.

export const CrosshairMode = { Normal: 0, Magnet: 1 };
export const LineStyle = { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3, SparseDotted: 4 };
export const CandlestickSeries = 'candlestick';
export const BarSeries = 'bar';
export const LineSeries = 'line';
export const AreaSeries = 'area';
export const HistogramSeries = 'histogram';

const DASHES = { 0: [], 1: [2, 3], 2: [6, 4], 3: [10, 6], 4: [2, 8] };
const TIME_AXIS = 26;
const MIN_AXIS = 62;
const FONT = '11px "Nunito", system-ui, sans-serif';

const DEFAULTS = {
    candlestick: { upColor: '#34d399', downColor: '#f87171', borderUpColor: '#34d399', borderDownColor: '#f87171', wickUpColor: '#34d399', wickDownColor: '#f87171' },
    bar: { upColor: '#34d399', downColor: '#f87171' },
    line: { color: '#8b5cf6', lineWidth: 2, lineStyle: 0 },
    area: { lineColor: '#8b5cf6', lineWidth: 2, topColor: 'rgba(139, 92, 246, 0.3)', bottomColor: 'rgba(139, 92, 246, 0)' },
    histogram: { color: '#8b5cf6' }
};

const niceStep = (range, target) => {
    const raw = range / Math.max(1, target);
    const power = 10 ** Math.floor(Math.log10(raw || 1));
    const ratio = raw / power;
    return (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 2.5 ? 2.5 : ratio <= 5 ? 5 : 10) * power;
};
const formatPrice = (value, step = 0) => {
    const magnitude = Math.abs(value);
    // Very small prices (some cryptos trade far below a cent) keep four significant digits.
    const digits = step > 0 && step < 1 ? Math.min(12, Math.ceil(-Math.log10(step)) + (step < 0.01 ? 1 : 0)) : magnitude >= 10 ? 2 : magnitude >= 1 ? 4 : magnitude > 0 ? Math.min(12, Math.ceil(-Math.log10(magnitude)) + 3) : 2;
    return value.toFixed(Math.max(2, digits));
};
const formatVolume = (value) => (Math.abs(value) >= 1e9 ? `${(value / 1e9).toFixed(2)}B` : Math.abs(value) >= 1e6 ? `${(value / 1e6).toFixed(2)}M` : Math.abs(value) >= 1e3 ? `${(value / 1e3).toFixed(2)}K` : value.toFixed(2));
const lowerBound = (list, value) => {
    let low = 0;
    let high = list.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle] < value) low = middle + 1;
        else high = middle;
    }
    return low;
};

export const createChart = (host, initialOptions = {}) => {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
    host.append(canvas);
    const context = canvas.getContext('2d');

    const options = {
        layout: { background: { type: 'solid', color: '#15111b' }, textColor: '#aaa1b3' },
        grid: { vertLines: { color: 'rgba(148, 163, 184, 0.12)' }, horzLines: { color: 'rgba(148, 163, 184, 0.12)' } },
        crosshair: { mode: CrosshairMode.Normal },
        localization: { timeFormatter: (time) => new Date(time * 1000).toISOString().slice(0, 16).replace('T', ' ') },
        timeScale: { rightOffset: 0, minBarSpacing: 0.5, tickMarkFormatter: null },
        handleScroll: true,
        handleScale: true
    };
    const merge = (target, source) => {
        for (const [key, value] of Object.entries(source ?? {})) {
            if (value && typeof value === 'object' && !Array.isArray(value) && typeof target[key] === 'object' && target[key] !== null) merge(target[key], value);
            else target[key] = value;
        }
    };
    merge(options, initialOptions);

    let width = 0;
    let height = 0;
    let axisWidth = MIN_AXIS;
    let barSpacing = 6;
    let rightEdge = 0;
    let times = [];
    let timeIndex = new Map();
    let stamp = 0;
    let dirty = true;
    let layoutDirty = true;
    let frame = 0;
    let crosshair = null;
    let destroyed = false;
    const seriesList = [];
    const panes = [{ stretch: 1, top: 0, height: 0, scales: new Map() }];
    const scaleOptions = new Map([['right', { scaleMargins: { top: 0.12, bottom: 0.1 }, mode: 0 }]]);
    const crosshairListeners = new Set();
    const rangeListeners = new Set();

    const plotWidth = () => Math.max(1, width - axisWidth);
    const plotHeight = () => Math.max(1, height - TIME_AXIS);
    const xOf = (logical) => plotWidth() - (rightEdge - logical) * barSpacing;
    const logicalAt = (x) => rightEdge - (plotWidth() - x) / barSpacing;
    const visibleRange = () => ({ from: rightEdge - plotWidth() / barSpacing, to: rightEdge });
    const defaultRightEdge = () => times.length - 0.5 + (options.timeScale.rightOffset ?? 0);

    const invalidate = (layout = true) => {
        // Scrolling never leaves the data entirely: a few candles always stay on screen.
        if (times.length && width > 0) {
            const span = plotWidth() / barSpacing;
            rightEdge = Math.min(times.length - 1 + span - 3, Math.max(3, rightEdge));
        }
        dirty = true;
        if (layout) layoutDirty = true;
        if (!frame && !destroyed) frame = requestAnimationFrame(render);
    };
    // Listeners are told on the next frame, once the caller has finished updating the chart.
    let rangeNotice = 0;
    const notifyRange = () => {
        if (rangeNotice) return;
        rangeNotice = requestAnimationFrame(() => {
            rangeNotice = 0;
            const range = times.length ? visibleRange() : null;
            rangeListeners.forEach((listener) => listener(range));
        });
    };

    // ── Series ──
    const isOhlc = (series) => series.type === 'candlestick' || series.type === 'bar';
    const primary = () => seriesList.find((series) => series.type === 'candlestick' && series.points.length) ?? seriesList.reduce((best, series) => (!best || series.points.length > best.points.length ? series : best), null);
    const rebuildTimes = () => {
        const source = primary();
        times = source ? source.points.map((point) => point.time) : [];
        timeIndex = new Map(times.map((time, index) => [time, index]));
        stamp += 1;
    };
    // Each series keeps, for every point, its position on the shared time axis.
    const indexOf = (series) => {
        if (series.stamp !== stamp) {
            series.index = new Int32Array(series.points.length);
            for (let position = 0; position < series.points.length; position += 1) series.index[position] = timeIndex.get(series.points[position].time) ?? -1;
            series.stamp = stamp;
        }
        return series.index;
    };
    const scaleOf = (series) => {
        const pane = panes[series.pane];
        const id = series.options.priceScaleId || 'right';
        if (!pane.scales.has(id)) pane.scales.set(id, { min: 0, max: 1 });
        return pane.scales.get(id);
    };
    const scaleConfig = (series) => {
        const id = series.options.priceScaleId || 'right';
        if (id === 'right' && series.pane > 0) return { scaleMargins: { top: 0.12, bottom: 0.1 }, mode: 0 };
        return scaleOptions.get(id) ?? { scaleMargins: { top: 0.12, bottom: 0.1 }, mode: 0 };
    };
    const transform = (value, mode) => (mode === 1 ? Math.log(Math.max(value, 1e-9)) : value);

    const computeLayout = () => {
        if (!layoutDirty) return;
        layoutDirty = false;
        const total = panes.reduce((sum, pane) => sum + pane.stretch, 0);
        let top = 0;
        panes.forEach((pane, index) => {
            pane.top = top;
            pane.height = index === panes.length - 1 ? plotHeight() - top : Math.round((plotHeight() * pane.stretch) / total);
            top += pane.height;
            pane.scales.forEach((scale) => {
                scale.min = Infinity;
                scale.max = -Infinity;
            });
        });
        const range = visibleRange();
        const from = Math.floor(range.from);
        const to = Math.ceil(range.to);
        for (const series of seriesList) {
            // Same meaning as in Lightweight Charts: such a series never stretches the price scale.
            if (series.points.length === 0 || typeof series.options.autoscaleInfoProvider === 'function') continue;
            const scale = scaleOf(series);
            const index = indexOf(series);
            const start = lowerBound(index, from);
            for (let position = start; position < series.points.length && index[position] <= to; position += 1) {
                if (index[position] < 0) continue;
                const point = series.points[position];
                if (isOhlc(series)) {
                    if (point.low < scale.min) scale.min = point.low;
                    if (point.high > scale.max) scale.max = point.high;
                } else {
                    if (point.value < scale.min) scale.min = point.value;
                    if (point.value > scale.max) scale.max = point.value;
                }
            }
            if (series.type === 'histogram') {
                scale.min = Math.min(scale.min, 0);
                scale.max = Math.max(scale.max, 0);
            }
        }
        panes.forEach((pane) => {
            const right = pane.scales.get('right');
            if (pane.manual && right) {
                right.min = pane.manual.min;
                right.max = pane.manual.max;
            }
        });
        panes.forEach((pane) => pane.scales.forEach((scale) => {
            if (!Number.isFinite(scale.min) || !Number.isFinite(scale.max)) {
                scale.min = 0;
                scale.max = 1;
            } else if (scale.min === scale.max) {
                const pad = Math.abs(scale.min) * 0.01 || 1;
                scale.min -= pad;
                scale.max += pad;
            }
        }));
    };

    const yOf = (series, value) => {
        computeLayout();
        const pane = panes[series.pane];
        const scale = scaleOf(series);
        const config = scaleConfig(series);
        const top = pane.height * (config.scaleMargins?.top ?? 0.12);
        const usable = Math.max(1, pane.height * (1 - (config.scaleMargins?.top ?? 0.12) - (config.scaleMargins?.bottom ?? 0.1)));
        const low = transform(scale.min, config.mode);
        const high = transform(scale.max, config.mode);
        return top + ((high - transform(value, config.mode)) / (high - low || 1)) * usable;
    };
    const valueAt = (series, y) => {
        computeLayout();
        const pane = panes[series.pane];
        const scale = scaleOf(series);
        const config = scaleConfig(series);
        const top = pane.height * (config.scaleMargins?.top ?? 0.12);
        const usable = Math.max(1, pane.height * (1 - (config.scaleMargins?.top ?? 0.12) - (config.scaleMargins?.bottom ?? 0.1)));
        const low = transform(scale.min, config.mode);
        const high = transform(scale.max, config.mode);
        const transformed = high - ((y - top) / usable) * (high - low);
        return config.mode === 1 ? Math.exp(transformed) : transformed;
    };

    const dropEmptyPanes = () => {
        for (let index = panes.length - 1; index > 0; index -= 1) {
            if (!seriesList.some((series) => series.pane === index)) {
                panes.splice(index, 1);
                seriesList.forEach((series) => {
                    if (series.pane > index) series.pane -= 1;
                });
            }
        }
    };

    const makeSeries = (type, seriesOptions, paneIndex) => {
        while (panes.length <= paneIndex) panes.push({ stretch: 1, top: 0, height: 0, scales: new Map() });
        const series = { type, pane: paneIndex, points: [], index: new Int32Array(0), stamp: -1, priceLines: [], markers: [], options: { priceLineVisible: true, lastValueVisible: true, ...DEFAULTS[type], ...seriesOptions } };
        const normalise = (point) => (isOhlc(series)
            ? { time: point.time, open: point.open, high: point.high, low: point.low, close: point.close }
            : { time: point.time, value: point.value, color: point.color });
        series.api = {
            seriesType: () => type,
            options: () => series.options,
            applyOptions(next) {
                Object.assign(series.options, next);
                invalidate();
            },
            setData(data) {
                series.points = data.filter((point) => point && point.time != null && (isOhlc(series) ? Number.isFinite(point.close) : Number.isFinite(point.value))).map(normalise);
                series.stamp = -1;
                const wasEmpty = times.length === 0;
                if (primary() === series || times.length === 0) {
                    const previous = times.length;
                    rebuildTimes();
                    if (wasEmpty || previous === 0) rightEdge = defaultRightEdge();
                }
                invalidate();
            },
            update(point) {
                const next = normalise(point);
                const last = series.points.at(-1);
                if (last && last.time === next.time) series.points[series.points.length - 1] = next;
                else if (!last || next.time > last.time) {
                    series.points.push(next);
                    if (primary() === series && !timeIndex.has(next.time)) {
                        const following = rightEdge >= times.length - 1;
                        timeIndex.set(next.time, times.length);
                        times.push(next.time);
                        stamp += 1;
                        if (following) rightEdge += 1;
                    }
                }
                series.stamp = -1;
                invalidate();
            },
            priceToCoordinate: (price) => (Number.isFinite(price) ? yOf(series, price) : null),
            coordinateToPrice: (y) => (Number.isFinite(y) ? valueAt(series, y) : null),
            createPriceLine(lineOptions) {
                const line = { options: { color: '#aaa1b3', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '', ...lineOptions } };
                line.api = {
                    options: () => line.options,
                    applyOptions(next) {
                        Object.assign(line.options, next);
                        invalidate(false);
                    }
                };
                series.priceLines.push(line);
                invalidate(false);
                return line.api;
            },
            removePriceLine(api) {
                series.priceLines = series.priceLines.filter((line) => line.api !== api);
                invalidate(false);
            }
        };
        series.api.__series = series;
        seriesList.push(series);
        invalidate();
        return series.api;
    };

    // ── Drawing ──
    const ratio = () => window.devicePixelRatio || 1;
    const resize = () => {
        const bounds = host.getBoundingClientRect();
        const keepRight = width > 0 ? width : null;
        width = Math.max(1, Math.round(bounds.width));
        height = Math.max(1, Math.round(bounds.height));
        canvas.width = Math.round(width * ratio());
        canvas.height = Math.round(height * ratio());
        if (keepRight == null && times.length) rightEdge = defaultRightEdge();
        invalidate();
    };

    const visibleSpan = (series) => {
        const range = visibleRange();
        const index = indexOf(series);
        const start = Math.max(0, lowerBound(index, Math.floor(range.from) - 1));
        const end = Math.ceil(range.to) + 1;
        return { index, start, end };
    };

    const drawOhlc = (series) => {
        const { index, start, end } = visibleSpan(series);
        const options_ = series.options;
        const body = Math.max(1, Math.floor(barSpacing * 0.78));
        const half = body / 2;
        // Zoomed far out, several candles share a pixel: merge them so the cost stays bounded.
        const stride = barSpacing < 0.5 ? Math.ceil(0.5 / barSpacing) : 1;
        for (let position = start; position < series.points.length && index[position] <= end; position += stride) {
            if (index[position] < 0) continue;
            let point = series.points[position];
            if (stride > 1) {
                const last = Math.min(series.points.length, position + stride);
                let high = point.high;
                let low = point.low;
                for (let inner = position + 1; inner < last; inner += 1) {
                    if (series.points[inner].high > high) high = series.points[inner].high;
                    if (series.points[inner].low < low) low = series.points[inner].low;
                }
                point = { open: point.open, close: series.points[last - 1].close, high, low };
            }
            const x = Math.round(xOf(index[position]));
            const rising = point.close >= point.open;
            const openY = yOf(series, point.open);
            const closeY = yOf(series, point.close);
            const highY = yOf(series, point.high);
            const lowY = yOf(series, point.low);
            if (series.type === 'bar') {
                context.strokeStyle = rising ? options_.upColor : options_.downColor;
                context.lineWidth = 1;
                context.beginPath();
                context.moveTo(x + 0.5, highY);
                context.lineTo(x + 0.5, lowY);
                context.moveTo(x - half, openY);
                context.lineTo(x + 0.5, openY);
                context.moveTo(x + 0.5, closeY);
                context.lineTo(x + half + 1, closeY);
                context.stroke();
                continue;
            }
            context.fillStyle = rising ? options_.wickUpColor : options_.wickDownColor;
            context.fillRect(x, highY, 1, Math.max(1, lowY - highY));
            const top = Math.min(openY, closeY);
            const size = Math.max(1, Math.abs(closeY - openY));
            if (body <= 2) {
                context.fillStyle = rising ? options_.borderUpColor : options_.borderDownColor;
                context.fillRect(x - Math.floor(half), top, body, size);
                continue;
            }
            const left = x - Math.floor(half);
            context.fillStyle = rising ? options_.upColor : options_.downColor;
            context.fillRect(left, top, body, size);
            context.strokeStyle = rising ? options_.borderUpColor : options_.borderDownColor;
            context.lineWidth = 1;
            context.strokeRect(left + 0.5, top + 0.5, body - 1, Math.max(0, size - 1));
        }
    };

    const drawLine = (series) => {
        const { index, start, end } = visibleSpan(series);
        const options_ = series.options;
        const pane = panes[series.pane];
        const path = new Path2D();
        const coloured = [];
        let first = null;
        let last = null;
        // One point before and one after the visible range are included, so a line entering or leaving the
        // screen is still drawn (a two-point horizontal line would otherwise disappear).
        for (let position = Math.max(0, start - 1); position < series.points.length; position += 1) {
            if (index[position] < 0) continue;
            const x = xOf(index[position]);
            const y = yOf(series, series.points[position].value);
            const beyond = index[position] > end;
            if (beyond && !first) break;
            if (!first) {
                path.moveTo(x, y);
                first = { x, y };
            } else path.lineTo(x, y);
            last = { x, y };
            coloured.push({ x, y, color: series.points[position].color });
            if (beyond) break;
        }
        if (!first) return;
        if (series.type === 'area') {
            const fill = new Path2D(path);
            fill.lineTo(last.x, pane.height);
            fill.lineTo(first.x, pane.height);
            fill.closePath();
            const gradient = context.createLinearGradient(0, 0, 0, pane.height);
            gradient.addColorStop(0, options_.topColor);
            gradient.addColorStop(1, options_.bottomColor);
            context.fillStyle = gradient;
            context.fill(fill);
        }
        context.strokeStyle = series.type === 'area' ? options_.lineColor : options_.color;
        context.lineWidth = options_.lineWidth ?? 2;
        context.setLineDash(DASHES[options_.lineStyle ?? 0] ?? []);
        context.lineJoin = 'round';
        if (series.type !== 'area' && coloured.some((point) => point.color)) {
            // Each segment takes the colour of the point it reaches.
            for (let position = 1; position < coloured.length; position += 1) {
                context.strokeStyle = coloured[position].color ?? options_.color;
                context.beginPath();
                context.moveTo(coloured[position - 1].x, coloured[position - 1].y);
                context.lineTo(coloured[position].x, coloured[position].y);
                context.stroke();
            }
        } else context.stroke(path);
        context.setLineDash([]);
    };

    const drawHistogram = (series) => {
        const { index, start, end } = visibleSpan(series);
        const zero = yOf(series, 0);
        const body = Math.max(1, Math.floor(barSpacing * 0.78));
        for (let position = start; position < series.points.length && index[position] <= end; position += 1) {
            if (index[position] < 0) continue;
            const point = series.points[position];
            const y = yOf(series, point.value);
            context.fillStyle = point.color ?? series.options.color;
            context.fillRect(Math.round(xOf(index[position])) - Math.floor(body / 2), Math.min(y, zero), body, Math.max(1, Math.abs(zero - y)));
        }
    };

    const lastValueColor = (series) => {
        const point = series.points.at(-1);
        if (!point) return '#aaa1b3';
        if (isOhlc(series)) {
            const rising = point.close >= point.open;
            const tone = series.type === 'bar' ? (rising ? series.options.upColor : series.options.downColor) : (rising ? series.options.borderUpColor : series.options.borderDownColor);
            return /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(tone) ? null : tone;
        }
        return series.type === 'area' ? series.options.lineColor : point.color ?? series.options.color;
    };

    const axisLabel = (y, text, background, paneTop) => {
        const labelY = Math.max(paneTop + 9, y);
        context.fillStyle = background;
        context.fillRect(plotWidth(), labelY - 9, axisWidth, 18);
        context.fillStyle = '#ffffff';
        context.fillText(text, plotWidth() + 6, labelY + 4);
    };

    const paintBackground = (x, y, w, h) => {
        const background = options.layout.background;
        if (background.type === 'gradient') {
            const gradient = context.createLinearGradient(0, 0, 0, height);
            gradient.addColorStop(0, background.topColor);
            gradient.addColorStop(1, background.bottomColor);
            context.fillStyle = gradient;
        } else context.fillStyle = background.color;
        context.fillRect(x, y, w, h);
    };

    // In percentage mode every price label reads as a change from the first visible candle.
    const percentOf = (pane, value) => {
        const base = pane.percentBase && (pane.percentBase.close ?? pane.percentBase.value);
        return base ? `${value >= base ? '+' : ''}${((value / base - 1) * 100).toFixed(2).replace('.', ',')} %` : null;
    };
    const tickKind = (time, previous) => {
        if (options.timeScale.tickKindOf) return options.timeScale.tickKindOf(time, previous);
        if (previous == null) return 2;
        const a = new Date(time * 1000);
        const b = new Date(previous * 1000);
        if (a.getUTCFullYear() !== b.getUTCFullYear()) return 0;
        if (a.getUTCMonth() !== b.getUTCMonth()) return 1;
        if (a.getUTCDate() !== b.getUTCDate()) return 2;
        return 3;
    };
    const tickLabel = (time, kind) => {
        if (options.timeScale.tickMarkFormatter) return options.timeScale.tickMarkFormatter(time, kind);
        const date = new Date(time * 1000).toISOString();
        return kind === 0 ? date.slice(0, 4) : kind === 1 ? date.slice(0, 7) : kind === 2 ? date.slice(5, 10) : date.slice(11, 16);
    };

    const render = () => {
        frame = 0;
        if (destroyed || !dirty) return;
        dirty = false;
        computeLayout();
        // The axis is as wide as its longest label.
        context.font = FONT;
        let widest = MIN_AXIS;
        for (const series of seriesList) {
            if (series.pane !== 0 || (series.options.priceScaleId && series.options.priceScaleId !== 'right') || !series.points.length) continue;
            const scale = scaleOf(series);
            widest = Math.max(widest, context.measureText(formatPrice(scale.max)).width + 16);
        }
        if (Math.abs(widest - axisWidth) > 4) {
            const range = visibleRange();
            axisWidth = Math.ceil(widest);
            barSpacing = plotWidth() / Math.max(1e-6, range.to - range.from);
            layoutDirty = true;
            computeLayout();
        }

        context.setTransform(ratio(), 0, 0, ratio(), 0, 0);
        context.clearRect(0, 0, width, height);
        paintBackground(0, 0, width, height);
        context.font = FONT;
        context.textBaseline = 'alphabetic';
        const text = options.layout.textColor;

        // Time axis ticks and vertical grid lines
        const range = visibleRange();
        const ticks = [];
        if (times.length) {
            const from = Math.max(0, Math.floor(range.from));
            const to = Math.min(times.length - 1, Math.ceil(range.to));
            const gap = 84;
            // Candidates are ranked: year changes first, then months, days, round hours, round minutes, tens of seconds, and finally any candle.
            const levels = [[], [], [], [], [], [], [], []];
            let previous = from > 0 ? times[from - 1] : null;
            for (let index = from; index <= to; index += 1) {
                const kind = tickKind(times[index], previous);
                previous = times[index];
                let level = kind;
                if (kind === 3) {
                    const date = new Date(times[index] * 1000);
                    level = date.getUTCSeconds() % 10 !== 0 ? 7 : date.getUTCSeconds() !== 0 ? 6 : date.getUTCMinutes() !== 0 ? 5 : date.getUTCHours() % 4 === 0 ? 3 : 4;
                }
                if (level < 5 || barSpacing > 6) levels[level].push({ x: xOf(index), time: times[index], kind });
            }
            const taken = new Map();
            const free = (x) => {
                const bucket = Math.floor(x / gap);
                for (const near of [bucket - 1, bucket, bucket + 1]) {
                    if (taken.has(near) && Math.abs(taken.get(near) - x) < gap) return false;
                }
                return true;
            };
            for (const level of levels) {
                for (const candidate of level) {
                    if (candidate.x < 0 || candidate.x > plotWidth() || !free(candidate.x)) continue;
                    taken.set(Math.floor(candidate.x / gap), candidate.x);
                    ticks.push(candidate);
                }
            }
        }
        context.strokeStyle = options.grid.vertLines.color;
        context.lineWidth = 1;
        context.beginPath();
        for (const tick of ticks) {
            context.moveTo(Math.round(tick.x) + 0.5, 0);
            context.lineTo(Math.round(tick.x) + 0.5, plotHeight());
        }
        context.stroke();

        panes.forEach((pane, paneIndex) => {
            context.save();
            context.translate(0, pane.top);
            context.beginPath();
            context.rect(0, 0, width, pane.height);
            context.clip();

            // Horizontal grid and price labels of the pane's right scale
            const reference = seriesList.find((series) => series.pane === paneIndex && (!series.options.priceScaleId || series.options.priceScaleId === 'right') && series.points.length);
            const labels = [];
            if (reference) {
                const config = scaleConfig(reference);
                const top = valueAt(reference, 0);
                const bottom = valueAt(reference, pane.height);
                if (config.mode === 1) {
                    const count = Math.max(2, Math.floor(pane.height / 44));
                    for (let step = 0; step <= count; step += 1) labels.push(valueAt(reference, (pane.height * (step + 0.5)) / (count + 1)));
                } else {
                    const step = niceStep(top - bottom, pane.height / 44);
                    for (let value = Math.ceil(bottom / step) * step; value <= top; value += step) labels.push(value);
                    labels.step = step;
                }
                context.strokeStyle = options.grid.horzLines.color;
                context.beginPath();
                for (const value of labels) {
                    const y = Math.round(yOf(reference, value)) + 0.5;
                    context.moveTo(0, y);
                    context.lineTo(plotWidth(), y);
                }
                context.stroke();
                pane.reference = reference;
                pane.percentBase = config.mode === 2 ? (reference.points[Math.max(0, lowerBound(indexOf(reference), Math.floor(range.from)))] ?? reference.points[0]) : null;
            } else pane.reference = null;

            context.save();
            context.beginPath();
            context.rect(0, 0, plotWidth(), pane.height);
            context.clip();
            for (const series of seriesList) {
                if (series.pane !== paneIndex || !series.points.length) continue;
                if (isOhlc(series)) drawOhlc(series);
                else if (series.type === 'histogram') drawHistogram(series);
                else drawLine(series);
            }
            // Last-price lines, price lines and markers
            for (const series of seriesList) {
                if (series.pane !== paneIndex) continue;
                const last = series.points.at(-1);
                const tone = lastValueColor(series);
                if (last && series.options.priceLineVisible && tone) {
                    const y = Math.round(yOf(series, isOhlc(series) ? last.close : last.value)) + 0.5;
                    context.strokeStyle = tone;
                    context.lineWidth = 1;
                    context.setLineDash([1, 3]);
                    context.beginPath();
                    context.moveTo(0, y);
                    context.lineTo(plotWidth(), y);
                    context.stroke();
                    context.setLineDash([]);
                }
                for (const line of series.priceLines) {
                    const y = Math.round(yOf(series, line.options.price)) + 0.5;
                    context.strokeStyle = line.options.color;
                    context.lineWidth = line.options.lineWidth ?? 1;
                    context.setLineDash(DASHES[line.options.lineStyle ?? 2] ?? []);
                    context.beginPath();
                    context.moveTo(0, y);
                    context.lineTo(plotWidth(), y);
                    context.stroke();
                    context.setLineDash([]);
                    if (line.options.title) {
                        const labelWidth = context.measureText(line.options.title).width;
                        context.fillStyle = line.options.color;
                        context.fillText(line.options.title, plotWidth() - labelWidth - 8, y - 5);
                    }
                }
                if (series.markers.length) {
                    for (const marker of series.markers) {
                        const index = timeIndex.get(marker.time);
                        if (index == null || index < range.from - 1 || index > range.to + 1) continue;
                        const point = series.points[lowerBound(indexOf(series), index)];
                        if (!point) continue;
                        const above = marker.position === 'aboveBar';
                        const anchor = yOf(series, isOhlc(series) ? (above ? point.high : point.low) : point.value) + (above ? -10 : 10);
                        const x = xOf(index);
                        const size = Math.max(4, Math.min(8, barSpacing * 0.5));
                        context.fillStyle = marker.color ?? '#8b5cf6';
                        context.beginPath();
                        if (marker.shape === 'arrowUp') {
                            context.moveTo(x, anchor - size);
                            context.lineTo(x + size, anchor + size);
                            context.lineTo(x - size, anchor + size);
                        } else if (marker.shape === 'arrowDown') {
                            context.moveTo(x, anchor + size);
                            context.lineTo(x + size, anchor - size);
                            context.lineTo(x - size, anchor - size);
                        } else if (marker.shape === 'square') context.rect(x - size, anchor - size, size * 2, size * 2);
                        else context.arc(x, anchor, size, 0, Math.PI * 2);
                        context.closePath();
                        context.fill();
                        if (marker.text) {
                            const labelWidth = context.measureText(marker.text).width;
                            context.fillText(marker.text, x - labelWidth / 2, anchor + (above ? -size - 4 : size + 12));
                        }
                    }
                }
            }
            context.restore();

            // Price axis of the pane
            if (reference) {
                context.fillStyle = text;
                for (const value of labels) {
                    const y = yOf(reference, value);
                    if (y < 8 || y > pane.height - 4) continue;
                    const shown = percentOf(pane, value) ?? (reference.options.priceFormat?.type === 'volume' ? formatVolume(value) : formatPrice(value, labels.step));
                    context.fillText(shown, plotWidth() + 6, y + 4);
                }
            }
            for (const series of seriesList) {
                if (series.pane !== paneIndex || (series.options.priceScaleId && series.options.priceScaleId !== 'right')) continue;
                const last = series.points.at(-1);
                const tone = lastValueColor(series);
                if (last && series.options.lastValueVisible && tone) {
                    const value = isOhlc(series) ? last.close : last.value;
                    axisLabel(yOf(series, value), percentOf(pane, value) ?? formatPrice(value), tone, 0);
                }
                for (const line of series.priceLines) {
                    if (line.options.axisLabelVisible) axisLabel(yOf(series, line.options.price), formatPrice(line.options.price), line.options.color, 0);
                }
            }
            context.restore();
            if (paneIndex > 0) {
                context.fillStyle = options.grid.horzLines.color;
                context.fillRect(0, pane.top, width, 1);
            }
        });

        // Time axis
        context.fillStyle = text;
        for (const tick of ticks) {
            const label = tickLabel(tick.time, tick.kind);
            const labelWidth = context.measureText(label).width;
            if (tick.x - labelWidth / 2 > 0 && tick.x + labelWidth / 2 < plotWidth()) context.fillText(label, tick.x - labelWidth / 2, plotHeight() + 17);
        }

        // Crosshair
        if (crosshair && crosshair.x <= plotWidth() && crosshair.y <= plotHeight()) {
            context.strokeStyle = 'rgba(170, 161, 179, 0.7)';
            context.lineWidth = 1;
            context.setLineDash([4, 4]);
            context.beginPath();
            context.moveTo(Math.round(crosshair.snapX) + 0.5, 0);
            context.lineTo(Math.round(crosshair.snapX) + 0.5, plotHeight());
            context.moveTo(0, Math.round(crosshair.y) + 0.5);
            context.lineTo(plotWidth(), Math.round(crosshair.y) + 0.5);
            context.stroke();
            context.setLineDash([]);
            const pane = panes.find((item) => crosshair.y >= item.top && crosshair.y < item.top + item.height);
            if (pane?.reference) {
                const value = valueAt(pane.reference, crosshair.y - pane.top);
                context.fillStyle = '#3f3849';
                context.fillRect(plotWidth(), crosshair.y - 9, axisWidth, 18);
                context.fillStyle = '#ffffff';
                context.fillText(percentOf(pane, value) ?? formatPrice(value), plotWidth() + 6, crosshair.y + 4);
            }
            if (crosshair.time != null) {
                const label = options.localization.timeFormatter(crosshair.time);
                const labelWidth = context.measureText(label).width + 12;
                const left = Math.max(0, Math.min(plotWidth() - labelWidth, crosshair.snapX - labelWidth / 2));
                context.fillStyle = '#3f3849';
                context.fillRect(left, plotHeight() + 3, labelWidth, 19);
                context.fillStyle = '#ffffff';
                context.fillText(label, left + 6, plotHeight() + 17);
            }
        }
    };

    // ── Interaction ──
    const pointers = new Map();
    let pinch = null;
    const clampSpacing = (value) => Math.min(140, Math.max(options.timeScale.minBarSpacing ?? 0.5, value));
    // Where the pointer is: on the chart itself, on the price axis of a pane, or on the time axis.
    const zoneAt = (event) => {
        const bounds = canvas.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        const y = event.clientY - bounds.top;
        if (y > plotHeight()) return { zone: 'time', x, y };
        const below = panes.findIndex((item, index) => index > 0 && Math.abs(y - item.top) <= 4);
        if (below > 0 && x <= plotWidth()) return { zone: 'separator', x, y, pane: panes[below], above: panes[below - 1] };
        const pane = panes.find((item) => y >= item.top && y < item.top + item.height) ?? panes[0];
        return { zone: x > plotWidth() ? 'price' : 'plot', x, y, pane };
    };
    // Freezes the pane's current automatic range so it can be stretched or moved by hand.
    const holdScale = (pane) => {
        computeLayout();
        const right = pane.scales.get('right');
        if (!pane.manual && right) pane.manual = { min: right.min, max: right.max };
        return pane.manual;
    };
    const stretchScale = (pane, factor) => {
        const manual = holdScale(pane);
        if (!manual) return;
        const centre = (manual.min + manual.max) / 2;
        const half = Math.max(1e-9, ((manual.max - manual.min) / 2) * factor);
        manual.min = centre - half;
        manual.max = centre + half;
        invalidate();
    };
    let drag = null;
    let velocity = null;
    let glide = 0;
    const stopGlide = () => {
        cancelAnimationFrame(glide);
        glide = 0;
        velocity = null;
    };
    const startGlide = (speed) => {
        let current = speed;
        let last = performance.now();
        const step = (now) => {
            const elapsed = Math.min(40, now - last);
            last = now;
            rightEdge -= (current * elapsed) / barSpacing;
            current *= 0.94 ** (elapsed / 16);
            invalidate();
            notifyRange();
            glide = Math.abs(current) > 0.02 ? requestAnimationFrame(step) : 0;
        };
        glide = requestAnimationFrame(step);
    };
    // Zoom eases towards its target over a few frames instead of jumping one wheel notch at a time.
    let zoomTarget = null;
    let zoomFrame = 0;
    const stopZoom = () => {
        cancelAnimationFrame(zoomFrame);
        zoomFrame = 0;
        zoomTarget = null;
    };
    const zoomAt = (x, factor) => {
        zoomTarget = { spacing: clampSpacing((zoomTarget?.spacing ?? barSpacing) * factor), x };
        if (zoomFrame) return;
        let last = performance.now();
        const step = (now) => {
            const elapsed = Math.min(40, Math.max(1, now - last));
            last = now;
            const ratio = zoomTarget.spacing / barSpacing;
            const done = Math.abs(Math.log(ratio)) < 0.004;
            const logical = logicalAt(zoomTarget.x);
            barSpacing = done ? zoomTarget.spacing : barSpacing * ratio ** (1 - Math.exp(-elapsed / 50));
            rightEdge = logical + (plotWidth() - zoomTarget.x) / barSpacing;
            invalidate();
            notifyRange();
            if (done) {
                zoomFrame = 0;
                zoomTarget = null;
            } else {
                zoomFrame = requestAnimationFrame(step);
            }
        };
        zoomFrame = requestAnimationFrame(step);
    };
    const emitCrosshair = (event) => {
        if (!event) {
            crosshair = null;
            crosshairListeners.forEach((listener) => listener({ time: undefined, point: undefined, seriesData: new Map() }));
            invalidate(false);
            return;
        }
        const bounds = canvas.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        let y = event.clientY - bounds.top;
        const index = Math.max(0, Math.min(times.length - 1, Math.round(logicalAt(x))));
        const time = times.length ? times[index] : undefined;
        const seriesData = new Map();
        if (time != null) {
            for (const series of seriesList) {
                const position = lowerBound(indexOf(series), index);
                if (series.points[position] && indexOf(series)[position] === index) seriesData.set(series.api, series.points[position]);
            }
            if (options.crosshair.mode === CrosshairMode.Magnet) {
                const main = primary();
                const point = main && seriesData.get(main.api);
                if (point && main.pane === 0) y = yOf(main, isOhlc(main) ? point.close : point.value);
            }
        }
        crosshair = { x, y, snapX: time != null ? xOf(index) : x, time };
        crosshairListeners.forEach((listener) => listener({ time, point: { x, y }, seriesData }));
        invalidate(false);
    };
    canvas.addEventListener('pointerdown', (event) => {
        const spot = zoneAt(event);
        stopGlide();
        stopZoom();
        drag = { zone: spot.zone, pane: spot.pane, above: spot.above };
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 2) {
            const [first, second] = [...pointers.values()];
            pinch = { distance: Math.abs(first.x - second.x) || 1, spacing: barSpacing };
        }
        if (event.button === 0) canvas.setPointerCapture?.(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
        const previous = pointers.get(event.pointerId);
        if (previous && pointers.size === 2 && pinch && options.handleScale) {
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            const [first, second] = [...pointers.values()];
            const bounds = canvas.getBoundingClientRect();
            const centre = (first.x + second.x) / 2 - bounds.left;
            const logical = logicalAt(centre);
            barSpacing = clampSpacing(pinch.spacing * ((Math.abs(first.x - second.x) || 1) / pinch.distance));
            rightEdge = logical + (plotWidth() - centre) / barSpacing;
            invalidate();
            notifyRange();
            return;
        }
        if (previous && pointers.size === 1 && drag) {
            const dx = event.clientX - previous.x;
            const dy = event.clientY - previous.y;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (drag.zone === 'price' && options.handleScale) {
                // Dragging the price axis stretches or squeezes the candles vertically.
                stretchScale(drag.pane, Math.exp(dy * 0.006));
            } else if (drag.zone === 'time' && options.handleScale) {
                // Dragging the time axis stretches or squeezes the candles horizontally, anchored on the right edge.
                barSpacing = clampSpacing(barSpacing * Math.exp(dx * 0.006));
                invalidate();
                notifyRange();
            } else if (drag.zone === 'separator') {
                // Stretch factors are shares of the height: move the share between the two neighbours.
                const total = panes.reduce((sum, pane) => sum + pane.stretch, 0);
                const perPixel = total / plotHeight();
                const minimum = 40 * perPixel;
                const shift = Math.max(minimum - drag.above.stretch, Math.min(drag.pane.stretch - minimum, dy * perPixel));
                drag.above.stretch += shift;
                drag.pane.stretch -= shift;
                invalidate();
            } else if (drag.zone === 'plot' && options.handleScroll) {
                rightEdge -= dx / barSpacing;
                velocity = { value: dx / Math.max(1, event.timeStamp - (drag.stamp ?? event.timeStamp - 16)), stamp: event.timeStamp };
                drag.stamp = event.timeStamp;
                // Once the price scale is held by hand, dragging the chart also moves it up and down.
                if (drag.pane?.manual && drag.pane.height > 0) {
                    const perPixel = (drag.pane.manual.max - drag.pane.manual.min) / (drag.pane.height * 0.78);
                    drag.pane.manual.min += dy * perPixel;
                    drag.pane.manual.max += dy * perPixel;
                }
                invalidate();
                notifyRange();
            }
        }
        if (!previous) {
            const zone = zoneAt(event).zone;
            canvas.style.cursor = zone === 'price' ? 'ns-resize' : zone === 'time' ? 'ew-resize' : zone === 'separator' ? 'row-resize' : '';
        }
        if (event.pointerType !== 'touch' || pointers.size <= 1) emitCrosshair(event);
    });
    const release = (event) => {
        if (pointers.size <= 1) {
            // Released while still moving fast: let the chart glide.
            if (drag?.zone === 'plot' && velocity && event.timeStamp - velocity.stamp < 60 && Math.abs(velocity.value) > 0.25 && options.handleScroll) startGlide(velocity.value);
            else velocity = null;
            drag = null;
        }
        pointers.delete(event.pointerId);
        if (pointers.size < 2) pinch = null;
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', (event) => {
        if (!pointers.has(event.pointerId)) emitCrosshair(null);
    });
    // Double-click on an axis goes back to the automatic view.
    canvas.addEventListener('dblclick', (event) => {
        const spot = zoneAt(event);
        if (spot.zone === 'price') {
            spot.pane.manual = null;
            invalidate();
        } else if (spot.zone === 'time' && times.length) {
            barSpacing = clampSpacing(plotWidth() / 168);
            rightEdge = defaultRightEdge();
            invalidate();
            notifyRange();
        }
    });
    canvas.addEventListener('wheel', (event) => {
        event.preventDefault();
        stopGlide();
        const bounds = canvas.getBoundingClientRect();
        const spot = zoneAt(event);
        // Mice report lines or pages, trackpads pixels: bring them to one unit, and cap a single event.
        const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1;
        const deltaX = event.deltaX * unit;
        const deltaY = Math.max(-240, Math.min(240, event.deltaY * unit));
        if (spot.zone === 'price' && options.handleScale) {
            stretchScale(spot.pane, Math.exp(deltaY * 0.0015));
            return;
        }
        if (Math.abs(deltaX) > Math.abs(deltaY)) {
            if (!options.handleScroll) return;
            stopZoom();
            rightEdge += deltaX / barSpacing;
            invalidate();
            notifyRange();
        } else if (options.handleScale) {
            // A trackpad pinch arrives as small wheel events with Ctrl held: it needs a stronger factor.
            const pinched = event.ctrlKey && Math.abs(event.deltaY) < 50 && event.deltaMode === 0;
            // The wheel zooms around the right edge of the chart; with Ctrl (or a pinch) around the pointer.
            const anchor = event.ctrlKey || event.metaKey ? Math.min(plotWidth(), event.clientX - bounds.left) : plotWidth();
            zoomAt(anchor, Math.exp(-deltaY * (pinched ? 0.01 : 0.002)));
        }
    }, { passive: false });

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    const timeScaleApi = {
        options: () => ({ ...options.timeScale, barSpacing }),
        applyOptions(next) {
            merge(options.timeScale, next);
            invalidate();
        },
        logicalToCoordinate: (logical) => (times.length === 0 || !Number.isFinite(logical) ? null : xOf(logical)),
        coordinateToLogical: (x) => (times.length === 0 ? null : logicalAt(x)),
        getVisibleLogicalRange: () => (times.length === 0 ? null : visibleRange()),
        setVisibleLogicalRange(range) {
            if (!range || !(range.to > range.from)) return;
            barSpacing = clampSpacing(plotWidth() / (range.to - range.from));
            rightEdge = range.to;
            invalidate();
            notifyRange();
        },
        fitContent() {
            if (times.length === 0) return;
            const offset = options.timeScale.rightOffset ?? 0;
            barSpacing = clampSpacing(plotWidth() / (times.length + offset));
            rightEdge = defaultRightEdge();
            invalidate();
            notifyRange();
        },
        subscribeVisibleLogicalRangeChange(listener) {
            rangeListeners.add(listener);
        },
        unsubscribeVisibleLogicalRangeChange(listener) {
            rangeListeners.delete(listener);
        }
    };

    return {
        applyOptions(next) {
            merge(options, next);
            invalidate();
        },
        addSeries: (type, seriesOptions = {}, paneIndex = 0) => makeSeries(type, seriesOptions, paneIndex),
        removeSeries(api) {
            const position = seriesList.findIndex((series) => series.api === api);
            if (position < 0) return;
            const wasPrimary = primary() === seriesList[position];
            seriesList.splice(position, 1);
            if (wasPrimary) rebuildTimes();
            dropEmptyPanes();
            invalidate();
        },
        panes: () => panes.map((pane, index) => ({
            paneIndex: () => index,
            getHeight: () => {
                computeLayout();
                return pane.height;
            },
            setStretchFactor(value) {
                pane.stretch = value;
                invalidate();
            }
        })),
        removePane(index) {
            if (index <= 0 || index >= panes.length) return;
            for (const series of seriesList.filter((item) => item.pane === index)) seriesList.splice(seriesList.indexOf(series), 1);
            dropEmptyPanes();
            invalidate();
        },
        priceScale(id = 'right') {
            if (!scaleOptions.has(id)) scaleOptions.set(id, { scaleMargins: { top: 0.12, bottom: 0.1 }, mode: 0 });
            return {
                applyOptions(next) {
                    // autoScale: true drops any range set by dragging the axis.
                    if (next?.autoScale) panes.forEach((pane) => { pane.manual = null; });
                    merge(scaleOptions.get(id), next);
                    invalidate();
                },
                options: () => scaleOptions.get(id),
                width: () => (id === 'right' ? axisWidth : 0)
            };
        },
        timeScale: () => timeScaleApi,
        subscribeCrosshairMove(listener) {
            crosshairListeners.add(listener);
        },
        unsubscribeCrosshairMove(listener) {
            crosshairListeners.delete(listener);
        },
        remove() {
            destroyed = true;
            observer.disconnect();
            cancelAnimationFrame(frame);
            canvas.remove();
        }
    };
};

// Markers attached to a series: arrows, circles or squares above or below a candle.
export const createSeriesMarkers = (seriesApi, markers = []) => {
    const series = seriesApi.__series;
    const api = {
        setMarkers(next) {
            series.markers = [...next];
            seriesApi.applyOptions({});
        },
        markers: () => series.markers
    };
    api.setMarkers(markers);
    return api;
};
