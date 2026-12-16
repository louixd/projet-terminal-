import { supabase } from './supabase.js';
import { renderOdds } from './prop-odds.js';

// Prop firm simulation: an evaluation, then a funded account with payouts. The rules run on the server.
const guest = document.getElementById('prop-guest');
const content = document.getElementById('prop-content');
const messageBox = document.getElementById('prop-message');
const closedNotice = document.getElementById('prop-closed');
const accountsHost = document.getElementById('prop-accounts');
const plansHost = document.getElementById('prop-plans');
const endedBody = document.getElementById('prop-ended');
const payoutsBody = document.getElementById('prop-payouts');

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const percent = (rate) => `${Number((Number(rate) * 100).toFixed(1))} %`;
const sizeLabel = (size) => (Number(size) >= 1e6 ? `${Number(size) / 1e6} M$` : `${Number(size) / 1e3} k$`);
const PHASES = { evaluation: 'Évaluation', funded: 'Financé' };
const OUTCOMES = { failed: 'Limite de perte atteinte', live: 'Cinq retraits effectués' };
const BLOCKERS = {
    open_positions: 'Ferme tes positions avant un retrait',
    days: 'Pas assez de jours qualifiants depuis le dernier retrait',
    cycle_profit: 'Le cycle doit être en gain',
    minimum: 'Gain insuffisant pour le retrait minimum'
};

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
    const floor = Number(account.loss_floor);
    const target = account.target_equity == null ? null : Number(account.target_equity);
    const profit = Number(account.cash_balance) - size;

    // Position of the account between its loss limit and its target (or its best level once funded).
    const top = target ?? Math.max(size, equity);
    const bar = element('div', 'prop-progress');
    const fill = element('i');
    fill.style.width = `${Math.max(0, Math.min(100, ((equity - floor) / Math.max(1, top - floor)) * 100))}%`;
    if (equity < size) fill.classList.add('is-low');
    bar.append(fill);
    bar.title = 'Entre la limite de perte et l’objectif';
    card.append(bar);

    const facts = element('div', 'prop-facts');
    facts.append(fact('Valeur du compte', money.format(equity), equity > size ? 'positive' : equity < size ? 'negative' : ''));
    if (target != null) facts.append(fact('Objectif', money.format(target)));
    facts.append(fact('Limite de perte', money.format(floor)));
    if (account.phase === 'evaluation') {
        const best = Number(account.best_day);
        const share = profit > 0 && best > 0 ? best / profit : null;
        const limit = Number(account.consistency);
        facts.append(
            fact('Meilleure journée', money.format(Math.max(0, best))),
            fact('Part du gain total', share == null ? '—' : percent(Math.min(share, 9.99)), share != null && share > limit ? 'negative' : ''),
            fact('Part maximale', percent(limit))
        );
    } else {
        facts.append(
            fact('Jours qualifiants', `${Math.min(Number(account.payout.qualifying_days), Number(account.qualifying_needed))} / ${account.qualifying_needed}`),
            fact('Retrait disponible', money.format(Number(account.payout.amount))),
            fact('Retraits effectués', `${account.payout_count} / ${account.max_payouts}`),
            fact('Total reçu', money.format(Number(account.total_payout)))
        );
    }
    card.append(facts);

    const actions = element('div', 'toolbar prop-card__actions');
    const trade = element('a', 'button button--primary', 'Trader ce compte');
    trade.href = `./graphique.html?account=${encodeURIComponent(account.id)}`;
    actions.append(trade);
    if (account.phase === 'funded') {
        const amount = Number(account.payout.amount);
        const payout = element('button', 'button', 'Demander un retrait');
        payout.type = 'button';
        payout.disabled = amount <= 0;
        payout.title = amount > 0 ? '' : BLOCKERS[account.payout.blocker] ?? '';
        payout.addEventListener('click', async () => {
            if (!window.confirm(`Demander un retrait de ${money.format(amount)} ? La limite de perte passe alors à son niveau bloqué.`)) return;
            payout.disabled = true;
            const { data, error } = await supabase.rpc('request_prop_payout', { p_account_id: account.id });
            if (error) showMessage(error.message, 'error');
            else showMessage(`Retrait accepté : ${money.format(Number(data.trader_amount))} pour toi.`, 'success');
            load().catch(() => {});
        });
        actions.append(payout);
    }
    card.append(actions);
    return card;
}

