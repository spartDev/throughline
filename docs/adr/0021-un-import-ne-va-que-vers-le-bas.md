# Un import ne va que vers le bas, et le lint le vérifie

Le découpage tenait par discipline : `src/domain/` sans dépendance au serveur ni à Dolt, une phrase de `CLAUDE.md`, que rien ne vérifiait. L'interface, environ 70 % du code, n'avait pas de niveaux écrits : des fonctionnalités importaient des pages, et le socle (`lib/`, `ui/`, `i18n/`) une fonctionnalité. Ceux qui écrivent ce code, des agents pour la plupart, suivent une règle qui échoue plus sûrement qu'un paragraphe.

L'application garde donc la forme qu'elle avait déjà, **un cœur de calculs purs entouré d'entrées-sorties**, et la dit en une règle : **un import ne va que vers le bas**. `pnpm lint` la vérifie (`eslint.config.js`, par deux règles déjà installées : `@typescript-eslint/no-restricted-imports` pour les imports statiques, `no-restricted-syntax` pour les `import('…')`, dynamiques ou de type), et `src/server/testing/boundaries-lint.test.ts` essaie chaque frontière sur cette configuration.

## Les niveaux

| Dans | Du haut vers le bas |
| --- | --- |
| `src/` | `web/` et `server/`, qui ne s'importent jamais → `domain/` (calculs purs : ni Node, ni Fastify, ni React) → `shared/` (les formes des données que le serveur et l'interface échangent ; n'importe rien de `src/`) |
| `src/server/` | routes et assemblage (`api.ts`, `server.ts`, `cli.ts`, `live/`) → services (`projects/`, `metrics/`, `chronology/`) → `dolt/`, seul à écrire du SQL |
| `src/web/` | assemblage (`main.tsx`, `App.tsx`, `routes.tsx`) → `pages/` → fonctionnalités (`kanban/`, `epics/`, `metrics/`, `issue/`, `evening/`, `weekly/`, `velocity/`, `palette/`, `live/`, `shell/`) → `data/` → socle (`ui/`, `lib/`, `design/`, `theme/`, `shortcuts/`, `markdown/`, `i18n/`, `paths.ts`) |

Sauter un niveau est permis, et deux dossiers d'un même niveau peuvent s'importer.

Le domaine calcule directement les formes de `shared/` que l'API envoie : il n'y a pas de conversion entre un modèle interne et un contrat. L'application ne fait que lire, et ce qu'elle calcule est ce qu'elle montre.

## Écarts à l'adoption

La règle est posée sur le code tel qu'il est : 25 imports la contredisent, tous dans `shared/` et dans l'interface (aucun dans le domaine ni le serveur). `eslint-suppressions.json` les compte par fichier, et le lint ne passe que si ce compte n'augmente pas. Aucun n'est corrigé ici ; les pistes sont à confirmer ticket par ticket.

| Écart | Imports | Piste |
| --- | --- | --- |
| `shared/api.ts` importe six types du domaine | 5 | les déclarer dans `shared/` |
| `epics/`, `velocity/` et `weekly/` importent `Page` et `SectionTitle` de `pages/Page.tsx` | 8 | descendre ces deux briques de mise en page dans `ui/` |
| `evening/` et `issue/` importent une page (`SignalsLink`, `useProject`) | 2 | sortir chacun de sa page |
| `data/`, `i18n/` et `lib/` importent `metrics/format.ts` | 3 | le ranger avec `i18n/format.ts` |
| `ui/`, `lib/signals.ts` et `i18n/catalog/kanban.ts` importent `data/` | 7 | lire les types dans `shared/`, monter `lib/signals.ts` dans une fonctionnalité |

## Considered Options

- **L'architecture hexagonale avec ses dossiers (`ports/`, `adapters/`, `use-cases/`), clean ou onion** — écartées : une seule source (Dolt), une seule sortie (HTTP), aucune écriture. Le seul port utile existe déjà (`DoltClient`, que les tests remplacent). Des couches et des convertisseurs en plus doubleraient les fichiers de chaque fonctionnalité sans rien protéger.
- **Le DDD tactique (agrégats, repositories)** — écarté : sans écriture, il n'y a pas d'invariant à garder. Le vocabulaire commun, lui, est dans `CONTEXT.md`.
- **SOLID comme règle** — écarté : ces principes visent des classes, et le code est fait de fonctions et de modules. Deux restent comme repères : un module porte un terme de `CONTEXT.md`, et le domaine n'importe pas d'entrées-sorties.
- **Un outil dédié aux frontières (eslint-plugin-boundaries, dependency-cruiser)** — écarté pour l'instant : une dépendance de plus, quand des règles déjà installées suffisent. Leur limite : elles lisent le texte de l'import (`../pages/Page`), pas le fichier qu'il désigne. À reprendre si le dépôt adopte des alias de chemin, ou s'il faut régler les imports entre fonctionnalités.
- **Regrouper les fonctionnalités sous `src/web/features/`, ou le domaine en sous-dossiers** — écarté : des centaines d'imports à réécrire, alors que les listes de `eslint.config.js` disent déjà le niveau de chaque dossier.
- **Un commentaire `eslint-disable` sur chaque écart connu** — écarté : 25 lignes de plus dans 19 fichiers. Le fichier de suppressions d'ESLint les tient en un seul endroit.

## Consequences

- Un import qui remonte fait échouer `pnpm lint`, donc le pre-commit et la CI, avec un message qui dit la frontière et cite cet ADR.
- Un import relatif s'écrit sous sa forme la plus courte : `../api`, jamais `./../api` ni `metrics/../api`. Les règles lisent son texte, qui doit dire où il va.
- Un nouveau dossier de `src/web/` s'inscrit à son niveau dans `eslint.config.js` (`WEB_FEATURES` ou `WEB_BASE`) : le test échoue tant qu'il n'y est pas.
- `eslint-suppressions.json` ne fait que diminuer. Corriger un écart fait échouer le lint (« suppressions left that do not occur anymore ») jusqu'à `pnpm lint --prune-suppressions`. Le compte est par fichier : dans un fichier déjà listé, un écart peut en remplacer un autre sans que le lint le voie.
- Les imports entre fonctionnalités ne sont pas réglés : `weekly/` importe `evening/`, `palette/` et `shell/` s'importent l'un l'autre.
- Les tests et leurs outils (`*.test.ts`, `*.test.tsx`, `testing/`, `src/web/test/`) ne sont pas soumis à la règle.
