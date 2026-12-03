# Tradio

Plateforme de trading simulé : graphiques, compte démo de 100 000 $ et classement entre joueurs.
Aucun argent réel n'est en jeu. Ce n'est ni un service de courtage ni un conseil financier.

## Fonctionnalités

- **Graphiques** : bougies en temps réel (cryptos), jusqu'à quatre graphiques côte à côte, indicateurs
  (volume, volume profile, moyennes mobiles, Bollinger, VWAP, RSI, MACD, Stochastique, ATR) et outils de dessin
  (lignes, rectangle, Fibonacci, règle, positions longue et courte avec ratio risque / rendement).
- **Trading simulé** : positions longues et courtes, levier de 1× à 10×, ordres au marché et limite,
  take profit et stop loss à glisser sur le graphique, frais et spread simulés, liquidation.
- **Mode replay** : rejouer l'historique bougie par bougie et s'entraîner sur un compte séparé.
- **Suivi** : historique des trades, courbe du capital, tableau de bord, classement par P&L.
- **Marchés** : actions et ETF américains, indices, cryptos, forex et matières premières.
- **Compte** : inscription, profil avec avatar, thème clair ou sombre, langues (français, anglais, espagnol).

## Structure

| Dossier | Contenu |
|---|---|
| `index.html` | Page d'accueil et classement |
| `pages/` | Graphiques, marchés, tableau de bord, profil, connexion |
| `js/` | Modules JavaScript (ES modules, sans étape de build) |
| `css/` | Feuilles de style |
| `supabase/migrations/` | Schéma de la base et moteur de trading (SQL) |
| `supabase/functions/` | Fonctions serveur : ordres, cotations, mise à jour des cours |

## Lancer le site en local

Le site est statique : n'importe quel serveur de fichiers suffit.

```bash
npx http-server -p 5599 -c-1 .
```

Puis ouvrir http://localhost:5599.

## Serveur

La base, l'authentification et les fonctions serveur sont hébergées sur Supabase.
La mise en place (migrations, fonctions, secrets) est décrite dans [supabase/README.md](supabase/README.md).

Les clés d'API et les mots de passe ne doivent jamais être écrits dans ce dépôt.
