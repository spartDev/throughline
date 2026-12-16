import { describe, expect, it } from 'vitest';
import example from '../../../docs/adr/examples/throughline_decision.json';
import { type DecisionDeclaration, parseDecision } from '../../domain/decision-input';
import type { StatusSnapshot, TicketHistory } from '../../domain/flow';
import type { DecisionLoad, Issue, Project, SignalsResponse } from '../../shared/api';
import { ReadAborted } from '../abort';
import { ProjectNotFoundError, type ProjectService, ProjectUnreadableError } from '../projects/service';
import { createMetricsService, type MetricsServiceOptions } from './service';

/**
 * La File de décisions et la Porte humaine saturée dans la réponse des Signaux (bdesk-3e9.6, ADR 0011), sur un service de Projets factice qui compte ses
 * lectures : ce que voit chaque page, et ce que chacune coûte.
 */

const NOW = new Date('2026-12-14T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

/** Un ticket du Projet : son historique et sa ligne au Dernier commit, qui disent la même chose. */
interface Ticket {
  history: TicketHistory;
  issue: Issue;
}

const issueBase = (id: string, status: string, extra: Partial<Issue> = {}): Issue => ({
  id,
  title: `Titre de ${id}`,
  type: 'task',
  status,
  priority: 2,
  assignee: null,
  parentId: null,
  createdAt: ago(3 * DAY).toISOString(),
  updatedAt: NOW.toISOString(),
  closedAt: null,
  blockedBy: [],
  ...extra,
});

const ticketOf = (id: string, statuses: [string, Date][], extra: Partial<Issue> = {}): Ticket => ({
  history: {
    id,
    type: extra.type ?? 'task',
    statusSnapshots: statuses.map(([status, at]): StatusSnapshot => ({ status, at })),
    dependencies: (extra.blockedBy ?? []).map((target) => ({ type: 'blocks', target, addedAt: ago(3 * DAY) })),
  },
  issue: issueBase(id, statuses.at(-1)?.[0] ?? 'open', extra),
});

/** Un ticket démarré il y a deux jours, À valider depuis `since`. */
const waiting = (id: string, since: Date, extra: Partial<Issue> = {}) =>
  ticketOf(
    id,
    [
      ['open', ago(3 * DAY)],
      ['in_progress', ago(2 * DAY)],
      ['awaiting_human', since],
    ],
    extra,
  );
const working = (id: string) =>
  ticketOf(id, [
    ['open', ago(3 * DAY)],
    ['in_progress', ago(2 * DAY)],
  ]);

interface FakeProject {
  tickets?: Ticket[];
  decisions?: Map<string, DecisionDeclaration>;
  head?: string;
  status?: 'ok' | 'unreadable';
  /** La lecture de ses tickets échoue (le résumé léger d'un Projet hors de la requête). */
  issuesFail?: boolean;
  /**
   * La lecture de son historique échoue, celle de ses tickets non : un SQL stocké d'une ancienne époque du schéma, que seule la lecture de l'historique relit
   * (ADR 0005), ou le délai de la lecture de l'historique dépassé.
   */
  historiesFail?: boolean;
  /** Retarde la lecture de ses tickets. */
  issuesDelayMs?: number;
  /** Les prochaines lectures de ses tickets qui échouent encore, une à une : une panne passagère. */
  issuesFailures?: number;
  /** Retarde la lecture de son historique : son analyse reste en cours. */
  historiesDelayMs?: number;
}

/** Un service de Projets factice qui compte ses lectures ; `world` peut changer entre deux appels. */
function fakeProjects(world: Record<string, FakeProject>) {
  const calls = { head: [] as string[], issues: [] as string[], histories: [] as string[] };
  const find = (id: string): FakeProject => {
    const project = world[id];
    if (!project) throw new ProjectNotFoundError(id);
    if (project.status === 'unreadable') throw new ProjectUnreadableError(id, 'base verrouillée');
    return project;
  };
  const service: ProjectService = {
    async list() {
      const projects = Object.entries(world).map(
        ([id, p]): Project => ({ id, name: `Nom de ${id}`, path: `/p/${id}`, prefix: id, mode: 'embedded', status: p.status ?? 'ok', ...(p.status === 'unreadable' ? { reason: 'base verrouillée' } : {}) }),
      );
      return { projects, ignored: [] };
    },
    async head(id) {
      calls.head.push(id);
      return find(id).head ?? 'h1';
    },
    async issues(id, { signal, withDecisions } = {}) {
      calls.issues.push(id);
      const project = find(id);
      if (project.issuesDelayMs) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, project.issuesDelayMs);
          signal?.addEventListener('abort', () => (clearTimeout(timer), reject(new ReadAborted())), { once: true });
        });
      }
      if (project.issuesFail) throw new ProjectUnreadableError(id, 'lecture interrompue');
      if (project.issuesFailures) {
        project.issuesFailures--;
        throw new ProjectUnreadableError(id, 'lecture interrompue');
      }
      const issues = (project.tickets ?? []).map(({ issue }) => issue);
      return withDecisions ? Object.assign(issues, { decisions: project.decisions }) : issues;
    },
    async histories(id) {
      calls.histories.push(id);
      const project = find(id);
      if (project.historiesDelayMs) await new Promise((resolve) => setTimeout(resolve, project.historiesDelayMs));
      if (project.historiesFail) throw new ProjectUnreadableError(id, 'la lecture a dépassé 60 s');
      return (project.tickets ?? []).map(({ history }) => history);
    },
    async issue() {
      throw new Error('inutile ici');
    },
    learning: async () => null,
    projectLearning: async () => ({ epicCount: 0, epics: [], traces: [] }),
    outcomes: async () => ({ rows: [] }),
    async board() {
      throw new Error('inutile ici');
    },
  };
  return { service, calls };
}

