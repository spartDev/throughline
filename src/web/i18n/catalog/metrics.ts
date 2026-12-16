import { breakdowns } from './metrics/breakdowns';
import { chain } from './metrics/chain';
import { charts } from './metrics/charts';
import { core } from './metrics/core';
import { decisions } from './metrics/decisions';
import { explorer } from './metrics/explorer';
import { page } from './metrics/page';
import { velocity } from './metrics/velocity';
import { weekly } from './metrics/weekly';
import { tiles } from './metrics/tiles';
import type { Zone } from './zone';

/**
 * Zone « metrics » (bdesk-ewr.5) : `metrics/`, la page Métriques et le Rapport de rétrospective.
 *
 * La plus grosse zone : ses textes sont rangés dans `catalog/metrics/`, un module par famille de composants, chacun avec ses objets
 * `fr` et `en` dont les clés de premier niveau sont des groupes (un composant ou un écran). Ce module les réunit : `t.metrics.<groupe>.<clé>`.
 * Un groupe n'est défini que dans un seul module (le test « groupes uniques » de `metrics/i18n.test.ts` le vérifie).
 */
const fr = { ...core.fr, ...tiles.fr, ...charts.fr, ...breakdowns.fr, ...chain.fr, ...decisions.fr, ...page.fr, ...explorer.fr, ...weekly.fr, ...velocity.fr };

const en: typeof fr = { ...core.en, ...tiles.en, ...charts.en, ...breakdowns.en, ...chain.en, ...decisions.en, ...page.en, ...explorer.en, ...weekly.en, ...velocity.en };

export const metrics: Zone<typeof fr> = { fr, en };

/** Les modules de groupes, pour le test qui vérifie qu'aucun groupe n'est défini deux fois. */
export const METRICS_GROUP_MODULES = { core, tiles, charts, breakdowns, chain, decisions, page, explorer, weekly, velocity };
