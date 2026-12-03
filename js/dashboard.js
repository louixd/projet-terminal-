import { supabase } from './supabase.js';
import { logout } from './auth.js';
import { renderDashboard } from './dashboard-view.js';

const guest = document.getElementById('dashboard-guest');
const content = document.getElementById('dashboard-content');
const errorBox = document.getElementById('dashboard-error');
const logoutButton = document.getElementById('logout-btn');

const showError = (text) => {
    errorBox.textContent = text;
    errorBox.hidden = false;
};

const load = async () => {
    const { data, error } = await supabase.rpc('get_paper_portfolio');
    if (error) throw error;
    errorBox.hidden = true;
    content.hidden = false;
    renderDashboard(data);
};

const { data: { session }, error: sessionError } = await supabase.auth.getSession();
if (sessionError || !session) {
    guest.hidden = false;
} else {
    logoutButton.hidden = false;
    logoutButton.addEventListener('click', async () => {
        try {
            await logout();
            window.location.replace('login.html');
        } catch (error) {
            console.error('Unable to log out:', error);
            showError('Déconnexion impossible. Réessaie dans un instant.');
        }
    });
    try {
        await load();
    } catch (error) {
        console.error('Unable to load the dashboard:', error);
        showError('Impossible de charger ton portefeuille pour le moment.');
    }
    window.setInterval(() => {
        if (!document.hidden) load().catch((error) => console.error('Unable to refresh the dashboard:', error));
    }, 60 * 1000);
}
