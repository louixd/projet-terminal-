// Chances of passing a prop firm evaluation, estimated from the trader's own closed trades.
// Each simulated day replays one of the trader's real days, picked at random, until the evaluation ends.

export const MIN_TRADES = 10;
export const MIN_DAYS = 5;
export const MAX_DAYS = 90;
export const MULTIPLIERS = [0.25, 0.5, 1, 1.5, 2, 3, 5];

// Result of each trading day, as a share of the account it was made on.
export function dailyReturns(history, initialBalance) {
    const days = new Map();
    for (const trade of history) {
        const pnl = Number(trade.realized_pnl);
        const closed = new Date(trade.closed_at);
        if (!Number.isFinite(pnl) || Number.isNaN(closed.getTime())) continue;
        const key = closed.toISOString().slice(0, 10);
        days.set(key, (days.get(key) ?? 0) + pnl / initialBalance);
    }
    return [...days.values()];
}

// rules: target, maxLoss, lock and consistency, the first three as shares of the account size.
export function simulateOdds(returns, rules, { runs = 4000, random = Math.random } = {}) {
    return MULTIPLIERS.map((multiplier) => {
        let passed = 0;
        let failed = 0;
        const durations = [];
        for (let run = 0; run < runs; run += 1) {
            let gain = 0;
            let best = 0;
            let high = 0;
            let floor = -rules.maxLoss;
            let outcome = 'open';
            for (let day = 1; day <= MAX_DAYS; day += 1) {
                const result = returns[Math.floor(random() * returns.length)] * multiplier;
                gain += result;
                if (gain <= floor) {
                    outcome = 'failed';
                    break;
                }
                best = Math.max(best, result);
                high = Math.max(high, gain);
                // The loss limit follows the highest end-of-day balance, then locks just above the starting balance.
                floor = Math.max(floor, Math.min(rules.lock, high - rules.maxLoss));
                if (gain >= rules.target && best <= rules.consistency * gain) {
                    outcome = 'passed';
                    durations.push(day);
                    break;
                }
            }
            if (outcome === 'passed') passed += 1;
            else if (outcome === 'failed') failed += 1;
        }
        durations.sort((a, b) => a - b);
        return {
            multiplier,
            pass: passed / runs,
            fail: failed / runs,
            open: (runs - passed - failed) / runs,
            days: durations.length ? durations[Math.floor(durations.length / 2)] : null
        };
    });
}

// Rounded shares never show a small risk as 0 % or a near-certain outcome as 100 %.
const share = (value) => {
    if (value > 0 && value < 0.01) return '< 1 %';
    if (value > 0.99 && value < 1) return '> 99 %';
    return `${Math.round(value * 100)} %`;
};
const cell = (text, className = '') => {
    const node = document.createElement('td');
    node.textContent = text;
    if (className) node.className = className;
    return node;
};

export function renderOdds({ history, initialBalance, plan }) {
    const summary = document.getElementById('prop-odds-summary');
    const wrap = document.getElementById('prop-odds-wrap');
    const body = document.getElementById('prop-odds');
    const verdict = document.getElementById('prop-odds-verdict');
    const returns = dailyReturns(history, initialBalance);
    const trades = history.filter((trade) => Number.isFinite(Number(trade.realized_pnl))).length;

    if (trades < MIN_TRADES || returns.length < MIN_DAYS) {
        summary.textContent = `Il faut au moins ${MIN_TRADES} trades clôturés sur ${MIN_DAYS} jours différents du compte démo. Tu en as ${trades} sur ${returns.length} jour(s).`;
        wrap.hidden = true;
        verdict.hidden = true;
        return;
    }

    const size = Number(plan.account_size);
    const rows = simulateOdds(returns, {
        target: Number(plan.profit_target) / size,
        maxLoss: Number(plan.max_loss) / size,
        lock: Number(plan.lock_offset) / size,
        consistency: Number(plan.consistency)
    });
    const top = rows.reduce((best, row) => (row.pass > best.pass ? row : best), rows[0]);

    summary.textContent = `Calcul sur tes ${trades} derniers trades clôturés du compte démo, répartis sur ${returns.length} jours.`;
    body.replaceChildren(...rows.map((row) => {
        const line = document.createElement('tr');
        if (row === top && top.pass > 0) line.className = 'is-best';
        line.append(
            cell(`× ${String(row.multiplier).replace('.', ',')}`),
            cell(share(row.pass), 'is-positive'),
            cell(share(row.fail), 'is-negative'),
            cell(share(row.open)),
            cell(row.days == null ? '—' : String(row.days))
        );
        return line;
    }));
    wrap.hidden = false;
    verdict.hidden = false;
    verdict.textContent = top.pass > 0
        ? `Meilleure taille : × ${String(top.multiplier).replace('.', ',')} de ta taille habituelle, avec ${share(top.pass)} de réussite.`
        : 'Avec tes résultats actuels, aucune taille de position ne passe l’évaluation dans la simulation.';
}
