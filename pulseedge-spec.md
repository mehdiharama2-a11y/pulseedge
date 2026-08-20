# PulseEdge — CEX Arbitrage Opportunity Board
## Technical Specification v1 — Monitoring

> **Statut d'implémentation (20 août 2026)** : la V1 est recentrée sur le monitoring, sans
> exécution d'ordres. Le moteur traite chaque quote dès son arrivée, publie les opportunités à
> partir de 0,50 % net et utilise une hystérésis de sortie à 0,40 %. Le README décrit le contrat
> exécutable et les commandes du projet. Le board affiche le top 20, persiste les cycles de vie,
> calcule les exploitations simulées sur une base fixe de 100 USD et produit des rapports
> horaires/journaliers selon le fuseau IANA détecté automatiquement.

---

## 1. Objectif

Application de monitoring qui affiche, en temps réel, un classement des opportunités d'arbitrage entre 6 CEX
sur les 10 paires les plus liquides, avec gain net déjà calculé (frais déduits) sur une base
de 100 USD, du plus profitable au moins profitable — sans jamais exposer la logique de calcul
propriétaire (gateway séparé), seulement le résultat. La V1 observe et mesure : elle ne place
aucun ordre et ne présente pas les gains comme garantis.

**Hypothèse assumée et affichée à l'utilisateur** : le capital est déjà positionné sur chaque
exchange (pas de transfert on-chain en temps réel). Le calcul reflète un scénario "soldes déjà
en place", pas un arbitrage avec mouvement de fonds inter-exchange.

---

## 2. Exchanges ciblés (6)

| Exchange | Type de flux public | Note technique |
|---|---|---|
| Binance | WebSocket public, aucune auth | Le plus liquide, référence de profondeur |
| OKX | WebSocket public, aucune auth | Bonne liquidité, frais bas |
| Bybit | WebSocket public, aucune auth | Historiquement dérivés, spot en croissance |
| Kraken | WebSocket public, aucune auth | Symboles non-standard (voir §4) |
| Coinbase Advanced Trade | WebSocket public, aucune auth | **Paires en USD/USDC, pas USDT** (voir §3) |
| KuCoin | WebSocket public, **nécessite un token bootstrap via REST** avant connexion WS | Limite 100 symboles/souscription |

**Point technique à ne pas rater** : KuCoin est le seul des 6 qui ne permet pas de se connecter
directement en WSS — il faut d'abord un appel REST (`POST /api/v1/bullet-public`) qui retourne
une URL de connexion + un token temporaire. C'est un vrai détail d'intégration à gérer dans ton
gateway, pas juste "un WebSocket de plus".

---

## 3. Top 10 paires — communes aux 6 exchanges

Contrainte réelle : Coinbase ne liste pas de paires `-USDT` pour la plupart des actifs
(restriction réglementaire US) — ses paires principales sont en `-USD`. Pour que la comparaison
inter-exchange reste valide, deux options :

- **Option A (recommandée pour V1)** : traiter USDT ≈ USD (écart généralement < 0.05%,
  négligeable pour une V1 portfolio, mais **documente cette approximation explicitement dans
  l'UI** — c'est le genre de rigueur qui se remarque en entretien).
- **Option B (V2)** : ajouter un flux de prix USDT/USD (dispo sur Kraken, Coinbase) pour corriger
  dynamiquement l'écart, si tu veux pousser la précision.

Les 10 paires les plus liquides, disponibles sous une forme ou une autre sur les 6 exchanges :

| # | Paire | Binance | OKX | Bybit | Kraken | Coinbase | KuCoin |
|---|---|---|---|---|---|---|---|
| 1 | BTC/USDT | BTCUSDT | BTC-USDT | BTCUSDT | XBT/USDT | BTC-USD* | BTC-USDT |
| 2 | ETH/USDT | ETHUSDT | ETH-USDT | ETHUSDT | ETH/USDT | ETH-USD* | ETH-USDT |
| 3 | SOL/USDT | SOLUSDT | SOL-USDT | SOLUSDT | SOL/USDT | SOL-USD* | SOL-USDT |
| 4 | XRP/USDT | XRPUSDT | XRP-USDT | XRPUSDT | XRP/USDT | XRP-USD* | XRP-USDT |
| 5 | DOGE/USDT | DOGEUSDT | DOGE-USDT | DOGEUSDT | DOGE/USDT | DOGE-USD* | DOGE-USDT |
| 6 | ADA/USDT | ADAUSDT | ADA-USDT | ADAUSDT | ADA/USDT | ADA-USD* | ADA-USDT |
| 7 | AVAX/USDT | AVAXUSDT | AVAX-USDT | AVAXUSDT | AVAX/USDT | AVAX-USD* | AVAX-USDT |
| 8 | LINK/USDT | LINKUSDT | LINK-USDT | LINKUSDT | LINK/USDT | LINK-USD* | LINK-USDT |
| 9 | LTC/USDT | LTCUSDT | LTC-USDT | LTCUSDT | LTC/USDT | LTC-USD* | LTC-USDT |
| 10 | BCH/USDT | BCHUSDT | BCH-USDT | BCHUSDT | BCH/USDT | BCH-USD* | BCH-USDT |

