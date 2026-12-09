import { supabase } from './supabase.js';

// Fictional prop firm game: points earned on the demo account buy challenges on larger accounts.
const guest = document.getElementById('prop-guest');
const content = document.getElementById('prop-content');
const messageBox = document.getElementById('prop-message');
const accountsHost = document.getElementById('prop-accounts');
const plansHost = document.getElementById('prop-plans');
const endedBody = document.getElementById('prop-ended');
const eventsBody = document.getElementById('prop-events');

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const points = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const percent = (rate) => `${Number((Number(rate) * 100).toFixed(2))} %`;
const sizeLabel = (size) => (Number(size) >= 1e6 ? `${Number(size) / 1e6} M$` : `${Number(size) / 1e3} k$`);
const PHASES = { phase1: 'Phase 1', phase2: 'Phase 2', funded: 'Financé' };
const REASONS = { max_loss: 'Perte totale dépassée', daily_loss: 'Perte du jour dépassée' };
const ORIGINS = { trade: 'Trade sur le compte démo', purchase: 'Achat d’un challenge', payout: 'Retrait d’un compte financé' };

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
};
// A label and its value sit in separate text nodes so the label can be translated on its own.
const fact = (label, value, tone) => {
    const row = element('div', 'prop-fact');
    const strong = element('strong', tone ? `is-${tone}` : '', value);
    strong.dataset.noTranslate = '';
    row.append(element('span', '', label), strong);
    return row;
};

function showMessage(text, tone = 'neutral') {
    messageBox.textContent = text;
    messageBox.dataset.tone = tone;
    messageBox.hidden = !text;
}

function accountCard(account) {
    const card = element('article', 'card prop-card');
    const head = element('header', 'prop-card__head');
    const title = element('h3', '', sizeLabel(account.account_size));
    title.dataset.noTranslate = '';
    head.append(title, element('span', `badge prop-badge prop-badge--${account.phase}`, PHASES[account.phase]));
    card.append(head);

    const size = Number(account.account_size);
    const equity = Number(account.equity);
    const floor = Math.max(Number(account.max_loss_equity), Number(account.daily_loss_equity));
    const target = account.target_equity == null ? null : Number(account.target_equity);

    // Position of the account between its failure level and its target (or its starting size once funded).
    const top = target ?? Math.max(size, equity);
    const bar = element('div', 'prop-progress');
    const fill = element('i');
    fill.style.width = `${Math.max(0, Math.min(100, ((equity - floor) / Math.max(1, top - floor)) * 100))}%`;
    if (equity < size) fill.classList.add('is-low');
    bar.append(fill);
    bar.title = 'Entre le seuil d’échec et l’objectif';
    card.append(bar);

    const facts = element('div', 'prop-facts');
    facts.append(fact('Valeur du compte', money.format(equity), equity > size ? 'positive' : equity < size ? 'negative' : ''));
    if (target != null) facts.append(fact('Objectif', money.format(target)));
    facts.append(
        fact('Échec sous', money.format(floor)),
        fact('Jours tradés', `${Math.min(Number(account.days_traded), Number(account.min_days))} / ${account.min_days}`)
    );
    if (account.phase === 'funded') facts.append(fact('Points retirés', points.format(Number(account.total_payout))));
    card.append(facts);

    const actions = element('div', 'toolbar prop-card__actions');
    const trade = element('a', 'button button--primary', 'Trader ce compte');
    trade.href = `./graphique.html?account=${encodeURIComponent(account.id)}`;
    actions.append(trade);
    if (account.phase === 'funded') {
        const profit = Number(account.cash_balance) - size;
        const payout = element('button', 'button', 'Retirer les gains');
        payout.type = 'button';
        payout.disabled = profit <= 0 || Number(account.open_positions) > 0 || Number(account.days_traded) < Number(account.min_days);
        payout.title = profit <= 0
            ? 'Aucun gain à retirer'
            : Number(account.open_positions) > 0
                ? 'Ferme tes positions avant un retrait'
                : Number(account.days_traded) < Number(account.min_days)
                    ? 'Pas assez de jours tradés depuis le dernier retrait'
                    : '';
        payout.addEventListener('click', async () => {
            const reward = Math.round(profit * Number(account.payout_share));
            if (!window.confirm(`Retirer ${money.format(profit)} de gains ? Tu reçois ${points.format(reward)} points et le compte revient à ${money.format(size)}.`)) return;
            payout.disabled = true;
            const { data, error } = await supabase.rpc('request_prop_payout', { p_account_id: account.id });
            if (error) showMessage(error.message, 'error');
            else showMessage(`Retrait effectué : +${points.format(Number(data.points))} points.`, 'success');
            load().catch(() => {});
        });
        actions.append(payout);
    }
    card.append(actions);
    return card;
}

