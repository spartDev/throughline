import { builtinModules } from 'node:module';
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Les dossiers temporaires des tests (bdesk-38k.60) : un `mkdtemp` direct, ou un dossier à nom fixe sous `tmpdir()`, reste dans le dossier temporaire du système après
// la suite (elle en laissait plus de 300 par exécution). Ils passent par `scratchDir` (src/server/testing/scratch.ts), que le fichier de tests retire à sa fin.
// Ce que la règle voit : l'import de `mkdtemp`, son accès par point ou par crochets, sa déstructuration, `mkdirSync(join(tmpdir(), …))` et `join(tmpdir(), 'bdesk-…')`.
// Ce qu'elle ne voit pas : un nom construit (`fs[nom]`), un chemin passé par une variable (`const d = join(tmpdir(), 'x'); mkdirSync(d)`) ou un autre moyen de créer un
// dossier. `src/server/testing/scratch-lint.test.ts` essaie chaque forme, refusée ou permise, sur cette configuration même.
const MKDTEMP = '/^mkdtemp(Sync)?$/';
const MKDIR = '/^mkdir(Sync)?$/';
/** `f(…)` ou `x.f(…)` : le nom appelé se lit dans `callee.name` ou dans `callee.property.name`. */
const calling = (path, name) => [`[${path}callee.name=${name}]`, `[${path}callee.property.name=${name}]`];
/** `join(tmpdir(), …)`, sous toutes ses formes : `path.join(os.tmpdir(), …)`, `resolve(tmpdir(), …)`. */
const underTmpdir = calling('', '/^(join|resolve)$/').flatMap((join) =>
  calling('arguments.0.', '/^tmpdir$/').map((tmpdir) => `CallExpression${join}${tmpdir}`),
);
const MKDTEMP_FORMS = [
  `ImportSpecifier[imported.name=${MKDTEMP}]`, // import { mkdtempSync } from 'node:fs'
  `MemberExpression[property.name=${MKDTEMP}]`, // fs.mkdtempSync(…)
  `MemberExpression[computed=true][property.value=${MKDTEMP}]`, // fs['mkdtempSync'](…)
  `ObjectPattern > Property[key.name=${MKDTEMP}]`, // const { mkdtempSync } = fs
  `ObjectPattern > Property[key.value=${MKDTEMP}]`, // const { 'mkdtempSync': creer } = fs
];
const FIXED_FOLDER_FORMS = [
  ...underTmpdir.flatMap((call) => [`${call}[arguments.1.value=/^bdesk-/]`, `${call}[arguments.1.quasis.0.value.cooked=/^bdesk-/]`]), // join(tmpdir(), 'bdesk-…')
  ...calling('', MKDIR).flatMap((mkdir) => underTmpdir.map((call) => `CallExpression${mkdir} ${call}`)), // mkdirSync(join(tmpdir(), …))
];

// Frontières entre couches (ADR 0021) : un import ne va que vers le bas.
//   src/         web, server  →  domain  →  shared
//   src/server/  routes et assemblage (api.ts, server.ts, cli.ts, live/)  →  services  →  dolt/
//   src/web/     assemblage (main.tsx, App.tsx, routes.tsx)  →  pages/  →  fonctionnalités  →  data/  →  socle
// Un nouveau dossier de src/web s'inscrit dans l'une des deux listes ci-dessous (`boundaries-lint.test.ts` le réclame).
// La règle lit le texte de l'import (`../pages/Page`), pas le fichier qu'il désigne : un alias de chemin lui échapperait (le dépôt n'en a pas), et elle prendrait
// pour une fonctionnalité le sous-dossier voisin qui en porterait le nom.
// Les tests et leurs outils n'y sont pas soumis. Les écarts qui existaient à l'adoption sont dans `eslint-suppressions.json`, qui ne fait que diminuer :
// après en avoir corrigé un, `pnpm lint --prune-suppressions`.
const SERVER_SERVICES = ['projects', 'metrics', 'chronology'];
const WEB_FEATURES = ['kanban', 'epics', 'metrics', 'issue', 'evening', 'weekly', 'velocity', 'palette', 'live', 'shell'];
const WEB_BASE = ['ui', 'lib', 'design', 'theme', 'shortcuts', 'markdown', 'i18n'];
const TEST_CODE = ['src/**/*.test.{ts,tsx}', 'src/**/testing/**', 'src/web/test/**'];

/**
 * Les imports qui remontent puis entrent dans l'un de ces dossiers : `../pages/Page`, `../../pages/Page`. Pas `./metrics/core`, le sous-dossier d'un autre
 * dossier (`i18n/catalog/metrics/`), ni `../../domain/metrics`, un module et non un dossier.
 */
const into = (dirs) => dirs.map((dir) => `../**/${dir}/**`);
/**
 * Ce qu'une zone n'importe pas, et la phrase que lit celui qui l'a importé : des motifs (`group`) et, au besoin, des modules nommés exactement (`names`).
 */
const refuse = (group, text, names = []) => {
  const message = `Frontière entre couches (ADR 0021) : ${text}`;
  return { pattern: { group, message }, paths: names.map((name) => ({ name, message })) };
};
/**
 * Les modules de Node écrits sans préfixe (`fs`, `fs/promises`, `child_process`), que `node:*` ne voit pas. Par leur nom exact, jamais par motif : `domain` en est
 * un, et le motif `domain` refuserait `../domain/statuses`.
 */
const NODE_UNPREFIXED = builtinModules.filter((name) => !name.startsWith('node:'));

