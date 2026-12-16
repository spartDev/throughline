import { describe, expect, it } from 'vitest';
import type { GateAwait } from '../shared/api';
import { cycleTimePartsOf } from './cycleTimeBreakdown';
import { decisionLoadState, decisionQueueOf, DEFAULT_DECISION_CAPACITY, awaitingValidationCount, hasDecisionQueue } from './decisionQueue';
import { decisionsOf } from './decisions';
import { analyzeProject, type MetricsInput, type MetricsTicket } from './metrics';
import { signalsOf } from './signals';
import { NO_DECLARED_STATUSES } from './statuses';

/** Vendredi 23 octobre 2026, 18:00Z. */
const NOW = new Date('2026-10-23T18:00:00Z').getTime();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PARIS = 'Europe/Paris';
const ago = (ms: number) => NOW - ms;

type Snapshot = [status: string, at: number, criteria?: boolean];

function ticket(id: string, statuses: Snapshot[], extra: Partial<MetricsTicket> = {}): MetricsTicket {
  return {
    id,
    title: `Titre de ${id}`,
    type: 'task',
    priority: 2,
    statusSnapshots: statuses.map(([status, at, criteria]) => ({ status, at: new Date(at), ...(criteria === undefined ? {} : { hasAcceptanceCriteria: criteria }) })),
    dependencies: [],
    ...extra,
  };
}

const project = (id: string, tickets: MetricsTicket[]): MetricsInput => ({ id, name: `Projet ${id}`, analysis: analyzeProject(tickets, NO_DECLARED_STATUSES) });

/** La File de décisions des Projets à `now`, avec leurs Signaux, comme le service la calcule. */
const queueAt = (projects: MetricsInput[], now = NOW) => decisionQueueOf(projects, signalsOf(projects, { now, timeZone: PARIS }), now);
const signalKindsAt = (projects: MetricsInput[], now = NOW) => signalsOf(projects, { now, timeZone: PARIS }).map((signal) => signal.kind);

/** Un ticket démarré il y a deux jours, À valider depuis `since`. */
const awaitingSince = (id: string, since: number, extra: Partial<MetricsTicket> = {}) =>
  ticket(
    id,
    [
      ['open', ago(3 * DAY)],
      ['in_progress', ago(2 * DAY), true],
      ['awaiting_human', since],
    ],
    extra,
  );