function planCard(plan, balance, activeCount) {
    const card = element('article', 'card prop-card');
    const head = element('header', 'prop-card__head');
    const title = element('h3', '', sizeLabel(plan.account_size));
    title.dataset.noTranslate = '';
    const price = element('span', 'prop-price');
    const amount = element('strong', '', points.format(Number(plan.price)));
    amount.dataset.noTranslate = '';
    price.append(amount, element('span', '', 'points'));
    head.append(title, price);

    const facts = element('div', 'prop-facts');
    facts.append(
        fact('Objectif phase 1', percent(plan.phase1_target)),
        fact('Objectif phase 2', percent(plan.phase2_target)),
        fact('Perte du jour maximale', percent(plan.daily_loss)),
        fact('Perte totale maximale', percent(plan.max_loss)),
        fact('Jours tradés minimum', String(plan.min_days)),
        fact('Part des gains retirée', percent(plan.payout_share))
    );

    const buy = element('button', 'button button--primary', 'Acheter');
    buy.type = 'button';
    const missing = Number(plan.price) - balance;
    buy.disabled = missing > 0 || activeCount >= 5;
    const hint = element('p', 'note');
    if (activeCount >= 5) hint.textContent = 'Cinq comptes actifs au maximum.';
    else if (missing > 0) {
        const value = element('strong', '', points.format(Math.ceil(missing)));
        value.dataset.noTranslate = '';
        hint.append(element('span', '', 'Points manquants :'), ' ', value);
    }
    buy.addEventListener('click', async () => {
        if (!window.confirm(`Acheter le challenge ${sizeLabel(plan.account_size)} pour ${points.format(Number(plan.price))} points ?`)) return;
        buy.disabled = true;
        const { error } = await supabase.rpc('buy_prop_account', { p_plan_id: plan.id });
        if (error) showMessage(error.message, 'error');
        else showMessage(`Challenge ${sizeLabel(plan.account_size)} acheté. La phase 1 commence.`, 'success');
        load().catch(() => {});
    });
    card.append(head, facts, buy);
    if (hint.childNodes.length) card.append(hint);
    return card;
}

function render(overview) {
    const balance = Number(overview.points);
    const accounts = overview.accounts ?? [];
    const active = accounts.filter((account) => account.status === 'active');
    const ended = accounts.filter((account) => account.status !== 'active');

    const pointsElement = document.getElementById('prop-points');
    pointsElement.textContent = points.format(balance);
    pointsElement.className = balance < 0 ? 'is-negative' : '';
    document.getElementById('prop-active').textContent = String(active.length);
    document.getElementById('prop-funded').textContent = String(active.filter((account) => account.phase === 'funded').length);
    document.getElementById('prop-withdrawn').textContent = points.format(accounts.reduce((sum, account) => sum + Number(account.total_payout), 0));

    accountsHost.replaceChildren(...active.map(accountCard));
    document.getElementById('prop-accounts-empty').hidden = active.length > 0;
    plansHost.replaceChildren(...(overview.plans ?? []).map((plan) => planCard(plan, balance, active.length)));

    endedBody.replaceChildren(...ended.map((account) => {
        const row = element('tr');
        row.append(
            element('td', '', sizeLabel(account.account_size)),
            element('td', '', PHASES[account.phase]),
            element('td', '', REASONS[account.fail_reason] ?? '—'),
            element('td', '', points.format(Number(account.total_payout))),
            element('td', '', account.ended_at ? dateTime.format(new Date(account.ended_at)) : '—')
        );
        return row;
    }));
    document.getElementById('prop-ended-empty').hidden = ended.length > 0;

    eventsBody.replaceChildren(...(overview.events ?? []).map((event) => {
        const row = element('tr');
        const amount = Number(event.amount);
        row.append(
            element('td', '', ORIGINS[event.reason] ?? event.reason),
            element('td', amount >= 0 ? 'is-positive' : 'is-negative', `${amount > 0 ? '+' : ''}${points.format(amount)}`),
            element('td', '', dateTime.format(new Date(event.created_at)))
        );
        return row;
    }));
    document.getElementById('prop-events-empty').hidden = (overview.events ?? []).length > 0;
}

async function load() {
    const { data, error } = await supabase.rpc('get_prop_overview');
    if (error) throw error;
    content.hidden = false;
    render(data);
}

const { data: { session }, error: sessionError } = await supabase.auth.getSession();
if (sessionError || !session) {
    guest.hidden = false;
} else {
    try {
        await load();
    } catch (error) {
        console.error('Unable to load the prop firm overview:', error);
        showMessage('Les prop firms ne sont pas encore disponibles sur le serveur.', 'error');
    }
    window.setInterval(() => {
        if (!document.hidden && !content.hidden) load().catch((error) => console.error('Unable to refresh the prop firm overview:', error));
    }, 30 * 1000);
}
