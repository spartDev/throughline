import { describe, expect, it } from 'vitest';
import type { DeclaredStatuses } from '../shared/api';
import { computeCycleTimeBreakdown } from './cycleTimeBreakdown';
import { computeDecisions } from './decisions';
import { analyzeFlow, type TicketHistory } from './flow';
import { computeHealth } from './health';
import { longTrendOf } from './longTrend';
import { isGate, isMeasured } from './measured';
import { analyzeProject, computeMetrics, type MetricsInput, type MetricsTicket, significanceOf } from './metrics';
import { computeReview } from './review';
import { signalsOf } from './signals';
import { lastVisitWindow, sinceLastVisit } from './sinceLastVisit';
import { CLOCKS, type Random, randomHistories, seededRandom } from './testing/random-histories';

/**
 * Une Barrière n'est pas du travail (ADR 0010) : aucune mesure ne la compte, comme une Epic, et la règle est une seule (`isMeasured`).
 * Les preuves sont des propriétés sur des Projets tirés au hasard : des Barrières qui ne retiennent aucun ticket ne changent rien, ni à
 * l'analyse ni à aucune des mesures qui en sortent ; le Blocage par une Barrière est le Blocage par un autre ticket ; une Epic et une
 * Barrière sont exclues de même.
 */

const PARIS = 'Europe/Paris';
/** Les historiques tirés commencent le 1er octobre 2026 : la période couvre leur activité, et le Stock en hausse ses semaines. */
const NOW = new Date('2026-11-20T12:00:00Z');
const PERIOD = { from: '2026-10-01', to: '2026-11-19' };
/** Les Statuts de relais en plus des statuts de base : une Barrière peut porter awaiting_human, sans peser sur la Porte humaine. */
const STATUSES = ['open', 'in_progress', 'blocked', 'deferred', 'hooked', 'in_review', 'awaiting_human', 'closed'];
const DECLARED: DeclaredStatuses = { handoff: ['in_review', 'awaiting_human'], others: [] };

const asTickets = (histories: TicketHistory[]): MetricsTicket[] => histories.map((history) => ({ ...history, title: history.id, priority: 2 }));

/** Tout ce que les mesures disent d'un Projet : l'analyse, puis chaque calcul qui en part (métriques, santé, Décisions, Signaux…). */
function everything(tickets: MetricsTicket[], declared = DECLARED) {
  const analysis = analyzeProject(tickets, declared);
  const projects: MetricsInput[] = [{ id: 'p', name: 'Projet P', analysis }];
  const options = { period: PERIOD, now: NOW, timeZone: PARIS };
  return {
    analysis,
    metrics: computeMetrics(projects, options),
    health: computeHealth(projects, options),
    decisions: computeDecisions(projects, options),
    review: computeReview(projects, options),
    cycleTimeBreakdown: computeCycleTimeBreakdown(projects, options),
    significance: significanceOf(projects),
    longTrend: longTrendOf(projects, { now: NOW, timeZone: PARIS }),
    signals: signalsOf(projects, { now: NOW.getTime(), timeZone: PARIS }),
    sinceLastVisit: sinceLastVisit(projects, lastVisitWindow(Date.UTC(2026, 9, 1), NOW.getTime())),
  };
}

/**
 * Des Barrières tirées au hasard, `g-0`, `g-1`… : ouvertes, levées, rouvertes, à tout statut (awaiting_human compris), avec des liens vers les
 * tickets du Projet et, pour certaines, ce qui ferait d'un ticket un Abandon ou un Renoncement. Aucun ticket du Projet n'en dépend.
 */
function randomGates(random: Random, count: number, sharedClock: boolean): MetricsTicket[] {
  return asTickets(randomHistories(random, { tickets: count, clockBack: 25, sharedClock, statuses: STATUSES })).map((gate, index) => ({
    ...gate,
    id: `g-${index}`,
    type: 'gate',
    dependencies: [...gate.dependencies, ...(index % 3 === 0 ? [{ type: 'duplicates', target: 't-0', addedAt: new Date(Date.UTC(2026, 9, 1)) }] : [])],
    ...(index % 3 === 1 ? { labels: ['declined'] } : {}),
  }));
}

describe('isMeasured : la seule règle de l’exclusion', () => {
  it('mesure tout ticket sauf une Epic et une Barrière, au type que le Projet écrit, jamais au titre', () => {
    for (const type of ['task', 'feature', 'bug', 'chore', 'spike', 'decision', 'story', 'milestone', 'autre', '']) expect(isMeasured({ type }), type).toBe(true);
    expect(isMeasured({ type: 'epic' })).toBe(false);
    expect(isMeasured({ type: 'gate' })).toBe(false);
    expect(isGate({ type: 'gate' })).toBe(true);
    expect(isGate({ type: 'epic' })).toBe(false);
    // « Gate: human » n'est qu'un titre par défaut : une tâche qui le porte reste une tâche.
    expect(isMeasured({ type: 'task', title: 'Gate: human' } as { type: string })).toBe(true);
  });
});