describe('decisionQueueOf : qui est dans la File de décisions', () => {
  it('A01 : un ticket À valider depuis une minute y est, sans marque de dépassement', () => {
    const [request] = queueAt([project('p', [awaitingSince('p-1', ago(MINUTE))])]);

    expect(request).toEqual({
      project: 'p',
      ticket: { id: 'p-1', title: 'Titre de p-1', type: 'task', priority: 2 },
      since: ago(MINUTE),
      duration: MINUTE,
      waitingValidation: false,
      writtenIntent: 'present',
      reviewRounds: 0,
      sendBacks: { review: 0, integration: 0, validation: 0 },
      integrationObserved: false,
      blocked: false,
      signals: [],
    });
  });

  it('A02 : 24 h pile y sont, sans marque ni Signal ; 24 h + 1 ms portent la marque et le Signal', () => {
    const projects = [project('p', [awaitingSince('p-1', ago(DAY))])];

    expect(queueAt(projects)).toMatchObject([{ ticket: { id: 'p-1' }, duration: DAY, waitingValidation: false }]);
    expect(signalKindsAt(projects)).not.toContain('waitingValidation');

    expect(queueAt(projects, NOW + 1)).toMatchObject([{ ticket: { id: 'p-1' }, duration: DAY + 1, waitingValidation: true }]);
    expect(signalKindsAt(projects, NOW + 1)).toContain('waitingValidation');
  });

  it('n’y met que les tickets dont le statut courant est À valider : ni ceux qui en sont sortis, ni les fermés, ni les Barrières ni les Epics', () => {
    const tickets = [
      awaitingSince('p-1', ago(HOUR)),
      ticket('p-2', [
        ['open', ago(3 * DAY)],
        ['awaiting_human', ago(2 * DAY)],
        ['in_integration', ago(DAY)],
      ]),
      ticket('p-3', [
        ['open', ago(3 * DAY)],
        ['awaiting_human', ago(2 * DAY)],
        ['closed', ago(DAY)],
      ]),
      ticket('p-4', [['awaiting_human', ago(DAY)]], { type: 'gate' }),
      ticket('p-5', [['awaiting_human', ago(DAY)]], { type: 'epic' }),
    ];
    const [analysed] = [project('p', tickets)];

    expect(queueAt([analysed]).map((request) => request.ticket.id)).toEqual(['p-1']);
    expect(awaitingValidationCount(analysed.analysis)).toBe(1);
  });

  it('A08 : À valider → En cours → À valider fait un seul séjour courant, celui de la dernière entrée ; la sortie d’avant reste une Décision (Relance)', () => {
    const back = ticket('p-1', [
      ['open', ago(5 * DAY)],
      ['awaiting_human', ago(4 * DAY)],
      ['in_progress', ago(3 * DAY)],
      ['awaiting_human', ago(2 * HOUR)],
    ]);
    const analysed = project('p', [back]);

    expect(queueAt([analysed])).toMatchObject([{ since: ago(2 * HOUR), duration: 2 * HOUR, waitingValidation: false }]);
    const [tracked] = analysed.analysis.tickets;
    expect(decisionsOf(tracked!.timeline.steps, tracked!, NO_DECLARED_STATUSES)).toEqual([{ at: ago(3 * DAY), sense: 'rerun' }]);
  });

  it('A09 : fermé, rouvert puis soumis à nouveau, il ne présente aucun Tour ni passage En intégration d’avant la Réouverture', () => {
    const resubmitted = ticket('p-1', [
      ['open', ago(10 * DAY)],
      ['in_progress', ago(9 * DAY), true],
      ['in_review', ago(8 * DAY)],
      ['in_progress', ago(7 * DAY)],
      ['in_review', ago(6 * DAY)],
      ['in_integration', ago(5 * DAY)],
      ['closed', ago(4 * DAY)],
      ['in_progress', ago(3 * DAY)],
      ['awaiting_human', ago(HOUR)],
    ]);

    expect(queueAt([project('p', [resubmitted])])).toMatchObject([
      { reviewRounds: 0, sendBacks: { review: 0, integration: 0, validation: 0 }, integrationObserved: false, writtenIntent: 'present' },
    ]);
  });

  it('compte les preuves de la tentative en cours : Tours de relecture, Retours par origine, passage En intégration observé', () => {
    const chained = ticket('p-1', [
      ['open', ago(10 * DAY)],
      ['in_progress', ago(9 * DAY), false],
      ['in_review', ago(8 * DAY)],
      ['in_progress', ago(7 * DAY)],
      ['in_review', ago(6 * DAY)],
      ['in_integration', ago(5 * DAY)],
      ['in_progress', ago(4 * DAY)],
      ['in_integration', ago(3 * DAY)],
      ['awaiting_human', ago(HOUR)],
    ]);

    expect(queueAt([project('p', [chained])])).toMatchObject([
      { reviewRounds: 2, sendBacks: { review: 1, integration: 1, validation: 0 }, integrationObserved: true, writtenIntent: 'absent' },
    ]);
  });

  it('dit inconnue une Intention écrite que l’historique ne permet pas de lire, jamais absente', () => {
    const unread = ticket('p-1', [
      ['open', ago(3 * DAY)],
      ['in_progress', ago(2 * DAY)],
      ['awaiting_human', ago(HOUR)],
    ]);

    expect(queueAt([project('p', [unread])])).toMatchObject([{ writtenIntent: 'unknown' }]);
  });

  it('A10 : un séjour de 26 h dont 4 h de Blocage dépasse sur la durée continue ; livré, il compte 22 h d’Attente humaine et 4 h de Blocage', () => {
    const blocker = ticket('x', [['open', ago(10 * DAY)]]);
    const dependency = { type: 'blocks', target: 'x', addedAt: new Date(ago(10 * HOUR)), removedAt: new Date(ago(6 * HOUR)) };
    const waiting = ticket(
      'p-1',
      [
        ['open', ago(3 * DAY)],
        ['in_progress', ago(2 * DAY)],
        ['awaiting_human', ago(26 * HOUR)],
      ],
      { dependencies: [dependency] },
    );

    expect(queueAt([project('p', [blocker, waiting])])).toMatchObject([{ ticket: { id: 'p-1' }, duration: 26 * HOUR, waitingValidation: true, blocked: false }]);

    const delivered = project('p', [blocker, { ...waiting, statusSnapshots: [...waiting.statusSnapshots, { status: 'closed', at: new Date(NOW) }] }]);
    const tracked = delivered.analysis.tickets.find((candidate) => candidate.id === 'p-1');
    const parts = cycleTimePartsOf(tracked!.timeline, NO_DECLARED_STATUSES, tracked!.deliveredAt!);
    expect(parts.humanWait).toBe(22 * HOUR);
    expect(parts.blocked).toBe(4 * HOUR);
  });

  it('dit qu’un ticket est en Blocage en ce moment : il attend aussi une dépendance', () => {
    const blocker = ticket('x', [['open', ago(10 * DAY)]]);
    const waiting = awaitingSince('p-1', ago(2 * HOUR), { dependencies: [{ type: 'blocks', target: 'x', addedAt: new Date(ago(HOUR)) }] });

    expect(queueAt([project('p', [blocker, waiting])])).toMatchObject([{ ticket: { id: 'p-1' }, blocked: true }]);
  });

  it('A16 : un ticket à la fois en Dérive et en Validation qui attend est une seule demande, qui nomme sa Dérive', () => {
    const deliveries = Array.from({ length: 10 }, (_, i) =>
      ticket(`d${i + 1}`, [
        ['open', ago(31 * DAY)],
        ['in_progress', ago(30 * DAY)],
        ['closed', ago((30 - (i + 1)) * DAY)],
      ]),
    );
    const drifting = ticket('w', [
      ['open', ago(13 * DAY)],
      ['in_progress', ago(12 * DAY)],
      ['awaiting_human', ago(2 * DAY)],
    ]);
    const projects = [project('p', [...deliveries, drifting])];

    expect(signalKindsAt(projects).sort()).toEqual(['drift', 'waitingValidation']);
    expect(queueAt(projects)).toEqual([expect.objectContaining({ ticket: expect.objectContaining({ id: 'w' }), waitingValidation: true, signals: ['drift'] })]);
  });

  it('A12 : un ticket qui porte À valider dans un Projet qui ne le déclare pas a une file : reconnaissance par statut porté', () => {
    const carried = project('p', [awaitingSince('p-1', ago(HOUR))]);
    const without = project('q', [ticket('q-1', [['in_progress', ago(DAY)]])]);

    expect(hasDecisionQueue(carried.analysis)).toBe(true);
    expect(hasDecisionQueue(without.analysis)).toBe(false);
    expect(queueAt([carried, without]).map((request) => request.ticket.id)).toEqual(['p-1']);
  });
});