const serviceOf = (world: Record<string, FakeProject>, options: MetricsServiceOptions = {}) => {
  const fake = fakeProjects(world);
  return { ...fake, metrics: createMetricsService(fake.service, { now: () => NOW, timeZone: 'Europe/Paris', ...options }) };
};

const home = (metrics: ReturnType<typeof serviceOf>['metrics']) => metrics.signals({ projects: [], decisionQueue: true });
const pageOf = (metrics: ReturnType<typeof serviceOf>['metrics'], id: string) => metrics.signals({ projects: [id], decisionQueue: true });
const queueOf = (response: SignalsResponse) => response.decisionQueue!;
const ids = (response: SignalsResponse) => queueOf(response).items.map(({ project, ticket }) => `${project}/${ticket.id}`);

/** Deux Projets, cinq validations : trois dans atelier, deux dans rivage. */
const fiveOnTwo = (): Record<string, FakeProject> => ({
  atelier: { tickets: [waiting('at-1', ago(30 * HOUR)), waiting('at-2', ago(5 * HOUR)), waiting('at-3', ago(MINUTE)), working('at-4')] },
  rivage: { tickets: [waiting('ri-1', ago(2 * HOUR)), waiting('ri-2', ago(HOUR))] },
});

describe('File de décisions : la Capacité de décision et la Porte humaine saturée', () => {
  it('ne rend la file que si la requête la demande : sans elle, la réponse est celle d’avant', async () => {
    const { metrics } = serviceOf(fiveOnTwo());

    expect(await metrics.signals({ projects: [] })).not.toHaveProperty('decisionQueue');
    expect(await metrics.signals({ projects: ['atelier'] })).not.toHaveProperty('decisionQueue');
  });

  it('A03 : capacité non configurée, 5 validations sur 2 Projets : capacité 5, à capacité, pas de saturation', async () => {
    const { metrics } = serviceOf(fiveOnTwo());

    const response = await home(metrics);

    expect(queueOf(response).global).toEqual({ observed: 5, capacity: 5, state: 'at', counted: 2, unreadable: 0 });
    expect(queueOf(response).eligible).toEqual(['atelier', 'rivage']);
    expect(ids(response)).toEqual(['atelier/at-1', 'atelier/at-2', 'rivage/ri-1', 'rivage/ri-2', 'atelier/at-3']);
    expect(queueOf(response).items[0]).toMatchObject({ since: ago(30 * HOUR).toISOString(), duration: 30 * HOUR, waitingValidation: true });
  });

  it('A04 : une 6ᵉ validation sur le second Projet : la page du premier garde ses lignes et montre la saturation tous Projets, sans aucun titre de l’autre', async () => {
    const world = fiveOnTwo();
    world.rivage!.tickets!.push(waiting('ri-3', ago(10 * MINUTE)));
    const { metrics } = serviceOf(world);

    const page = await pageOf(metrics, 'atelier');

    expect(ids(page)).toEqual(['atelier/at-1', 'atelier/at-2', 'atelier/at-3']);
    expect(queueOf(page).global).toEqual({ observed: 6, capacity: 5, state: 'over', counted: 2, unreadable: 0 });
    expect(queueOf(page).eligible).toEqual(['atelier']);
    expect(JSON.stringify(page)).not.toMatch(/Titre de ri-/);
    expect(queueOf(await home(metrics)).global).toEqual(queueOf(page).global);
  });

  it('A05 : la 6ᵉ résolue, la requête suivante dit 5, plus de saturation, à son propre instant de calcul', async () => {
    const world = fiveOnTwo();
    world.rivage!.tickets!.push(waiting('ri-3', ago(10 * MINUTE)));
    let clock = NOW;
    const fake = fakeProjects(world);
    const metrics = createMetricsService(fake.service, { now: () => clock, timeZone: 'Europe/Paris' });
    expect(queueOf(await pageOf(metrics, 'atelier')).global.state).toBe('over');

    world.rivage = { head: 'h2', tickets: [...world.rivage!.tickets!.slice(0, 2), ticketOf('ri-3', [['open', ago(DAY)], ['awaiting_human', ago(10 * MINUTE)], ['closed', NOW]])] };
    clock = new Date(NOW.getTime() + 5 * MINUTE);
    const after = await pageOf(metrics, 'atelier');

    expect(queueOf(after).global).toEqual({ observed: 5, capacity: 5, state: 'at', counted: 2, unreadable: 0 });
    expect(after.generatedAt).toBe(clock.toISOString());
  });

  it('A06 : une capacité de 2, configurée, s’applique', async () => {
    const { metrics } = serviceOf(fiveOnTwo(), { decisionCapacity: 2 });

    expect(queueOf(await home(metrics)).global).toEqual({ observed: 5, capacity: 2, state: 'over', counted: 2, unreadable: 0 });
  });

  it('A07 : deux tickets de même identifiant et de même date dans deux Projets font deux lignes, chacune de son Projet, dans un ordre stable', async () => {
    const { metrics } = serviceOf({ rivage: { tickets: [waiting('t-1', ago(HOUR))] }, atelier: { tickets: [waiting('t-1', ago(HOUR))] } });

    expect(ids(await home(metrics))).toEqual(['atelier/t-1', 'rivage/t-1']);
    expect(ids(await home(metrics))).toEqual(['atelier/t-1', 'rivage/t-1']);
  });

  it('A11 : un Projet sans Statut de relais n’a pas de file, même vide ; la saturation établie ailleurs reste dans sa réponse', async () => {
    const world = fiveOnTwo();
    world.rivage!.tickets!.push(waiting('ri-3', ago(10 * MINUTE)));
    world.colline = { tickets: [working('co-1')] };
    const { metrics } = serviceOf(world);

    const page = await pageOf(metrics, 'colline');

    expect(queueOf(page).eligible).toEqual([]);
    expect(queueOf(page).items).toEqual([]);
    expect(queueOf(page).global).toMatchObject({ observed: 6, state: 'over' });
  });

  it('A13 : un Projet illisible avec 4 validations ailleurs : état inconnu ; avec 6 : dépassement certain, la couverture partielle dite', async () => {
    const world: Record<string, FakeProject> = {
      atelier: { tickets: [waiting('at-1', ago(HOUR)), waiting('at-2', ago(HOUR))] },
      rivage: { tickets: [waiting('ri-1', ago(HOUR)), waiting('ri-2', ago(HOUR))] },
      colline: { status: 'unreadable' },
    };
    const { metrics } = serviceOf(world);

    const four: DecisionLoad = { observed: 4, capacity: 5, state: 'unknown', counted: 2, unreadable: 1 };
    expect(queueOf(await home(metrics)).global).toEqual(four);
    expect(queueOf(await pageOf(metrics, 'atelier')).global).toEqual(four);

    world.rivage = { head: 'h2', tickets: [...world.rivage!.tickets!, waiting('ri-3', ago(HOUR)), waiting('ri-4', ago(HOUR))] };
    const six: DecisionLoad = { observed: 6, capacity: 5, state: 'over', counted: 2, unreadable: 1 };
    expect(queueOf(await home(metrics)).global).toEqual(six);
    expect(queueOf(await pageOf(metrics, 'atelier')).global).toEqual(six);
  });

  it('A15 : une Barrière humaine qui retient deux tickets et une barrière automatique qui en retient un ne gonflent ni la file ni le compte', async () => {
    const gate = (id: string, awaits: 'human' | 'timer') => ticketOf(id, [['open', ago(DAY)]], { type: 'gate', gate: { awaits } });
    const held = (id: string, by: string) => ticketOf(id, [['open', ago(2 * DAY)], ['in_progress', ago(DAY)]], { blockedBy: [by] });
    const { metrics } = serviceOf({
      atelier: { tickets: [gate('g-1', 'human'), gate('g-2', 'timer'), held('at-1', 'g-1'), held('at-2', 'g-1'), held('at-3', 'g-2'), waiting('at-4', ago(HOUR))] },
    });

    const response = await home(metrics);

    expect(response.humanGates).toEqual([expect.objectContaining({ id: 'g-1', holds: [expect.objectContaining({ id: 'at-1' }), expect.objectContaining({ id: 'at-2' })] })]);
    expect(ids(response)).toEqual(['atelier/at-4']);
    expect(queueOf(response).global.observed).toBe(1);
  });

  it('A16 : un ticket à la fois en Validation qui attend et en Blocage long est une seule ligne, qui nomme l’autre Signal ; le Signal reste pour le rapport', async () => {
    const blocked = ticketOf(
      'at-1',
      [
        ['open', ago(10 * DAY)],
        ['in_progress', ago(9 * DAY)],
        ['blocked', ago(5 * DAY)],
        ['awaiting_human', ago(2 * DAY)],
      ],
    );
    const { metrics } = serviceOf({ atelier: { tickets: [blocked] } });

    const response = await home(metrics);

    expect(queueOf(response).items).toEqual([expect.objectContaining({ ticket: expect.objectContaining({ id: 'at-1' }), waitingValidation: true })]);
    expect(response.signals.map(({ kind }) => kind)).toContain('waitingValidation');
  });

  it('un 404 pour un Projet inconnu, comme sans file, avant de lire aucun autre Projet', async () => {
    const { metrics, calls } = serviceOf(fiveOnTwo());

    await expect(pageOf(metrics, 'nulle-part')).rejects.toBeInstanceOf(ProjectNotFoundError);
    expect(calls).toEqual({ head: [], issues: [], histories: [] });
  });
});

