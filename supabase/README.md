# Portefeuille simulé

## Comportement

- Chaque compte reçoit un portefeuille de 100 000 USD virtuels.
- Tout actif coté en dollars chez Twelve Data est accepté (actions, ETF, indices, cryptos comme BTC/USD, forex comme EUR/USD, or XAU/USD), en positions longues ou courtes (short), avec un levier de 1× à 10×.
- « Acheter / Long » ouvre une position longue, « Vendre / Short » une position courte, au marché ou en ordre limite (buy limit / sell limit). Chaque position se ferme depuis la liste des positions ouvertes.
- « Historique » récapitule les trades clôturés : entrée, sortie, marge investie, levier, exposition, P&L, rendement et durée.
- La marge est réservée à l’ouverture. Une position est liquidée si sa perte atteint cette marge. Des frais de 0,05 % par côté et un spread de 0,02 % sont simulés; les dividendes, intérêts et le glissement ne le sont pas.
- Le compte démo peut être remis à 100 000 USD (positions, ordres et historique supprimés).
- L’apparence du graphique, les indicateurs, les dessins et la disposition sont enregistrés dans le compte.
- En mode replay, les ordres passent sur un compte d’entraînement local, séparé du compte démo.
- Les ordres et soldes sont stockés dans Supabase et isolés par utilisateur. Le classement public ne montre que le pseudonyme et les résultats agrégés.
- Les cours de position et les classements sont recalculés en continu. Les deux classements portent sur les 7 derniers jours : le compte démo d’un côté, les comptes prop firm financés de l’autre.
- Le symbole choisi sur le graphique est repris dans le ticket d’ordre.

## Prop firms (simulation)

Les règles suivent le plan LucidFlex de Lucid Trading (centre d’aide lu le 9 décembre 2026), adaptées à la taille du compte à partir du plan 150 000 $. La simulation est indépendante de Lucid Trading.

- Une évaluation se démarre librement, de 150 000 $ à 10 000 000 $ (table `prop_plans`). Cinq comptes actifs au maximum.
- Évaluation en une étape : objectif de gain de 6 %, sans nombre de jours minimum. La meilleure journée ne doit pas dépasser 40 % du gain total.
- Limite de perte de 3 %, suiveuse en fin de journée : elle suit le plus haut solde de clôture puis se bloque juste au-dessus du solde de départ. La toucher en cours de journée termine le compte.
- Compte financé : même limite de perte, sans règle de régularité. Retrait après 5 journées d’au moins taille / 600 de gain : la moitié des gains, plafonnée à 2 % de la taille, dont 90 % pour le trader. Un retrait bloque la limite de perte à son niveau final. Après 5 retraits le compte est terminé.
- Les positions des comptes prop sont fermées à 16 h 45, heure de New York ; les ordres sont refusés jusqu’à 18 h et le week-end. La journée change à 17 h.
- Non simulé : limites de contrats, plan de montée en taille, limite de perte journalière optionnelle, prix d’achat.
- Toutes les règles sont appliquées côté serveur (`prop_evaluate`) : le navigateur ne peut pas modifier un compte.

Il s’agit uniquement d’une simulation, pas d’un service de courtage ni d’un conseil financier. Aucun argent réel n’est en jeu.

## Déploiement Supabase

1. Appliquer les migrations du dossier `supabase/migrations`.
2. Créer une clé [Twelve Data](https://twelvedata.com/) et vérifier que le forfait choisi autorise l’usage et l’affichage des cotations dans l’application. Les quotas dépendent du nombre de symboles actifs et des appels d’ordres; le forfait gratuit peut ne pas suffire pour plusieurs positions ouvertes.
3. Dans **Supabase → Edge Functions → Secrets**, définir `TWELVE_DATA_API_KEY` et `PAPER_TRADING_CRON_SECRET`.
4. Dans **Supabase Vault**, créer un secret nommé `paper_trading_cron_secret` avec exactement la même valeur que `PAPER_TRADING_CRON_SECRET`. Ne pas mettre cette valeur dans le dépôt ni dans le navigateur.
5. Déployer les fonctions `paper-trade`, `refresh-paper-market` et `market-candles` (`supabase functions deploy paper-trade refresh-paper-market market-candles`).
6. Dans l’éditeur SQL Supabase, lancer `select public.schedule_hourly_paper_market_refresh();` pour activer le cron horaire.

La migration crée les tables, les politiques RLS, les fonctions sécurisées et le planificateur. Si le secret Vault n’existe pas lors de son application, l’étape 6 est nécessaire après sa création. L’URL du projet utilisée par le cron doit correspondre à l’URL Supabase de `js/supabase.js`.

Les clés Twelve Data et cron doivent rester côté serveur. Les mises à jour horaires ne commencent qu’après le déploiement des fonctions, l’application des migrations et la configuration des secrets.