describe('decisionQueueOf : l’ordre de la file', () => {
  it('va de la plus ancienne demande à la plus récente', () => {
    const projects = [
      project('atelier', [awaitingSince('at-12', ago(26 * HOUR)), awaitingSince('at-13', ago(DAY))]),
      project('rivage', [awaitingSince('ri-01', ago(DAY + 1)), awaitingSince('ri-02', ago(2 * HOUR)), awaitingSince('ri-03', ago(HOUR)), awaitingSince('ri-04', ago(45 * MINUTE))]),
    ];

    const queue = queueAt(projects);
    expect(queue.map((request) => request.ticket.id)).toEqual(['at-12', 'ri-01', 'at-13', 'ri-02', 'ri-03', 'ri-04']);
    expect(queue.filter((request) => request.waitingValidation).map((request) => request.ticket.id)).toEqual(['at-12', 'ri-01']);
  });

  it('A07 : deux tickets de même identifiant et de même date dans deux Projets font deux lignes, dans l’ordre des Projets puis des tickets', () => {
    const queue = queueAt([project('zeta', [awaitingSince('t-1', ago(HOUR))]), project('alpha', [awaitingSince('t-1', ago(HOUR)), awaitingSince('t-10', ago(HOUR)), awaitingSince('t-2', ago(HOUR))])]);

    expect(queue.map(({ project: id, ticket: { id: ticketId } }) => `${id}/${ticketId}`)).toEqual(['alpha/t-1', 'alpha/t-10', 'alpha/t-2', 'zeta/t-1']);
  });

  it('a un ordre total, indépendant de la locale : deux identifiants que la comparaison « numérique » confond (at-01, at-1) gardent le même ordre quel que soit l’ordre de lecture', () => {
    const tickets = [awaitingSince('at-1', ago(HOUR)), awaitingSince('at-01', ago(HOUR))];
    const order = (list: MetricsTicket[], projects: string[]) =>
      queueAt(projects.map((id) => project(id, list))).map(({ project: id, ticket: { id: ticketId } }) => `${id}/${ticketId}`);

    const expected = ['Zeta/at-01', 'Zeta/at-1', 'alpha/at-01', 'alpha/at-1'];
    expect(order(tickets, ['alpha', 'Zeta'])).toEqual(expected);
    expect(order([...tickets].reverse(), ['Zeta', 'alpha'])).toEqual(expected);
  });

  it('une demande datée après l’instant du calcul (un commit pendant le calcul, une horloge qui recule) a une attente nulle, jamais négative, et vient en dernier', () => {
    const projects = [project('p', [awaitingSince('p-late', NOW + 5 * MINUTE), awaitingSince('p-old', ago(HOUR))])];

    expect(queueAt(projects)).toMatchObject([
      { ticket: { id: 'p-old' }, duration: HOUR },
      { ticket: { id: 'p-late' }, since: NOW + 5 * MINUTE, duration: 0, waitingValidation: false },
    ]);
  });
});