describe('File de décisions : le même compte, la même capacité et le même état partout', () => {
  const worlds: Array<[string, () => Record<string, FakeProject>]> = [
    ['5 pour 5', fiveOnTwo],
    ['6 pour 5', () => ({ ...fiveOnTwo(), colline: { tickets: [working('co-1'), waiting('co-2', ago(DAY))] } })],
    ['un Projet illisible', () => ({ ...fiveOnTwo(), colline: { status: 'unreadable' } })],
    ['aucun Projet n’a À valider', () => ({ atelier: { tickets: [working('at-1')] }, rivage: { tickets: [] } })],
    // L'historique de colline ne se lit pas, ses tickets si : il se compte par son résumé partout, sa propre page comprise.
    ['l’historique d’un Projet ne se lit pas, ses tickets si', () => ({ ...fiveOnTwo(), colline: { tickets: [waiting('co-1', ago(HOUR))], historiesFail: true } })],
    ['ni l’historique ni les tickets d’un Projet ne se lisent', () => ({ ...fiveOnTwo(), colline: { tickets: [waiting('co-1', ago(HOUR))], historiesFail: true, issuesFail: true } })],
    ['une Barrière, une Epic et un ticket fermé À valider par le passé', () => ({
      atelier: {
        tickets: [
          ticketOf('g', [['awaiting_human', ago(DAY)]], { type: 'gate', gate: { awaits: 'human' } }),
          ticketOf('e', [['awaiting_human', ago(DAY)]], { type: 'epic' }),
          ticketOf('c', [['open', ago(DAY)], ['awaiting_human', ago(HOUR)], ['closed', ago(MINUTE)]]),
          waiting('at-1', ago(HOUR)),
        ],
      },
      rivage: { tickets: [waiting('ri-1', ago(HOUR))] },
    })],
  ];

  it.each(worlds)('%s : l’accueil et la page de chaque Projet donnent le même compte tous Projets', async (_name, world) => {
    const projects = world();
    const { metrics } = serviceOf(projects);

    const expected = queueOf(await home(metrics)).global;
    for (const id of Object.keys(projects).filter((candidate) => projects[candidate]!.status !== 'unreadable')) {
      expect(queueOf(await pageOf(metrics, id)).global).toEqual(expected);
    }
  });

  it('l’historique d’un Projet ne se lit pas, ses tickets si : ses demandes sont comptées partout, et dites sans ligne là où on le demande', async () => {
    const { metrics } = serviceOf({ ...fiveOnTwo(), colline: { tickets: [waiting('co-1', ago(HOUR))], historiesFail: true } });
    const six: DecisionLoad = { observed: 6, capacity: 5, state: 'over', counted: 3, unreadable: 0 };

    const onHome = await home(metrics);
    expect(onHome.unreadable.map(({ id }) => id)).toEqual(['colline']); // ses Signaux et ses lignes manquent
    expect(queueOf(onHome)).toMatchObject({ undetailed: 1, global: six });
    expect(ids(onHome)).not.toContain('colline/co-1');

    const own = await pageOf(metrics, 'colline');
    expect(own.projects).toEqual([]);
    expect(queueOf(own)).toEqual({ items: [], undetailed: 1, eligible: [], global: six });
    expect(queueOf(await pageOf(metrics, 'atelier'))).toMatchObject({ undetailed: 0, global: six });
  });

  it('l’analyse d’un Projet en cache, puis ses tickets illisibles un instant au même HEAD : l’accueil et la page d’un autre gardent le même compte', async () => {
    const world = fiveOnTwo();
    const { metrics } = serviceOf(world);
    const five: DecisionLoad = { observed: 5, capacity: 5, state: 'at', counted: 2, unreadable: 0 };
    expect(queueOf(await home(metrics)).global).toEqual(five);

    world.rivage!.issuesFail = true;

    expect(queueOf(await home(metrics)).global).toEqual(five);
    expect(queueOf(await pageOf(metrics, 'atelier')).global).toEqual(five);
  });

  it('l’analyse d’un Projet en cours, puis ses tickets illisibles un instant au même HEAD : la page d’un autre attend cette analyse et garde le compte de l’accueil', async () => {
    const world = fiveOnTwo();
    world.rivage!.historiesDelayMs = 100;
    const { metrics } = serviceOf(world);
    const onHome = home(metrics); // analyse rivage : ses tickets se lisent, son historique tarde
    await new Promise((resolve) => setTimeout(resolve, 30));
    world.rivage!.issuesFailures = 1; // le résumé de rivage, que lit la page d'atelier, échoue une fois

    const page = await pageOf(metrics, 'atelier');

    const five: DecisionLoad = { observed: 5, capacity: 5, state: 'at', counted: 2, unreadable: 0 };
    expect(queueOf(page).global).toEqual(five);
    expect(queueOf(await onHome).global).toEqual(five);
  });

  it('l’analyse d’un Projet en cours, son résumé lisible : la page d’un autre compte par le résumé, sans attendre l’analyse', async () => {
    const world = fiveOnTwo();
    world.rivage!.historiesDelayMs = 300;
    const { metrics } = serviceOf(world);
    let homeDone = false;
    const onHome = home(metrics).then((response) => ((homeDone = true), response));
    await new Promise((resolve) => setTimeout(resolve, 30));

    const page = await pageOf(metrics, 'atelier');

    expect(homeDone).toBe(false);
    expect(queueOf(page).global).toEqual(queueOf(await onHome).global);
  });
});

