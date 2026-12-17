import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/** La racine du dépôt, où est `eslint.config.js` : la configuration essayée ici est la sienne, d'où que vitest soit lancé. */
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
/** Les deux règles qui lisent les mêmes refus : la première les imports statiques, la seconde les imports dynamiques (`import('…')`). */
const RULES = ['@typescript-eslint/no-restricted-imports', 'no-restricted-syntax'];

/**
 * Les frontières entre couches (ADR 0021), essayées sur la vraie configuration du dépôt, par l'API d'ESLint : un import ne va que vers le bas. L'API ne lit pas
 * `eslint-suppressions.json` : ce qui est refusé ici l'est même dans un fichier dont un écart est connu.
 */
describe('règle ESLint des frontières entre couches', () => {
  let eslint: ESLint;
  beforeAll(async () => {
    eslint = new ESLint({ cwd: ROOT });
    await eslint.calculateConfigForFile('src/domain/exemple.ts'); // charge la configuration (typescript-eslint, ses plugins) : seconde de plus sur une machine chargée
  }, 60_000);

  /** Ce que la règle dit de `code`, comme s'il était dans `filePath`. */
  async function refusals(filePath: string, code: string) {
    const [result] = await eslint.lintText(code, { filePath });
    return (result?.messages ?? []).filter((message) => message.ruleId !== null && RULES.includes(message.ruleId));
  }

  it.each([
    // src/ : web, server → domain → shared
    ['le domaine vers le serveur', 'src/domain/exemple.ts', "import { sqlString } from '../server/dolt/client';"],
    ["le domaine vers l'interface", 'src/domain/exemple.ts', "import { paths } from '../web/paths';"],
    ['le domaine vers Node', 'src/domain/exemple.ts', "import { readFileSync } from 'node:fs';"],
    ['le domaine vers un sous-module de Node', 'src/domain/exemple.ts', "import { readFile } from 'node:fs/promises';"],
    // Node sans préfixe : `node:*` ne le voit pas (relecture de la PR #57).
    ['le domaine vers Node sans préfixe', 'src/domain/exemple.ts', "import { readFileSync } from 'fs';"],
    ['le domaine vers un sous-module de Node sans préfixe', 'src/domain/exemple.ts', "import { readFile } from 'fs/promises';"],
    ['le domaine vers child_process', 'src/domain/exemple.ts', "import { execFileSync } from 'child_process';"],
    ['le contrat vers Node sans préfixe', 'src/shared/exemple.ts', "import { join } from 'path';"],
    ['le domaine vers React', 'src/domain/exemple.ts', "import { useMemo } from 'react';"],
    ['le contrat vers le domaine, même pour un type', 'src/shared/exemple.ts', "import type { Learning } from '../domain/learning';"],
    ['le contrat vers le serveur', 'src/shared/exemple.ts', "import type { Config } from '../server/config';"],
    ["le serveur vers l'interface", 'src/server/exemple.ts', "import { paths } from '../web/paths';"],
    ["l'interface vers le serveur", 'src/web/pages/Exemple.tsx', "import { DEFAULT_PORT } from '../../server/server';"],
    ["l'interface vers Node", 'src/web/kanban/exemple.ts', "import { join } from 'node:path';"],
    ["l'interface vers Node sans préfixe", 'src/web/kanban/exemple.ts', "import { readFileSync } from 'fs';"],
    // src/server/ : routes et assemblage → services → dolt/
    ['une lecture Dolt vers un service', 'src/server/dolt/exemple.ts', "import type { ProjectService } from '../projects/service';"],
    ['une lecture Dolt vers les routes', 'src/server/dolt/exemple.ts', "import { registerApi } from '../api';"],
    ['un service vers les routes', 'src/server/metrics/exemple.ts', "import { registerApi } from '../api';"],
    ["un service vers l'assemblage", 'src/server/projects/exemple.ts', "import { buildServer } from '../server';"],
    ['un service vers le direct', 'src/server/chronology/exemple.ts', "import { createHeadWatcher } from '../live/watcher';"],
    // Depuis un sous-dossier, les routes sont à deux remontées ou plus (relecture de la PR #57).
    ['un service vers les routes, depuis un sous-dossier', 'src/server/metrics/calcul/exemple.ts', "import { registerApi } from '../../api';"],
    ["une lecture Dolt vers l'assemblage, depuis un sous-dossier", 'src/server/dolt/lecture/exemple.ts', "import { buildServer } from '../../server';"],
    ['un service vers la CLI, depuis deux sous-dossiers', 'src/server/projects/a/b/exemple.ts', "import { main } from '../../../cli';"],
    ['un service vers le direct, depuis un sous-dossier', 'src/server/chronology/calcul/exemple.ts', "import { createHeadWatcher } from '../../live/watcher';"],
    ['une lecture Dolt vers un service, depuis un sous-dossier', 'src/server/dolt/lecture/exemple.ts', "import type { ProjectService } from '../../projects/service';"],
    // src/web/ : assemblage → pages/ → fonctionnalités → data/ → socle
    ["une page vers l'assemblage", 'src/web/pages/Exemple.tsx', "import { routes } from '../routes';"],
    ['une fonctionnalité vers une page', 'src/web/epics/Exemple.tsx', "import { Page } from '../pages/Page';"],
    ['une fonctionnalité vers une page, depuis un sous-dossier', 'src/web/metrics/onglets/Exemple.tsx', "import { Page } from '../../pages/Page';"],
    ["le cadre de l'app vers une page", 'src/web/shell/Exemple.tsx', "import { Page } from '../pages/Page';"],
    ['data/ vers une fonctionnalité', 'src/web/data/exemple.ts', "import { FORMATS } from '../metrics/format';"],
    ['data/ vers une page', 'src/web/data/exemple.ts', "import { useProject } from '../pages/ProjectGate';"],
    ['le socle vers une fonctionnalité', 'src/web/lib/exemple.ts', "import { FORMATS } from '../metrics/format';"],
    ['le socle vers data/, même pour un type', 'src/web/ui/Exemple.tsx', "import type { Issue } from '../data/types';"],
    ['les traductions vers une fonctionnalité, depuis un sous-dossier', 'src/web/i18n/catalog/exemple.ts', "import { FORMATS } from '../../metrics/format';"],
    // Une extension, un dossier nommé seul, un détour : le fichier désigné est le même (relecture de la PR #57).
    ['un service vers les routes, avec une extension', 'src/server/metrics/exemple.ts', "import { registerApi } from '../api.js';"],
    ["une fonctionnalité vers l'assemblage, avec une extension", 'src/web/kanban/Exemple.tsx', "import { routes } from '../routes.js';"],
    ["une fonctionnalité vers l'assemblage, avec l'extension de sa source", 'src/web/kanban/Exemple.tsx', "import { routes } from '../routes.tsx';"],
    ['le socle vers une fonctionnalité nommée seule', 'src/web/lib/exemple.ts', "import { Board } from '../kanban';"],
    ['le contrat vers le domaine nommé seul', 'src/shared/exemple.ts', "import type { Learning } from '../domain';"],
    ['un service vers les routes, par un détour', 'src/server/metrics/exemple.ts', "import { registerApi } from './../api';"],
    ['un service vers les routes, par un aller-retour', 'src/server/metrics/exemple.ts', "import { registerApi } from '../metrics/../api';"],
    ['une fonctionnalité vers une page, par un détour', 'src/web/kanban/Exemple.tsx', "import { Page } from './../pages/Page';"],
    // Un type importé en ligne est un import.
    ['le domaine vers le serveur, par un type importé en ligne', 'src/domain/exemple.ts', "export type Config = import('../server/config').Config;"],
    ['le contrat vers le domaine, par un type importé en ligne', 'src/shared/exemple.ts', "export type Known = import('../domain/learning').Learning;"],
    // Un import dynamique se lit comme un import statique.
    ['le domaine vers le serveur, par un import dynamique', 'src/domain/exemple.ts', "export const config = () => import('../server/config');"],
    ['le domaine vers Node sans préfixe, par un import dynamique', 'src/domain/exemple.ts', "export const fs = () => import('fs');"],
    ['une fonctionnalité vers une page, par un import dynamique', 'src/web/evening/Exemple.tsx', "export const Page = lazy(() => import('../pages/Page'));"],
    ['le socle vers une fonctionnalité, par un import dynamique', 'src/web/ui/Exemple.tsx', "export const Board = lazy(() => import('../kanban/Board'));"],
    ['un service vers les routes, par un import dynamique', 'src/server/metrics/exemple.ts', "export const api = () => import('../api');"],
    ['les adresses vers une fonctionnalité', 'src/web/paths.ts', "import { columns } from './kanban/columns';"],
    ['les adresses vers le socle', 'src/web/paths.ts', "import { cx } from './lib/cx';"],
  ])('refuse %s', async (_name, filePath, code) => {
    const found = await refusals(filePath, code);

    expect(found.length).toBeGreaterThan(0);
    expect(found.every((message) => message.message.includes('ADR 0021'))).toBe(true);
  });

  it.each([
    ['le domaine vers le contrat', 'src/domain/exemple.ts', "import type { Issue } from '../shared/api';"],
    ['le serveur vers le domaine et le contrat', 'src/server/exemple.ts', "import { isClosed } from '../domain/statuses';\nimport type { Issue } from '../shared/api';"],
    ["l'interface vers le domaine et le contrat", 'src/web/kanban/exemple.ts', "import { isClosed } from '../../domain/statuses';\nimport type { Issue } from '../../shared/api';"],
    ['une route vers un service et une lecture Dolt', 'src/server/exemple.ts', "import { createProjectService } from './projects/service';\nimport { sqlString } from './dolt/client';"],
    ['le direct vers un service', 'src/server/live/exemple.ts', "import type { ProjectService } from '../projects/service';"],
    ['un service vers un autre et vers une lecture Dolt', 'src/server/metrics/exemple.ts', "import type { ProjectService } from '../projects/service';\nimport { readHistory } from '../dolt/history';"],
    ['un service vers un outil du serveur', 'src/server/projects/exemple.ts', "import { isAbortError } from '../abort';\nimport type { Config } from '../config';"],
    // `../api` nomme les routes, pas le contrat : tout le serveur lit `shared/api`.
    ['une lecture Dolt vers le contrat', 'src/server/dolt/exemple.ts', "import type { Issue } from '../../shared/api';"],
    ['une lecture Dolt vers le contrat, depuis un sous-dossier', 'src/server/dolt/lecture/exemple.ts', "import type { Issue } from '../../../shared/api';"],
    ["l'assemblage vers une page et une fonctionnalité", 'src/web/routes.tsx', "import { EpicsPage } from './pages/EpicsPage';\nimport { IssuePanel } from './issue/IssuePanel';"],
    ['une page vers une fonctionnalité, data/ et le socle', 'src/web/pages/Exemple.tsx', "import { Board } from '../kanban/Board';\nimport { useIssues } from '../data/hooks';\nimport { cx } from '../lib/cx';"],
    ['une fonctionnalité vers une autre', 'src/web/weekly/Exemple.tsx', "import { ReadNote } from '../evening/ReadNote';"],
    ['data/ vers le socle', 'src/web/data/exemple.ts', "import { useLanguage } from '../i18n';\nimport { browserTimeZone } from '../lib/instant';"],
    ['le socle vers le socle et les adresses', 'src/web/ui/Exemple.tsx', "import { useT } from '../i18n';\nimport { cx } from '../lib/cx';\nimport { paths } from '../paths';"],
    ['une lecture Dolt vers le contrat, avec une extension', 'src/server/dolt/exemple.ts', "import type { Issue } from '../../shared/api.js';"],
    ['le socle vers les traductions nommées seules', 'src/web/ui/Exemple.tsx', "import { useT } from '../i18n';"],
    ['une page vers une fonctionnalité, par un type importé en ligne', 'src/web/pages/Exemple.tsx', "export type Props = import('../velocity/VelocityView').Props;"],
    ['un fichier dont le nom commence par un point', 'src/web/kanban/exemple.ts', "import { x } from './.cache';\nimport { y } from '../lib/.cache';"],
    ['une page vers une fonctionnalité, par un import dynamique', 'src/web/pages/Exemple.tsx', "export const View = lazy(() => import('../velocity/VelocityView'));"],
    ['une fonctionnalité vers son voisin, par un import dynamique', 'src/web/evening/Exemple.tsx', "export const Dialog = lazy(() => import('./EveningDialog'));"],
    // `domain`, `events` et `path` sont aussi des modules de Node : seul leur nom exact est refusé, pas un fichier ou un dossier qui le porte.
    ["l'interface vers un fichier du nom d'un module de Node", 'src/web/kanban/exemple.ts', "import { calendar } from '../../domain/calendar';\nimport { on } from './events';\nimport { join } from '../lib/path';"],
    ['le serveur vers Node, avec ou sans préfixe', 'src/server/dolt/exemple.ts', "import { readFileSync } from 'fs';\nimport { join } from 'node:path';"],
    // Un module du domaine ou un sous-dossier du même nom qu'une fonctionnalité n'est pas cette fonctionnalité.
    ['le socle vers le module metrics du domaine', 'src/web/lib/exemple.ts', "import { median } from '../../domain/metrics';"],
    ['les traductions vers leur sous-dossier metrics', 'src/web/i18n/catalog/metrics.ts', "import { core } from './metrics/core';"],
    ['un test, où qu’il soit', 'src/domain/exemple.test.ts', "import { createHash } from 'node:crypto';\nimport { fakeDolt } from '../server/testing/fake-dolt';"],
    ['un outil de test', 'src/web/test/exemple.tsx', "import { buildServer } from '../../server/server';"],
  ])('laisse passer %s', async (_name, filePath, code) => {
    expect(await refusals(filePath, code)).toEqual([]);
  });

  it("donne un niveau à chaque dossier de l'interface : sans lui, un dossier ne serait tenu que de ne pas importer le serveur", async () => {
    const folders = readdirSync(new URL('../../web', import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'public' && entry.name !== 'test')
      .map((entry) => entry.name);
    expect(folders.length).toBeGreaterThan(0);

    // Tout niveau sous l'assemblage refuse de l'importer ; un dossier sans niveau le pourrait.
    const unranked: string[] = [];
    for (const folder of folders) {
      if ((await refusals(`src/web/${folder}/exemple.ts`, "import { routes } from '../routes';")).length === 0) unranked.push(folder);
    }

    expect(unranked).toEqual([]);
  });
});