describe('decisionQueueOf et la Validation qui attend : l’attente qui part d’une Barrière humaine (bdesk-3e9.12)', () => {
  const SECOND = 1_000;
  /** Une Barrière posée à `posed`, levée à `lifted` s'il y en a une ; `awaits` : ce qu'elle attend au Dernier commit. */
  const barrier = (id: string, posed: number, lifted?: number, awaits: GateAwait = 'human') =>
    ticket(id, [['open', posed], ...(lifted === undefined ? [] : [['closed', lifted] as Snapshot])], { type: 'gate', awaits });
  /** Une dépendance `blocks` vers `target`, posée à `addedAt`. */
  const blocks = (target: string, addedAt: number) => ({ type: 'blocks', target, addedAt: new Date(addedAt) });
  /** L'entrée À valider des tickets de ces cas : il y a 12 heures, sous le seuil de la Validation qui attend. */
  const ENTRY = ago(12 * HOUR);
  /** Un ticket créé il y a cinq jours, démarré il y a quatre, À valider depuis `ENTRY`, qui dépend de `dependencies`. */
  const held = (id: string, dependencies: MetricsTicket['dependencies'], statuses: Snapshot[] = [['open', ago(5 * DAY)], ['in_progress', ago(4 * DAY), true], ['awaiting_human', ENTRY]]) =>
    ticket(id, statuses, { dependencies });
  const waitingSignals = (projects: MetricsInput[], now = NOW) => signalsOf(projects, { now, timeZone: PARIS }).filter((signal) => signal.kind === 'waitingValidation');
  const requestOf = (projects: MetricsInput[], id: string, now = NOW) => queueAt(projects, now).find((request) => request.ticket.id === id);

  it('le cas d’origine : la question posée le 7 décembre, À valider le 14, la Barrière levée une seconde après ; le 16 au matin, l’attente part du 7 (8,4 j)', () => {
    const now = Date.parse('2026-12-16T07:10:00Z');
    const posed = Date.parse('2026-12-07T22:37:28Z');
    const entry = Date.parse('2026-12-14T11:29:22Z');
    const rivage = project('rivage', [
      barrier('rivage-18', posed, Date.parse('2026-12-14T11:29:23Z')),
      ticket(
        'rivage-17',
        [
          ['open', Date.parse('2026-12-05T09:00:00Z')],
          ['in_progress', Date.parse('2026-12-06T09:00:00Z'), true],
          ['awaiting_human', entry],
        ],
        { dependencies: [blocks('rivage-18', posed)] },
      ),
    ]);

    const [request] = queueAt([rivage], now);
    const gate = { id: 'rivage-18', askedAt: posed, validationSince: entry };
    expect(request).toMatchObject({ ticket: { id: 'rivage-17' }, since: posed, duration: now - posed, waitingValidation: true, gate });
    expect(request!.duration / DAY).toBeCloseTo(8.4, 1);
    expect(waitingSignals([rivage], now)).toEqual([expect.objectContaining({ ticket: expect.objectContaining({ id: 'rivage-17' }), since: posed, duration: now - posed, gate })]);
  });

  it('un passage À valider daté après l’instant du calcul ne remonte à aucune Barrière : attente nulle, ligne en dernier, sans marque, et le Signal se tait aussi', () => {
    // Le relais tombe pendant le calcul : p-lifted et p-open passent À valider 5 min après `now`, sous une Barrière humaine posée il y a trois jours, levée
    // une seconde après le passage pour l'un, encore ouverte pour l'autre (relecture 1, constat A).
    const entry = NOW + 5 * MINUTE;
    const future = (id: string, gate: string): MetricsTicket =>
      held(id, [blocks(gate, ago(3 * DAY))], [['open', ago(5 * DAY)], ['in_progress', ago(4 * DAY), true], ['awaiting_human', entry]]);
    const projects = [
      project('p', [awaitingSince('p-old', ago(2 * HOUR)), barrier('g-1', ago(3 * DAY), entry + SECOND), future('p-lifted', 'g-1'), barrier('g-2', ago(3 * DAY)), future('p-open', 'g-2')]),
    ];

    const queue = queueAt(projects);
    expect(queue.map((request) => request.ticket.id)).toEqual(['p-old', 'p-lifted', 'p-open']);
    for (const id of ['p-lifted', 'p-open']) {
      expect(requestOf(projects, id), id).toMatchObject({ since: entry, duration: 0, waitingValidation: false });
      expect(requestOf(projects, id), id).not.toHaveProperty('gate');
    }
    expect(waitingSignals(projects)).toEqual([]);
  });

  it('une Barrière posée une seconde, ou 60 s pile, avant l’entrée et encore ouverte : l’attente part de l’entrée, sans Barrière nommée ; deux minutes avant, de la Barrière', () => {
    // Moins que la tolérance de remontée n'est que du bruit : « Question posée le 15 déc. · À valider depuis le 15 déc. » pour une seconde (relecture 1, constat D).
    const posedBefore = (id: string, before: number) => [barrier(`g-${id}`, ENTRY - before), held(id, [blocks(`g-${id}`, ENTRY - before)])];
    const projects = [project('p', [...posedBefore('p-1s', SECOND), ...posedBefore('p-60s', 60 * SECOND), ...posedBefore('p-2min', 2 * MINUTE)])];

    for (const id of ['p-1s', 'p-60s']) {
      expect(requestOf(projects, id), id).toMatchObject({ since: ENTRY, duration: 12 * HOUR, blocked: true });
      expect(requestOf(projects, id), id).not.toHaveProperty('gate');
    }
    expect(requestOf(projects, 'p-2min')).toMatchObject({ since: ENTRY - 2 * MINUTE, gate: { id: 'g-p-2min', askedAt: ENTRY - 2 * MINUTE, validationSince: ENTRY } });
  });

  it('une Barrière encore ouverte pendant À valider : l’attente part de sa pose, et le ticket reste en Blocage', () => {
    const projects = [project('p', [barrier('g-1', ago(3 * DAY)), held('p-1', [blocks('g-1', ago(3 * DAY))])])];

    expect(queueAt(projects)).toMatchObject([{ since: ago(3 * DAY), duration: 3 * DAY, waitingValidation: true, blocked: true, gate: { id: 'g-1', validationSince: ENTRY } }]);
    expect(waitingSignals(projects)).toMatchObject([{ ticket: { id: 'p-1' }, since: ago(3 * DAY), duration: 3 * DAY }]);
  });

  it('tolérance de 60 s : une Barrière levée 30 s ou 60 s pile avant l’entrée compte ; 60 s et 1 ms, ou 2 min avant, non', () => {
    const liftedBefore = (id: string, before: number) => [barrier(`g-${id}`, ago(3 * DAY), ENTRY - before), held(id, [blocks(`g-${id}`, ago(3 * DAY))])];
    const projects = [project('p', [...liftedBefore('p-30s', 30 * SECOND), ...liftedBefore('p-60s', 60 * SECOND), ...liftedBefore('p-60s1', 60 * SECOND + 1), ...liftedBefore('p-2min', 2 * MINUTE)])];

    expect(requestOf(projects, 'p-30s')).toMatchObject({ since: ago(3 * DAY), waitingValidation: true, gate: { id: 'g-p-30s', validationSince: ENTRY } });
    expect(requestOf(projects, 'p-60s')).toMatchObject({ since: ago(3 * DAY), gate: { id: 'g-p-60s' } });
    for (const id of ['p-60s1', 'p-2min']) {
      expect(requestOf(projects, id), id).toMatchObject({ since: ENTRY, duration: 12 * HOUR, waitingValidation: false });
      expect(requestOf(projects, id), id).not.toHaveProperty('gate');
    }
    expect(waitingSignals(projects).map((signal) => signal.ticket.id).sort()).toEqual(['p-30s', 'p-60s']);
  });

  it('deux Barrières humaines qui se relaient, la seconde posée 30 s après la levée de la première : l’attente part de la première', () => {
    const projects = [
      project('p', [barrier('g-1', ago(3 * DAY), ago(2 * DAY)), barrier('g-2', ago(2 * DAY) + 30 * SECOND), held('p-1', [blocks('g-1', ago(3 * DAY)), blocks('g-2', ago(2 * DAY) + 30 * SECOND)])]),
    ];

    expect(queueAt(projects)).toMatchObject([{ since: ago(3 * DAY), gate: { id: 'g-1', askedAt: ago(3 * DAY), validationSince: ENTRY } }]);
  });

  it('une Barrière d’un autre type ne compte jamais, ni une Barrière humaine qui retient le ticket à travers une autre', () => {
    const timer = barrier('g-timer', ago(3 * DAY), undefined, 'timer');
    const human = barrier('g-human', ago(3 * DAY));
    const relay = ticket('g-relay', [['open', ago(3 * DAY)]], { type: 'gate', awaits: 'timer', dependencies: [blocks('g-human', ago(3 * DAY))] });
    const projects = [project('p', [timer, human, relay, held('p-1', [blocks('g-timer', ago(3 * DAY))]), held('p-2', [blocks('g-relay', ago(3 * DAY))])])];

    for (const id of ['p-1', 'p-2']) {
      expect(requestOf(projects, id), id).toMatchObject({ since: ENTRY, blocked: true, waitingValidation: false });
      expect(requestOf(projects, id), id).not.toHaveProperty('gate');
    }
    expect(waitingSignals(projects)).toEqual([]);
  });

  it('une Barrière posée après l’entrée À valider ne change rien', () => {
    const projects = [project('p', [barrier('g-1', ENTRY + HOUR), held('p-1', [blocks('g-1', ENTRY + HOUR)])])];

    expect(queueAt(projects)).toMatchObject([{ since: ENTRY, duration: 12 * HOUR, blocked: true }]);
    expect(queueAt(projects)[0]).not.toHaveProperty('gate');
  });

  // Bornée, l'attente garde le jour de la question : `askedAt`, le début du maintien de la Barrière, que « Question posée le … » affiche (relecture 1, constat B).
  it('ne remonte pas avant la dernière sortie d’À valider, qui reste une Décision ; la Barrière garde le jour de la question', () => {
    const relaunched = held(
      'p-1',
      [blocks('g-1', ago(4 * DAY))],
      [
        ['open', ago(5 * DAY)],
        ['in_progress', ago(4 * DAY), true],
        ['awaiting_human', ago(3 * DAY)],
        ['in_progress', ago(2 * DAY)],
        ['awaiting_human', ENTRY],
      ],
    );
    const analysed = project('p', [barrier('g-1', ago(4 * DAY)), relaunched]);

    expect(queueAt([analysed])).toMatchObject([{ since: ago(2 * DAY), duration: 2 * DAY, gate: { id: 'g-1', askedAt: ago(4 * DAY), validationSince: ENTRY } }]);
    const tracked = analysed.analysis.tickets.find((candidate) => candidate.id === 'p-1');
    expect(decisionsOf(tracked!.timeline.steps, tracked!, NO_DECLARED_STATUSES)).toEqual([{ at: ago(2 * DAY), sense: 'rerun' }]);
  });

  it('ne remonte pas avant la dernière Réouverture, même quand la Barrière retenait le ticket 30 s avant elle ; la Barrière garde le jour de la question', () => {
    const reopened = held(
      'p-1',
      [blocks('g-1', ago(4 * DAY))],
      [
        ['open', ago(5 * DAY)],
        ['in_progress', ago(4 * DAY), true],
        ['closed', ago(3 * DAY)],
        ['in_progress', ago(3 * DAY) + 30 * SECOND],
        ['awaiting_human', ENTRY],
      ],
    );

    expect(queueAt([project('p', [barrier('g-1', ago(4 * DAY)), reopened])])).toMatchObject([
      { since: ago(3 * DAY) + 30 * SECOND, gate: { id: 'g-1', askedAt: ago(4 * DAY), validationSince: ENTRY } },
    ]);
  });

  it('l’ordre de la File et des Signaux suit le nouveau départ : la demande entrée il y a une heure, sous une question de trois jours, passe devant celle de deux jours', () => {
    const projects = [
      project('p', [
        awaitingSince('p-old', ago(2 * DAY)),
        barrier('g-1', ago(3 * DAY)),
        held('p-asked', [blocks('g-1', ago(3 * DAY))], [['open', ago(5 * DAY)], ['in_progress', ago(4 * DAY), true], ['awaiting_human', ago(HOUR)]]),
      ]),
    ];

    expect(queueAt(projects).map((request) => request.ticket.id)).toEqual(['p-asked', 'p-old']);
    expect(waitingSignals(projects).map((signal) => signal.ticket.id)).toEqual(['p-asked', 'p-old']);
  });
});