describe('File de décisions : ce qu’elle coûte (ADR 0011)', () => {
  const sorted = (list: string[]) => [...list].sort();

  it('sur l’accueil, aucune lecture de plus que sans elle', async () => {
    const without = serviceOf(fiveOnTwo());
    await without.metrics.signals({ projects: [] });
    const withQueue = serviceOf(fiveOnTwo());
    await home(withQueue.metrics);

    expect(sorted(withQueue.calls.head)).toEqual(sorted(without.calls.head));
    expect(sorted(withQueue.calls.issues)).toEqual(sorted(without.calls.issues));
    expect(sorted(withQueue.calls.histories)).toEqual(sorted(without.calls.histories));
  });

  it('la page d’un Projet ne lit jamais l’historique des autres : leurs tickets au Dernier commit, une fois par HEAD', async () => {
    const world: Record<string, FakeProject> = { ...fiveOnTwo(), colline: { tickets: [working('co-1')] } };
    const { metrics, calls } = serviceOf(world);

    await pageOf(metrics, 'atelier');
    expect(calls.histories).toEqual(['atelier']);
    expect(sorted(calls.issues)).toEqual(['atelier', 'colline', 'rivage']);

    await pageOf(metrics, 'atelier');
    expect(calls.histories).toEqual(['atelier']);
    expect(sorted(calls.issues)).toEqual(['atelier', 'colline', 'rivage']); // les résumés sont gardés par HEAD

    world.rivage = { ...world.rivage, head: 'h2' };
    await pageOf(metrics, 'atelier');
    expect(sorted(calls.issues)).toEqual(['atelier', 'colline', 'rivage', 'rivage']); // seul le Projet qui a changé est relu
    expect(calls.histories).toEqual(['atelier']);
  });

  it('après l’accueil, sans commit entre-temps, la page d’un Projet ne relit les tickets d’aucun autre : leur analyse au même HEAD donne leur compte', async () => {
    const { metrics, calls } = serviceOf({ ...fiveOnTwo(), colline: { tickets: [] } });
    await home(metrics);
    calls.head.length = 0;
    calls.issues.length = 0;
    calls.histories.length = 0;

    await pageOf(metrics, 'atelier');

    expect(sorted(calls.head)).toEqual(['atelier', 'colline', 'rivage']);
    expect(calls.issues).toEqual([]);
    expect(calls.histories).toEqual([]);
  });

  it('un Projet dont l’historique est refusé : sur l’accueil, son HEAD une fois par requête ; ses tickets, par son analyse retentée à chaque requête et par son résumé une fois par HEAD', async () => {
    const { metrics, calls } = serviceOf({ atelier: { tickets: [waiting('at-1', ago(HOUR))] }, colline: { tickets: [waiting('co-1', ago(HOUR))], historiesFail: true } });
    const readsOfColline = () => ({ head: calls.head.filter((id) => id === 'colline').length, issues: calls.issues.filter((id) => id === 'colline').length });

    expect(queueOf(await home(metrics))).toMatchObject({ undetailed: 1, global: { observed: 2, counted: 2, unreadable: 0 } });
    expect(readsOfColline()).toEqual({ head: 1, issues: 2 });
    calls.head.length = 0;
    calls.issues.length = 0;

    expect(queueOf(await home(metrics))).toMatchObject({ undetailed: 1, global: { observed: 2, counted: 2, unreadable: 0 } });
    expect(readsOfColline()).toEqual({ head: 1, issues: 1 });
  });

  it('la requête du kanban, sans file, ne lit aucun autre Projet', async () => {
    const { metrics, calls } = serviceOf({ ...fiveOnTwo(), colline: { tickets: [] } });

    await metrics.signals({ projects: ['atelier'] });

    expect(calls).toEqual({ head: ['atelier'], issues: ['atelier'], histories: ['atelier'] });
  });

  it('partage le résumé d’un autre Projet entre requêtes simultanées', async () => {
    const world = fiveOnTwo();
    world.rivage = { ...world.rivage, issuesDelayMs: 30 };
    const { metrics, calls } = serviceOf(world);

    await Promise.all([pageOf(metrics, 'atelier'), pageOf(metrics, 'atelier')]);

    expect(calls.issues.filter((id) => id === 'rivage')).toHaveLength(1);
  });

  it('un résumé illisible rend le compte incomplet, pas la page en échec ; un dépassement vu reste certain', async () => {
    const world: Record<string, FakeProject> = {
      ...fiveOnTwo(),
      colline: { issuesFail: true },
    };
    const { metrics } = serviceOf(world);

    const page = await pageOf(metrics, 'atelier');
    expect(ids(page)).toEqual(['atelier/at-1', 'atelier/at-2', 'atelier/at-3']);
    expect(queueOf(page).global).toEqual({ observed: 5, capacity: 5, state: 'unknown', counted: 2, unreadable: 1 });

    world.atelier!.tickets!.push(waiting('at-5', ago(MINUTE)));
    world.atelier!.head = 'h2';
    expect(queueOf(await pageOf(metrics, 'atelier')).global).toEqual({ observed: 6, capacity: 5, state: 'over', counted: 2, unreadable: 1 });
  });

  it('un demandeur qui part est libéré aussitôt, sans attendre le résumé des autres', async () => {
    const world = fiveOnTwo();
    world.rivage = { ...world.rivage, issuesDelayMs: 5_000 };
    const { metrics } = serviceOf(world);
    const controller = new AbortController();

    const page = metrics.signals({ projects: ['atelier'], decisionQueue: true }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 20);

    await expect(page).rejects.toBeInstanceOf(ReadAborted);
  });
});