function planCard(plan, activeCount) {
    const card = element('article', 'card prop-card');
    const head = element('header', 'prop-card__head');
    const title = element('h3', '', sizeLabel(plan.account_size));
    title.dataset.noTranslate = '';
    head.append(title);

    const facts = element('div', 'prop-facts');
    facts.append(
        fact('Objectif de gain', money.format(Number(plan.profit_target))),
        fact('Limite de perte', money.format(Number(plan.max_loss))),
        fact('Meilleure journée maximale', percent(plan.consistency)),
        fact('Gain d’un jour qualifiant', money.format(Number(plan.qualifying_profit))),
        fact('Retrait maximum', money.format(Number(plan.payout_max))),
        fact('Part du trader', percent(plan.trader_share))
    );

    const start = element('button', 'button button--primary', 'Démarrer l’évaluation');
    start.type = 'button';
    start.disabled = activeCount >= 5;
    start.addEventListener('click', async () => {
        if (!window.confirm(`Démarrer une évaluation ${sizeLabel(plan.account_size)} ?`)) return;
        start.disabled = true;
        const { error } = await supabase.rpc('start_prop_account', { p_plan_id: plan.id });
        if (error) showMessage(error.message, 'error');
        else showMessage(`Évaluation ${sizeLabel(plan.account_size)} démarrée.`, 'success');
        load().catch(() => {});
    });
    card.append(head, facts, start);
    if (activeCount >= 5) card.append(element('p', 'note', 'Cinq comptes actifs au maximum.'));
    return card;
}

function render(overview) {
    const accounts = overview.accounts ?? [];
    const active = accounts.filter((account) => account.status === 'active');
    const ended = accounts.filter((account) => account.status !== 'active');

    closedNotice.hidden = !overview.market_closed;
    document.getElementById('prop-active').textContent = String(active.length);
    document.getElementById('prop-funded').textContent = String(active.filter((account) => account.phase === 'funded').length);
    document.getElementById('prop-failed').textContent = String(accounts.filter((account) => account.status === 'failed').length);
    document.getElementById('prop-withdrawn').textContent = money.format(accounts.reduce((sum, account) => sum + Number(account.total_payout), 0));

    accountsHost.replaceChildren(...active.map(accountCard));
    document.getElementById('prop-accounts-empty').hidden = active.length > 0;
    plansHost.replaceChildren(...(overview.plans ?? []).map((plan) => planCard(plan, active.length)));

    endedBody.replaceChildren(...ended.map((account) => {
        const row = element('tr');
        row.append(
            element('td', '', sizeLabel(account.account_size)),
            element('td', '', PHASES[account.phase]),
            element('td', '', OUTCOMES[account.status] ?? '—'),
            element('td', '', money.format(Number(account.total_payout))),
            element('td', '', account.ended_at ? dateTime.format(new Date(account.ended_at)) : '—')
        );
        return row;
    }));
    document.getElementById('prop-ended-empty').hidden = ended.length > 0;

    payoutsBody.replaceChildren(...(overview.payouts ?? []).map((payout) => {
        const row = element('tr');
        row.append(
            element('td', '', sizeLabel(payout.account_size)),
            element('td', '', money.format(Number(payout.amount))),
            element('td', 'is-positive', money.format(Number(payout.trader_amount))),
            element('td', '', dateTime.format(new Date(payout.created_at)))
        );
        return row;
    }));
    document.getElementById('prop-payouts-empty').hidden = (overview.payouts ?? []).length > 0;
}

// The odds come from the demo account's trades: they change rarely, so they are computed once per visit.
let oddsDone = false;
async function loadOdds(plans) {
    if (oddsDone || !plans?.length) return;
    oddsDone = true;
    const { data, error } = await supabase.rpc('get_paper_portfolio');
    if (error) {
        document.getElementById('prop-odds-summary').textContent = 'Impossible de charger tes trades du compte démo.';
        return;
    }
    renderOdds({ history: data.history ?? [], initialBalance: Number(data.initial_balance) || 100000, plan: plans[0] });
}

async function load() {
    const { data, error } = await supabase.rpc('get_prop_overview');
    if (error) throw error;
    content.hidden = false;
    render(data);
    loadOdds(data.plans).catch((oddsError) => console.error('Unable to compute the evaluation odds:', oddsError));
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
