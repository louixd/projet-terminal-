// Line icons of the chart page, drawn in the current text colour. One grid (16 × 16) and one stroke for all of them.
const PATHS = {
    search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>',
    replay: '<path d="M2.8 8a5.2 5.2 0 1 0 1.7-3.9"/><path d="M2.6 2.6v2.9h2.9"/><path d="M8 5.2V8l2 1.3"/>',
    star: '<path d="m8 2.2 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.2l-3.53 1.85.7-3.93L2.3 6.35l3.95-.55z"/>',
    starFilled: '<path fill="currentColor" d="m8 2.2 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.2l-3.53 1.85.7-3.93L2.3 6.35l3.95-.55z"/>',
    bell: '<path d="M4.2 11.2V7a3.8 3.8 0 0 1 7.6 0v4.2l1.1 1.1H3.1z"/><path d="M6.8 14h2.4"/>',
    footprint: '<path d="M2.8 4h4M2.8 8h2.6M2.8 12h3.4M9.2 4h2.6M9.2 8h4M9.2 12h3"/><path d="M8 2v12"/>',
    compare: '<path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/>',
    gear: '<path d="M2.5 4.5h5M11.5 4.5h2M2.5 11.5h2M8.5 11.5h5"/><circle cx="9.5" cy="4.5" r="1.8"/><circle cx="6.5" cy="11.5" r="1.8"/>',
    play: '<path d="M5 3.2v9.6L12.5 8z"/>',
    pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
    step: '<path d="M4 3.2v9.6L10.5 8z"/><path d="M12.5 3.5v9"/>',
    reverse: '<path d="M5 13V3M2.6 5.4 5 3l2.4 2.4M11 3v10M8.6 10.6 11 13l2.4-2.4"/>',
    close: '<path d="m4 4 8 8M12 4l-8 8"/>',
    edit: '<path d="M3 13l.7-2.9 7-7a1.3 1.3 0 0 1 1.9 0l.3.3a1.3 1.3 0 0 1 0 1.9l-7 7z"/>',
    down: '<path d="m4 6 4 4 4-4"/>',
    candles: '<path d="M5 2v2.5M5 11v3M11 2.5V5M11 10v2.5"/><rect fill="currentColor" x="3.4" y="4.5" width="3.2" height="6.5"/><rect fill="currentColor" x="9.4" y="5" width="3.2" height="5"/>',
    hollow: '<path d="M5 2v2.5M5 11v3M11 2.5V5M11 10v2.5"/><rect x="3.4" y="4.5" width="3.2" height="6.5"/><rect x="9.4" y="5" width="3.2" height="5"/>',
    heikin: '<path d="M4 7v7M8 4.5v7M12 2v7"/><rect fill="currentColor" x="2.8" y="9" width="2.4" height="3.5"/><rect fill="currentColor" x="6.8" y="6" width="2.4" height="3.8"/><rect fill="currentColor" x="10.8" y="3.4" width="2.4" height="3.6"/>',
    bars: '<path d="M4.5 3v10M4.5 10.5h-2M4.5 5h2M11 2.5v9M11 9.5H9M11 4.5h2"/>',
    line: '<path d="m2 12 3.5-4.5L8.5 10 14 3.5"/>',
    area: '<path d="m2 11 3.5-4 3 2.5L14 3.5"/><path fill="currentColor" fill-opacity=".3" stroke="none" d="m2 11 3.5-4 3 2.5L14 3.5V14H2z"/>',
    right: '<path d="m6 4 4 4-4 4"/>'
};

export const iconMarkup = (name) => `<svg class="ui-icon" viewBox="0 0 16 16" aria-hidden="true">${PATHS[name] ?? ''}</svg>`;

// Puts an icon, then an optional label, in an element. The label stays a plain text node, so it is translated as usual.
export const setIcon = (element, name, label = '') => {
    element.innerHTML = iconMarkup(name);
    if (label) element.append(label);
    return element;
};
