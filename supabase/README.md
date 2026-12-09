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

## Prop firms (jeu fictif)

- Chaque trade clôturé sur le compte démo ajoute ou retire des points : 1 point par dollar de résultat net. Le solde peut passer sous zéro. Le mode replay ne compte pas.
- Les points achètent un challenge de 150 000 $ à 10 000 000 $ (table `prop_plans`). Cinq comptes actifs au maximum.
- Un challenge a deux phases (objectif de 8 % puis 5 %), une perte du jour limitée à 5 % et une perte totale limitée à 10 % de la taille du compte, avec 4 jours de trading minimum par phase. Le jour change à minuit, heure de New York.
- Une limite dépassée ferme les positions et termine le compte. Un objectif est validé une fois les gains encaissés, sans position ni ordre en attente.
- Sur un compte financé, les gains se retirent en points (80 %) après 4 jours de trading ; le compte revient alors à sa taille de départ.
- Toutes les règles sont appliquées côté serveur (`evaluate_prop_account`) : le navigateur ne peut ni créditer des points ni modifier un compte.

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