describe('Demande de décision au Dernier commit (ADR 0020)', () => {
  const entry = ago(HOUR);
  const posed = ago(2 * DAY);
  const reason = 'Trancher entre A, B et C <sans déduire de choix>';
  function barrier(id: string, start = posed, close?: Date, text = reason) {
    const statuses: [string, Date][] = [['open', start]];
    if (close) statuses.push(['closed', close]);
    return ticketOf(id, statuses, { type: 'gate', gate: { awaits: 'human', reason: text } });
  }
  function held(id = 'a', gates = ['g']) {
    const ticket = waiting(id, entry, { title: 'Question déjà tranchée ?' });
    ticket.history.dependencies = gates.map((target) => ({ type: 'blocks', target, addedAt: ago(3 * DAY) }));
    return ticket;
  }
  async function request(ticket: Ticket, ...gates: Ticket[]) {
    const { metrics } = serviceOf({ atelier: { tickets: [ticket, ...gates] } });
    return queueOf(await home(metrics)).items[0]!;
  }

  it('préfère la déclaration, même illisible, sans changer l’âge ni envoyer les pièces ou autres métadonnées', async () => {
    const decisions = new Map([['a', parseDecision(example.throughline_decision)], ['b', parseDecision({ version: 2 })]]);
    const { metrics, calls } = serviceOf({ atelier: { tickets: [held('a'), held('b'), barrier('g')], decisions } });
    const plain = await metrics.signals({ projects: [] });
    expect(JSON.stringify(plain)).not.toContain(example.throughline_decision.question);
    const response = await home(metrics);
    expect(queueOf(response).items).toMatchObject([
      { since: posed.toISOString(), decision: { source: 'structured', optionCount: 3, recommendation: { label: 'Les placer en tête' } } },
      { since: posed.toISOString(), decision: { source: 'invalid' } },
    ]);
    expect(response.humanGates).toEqual(plain.humanGates);
    expect(response.signals).toEqual(plain.signals);
    expect(JSON.stringify(response)).not.toMatch(/essai-12|Retour du second atelier/);
    expect(calls.issues).toEqual(['atelier']);
    expect(calls.histories).toEqual(['atelier']);
  });

  it.each([-60_000, -1100, 0, 1100, 60_000, undefined])('donne la raison brute de la Barrière encore ouverte ou levée au relais (%s ms)', async (delta) => {
    const close = delta === undefined ? undefined : new Date(entry.getTime() + delta);
    const item = await request(held(), barrier('g', posed, close));
    expect(item.decision).toEqual({ source: 'barrier', id: 'g', question: reason, requestedAt: posed.toISOString() });
    expect(item.gate).toEqual({ id: 'g', askedAt: posed.toISOString(), validationSince: entry.toISOString() });
  });

  it.each(['ouverte', 'levée'])('date la question du début du maintien de chaque ticket par la Barrière partagée (%s)', async (state) => {
    const shared = barrier('g', posed, state === 'levée' ? entry : undefined);
    const other = barrier('autre', ago(DAY), undefined, 'Question dépassée');
    const created = ago(36 * HOUR);
    const second = ticketOf('b', [['open', created], ['awaiting_human', entry]], { createdAt: created.toISOString() });
    second.history.dependencies = [
      { type: 'blocks', target: 'autre', addedAt: ago(DAY) },
      { type: 'blocks', target: 'g', addedAt: ago(12 * HOUR) },
    ];
    const { metrics } = serviceOf({ atelier: { tickets: [held('a'), second, shared, other] } });
    expect(queueOf(await home(metrics)).items).toMatchObject([
      { ticket: { id: 'a' }, decision: { id: 'g', question: reason, requestedAt: posed.toISOString() } },
      { ticket: { id: 'b' }, decision: { id: 'g', question: reason, requestedAt: ago(12 * HOUR).toISOString() } },
    ]);
  });

  it('retient la dernière raison même quand l’attente part de la première Barrière', async () => {
    const older = barrier('g', posed, undefined, 'Question initiale');
    const newer = barrier('g2', ago(DAY));
    const item = await request(held('a', ['g2', 'g']), newer, older);
    expect(item.gate?.id).toBe('g');
    expect(item.decision).toEqual({ source: 'barrier', id: 'g2', question: reason, requestedAt: ago(DAY).toISOString() });
    delete newer.issue.gate!.reason;
    expect((await request(held('a', ['g', 'g2']), older, newer)).decision).toBeUndefined();
  });

  it('un instantané qui répète la clôture ne change pas la date de levée de la Barrière', async () => {
    const gate = barrier('g', posed, new Date(entry.getTime() + 1_100));
    gate.history.statusSnapshots.push({ status: 'closed', at: new Date(entry.getTime() + 120_000) });
    expect((await request(held(), gate)).decision).toMatchObject({ source: 'barrier', id: 'g', question: reason });
  });

  it('accepte aussi la Barrière qui retient encore le ticket depuis son passage À valider, sans reculer son âge', async () => {
    const item = await request(held(), barrier('g', ago(MINUTE)));
    expect(item.decision).toMatchObject({ requestedAt: ago(MINUTE).toISOString(), question: reason });
    expect(item.since).toBe(entry.toISOString());
  });

  it('ne reprend pas une raison sans maintien pertinent ni une clôture éloignée du relais', async () => {
    const cut = held();
    cut.history.dependencies[0]!.removedAt = entry;
    expect((await request(cut, barrier('g'))).decision).toBeUndefined();
    expect((await request(held(), barrier('other'))).decision).toBeUndefined();
    for (const delta of [-60_001, 60_001]) {
      expect((await request(held(), barrier('g', posed, new Date(entry.getTime() + delta)))).decision).toBeUndefined();
    }
  });

  it.each(['closed', 'in_progress'])('écarte une ancienne question après une sortie À valider (%s) même dans la minute du relais', async (status) => {
    const resubmitted = held();
    resubmitted.history.statusSnapshots.splice(-1, 0,
      { status: 'awaiting_human', at: ago(DAY) },
      { status, at: ago(HOUR + 5_000) },
      { status: 'in_review', at: ago(HOUR + 3_000) },
    );
    const shared = barrier('g', posed, ago(HOUR + 1_100));
    expect((await request(resubmitted, shared)).decision).toBeUndefined();
    // La même Barrière peut concerner ce ticket pour la première fois après sa sortie ou sa Réouverture.
    const addedAt = ago(HOUR + 2_000);
    resubmitted.history.dependencies[0]!.addedAt = addedAt;
    expect((await request(resubmitted, shared)).decision).toMatchObject({ id: 'g', requestedAt: addedAt.toISOString() });
  });
});

