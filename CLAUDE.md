# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

## Throughline

App web locale (lecture seule) qui suit les tickets beads de tous les Projets Dolt et calcule des métriques de flux. Vocabulaire : `CONTEXT.md`. Décisions : `docs/adr/`.

```bash
pnpm dev          # serveur Fastify (127.0.0.1:5179, tsx watch) + Vite (5173, proxy /api)
pnpm build        # interface → dist/web, serveur → dist/cli.js (esbuild)
pnpm start        # = throughline : sert dist/web et ouvre le navigateur
pnpm test         # vitest
pnpm typecheck && pnpm lint
```

- `src/domain/` : logique métier pure (Transitions, Livraisons, Blocage, durées) — aucune dépendance au serveur ni à Dolt.
- `src/server/` : Fastify, config (`~/.config/throughline/config.json`, racines par défaut `~/Developer`), CLI.
- `src/web/` : React 19 + Tailwind 4 + TanStack Query.
- Nom visible : Throughline (`src/web/lib/appName.ts`). Rien de ce que voit l'utilisateur (catalogue, `index.html`, raisons renvoyées par le serveur, sortie de la CLI) ne cite beads ni bd : il suit des Projets, pas un outil (garde du catalogue : `src/web/i18n/noUnderlyingTool.test.ts`).

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->


## Build & Test

- Les tests d'intégration exigent `dolt` dans le PATH (et `bd` pour `bd.integration.test.ts` et `live.integration.test.ts`) : sans eux ils sont sautés, pas en échec, et chaque fichier concerné l'écrit (`ATTENTION : « dolt » est introuvable…`, `… existe mais ne peut pas être lancé…` ou `… existe mais « dolt version » échoue…`, selon la cause). Lancez la suite avec eux avant de valider un changement des lectures Dolt.
- Ne tenez pas la boucle d'événements du worker de vitest bloquée longtemps d'un seul tenant : au-delà de 60 s, il ne lit plus à temps les réponses de son processus principal, et la suite sort en code 1 sur « Timeout calling "onTaskUpdate" » alors que tous les tests passent (bdesk-8g5). Les fichiers d'initialisation rendent déjà la main avant chaque test ; dans un crochet ou un test qui enchaîne des commandes synchrones (les bases Dolt de `dolt-fixture.ts`, `execFileSync`), rendez-la entre deux étapes : `await yieldToEventLoop()` (`src/testing/event-loop.ts`).

_Add your build and test commands here_

```bash
# Example:
# npm install
# npm test
```

## Architecture Overview

Un cœur de calculs purs entouré d'entrées-sorties, et une règle : **un import ne va que vers le bas** (ADR 0021). `pnpm lint` la vérifie.

- `src/` : `web/` et `server/` (jamais l'un vers l'autre) → `domain/` (calculs purs : ni Node, ni Fastify, ni React) → `shared/` (les formes des données échangées ; n'importe rien de `src/`).
- `src/server/` : routes et assemblage (`api.ts`, `server.ts`, `cli.ts`, `live/`) → services (`projects/`, `metrics/`, `chronology/`) → `dolt/`, seul à écrire du SQL.
- `src/web/` : assemblage (`main.tsx`, `App.tsx`, `routes.tsx`) → `pages/` → fonctionnalités (`kanban/`, `epics/`, `metrics/`, `issue/`, `evening/`, `weekly/`, `velocity/`, `palette/`, `live/`, `shell/`) → `data/` → socle (`ui/`, `lib/`, `design/`, `theme/`, `shortcuts/`, `markdown/`, `i18n/`, `paths.ts`).

## Conventions & Patterns

- Où va le code : un calcul sans entrée-sortie dans `src/domain/` ; une forme que le serveur et l'interface échangent dans `src/shared/` ; une requête SQL dans `src/server/dolt/` ; ce que deux niveaux de l'interface partagent, dans le plus bas des deux.
- Pas de dossiers `ports/`, `adapters/` ni `use-cases/`, pas de conversion entre un modèle interne et le contrat : le domaine calcule les formes de `shared/`.
- Un nouveau dossier de `src/web/` s'inscrit à son niveau dans `eslint.config.js` (`WEB_FEATURES` ou `WEB_BASE`) : `boundaries-lint.test.ts` échoue sinon.
- `eslint-suppressions.json` compte les écarts d'avant la règle et ne fait que diminuer : n'y ajoutez rien ; après en avoir corrigé un, `pnpm lint --prune-suppressions`.

## Sous-agents

- Copie isolée : `scripts/sandbox.sh <commit> <dir>` puis `source <dir>/env.sh` (`bd` hors du PATH) ; gates : `scripts/gates.sh [dir]`.
- Le hook `.claude/hooks/guard-bash.sh` refuse `find` sur `/`, `~`, `/Users/<nom>`, `pkill`, `pgrep -f` et `rm -rf` sur `/` ou `~` : tuez par PID noté.

## Chaîne d'un ticket

L'orchestrateur (la session principale) mène chaque ticket de feature ou de bug par ces étapes et pose lui-même les Statuts de relais (ADR 0007) ; les sous-agents n'ont pas `bd`. Modèles : `~/.claude/rules/pstack-models.md` (méthode : playbook Feature et skill interrogate de pstack).

1. `in_progress` : cadrage par l'orchestrateur (forme des données, fichiers touchés, critères du ticket), puis un seul sous-agent `pstack:poteto-agent` (ligne `feature`) code dans un bac à sable et passe les gates dans sa copie. Plusieurs formes valables : arena à la place.
2. L'orchestrateur reporte le diff sur la branche, relit, lance `scripts/gates.sh`.
3. `in_review` : relecture interrogate, un adversaire par siège de `interrogate reviewers`, chacun dans son bac à sable ; un constat ne compte que s'il est prouvé par une exécution, et l'orchestrateur relance chaque repro avant de le retenir.
4. Retour vers `in_progress` : un nouveau sous-agent corrige les constats retenus, commit « constats de la relecture N ». Nouveau tour seulement si les corrections changent un comportement ; 3 tours au plus.
5. `in_integration` : PR, CI, rebase. Puis `awaiting_human` : feu vert et merge par l'utilisateur ; l'orchestrateur ferme le ticket au merge.

Écarts assumés à pstack : pas de `/no-comments` (ce dépôt documente son code en français) ; bacs à sable `sandbox.sh` plutôt que worktrees (`bd` y resterait joignable) ; tickets qui touchent les mêmes fichiers en série, la PR suivante empilée sur la précédente.

PR empilées : dès que la PR de base est mergée, retargeter la suivante sur `main` (`gh pr edit <n> --base main`) avant de la merger. Sinon elle se merge dans la branche de base, déjà intégrée, et n'atteint jamais `main` (PR #28, rattrapée par #29).
