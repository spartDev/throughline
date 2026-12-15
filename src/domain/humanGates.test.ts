import { describe, expect, it } from 'vitest';
import type { Issue } from '../shared/api';
import { compareHumanGates, humanGatesOf } from './humanGates';

function ticket(id: string, overrides: Partial<Issue> = {}): Issue {
  return {
    id,
    title: `Titre ${id}`,
    type: 'task',
    status: 'open',
    priority: 2,
    assignee: null,
    parentId: null,
    createdAt: '2026-10-01T09:00:00.000Z',
    updatedAt: '2026-10-01T09:00:00.000Z',
    closedAt: null,
    blockedBy: [],
    ...overrides,
  };
}
const gate = (id: string, awaits: 'human' | 'timer', overrides: Partial<Issue> = {}) => ticket(id, { type: 'gate', gate: { awaits }, ...overrides });
const holds = (gates: ReturnType<typeof humanGatesOf>) => Object.fromEntries(gates.map((human) => [human.id, human.holds.map((held) => held.id)]));

describe('humanGatesOf : les Barrières humaines ouvertes d’un Projet et ce qu’elles retiennent (ADR 0010)', () => {
  it('ne garde que les Barrières ouvertes qui attendent l’utilisateur, avec leur raison et leur date', () => {
    const issues = [
      gate('g-1', 'human', { gate: { awaits: 'human', reason: 'Relire' }, createdAt: '2026-10-03T09:00:00.000Z' }),
      gate('g-2', 'human', { status: 'closed', closedAt: '2026-10-04T09:00:00.000Z' }),
      gate('g-3', 'timer'),
      ticket('t-1', { blockedBy: ['g-1'] }),
    ];

    expect(humanGatesOf('p', issues)).toEqual([
      { project: 'p', id: 'g-1', createdAt: '2026-10-03T09:00:00.000Z', reason: 'Relire', holds: [{ id: 't-1', title: 'Titre t-1' }] },
    ]);
  });

  it('retient le travail qui attend derrière une autre Barrière qui en dépend, de proche en proche, sans nommer celle-ci', () => {
    const issues = [
      ticket('t-3', { blockedBy: ['g-5'] }),
      gate('g-1', 'human'),
      gate('g-5', 'timer', { blockedBy: ['g-1'] }),
      ticket('t-1', { blockedBy: ['g-1'] }),
      gate('g-2', 'human'),
      gate('g-6', 'timer', { blockedBy: ['g-2'] }),
    ];

    // Dans l'ordre du Projet ; g-2 ne retient qu'une Barrière, derrière laquelle rien n'attend.
    expect(holds(humanGatesOf('p', issues))).toEqual({ 'g-1': ['t-3', 't-1'], 'g-2': [] });
  });

  it('nomme une Epic qui en dépend, elle-même, sans aller jusqu’à ses Enfants ni aux tickets qui dépendent d’elle', () => {
    const issues = [
      gate('g-1', 'human'),
      ticket('e-1', { type: 'epic', title: 'Refonte', blockedBy: ['g-1'] }),
      ticket('e-1.1', { parentId: 'e-1' }),
      ticket('t-2', { blockedBy: ['e-1'] }),
      gate('g-5', 'timer', { blockedBy: ['g-1'] }),
      ticket('e-2', { type: 'epic', title: 'Lancement', blockedBy: ['g-5'] }),
      ticket('t-1', { blockedBy: ['g-1'] }),
    ];

    // t-2 attend que e-1 soit close, pas que g-1 soit levée ; e-2 est retenue à travers la Barrière g-5.
    expect(humanGatesOf('p', issues).map((human) => human.holds)).toEqual([
      [
        { id: 'e-1', title: 'Refonte', epic: true },
        { id: 'e-2', title: 'Lancement', epic: true },
        { id: 't-1', title: 'Titre t-1' },
      ],
    ]);
  });

  it('s’arrête sur une boucle de dépendances entre Barrières', () => {
    const issues = [gate('g-1', 'human', { blockedBy: ['g-2'] }), gate('g-2', 'timer', { blockedBy: ['g-1'] }), ticket('t-1', { blockedBy: ['g-2'] })];

    expect(holds(humanGatesOf('p', issues))).toEqual({ 'g-1': ['t-1'] });
  });
});

describe('compareHumanGates : l’ordre de « Questions bloquantes »', () => {
  it('de la plus ancienne à la plus récente, tous Projets confondus, puis par Projet et par identifiant, une date illisible en dernier', () => {
    const at = (project: string, id: string, createdAt: string) => ({ project, id, createdAt, holds: [] });
    const gates = [
      at('b', 'b-g1', 'illisible'),
      at('b', 'b-g10', '2026-10-02T09:00:00.000Z'),
      at('a', 'a-g1', '2026-10-03T09:00:00.000Z'),
      at('b', 'b-g9', '2026-10-02T09:00:00.000Z'),
      at('a', 'a-g2', '2026-10-02T09:00:00.000Z'),
    ];

    expect(gates.sort(compareHumanGates).map((human) => human.id)).toEqual(['a-g2', 'b-g9', 'b-g10', 'a-g1', 'b-g1']);
  });
});
