# L'interface reste une page unique React Router en data mode, servie par Fastify : pas de framework React

La question s'est posée le 17 décembre 2026 (commit `d8d88eb`) : faut-il porter l'interface sur un framework React, Next.js, React Router v7 en framework mode ou TanStack Start ? Elle est aujourd'hui une page unique : React 19.3 et React Router 7.18 en data mode (`createBrowserRouter`, `src/web/App.tsx` ; les routes sont des objets, sans `loader`, dans `src/web/routes.tsx`), TanStack Query pour les données (`src/web/data/hooks.ts`), Vite 6 pour la compiler. Le serveur Fastify 5 sert l'API et l'interface compilée sur 127.0.0.1 (`src/server/server.ts`), lancé par la CLI (`src/server/cli.ts`).

Nous ne migrons pas. « Passer à React Router v7 » voudrait d'ailleurs dire changer de mode, pas de routeur : il est déjà là. Quatre faits décident :

1. **L'app est un outil local.** Pas de référencement, pas de réseau distant entre la page et le serveur (elle lui parle en HTTP sur la boucle locale), un seul utilisateur. Ce qui fait attendre, ce sont les processus `dolt` que lancent les lectures, une centaine de millisecondes au moins chacun, même quand il regroupe plusieurs requêtes (ADR 0003), et un rendu côté serveur ne les raccourcit pas.
2. **Le premier rendu dépend du navigateur.** Le thème vient de son stockage, posé par le script de `src/web/index.html` avant le premier rendu (la langue en viendra aussi quand le sélecteur sera activé : tant que `LANGUAGE_SWITCH_ENABLED` est faux, l'interface reste en français) ; les jours se comptent dans son fuseau, que la page envoie (ADR 0004) ; la Dernière visite et les notes y sont gardées. Le serveur n'en sait rien à la première requête : le rendu côté serveur serait coupé, quel que soit le framework.
3. **Le serveur est le produit, et il est réglé sur Fastify et Node.** Le contrôle de l'en-tête Host, celui de l'origine et le refus d'encadrement (`server.ts`, `origin.ts`, `framing.ts`), l'abandon des lectures avec la requête et le 499 (`api.ts`, ADR 0003), le flux d'événements et son observateur arrêté avec le serveur (`live/routes.ts`, ADR 0002), les lignes de panne du journal, qui n'écrivent jamais l'adresse demandée. Un framework tient le serveur HTTP, ou au moins son gestionnaire, et ses fonctions serveur ouvrent des points d'entrée qu'il faudrait remettre sous ces contrôles et prouver de nouveau.
4. **La frontière qu'un framework remplace est celle que les tests tiennent.** Côté interface, l'objet `routes` et `fetch('/api/…')` ; côté serveur, `buildServer`.

## Mesures

Au commit `d8d88eb`, par `git ls-files` et `wc -l` :

- Source hors tests : 45 248 lignes (interface 31 680, serveur 6 423, domaine 5 208, partagé 1 937).
- Tests : 101 328 lignes dans 334 fichiers (interface 210, serveur 90, domaine 34).
- 92 des 210 fichiers de tests de l'interface montent un routeur (`renderApp`, `createMemoryRouter` ou `MemoryRouter`, `src/web/test/render.tsx`) et 76 remplacent `fetch` par un faux serveur d'API. 30 des 90 fichiers de tests du serveur passent par `buildServer`, `startServer` ou `inject`.
- Hors tests, 53 des 243 fichiers de l'interface importent `react-router`, et 50 touchent `window`, `document` ou `navigator`.

Aucune migration n'a été prototypée : les coûts sont lus dans le code, pas chronométrés. Les faits sur les frameworks viennent de leur documentation, lue le même jour : React Router (`docs/start/modes.md`, `docs/how-to/spa.md`, `docs/start/data/route-object.md`), Next.js (guide « Static Exports », « Unsupported Features »), TanStack Start (guides « SPA mode » et « Server Functions »). La maturité de TanStack Start à cette date n'a pas été vérifiée.

## Considered Options

- **Next.js** : écarté, le plus éloigné de l'app. Son export statique refuse une route dynamique sans `generateStaticParams`, et `/p/:projectId/t/:issueId` nomme des Projets et des tickets découverts à l'exécution, sur le disque de l'utilisateur. Sauf à renoncer à ces adresses, il faudrait donc faire tourner le serveur de Next dans la CLI, à la place de Fastify ou à côté, et quitter Vite, qui porte le greffon d'encadrement, le proxy `/api` qui relaie le départ du navigateur et les deux projets de vitest (`vite.config.ts`). Les Server Components ne gagnent rien quand le serveur est sur la même machine que la page.
- **TanStack Start** : écarté. Il est bâti sur Vite, a un mode page unique (`spa.enabled`) et s'entend avec TanStack Query. Mais son routeur n'est pas React Router : les 53 fichiers et le harnais sont à réécrire. Ses fonctions serveur (`createServerFn`) doublent l'API de Fastify. Les paramètres d'adresse typés de son routeur ne remplaceraient pas `src/web/metrics/params.ts`, qui ne se contente pas de valider : il dit à l'utilisateur la valeur qu'il n'a pas comprise.
- **React Router v7 en framework mode, en page unique (`ssr: false`)** : écarté, le moins coûteux des trois. Même routeur, mêmes hooks. Mais les routes deviennent des modules de fichiers, ce qui défait l'objet `routes` que le harnais monte. La route racine est rendue sous Node à la compilation pour produire `index.html` : les scripts de `index.html` (thème, langue, anciennes clés, que des tests comparent au code) passent dans un module racine, et ce que le shell rend d'abord doit tourner sans navigateur. `ThemeProvider` a déjà son instantané serveur et le stockage est gardé (`src/web/lib/storage.ts`), mais rien ne le prouve pour le reste. Le gain : des adresses et des modules de route typés, et un découpage par route automatique, que le data mode sait déjà faire à la main.
- **Rester en data mode** : retenu. C'est le cas que la documentation de React Router lui donne : vouloir les fonctions de données en gardant la main sur la compilation, les données et le serveur.

## Consequences

- **Le contrat entre l'interface et le serveur reste tenu à la main** : `fetch('/api/…')` et les types de `src/shared/api.ts`. `apiGet<T>` type la réponse sans la vérifier : une réponse qui n'a pas la forme annoncée n'est pas une erreur de compilation.
- **Deux processus en développement** (`tsx watch` et Vite, avec le proxy `/api`), un seul une fois compilé.
- **Le data mode garde deux portes ouvertes, sans framework** : `lazy` sur un objet de route, pour découper par page à la place des quatre `React.lazy` écrits à la main (`MetricsView`, `VelocityView`, `WeeklyReview`, `EveningDialog`), et `loader`, pour demander les données d'une route avant son rendu. Ni l'un ni l'autre n'est prévu : en local, le poids de la page ne se voit pas.
- **À rouvrir si l'app cesse d'être locale** : servie à distance ou à plusieurs utilisateurs (authentification, vrai réseau, premier chargement qui compte), ou si React Router abandonne le data mode. Le premier candidat serait alors son framework mode, la marche la plus courte depuis ce qui existe.
