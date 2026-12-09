import { supabase } from './supabase.js';

// Keeps the chart workspace (appearance, indicators, drawings, layout) in the user's account
// so it follows them across devices. localStorage stays the working copy.
// The symbol and interval of each chart travel inside the settings document, under "view".
const KEYS = { settings: 'tradio-chart-settings-v2', drawings: 'tradio-chart-drawings', layout: 'tradio-chart-layout', view: 'tradio-chart-view' };
let userId = null;
let timer = null;
let lastPushed = '';

const readLocal = () => {
    const parse = (key) => {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch {
            return null;
        }
    };
    let layout = null;
    try {
        layout = localStorage.getItem(KEYS.layout);
    } catch {}
    const settings = parse(KEYS.settings);
    const view = parse(KEYS.view);
    return { settings: settings && Array.isArray(view) ? { ...settings, view } : settings, drawings: parse(KEYS.drawings), layout: ['1', '2', '3', '4'].includes(layout) ? layout : null };
};

const push = async () => {
    if (!userId) return;
    const local = readLocal();
    const serialised = JSON.stringify(local);
    if (serialised === lastPushed) return;
    const { error } = await supabase.from('chart_workspaces').upsert({ user_id: userId, ...local, updated_at: new Date().toISOString() });
    if (error) console.error('Unable to save the chart workspace:', error);
    else lastPushed = serialised;
};

export const scheduleWorkspacePush = () => {
    if (!userId) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(push, 2000);
};

// Call before the charts are created: copies the saved workspace into localStorage.
export const pullWorkspace = async () => {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return false;
        userId = session.user.id;
        const { data, error } = await supabase.from('chart_workspaces').select('settings, drawings, layout').eq('user_id', userId).maybeSingle();
        if (error) throw error;
        if (!data) {
            scheduleWorkspacePush();
            return false;
        }
        if (data.settings) localStorage.setItem(KEYS.settings, JSON.stringify(data.settings));
        if (Array.isArray(data.settings?.view)) localStorage.setItem(KEYS.view, JSON.stringify(data.settings.view));
        if (data.drawings) localStorage.setItem(KEYS.drawings, JSON.stringify(data.drawings));
        if (data.layout) localStorage.setItem(KEYS.layout, data.layout);
        lastPushed = JSON.stringify(readLocal());
        return true;
    } catch (error) {
        console.error('Unable to load the saved chart workspace:', error);
        return false;
    }
};

window.addEventListener('pagehide', () => {
    if (timer) push();
});