const NO_WEB = refuse([...into(['web']), 'react', 'react-dom', 'react-dom/*', 'react-router', '@tanstack/*'], "rien ici ne dépend de l'interface (src/web, React).");
const NO_SERVER = refuse([...into(['server']), 'node:*', 'fastify', '@fastify/*'], 'rien ici ne dépend du serveur (src/server, Node, Fastify).', NODE_UNPREFIXED);
const NO_DOMAIN = refuse(into(['domain']), "src/shared n'importe rien de src/, pas même un type : une forme que le serveur et l'interface échangent se déclare ici.");
// `../api`, et non `**/api` : `../../shared/api` est le contrat, que tout le serveur lit.
const NO_ROUTES = refuse(['../api', '../server', '../cli', ...into(['live'])], "un service ou une lecture Dolt n'importe ni les routes ni l'assemblage du serveur.");
const NO_SERVICES = refuse(into(SERVER_SERVICES), "une lecture Dolt n'importe pas les services.");
const NO_ASSEMBLY = refuse(['../**/App', '../**/main', '../**/routes'], "seul l'assemblage (main.tsx, App.tsx, routes.tsx) importe l'assemblage.");
const NO_PAGES = refuse(into(['pages']), "une page compose des fonctionnalités, jamais l'inverse : ce qu'elle partage descend dans le socle.");
const NO_FEATURES = refuse(into(WEB_FEATURES), "data/ et le socle n'importent aucune fonctionnalité : ce qu'elles partagent descend ici.");
const NO_DATA = refuse(into(['data']), "le socle n'importe pas data/ : un composant qui lit l'API est dans une fonctionnalité.");

/**
 * Les fichiers d'une zone et ce qu'ils n'importent pas. ESLint ne garde, pour un fichier, que la dernière zone qui le nomme : dans la liste plus bas, elles
 * vont de la plus large à la plus précise, et chacune redit ce que la précédente interdit.
 */
const zone = (files, ...refusals) => ({
  files,
  ignores: TEST_CODE,
  rules: {
    '@typescript-eslint/no-restricted-imports': ['error', { patterns: refusals.map((refusal) => refusal.pattern), paths: refusals.flatMap((refusal) => refusal.paths) }],
  },
});
const inServer = (dirs) => dirs.map((dir) => `src/server/${dir}/**/*.ts`);
const inWeb = (dirs) => dirs.map((dir) => `src/web/${dir}/**/*.{ts,tsx}`);

const BOUNDARIES = [
  zone(['src/shared/**/*.ts'], NO_DOMAIN, NO_SERVER, NO_WEB),
  zone(['src/domain/**/*.ts'], NO_SERVER, NO_WEB),
  // Le serveur, du haut vers le bas : ses routes et son assemblage, ses services, ses lectures Dolt.
  zone(['src/server/**/*.ts'], NO_WEB),
  zone(inServer(SERVER_SERVICES), NO_WEB, NO_ROUTES),
  zone(inServer(['dolt']), NO_WEB, NO_ROUTES, NO_SERVICES),
  // L'interface, du haut vers le bas : son assemblage, ses pages, ses fonctionnalités, data/, son socle.
  zone(['src/web/**/*.{ts,tsx}'], NO_SERVER),
  zone(inWeb(['pages']), NO_SERVER, NO_ASSEMBLY),
  zone(inWeb(WEB_FEATURES), NO_SERVER, NO_ASSEMBLY, NO_PAGES),
  zone(inWeb(['data']), NO_SERVER, NO_ASSEMBLY, NO_PAGES, NO_FEATURES),
  zone(inWeb(WEB_BASE), NO_SERVER, NO_ASSEMBLY, NO_PAGES, NO_FEATURES, NO_DATA),
  // Les adresses sont à la racine de l'interface et tout les importe : d'elles, un dossier se nomme `./kanban/…`, que les refus ci-dessus (`../…`) ne voient pas.
  zone(['src/web/paths.ts'], NO_SERVER, refuse(['./**'], "paths.ts, que toute l'interface importe, n'importe rien d'elle.")),
];

export default tseslint.config(
  { ignores: ['dist', 'node_modules', '.beads', '.claude/worktrees', '.sandbox', '.gates'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    // Un mémo qui oublie `t` ou `format` (useT, useFormat) garderait l'ancienne langue après un changement : l'oubli est une erreur, pas un avertissement.
    rules: { ...reactHooks.configs.recommended.rules, 'react-hooks/exhaustive-deps': 'error' },
  },
  { files: ['src/server/**/*.ts', '*.config.ts'], languageOptions: { globals: globals.node } },
  ...BOUNDARIES,
  // Les dossiers temporaires des tests passent par `scratchDir` : voir plus haut. Le code de l'app (`client.ts`) peut en créer.
  {
    files: ['src/**/*.test.{ts,tsx}', 'src/server/testing/**/*.ts'],
    ignores: ['src/server/testing/scratch.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...MKDTEMP_FORMS.map((selector) => ({
          selector,
          message: 'Créez un dossier temporaire de test par `scratchDir` (src/server/testing/scratch.ts) : le fichier de tests le retire à sa fin.',
        })),
        ...FIXED_FOLDER_FORMS.map((selector) => ({
          selector,
          message: 'Un dossier à nom fixe sous `tmpdir()` reste après la suite : créez-le par `scratchDir` (src/server/testing/scratch.ts), que le fichier de tests retire à sa fin.',
        })),
      ],
    },
  },
);