describe('awaitingValidationCount : le compte d’un Projet', () => {
  it('ne compte que les tickets mesurés dont le statut courant est À valider', () => {
    const analysed = project('p', [awaitingSince('p-1', ago(HOUR)), awaitingSince('p-2', ago(DAY)), ticket('p-3', [['in_progress', ago(DAY)]]), ticket('g', [['awaiting_human', ago(DAY)]], { type: 'gate' })]);

    expect(awaitingValidationCount(analysed.analysis)).toBe(2);
  });
});

describe('decisionLoadState : le compte tous Projets contre la Capacité de décision', () => {
  it('vaut 5 par défaut', () => {
    expect(DEFAULT_DECISION_CAPACITY).toBe(5);
  });

  it('lecture complète : sous la capacité, à capacité (autant ne suffit pas), au-dessus', () => {
    expect(decisionLoadState(4, 5, true)).toBe('under');
    expect(decisionLoadState(5, 5, true)).toBe('at');
    expect(decisionLoadState(6, 5, true)).toBe('over');
  });

  it('lecture partielle : le dépassement reste certain, sinon l’état est inconnu, jamais rassurant', () => {
    expect(decisionLoadState(6, 5, false)).toBe('over');
    expect(decisionLoadState(5, 5, false)).toBe('unknown');
    expect(decisionLoadState(4, 5, false)).toBe('unknown');
    expect(decisionLoadState(0, 5, false)).toBe('unknown');
  });
});