describe('File de décisions : l’attente qui part d’une Barrière humaine (bdesk-3e9.12)', () => {
  /** Une Barrière ouverte, posée il y a trois jours, qui attend `awaits`. */
  const barrier = (id: string, awaits: 'human' | 'timer') => ticketOf(id, [['open', ago(3 * DAY)]], { type: 'gate', gate: { awaits } });
  /** atelier : at-1, À valider depuis une heure, retenu depuis trois jours par la Barrière g-1. */
  const world = (awaits: 'human' | 'timer'): Record<string, FakeProject> => ({ atelier: { tickets: [barrier('g-1', awaits), waiting('at-1', ago(HOUR), { blockedBy: ['g-1'] })] } });
  const waitingSignals = (response: SignalsResponse) => response.signals.filter((signal) => signal.kind === 'waitingValidation');

  it('l’API dit le début de l’attente et la Barrière humaine d’où elle part ; ce qu’attend la Barrière vient du tableau déjà lu, sans lecture de plus', async () => {
    const human = serviceOf(world('human'));
    const timer = serviceOf(world('timer'));

    const asked = await home(human.metrics);
    const other = await home(timer.metrics);

    const gate = { id: 'g-1', askedAt: ago(3 * DAY).toISOString(), validationSince: ago(HOUR).toISOString() };
    expect(queueOf(asked).items).toEqual([
      expect.objectContaining({ ticket: expect.objectContaining({ id: 'at-1' }), since: ago(3 * DAY).toISOString(), duration: 3 * DAY, waitingValidation: true, blocked: true, gate }),
    ]);
    expect(waitingSignals(asked)).toEqual([expect.objectContaining({ ticket: expect.objectContaining({ id: 'at-1' }), since: ago(3 * DAY).toISOString(), duration: 3 * DAY, gate })]);
    // Une Barrière d'un autre type ne compte pas : l'attente part de l'entrée À valider, et la demande ne nomme aucune Barrière.
    expect(queueOf(other).items).toEqual([expect.objectContaining({ since: ago(HOUR).toISOString(), duration: HOUR, waitingValidation: false })]);
    expect(queueOf(other).items[0]).not.toHaveProperty('gate');
    expect(waitingSignals(other)).toEqual([]);
    // Les mêmes lectures dans les deux cas, une de chaque : le type d'attente est joint aux lignes de l'historique depuis les tickets que l'analyse lit déjà.
    expect(human.calls).toEqual({ head: ['atelier'], issues: ['atelier'], histories: ['atelier'] });
    expect(timer.calls).toEqual(human.calls);
  });

  it('un relais daté juste après l’instant du calcul : la demande, sans Barrière, attend 0 s et n’est pas marquée, et aucun Signal ne la dit', async () => {
    // at-1 passe À valider 5 min après `generatedAt`, sous la Barrière humaine g-1 posée il y a trois jours et levée une seconde plus tard (relecture 1, constat A).
    const entry = new Date(NOW.getTime() + 5 * MINUTE);
    const lifted = ticketOf('g-1', [['open', ago(3 * DAY)], ['closed', new Date(entry.getTime() + 1_000)]], { type: 'gate', gate: { awaits: 'human' } });
    const { metrics } = serviceOf({ atelier: { tickets: [lifted, waiting('at-1', entry, { blockedBy: ['g-1'] })] } });

    const response = await home(metrics);
    expect(queueOf(response).items).toEqual([expect.objectContaining({ since: entry.toISOString(), duration: 0, waitingValidation: false })]);
    expect(queueOf(response).items[0]).not.toHaveProperty('gate');
    expect(waitingSignals(response)).toEqual([]);
  });
});