`*` = paire Coinbase réellement en USD, traitée comme ≈ USDT (voir approximation ci-dessus).

BCH est listé sur les 6 exchanges sans exception — c'est pour ça qu'il remplace TON, dont la
disponibilité sur Kraken/Coinbase n'est pas garantie. Vérifie quand même via l'endpoint REST
`instruments`/`products` de chaque exchange avant de committer le mapping en dur — les listings
changent.

---

## 4. Normalisation des symboles — le vrai piège d'intégration

Chaque exchange a son propre format. Kraken est le cas le plus déviant (BTC = "XBT" en
nomenclature ISO 4217-like historique). Tu as besoin d'une couche de normalisation centrale :

```ts
// symbol-map.ts
type CanonicalPair = "BTC-USDT" | "ETH-USDT" | /* ... */;

const SYMBOL_MAP: Record<Exchange, Record<CanonicalPair, string>> = {
  binance:  { "BTC-USDT": "BTCUSDT", "ETH-USDT": "ETHUSDT", /* ... */ },
  okx:      { "BTC-USDT": "BTC-USDT", "ETH-USDT": "ETH-USDT", /* ... */ },
  bybit:    { "BTC-USDT": "BTCUSDT", "ETH-USDT": "ETHUSDT", /* ... */ },
  kraken:   { "BTC-USDT": "XBT/USDT", "ETH-USDT": "ETH/USDT", /* ... */ },
  coinbase: { "BTC-USDT": "BTC-USD",  "ETH-USDT": "ETH-USD",  /* ... */ },
  kucoin:   { "BTC-USDT": "BTC-USDT", "ETH-USDT": "ETH-USDT", /* ... */ },
};
```

Ne code jamais cette table à la main sans vérification — récupère la liste réelle de symboles
via l'endpoint REST public "instruments"/"products"/"AssetPairs" de chaque exchange au démarrage
de ton gateway, et valide que ton mapping correspond. C'est un détail qui, bien fait, montre une
vraie discipline d'intégration multi-API.

---

## 5. Frais de base (tier non-VIP) — snapshot à date d'écriture, à vérifier en continu

| Exchange | Maker | Taker | Source à citer dans le code |
|---|---|---|---|
| Binance | 0.10% | 0.10% | binance.com/en/fee/schedule |
| OKX | 0.08% | 0.10% | okx.com/fees |
| Bybit | 0.10% | 0.10% | bybit.com/en/fee-rate |
| Kraken | ~0.16–0.25%* | ~0.26–0.40%* | kraken.com/features/fee-schedule |
| Coinbase Advanced Trade | 0.40% | 0.60% | coinbase.com/advanced-fees |
| KuCoin | 0.10% | 0.10% | kucoin.com/vip/level |

`*` Kraken a un barème par palier de volume — utilise le taux du palier le plus bas (compte non
financé) pour rester conservateur.

**Ces frais ne sont jamais dans le flux WebSocket public** — ils dépendent du compte (tier,
volume 30j, détention de token natif). Traite-les comme des constantes de configuration,
affiche un timestamp `fee_schedule_updated_at` dans l'UI, et prévois une tâche de vérification
manuelle mensuelle plutôt que de les considérer figées pour toujours.

---

## 6. Schéma de données exposé (public, minimal)

```ts
interface OpportunityEvent {
  id: string;
  pair: CanonicalPair;              // "BTC-USDT"
  exchange_buy: Exchange;
  exchange_sell: Exchange;
  gross_spread_pct: number;         // écart brut avant frais
  net_gain_pct: number;             // % net, frais des 2 jambes déduits — la vraie base du ranking
  projections: {
    on_100_usd: number;             // gain net en USD sur 100 USD engagés
    on_1000_usd: number;            // gain net en USD sur 1000 USD engagés
  };
  fees_applied: {                   // transparence, sans révéler le calcul de faisabilité
    buy_taker_fee_pct: number;
    sell_taker_fee_pct: number;
  };
  detected_at: number;              // epoch ms
  rank: number;                     // position dans le classement, recalculé à chaque tick
}
```

**Important sur la projection à 1000 USD** : à pourcentage net identique, le gain en USD scale
linéairement (10× le gain à 100 USD) — mais ne le présente jamais comme garanti à ce montant.
La vraie contrainte, c'est la profondeur de carnet : 1000 USD peut manger plusieurs niveaux du
book et subir plus de slippage que 100 USD, donc le `net_gain_pct` réellement capturable peut
être plus bas à 1000 USD qu'à 100 USD. Le calcul projeté (`on_1000_usd = net_gain_pct * 1000`)
reste une **extrapolation linéaire simplifiée**, pas une simulation d'exécution réelle sur le
carnet — dis-le explicitement dans l'UI (ex. un tooltip "projection linéaire, hors slippage
de profondeur") pour ne pas prétendre à une précision que tu n'as pas.

