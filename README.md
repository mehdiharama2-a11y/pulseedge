# PulseEdge

PulseEdge est un dashboard de monitoring temps réel des écarts bid/ask entre six exchanges centralisés. La V1 détecte des opportunités indicatives dont le gain net de frais taker est supérieur ou égal à 0,50 %. Elle n'exécute aucun ordre.

## Démarrage rapide

Prérequis : Node.js 22+.

```bash
npm install
npm run dev
```

Ouvrir ensuite [http://localhost:3000](http://localhost:3000). Le gateway écoute sur `ws://localhost:8787` et expose un diagnostic HTTP sur [http://localhost:8787/health](http://localhost:8787/health).

Le mode démo est la valeur par défaut. Il produit un flux déterministe suffisamment réaliste pour tester l'interface sans dépendre de la disponibilité ou de la localisation des APIs CEX.

Le dashboard détecte automatiquement le fuseau IANA du navigateur (`Africa/Casablanca`, `Asia/Tokyo`, etc.) et le transmet au gateway. Aucun réglage manuel n'est nécessaire.

Le profil de sécurité et la checklist de déploiement sont détaillés dans [`SECURITY.md`](SECURITY.md). En production, `NEXT_PUBLIC_GATEWAY_URL` doit utiliser `wss://` et `ALLOWED_ORIGINS` doit contenir l'origine HTTPS exacte du dashboard.

L'interface détecte également la langue du navigateur au premier lancement. Le sélecteur du header permet de basculer instantanément entre English, Español, Français et Deutsch ; le choix est mémorisé dans le navigateur.

## Mode live

```bash
DATA_MODE=live npm run dev
```

Pour limiter les exchanges :

```bash
DATA_MODE=live ENABLED_EXCHANGES=binance,okx,bybit npm run dev
```

Chaque adaptateur utilise une connexion publique et souscrit aux dix marchés. Le gestionnaire applique heartbeat et reconnexion exponentielle. Les listings et formats d'API peuvent évoluer : valider les symboles et les barèmes avant toute démonstration live.

## Fonctionnement

```text
6 flux CEX publics ──► normalisation des quotes ──► moteur incrémental
                                                          │
                                             filtre net ≥ 0,50 %
                                                          │
                                             WebSocket du gateway
                                                          │
                                             dashboard Next.js
```

Le moteur recalcule seulement les directions affectées par une nouvelle quote. Il n'attend pas un intervalle de publication. Le navigateur reçoit chaque événement et applique les changements au prochain frame de rendu avec `requestAnimationFrame`; cette optimisation n'est pas sur le chemin critique du monitoring.

Règles de stabilité :

- entrée à 0,50 % net ;
- maintien jusqu'à 0,40 % ;
- retrait après 750 ms sous le seuil de sortie ;
- expiration si une quote a plus de 1 500 ms ;
- comparaison refusée si les réceptions diffèrent de plus de 1 000 ms ;
- identifiant stable `paire:exchange_achat->exchange_vente`.

Le board conserve toutes les opportunités éligibles en mémoire mais affiche uniquement le top 20 après filtrage.

## Simulation et analytique

La V1 utilise une base fixe de 100 USD, réutilisée théoriquement sans capitalisation. Une exploitation simulée est comptée uniquement lorsque les deux quotes ont changé depuis l'exploitation précédente, que le gain reste supérieur ou égal à 0,50 % et qu'au moins une seconde s'est écoulée. Ce compteur ne représente pas une exécution réelle.

Les statistiques sont calculées sur l'heure locale en cours et clôturées à chaque changement d'heure. Six camemberts présentent les répartitions par paire, niveau de gain, exchange d'achat, exchange de vente, durée de vie et fraîcheur.

Les captures et cycles de vie sont persistés dans `data/`. À minuit dans chaque fuseau actif, le gateway génère automatiquement :

```text
data/reports/<fuseau>/<date>/
├── opportunities.csv
├── hourly-summary.csv
└── daily-report.md
```

Le job est idempotent et génère aussi le rapport manquant au prochain démarrage si le gateway était arrêté à minuit. Les liens de téléchargement apparaissent dans le dashboard.

## Limites assumées

- Capital supposé déjà positionné sur chaque exchange.
- Coinbase USD est normalisé vers USDT sans correction dynamique USD/USDT.
- Les opportunités utilisent le meilleur ask à l'achat et le meilleur bid à la vente.
- La projection sur 100 USD est linéaire et n'intègre pas la profondeur du carnet, le slippage, les soldes ou les ordres partiellement exécutés.
- Les frais sont des valeurs taker conservatrices configurées dans `apps/gateway/src/config.ts`.
- Ce produit est un outil de monitoring, pas un conseil financier ni un moteur d'exécution.

## Santé des connexions

Chaque adaptateur maintient sa connexion avec le heartbeat propre au CEX. Un watchdog ferme uniquement un flux devenu silencieux au-delà de son délai autorisé, puis applique une reconnexion exponentielle. KuCoin utilise les valeurs `pingInterval` et `pingTimeout` fournies par son endpoint bootstrap. Le endpoint public `/health` expose uniquement l'état et le mode. Les diagnostics détaillés sont disponibles sur `/internal/health` avec `Authorization: Bearer <HEALTH_TOKEN>`.

## Commandes

```bash
npm run dev        # gateway + frontend
npm run test       # moteur, protocole et contrôles de sécurité
npm run typecheck  # TypeScript complet
npm run build      # builds de production
```

## Structure

```text
apps/gateway/      ingestion CEX, moteur, mode démo, WebSocket public
apps/web/          dashboard Next.js
packages/shared/   contrats TypeScript partagés
```

La V2 pourra ajouter la simulation de profondeur, les soldes authentifiés et l'exécution contrôlée. Ces fonctions sont volontairement absentes de la V1.
