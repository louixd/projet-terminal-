import { supabase, SUPABASE_URL, SUPABASE_KEY } from './supabase.js';

// Keeps the chart workspace (appearance, indicators, drawings, layout) in the user's account
// so it follows them across devices. localStorage stays the working copy.
// The symbol and interval of each chart and the custom colours travel inside the settings document.
const KEYS = { settings: 'tradio-chart-settings-v2', drawings: 'tradio-chart-drawings', layout: 'tradio-chart-layout', view: 'tradio-chart-view', colors: 'tradio-chart-colors', alerts: 'tradio-price-alerts', watchlist: 'tradio-watchlist' };
// When this browser last changed the workspace, and for which account: a change that could not be
// sent (page closed, network down) must not be overwritten by the older copy of the account.
const STAMP_KEY = 'tradio-chart-workspace-at';
const KEEPALIVE_LIMIT = 60000;
let userId = null;
let accessToken = null;
let timer = null;
let lastPushed = '';

const parse = (key) => {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
};
const store = (key, value) => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Without storage the account copy is simply read again next time.
    }
};

const readLocal = () => {
    let layout = null;
    try {
        layout = localStorage.getItem(KEYS.layout);
    } catch {}
    const settings = parse(KEYS.settings);
    const view = parse(KEYS.view);
    const colors = parse(KEYS.colors);
    const alerts = parse(KEYS.alerts);
    const watchlist = parse(KEYS.watchlist);
    const extras = {
        ...(Array.isArray(view) ? { view } : {}), ...(Array.isArray(colors) ? { colors } : {}),
        ...(Array.isArray(alerts) ? { alerts } : {}), ...(Array.isArray(watchlist) ? { watchlist } : {})
    };
    return { settings: settings ? { ...settings, ...extras } : settings, drawings: parse(KEYS.drawings), layout: ['1', '2', '3', '4'].includes(layout) ? layout : null };
};
const stampOf = () => {
    const stamp = parse(STAMP_KEY);
    return stamp && stamp.user === userId && typeof stamp.at === 'string' ? stamp.at : null;
};
const row = (local) => ({ user_id: userId, ...local, updated_at: stampOf() ?? new Date().toISOString() });

const push = async () => {
    window.clearTimeout(timer);
    timer = null;
    if (!userId) return;
    const local = readLocal();
    const serialised = JSON.stringify(local);
    if (serialised === lastPushed) return;
    const { error } = await supabase.from('chart_workspaces').upsert(row(local));
    if (error) console.error('Unable to save the chart workspace:', error);
    else lastPushed = serialised;
};

// The page is going away: a normal request would be cancelled, a keepalive one is allowed to finish.
const pushOnLeave = () => {
    if (!userId || !timer) return;
    const local = readLocal();
    const serialised = JSON.stringify(local);
    if (serialised === lastPushed) return;
    const body = JSON.stringify(row(local));
    if (!accessToken || body.length > KEEPALIVE_LIMIT) {
        push();
        return;
    }
    window.clearTimeout(timer);
    timer = null;
    fetch(`${SUPABASE_URL}/rest/v1/chart_workspaces?on_conflict=user_id`, {
        method: 'POST',
        keepalive: true,
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body
    }).then((response) => {
        if (response.ok) lastPushed = serialised;
    }).catch(() => {});
};

export const scheduleWorkspacePush = () => {
    if (!userId) return;
    store(STAMP_KEY, JSON.stringify({ user: userId, at: new Date().toISOString() }));
    window.clearTimeout(timer);
    timer = window.setTimeout(push, 1500);
};

// Call before the charts are created: copies the saved workspace into localStorage.
export const pullWorkspace = async () => {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return false;
        userId = session.user.id;
        accessToken = session.access_token;
        const { data, error } = await supabase.from('chart_workspaces').select('settings, drawings, layout, updated_at').eq('user_id', userId).maybeSingle();
        if (error) throw error;
        const pending = stampOf();
        // This browser holds changes more recent than the account: send them instead of losing them.
        if (!data || (pending && Date.parse(pending) > Date.parse(data.updated_at))) {
            await push();
            return false;
        }
        if (data.settings) {
            const { view, colors, alerts, watchlist, ...settings } = data.settings;
            store(KEYS.settings, JSON.stringify(settings));
            if (Array.isArray(alerts)) store(KEYS.alerts, JSON.stringify(alerts));
            if (Array.isArray(watchlist)) store(KEYS.watchlist, JSON.stringify(watchlist));
            if (Array.isArray(view)) store(KEYS.view, JSON.stringify(view));
            if (Array.isArray(colors)) store(KEYS.colors, JSON.stringify(colors));
        }
        if (data.drawings) store(KEYS.drawings, JSON.stringify(data.drawings));
        if (data.layout) store(KEYS.layout, data.layout);
        lastPushed = JSON.stringify(readLocal());
        return true;
    } catch (error) {
        console.error('Unable to load the saved chart workspace:', error);
        return false;
    }
};

supabase.auth.onAuthStateChange((_event, session) => {
    accessToken = session?.access_token ?? null;
    if (!session) userId = null;
});
window.addEventListener('pagehide', pushOnLeave);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) pushOnLeave();
});