Ce que tu **n'exposes jamais** dans ce schéma : profondeur de carnet brute, poids de confiance
interne, estimation de fenêtre de survie, logique de détection — tout ça reste dans ton moteur
privé.

---

## 7. Formule de gain net (pour référence — logique publique assumée)

```
// Le % net est la vraie unité de mesure — indépendante du montant engagé
net_gain_pct =
    (sell_price * (1 - sell_taker_fee)) / (buy_price * (1 + buy_taker_fee)) - 1

// Projections dérivées, affichées côte à côte dans le board
on_100_usd  = net_gain_pct * 100
on_1000_usd = net_gain_pct * 1000   // extrapolation linéaire — voir avertissement §6
```

Classement : tri décroissant par `net_gain_pct`, sur les 10 paires × les paires d'exchanges
pertinentes (30 combinaisons possibles par paire sur 6 exchanges — C(6,2) = 15 sens d'achat/vente
uniques ×2 directions = 30). Affiche uniquement les entrées où `net_gain_pct > 0` — les négatives
et nulles sont filtrées, pas juste grisées, pour garder le board lisible. Le maximum théorique
est de 300 directions (30 par paire × 10 paires), même si seules les opportunités au-dessus du
seuil d'entrée de 0,50 % sont publiées.

---

## 8. Architecture frontend

```
pulseedge/
├── app/
│   ├── layout.tsx              # shell, SSR statique
│   └── page.tsx                # board principal
├── components/
│   ├── OpportunityTable.tsx    # TanStack Table + virtualisation
│   ├── OpportunityRow.tsx      # countdown local par ligne (si tu gardes une notion d'expiration)
│   └── FeeDisclosureBadge.tsx  # affiche fee_schedule_updated_at
├── lib/
│   ├── ws-client.ts            # connexion WS vers TON gateway privé (pas les exchanges directs)
│   ├── symbol-map.ts           # normalisation (référence, le calcul réel reste côté gateway)
│   └── store.ts                # Zustand — liste d'opportunités, tri, filtrage
├── workers/
│   └── event-parser.worker.ts  # parsing du flux hors thread principal
└── types/
    └── opportunity.ts          # OpportunityEvent
```

Le frontend ne parle **qu'à ton gateway privé** (un seul WebSocket sortant), jamais directement
aux 6 exchanges — ça garde toute la logique de calcul, les clés API si tu en ajoutes plus tard,
et la stratégie de détection entièrement côté serveur, invisible dans le code du repo public.

---

## 9. Ordre de build technique

Pas de découpage temporel — l'ordre logique de dépendance entre les pièces :

1. **Gateway privé d'abord** — connecte les 6 flux WS réels (voir §3-4 pour les endpoints et la
   normalisation), calcule `OpportunityEvent` en live, expose-le sur un WebSocket local. Sans ça,
   rien en aval n'a de sens à tester.
2. **`symbol-map.ts` + validation REST** — vérifie la présence réelle de BCH (et des 9 autres
   paires) sur les 6 exchanges via leurs endpoints `instruments`/`products`/`AssetPairs` avant de
   figer le mapping.
3. **Setup Next.js App Router** + structure de dossiers du §8, branché directement sur le
   WebSocket du gateway — pas d'étape intermédiaire avec des données statiques, le gateway étant
   déjà la source de vérité dès le départ.
4. **`OpportunityTable`** avec tri par `net_gain_pct`, colonnes `on_100_usd` / `on_1000_usd`,
   filtrage des entrées ≤ 0, virtualisation pour tenir jusqu'à 30 lignes sans latence de rendu.
5. **Web Worker de parsing** pour ne jamais bloquer le thread de rendu, même si le gateway pousse
   des updates en rafale.
6. **Reconnexion + indicateur de fraîcheur** (`detected_at` relatif) sur la connexion unique
   frontend→gateway.
7. **README** documentant explicitement les hypothèses assumées (capital déjà positionné,
   USDT≈USD sur Coinbase, projection linéaire à 1000 USD hors slippage de profondeur) — c'est un
   artefact d'entretien à part entière, pas un détail cosmétique.
8. **Déploiement** — frontend sur Vercel ; le gateway reste privé, hébergé séparément, jamais
   commité dans le repo public.

---

## 10. Ce que ce projet démontre en entretien

- Intégration multi-API réelle avec gestion des divergences de format (Kraken, KuCoin bootstrap)
- Compréhension de microstructure de marché (maker/taker, notion de faisabilité)
- Séparation propre moteur privé / interface publique — un vrai réflexe d'architecture produit
- Rigueur sur les hypothèses assumées et documentées plutôt que cachées (USDT≈USD, capital
  pré-positionné) — ça se remarque plus qu'un chiffre qui a l'air juste mais ne l'est pas