describe('une Barrière levée n’est ni une Livraison, ni un Abandon, ni un Renoncement', () => {
  const at = (iso: string) => new Date(`${iso}Z`);
  const lifted = (extra: Partial<TicketHistory>): TicketHistory => ({
    id: 'g-1',
    type: 'gate',
    statusSnapshots: [
      { status: 'open', at: at('2026-10-01T09:00') },
      { status: 'closed', at: at('2026-10-03T09:00') },
    ],
    dependencies: [],
    ...extra,
  });

  it('est fermée, sans autre issue, même avec un lien de doublon ou le label du Renoncement ; une tâche à sa place en aurait une', () => {
    const duplicate = { dependencies: [{ type: 'duplicates', target: 't-1', addedAt: at('2026-10-02T09:00') }] };
    const declined = { labels: ['declined'] };
    for (const extra of [{}, duplicate, declined]) {
      expect(analyzeFlow([lifted(extra)]).get('g-1')?.outcome).toEqual({ kind: 'closed', at: at('2026-10-03T09:00') });
    }
    expect(analyzeFlow([lifted({ type: 'task' })]).get('g-1')?.outcome.kind).toBe('delivered');
    expect(analyzeFlow([lifted({ type: 'task', ...duplicate })]).get('g-1')?.outcome.kind).toBe('abandoned');
    expect(analyzeFlow([lifted({ type: 'task', ...declined })]).get('g-1')?.outcome.kind).toBe('declined');
  });
});

describe('des Barrières qui ne retiennent aucun ticket ne changent aucune mesure', () => {
  it.each(CLOCKS)('ni l’analyse ni rien de ce qui en sort, sur des Projets tirés au hasard (%s)', (_, sharedClock) => {
    const random = seededRandom(sharedClock ? 7 : 3);
    let delivered = 0;
    let signals = 0;
    let gatesAwaitingHuman = 0;
    for (let round = 0; round < 60; round++) {
      const tickets = asTickets(randomHistories(random, { tickets: 6, clockBack: 15, sharedClock, statuses: STATUSES }));
      const gates = randomGates(random, 1 + random(4), sharedClock);
      gatesAwaitingHuman += gates.filter((gate) => gate.statusSnapshots.some((snapshot) => snapshot.status === 'awaiting_human')).length;

      const without = everything(tickets);
      // Mêlées aux tickets, devant, entre et derrière eux : l'ordre des tickets ne doit rien y faire non plus.
      const mixed = [...gates.slice(0, 1), ...tickets.slice(0, 3), ...gates.slice(1), ...tickets.slice(3)];
      expect(everything(mixed), `tirage ${round}`).toEqual(without);

      delivered += without.metrics.tiles.throughput.total;
      signals += without.signals.length;
    }
    // Les Projets tirés mesurent quelque chose : la propriété n'est pas vraie seulement parce que tout serait vide.
    expect(delivered).toBeGreaterThan(50);
    expect(signals).toBeGreaterThan(5);
    expect(gatesAwaitingHuman).toBeGreaterThan(10);
  });

  it('un Projet qui n’a que des Barrières mesure ce que mesure un Projet vide : ouvertes, levées, rouvertes, au statut d’un relais', () => {
    const at = (iso: string) => new Date(`${iso}Z`);
    const gate = (id: string, statuses: [string, string][]): MetricsTicket => ({
      id,
      title: 'Gate: human',
      type: 'gate',
      priority: 2,
      statusSnapshots: statuses.map(([status, iso]) => ({ status, at: at(iso) })),
      dependencies: [],
    });
    const gates = [
      gate('g-1', [['open', '2026-10-05T09:00']]),
      gate('g-2', [['open', '2026-10-05T09:00'], ['closed', '2026-10-07T09:00']]),
      gate('g-3', [['open', '2026-10-05T09:00'], ['closed', '2026-10-07T09:00'], ['open', '2026-10-09T09:00']]),
      gate('g-4', [['open', '2026-10-05T09:00'], ['awaiting_human', '2026-10-06T09:00']]),
      gate('g-5', [['open', '2026-10-05T09:00'], ['in_progress', '2026-10-06T09:00'], ['closed', '2026-11-18T09:00']]),
    ];

    expect(everything(gates)).toEqual(everything([]));
    expect(everything(gates).analysis.tickets).toEqual([]);
  });
});

describe('le Blocage par une Barrière est le Blocage par un autre ticket', () => {
  it('les tickets qu’elle retient sont mesurés comme s’ils attendaient une tâche à sa place ; elle seule sort de l’analyse', () => {
    const random = seededRandom(11);
    let blocked = 0;
    for (let round = 0; round < 80; round++) {
      // Une horloge par ticket : que des tâches, liées par `blocks` ; t-0 devient une Barrière.
      const tickets = asTickets(randomHistories(random, { tickets: 6, clockBack: 15, statuses: STATUSES }));
      const asGate = tickets.map((ticket) => (ticket.id === 't-0' ? { ...ticket, type: 'gate' } : ticket));

      const original = analyzeProject(tickets, DECLARED).tickets;
      expect(analyzeProject(asGate, DECLARED).tickets, `tirage ${round}`).toEqual(original.filter((ticket) => ticket.id !== 't-0'));
      blocked += original.filter((ticket) => ticket.id !== 't-0' && tickets.find((t) => t.id === ticket.id)?.dependencies.some((d) => d.target === 't-0')).length;
    }
    expect(blocked).toBeGreaterThan(20);
  });
});

describe('une Epic et une Barrière sont exclues de même', () => {
  it.each(CLOCKS)('le Projet s’analyse pareil que t-0 soit l’une ou l’autre (%s)', (_, sharedClock) => {
    const random = seededRandom(sharedClock ? 5 : 13);
    for (let round = 0; round < 60; round++) {
      const tickets = asTickets(randomHistories(random, { tickets: 6, clockBack: 15, sharedClock, statuses: STATUSES })).filter((ticket) => ticket.type !== 'bug');
      const as = (type: string) => tickets.map((ticket) => (ticket.id === 't-0' ? { ...ticket, type } : ticket));

      expect(everything(as('gate')), `tirage ${round}`).toEqual(everything(as('epic')));
    }
  });
});
