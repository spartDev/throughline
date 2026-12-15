import { describe, expect, it, vi } from 'vitest';
import { parseLearning } from '../../domain/learning-input';
import { SEVEN_DAYS } from '../../domain/velocity';
import type { Issue, Project, SignalsResponse } from '../../shared/api';
import { ReadAborted } from '../abort';
import { type ProjectService, ProjectUnreadableError } from '../projects/service';
import { buildServer } from '../server';
import { withBoard } from '../testing/board';
import { createMetricsService } from './service';

const decidedAt = '2026-03-27T12:00:00Z';
const threshold = Date.parse(decidedAt) + SEVEN_DAYS;
const proof = { id: 'source', availableAt: '2026-01-04T12:00:00Z', sourceKind: 'metric', reference: 'fiche privée', observation: 'Cinq retards.' };
const choice = {
  id: 'choix', decisiveEvidenceId: proof.id, evidenceIds: [proof.id], decidedAt,
  reason: 'Des colis s’accumulent.', planBefore: 'Attendre la relève.', planAfter: 'Dédoubler le tri.', choice: 'adjust',
};
const episode = { id: 'tri', evidence: [proof], arbitrations: [choice] };
const input = parseLearning({ version: 1, episodes: [episode] });
const board: Issue[] = ['e1', 'e2', 'validation'].map((id) => ({
  id, title: id, priority: 2, assignee: null, parentId: null, createdAt: decidedAt,
  updatedAt: decidedAt, closedAt: null, blockedBy: [],
  ...(id === 'validation' ? { type: 'task', status: 'awaiting_human' } : { type: 'epic', status: 'open', hasLearning: true }),
}));
const data = { epicCount: 2, epics: ['e1', 'e2'].map((id) => ({ id, title: id, input })), traces: [] };
const home = { projects: [], decisionQueue: true, brief: true };

function setup() {
  const list = ['a', 'b', 'sans'].map((id): Project => ({ id, name: id, prefix: id, path: '/atelier/' + id, mode: 'embedded', status: 'ok' }));
  const projectLearning = vi.fn<ProjectService['projectLearning']>(async () => data);
  const issues = vi.fn(async (id: string) => id === 'sans' ? board.map((issue) => ({ ...issue, hasLearning: undefined })) : board);
  const projects = withBoard({
    list: async () => ({ projects: list, ignored: [] }),
    head: async () => 'h1',
    issues,
    histories: async (id) => {
      const rows = id === 'sans' ? [] : board;
      return rows.map(({ id, type, status }) => ({ id, type, dependencies: [], statusSnapshots: [{ status, at: new Date(decidedAt) }] }));
    },
    issue: async () => { throw new Error('Aucune fiche attendue'); },
    learning: async () => { throw new Error('Aucune lecture individuelle attendue'); },
    projectLearning,
  });
  const now = vi.fn(() => new Date(threshold));
  const metrics = createMetricsService(projects, { now, timeZone: 'UTC' });
  return { projects, metrics, projectLearning, issues, now };
}

describe('Lectures du Brief du matin', () => {
  it('réserve la lecture groupée à l’accueil et aux Projets ayant la clé, même si les analyses sont déjà en cache', async () => {
    const { metrics, projectLearning, issues, now } = setup();
    for (const projects of [[], ['a']]) {
      for (const decisionQueue of [false, true]) expect(await metrics.signals({ projects, decisionQueue })).not.toHaveProperty('brief');
    }
    expect(await metrics.signals({ ...home, projects: ['a'] })).not.toHaveProperty('brief');
    expect(projectLearning).not.toHaveBeenCalled();
    now.mockReturnValueOnce(new Date(threshold - 1));
    const early = await metrics.signals(home);
    expect(early.brief).toEqual({ apply: [], effects: [], partial: false });
    expect(projectLearning.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
    const current = await metrics.signals(home);
    expect(current.generatedAt).toBe(new Date(threshold).toISOString());
    expect(current.brief?.apply.map(({ project, epic }) => [project, epic.id])).toEqual([['a', 'e1'], ['a', 'e2'], ['b', 'e1'], ['b', 'e2']]);
    expect(current.decisionQueue?.global).toMatchObject({ observed: 2, counted: 3, state: 'under' });
    expect(current.decisionQueue?.global).toEqual(early.decisionQueue?.global);
    expect(projectLearning.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'a', 'b']);
    expect(issues).toHaveBeenCalledTimes(3);
  });

  it('une erreur locale n’emporte ni les autres actions, ni la file, et se retente à la lecture suivante', async () => {
    const { metrics, projectLearning } = setup();
    projectLearning.mockRejectedValueOnce(new ProjectUnreadableError('a', 'lecture refusée'));
    const partial = await metrics.signals(home);
    expect(partial.unreadable).toEqual([]);
    expect(partial.brief).toMatchObject({ apply: [{ project: 'b' }, { project: 'b' }], partial: true });
    expect(partial.decisionQueue?.items).toHaveLength(2);
    expect((await metrics.signals(home)).brief?.partial).toBe(false);
    expect(projectLearning).toHaveBeenCalledTimes(4);
  });

  it('signale aussi une analyse manquante, sans relire l’apprentissage du Projet illisible', async () => {
    const { metrics, projectLearning, projects } = setup();
    const histories = projects.histories;
    projects.histories = async (id) => {
      if (id === 'a') throw new ProjectUnreadableError(id, 'historique indisponible');
      return histories(id);
    };
    const response = await metrics.signals(home);
    expect(response.unreadable).toMatchObject([{ id: 'a' }]);
    expect(response.brief).toMatchObject({ apply: [{ project: 'b' }, { project: 'b' }], partial: true });
    expect(projectLearning.mock.calls.map(([id]) => id)).toEqual(['b']);
    expect(response.decisionQueue).toMatchObject({ undetailed: 1, global: { observed: 2 } });
  });

  it('transmet l’annulation et la fait remonter au lieu de la présenter comme une lecture partielle', async () => {
    const { metrics, projectLearning } = setup();
    const controller = new AbortController();
    projectLearning.mockImplementationOnce(async (_, options) => {
      expect(options?.signal).toBe(controller.signal);
      controller.abort();
      throw new ReadAborted();
    });
    await expect(metrics.signals(home, { signal: controller.signal })).rejects.toBeInstanceOf(ReadAborted);
    expect(projectLearning).toHaveBeenCalled();
  });

  it('garde les clôtures indatables sur le serveur même quand le Bilan demande le Projet', async () => {
    const { projects, metrics, projectLearning } = setup();
    const internal = { ...data, undatedClosures: new Set(['privé']) };
    projectLearning.mockResolvedValue(internal);
    const app = buildServer({ config: { roots: [], projects: [], hiddenProjects: [] }, projects, metrics });
    try {
      const result = await app.inject({ method: 'GET', url: '/api/projects/a/learning' });
      expect(result.statusCode).toBe(200);
      expect(result.json()).toEqual(data);
      const response = await app.inject({ method: 'GET', url: '/api/signals?include=decisionQueueAndBrief' });
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toContain('undatedClosures');
    } finally {
      await app.close();
    }
  });

  it('sert les seuls champs utiles à l’accueil et refuse la même option avec un Projet', async () => {
    const { projects, metrics, projectLearning } = setup();
    const app = buildServer({ config: { roots: [], projects: [], hiddenProjects: [] }, projects, metrics });
    try {
      const url = '/api/signals?include=decisionQueueAndBrief';
      const local = await app.inject({ method: 'GET', url: url + '&project=a' });
      expect(local.statusCode).toBe(400);
      expect(local.json()).toMatchObject({ code: 'query-invalid-value', params: { parameter: 'include', expected: ['decisionQueue'] } });
      expect(projectLearning).not.toHaveBeenCalled();
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
      const body = response.json<SignalsResponse>();
      expect(body.decisionQueue?.items).toHaveLength(2);
      expect(body.brief?.apply[0]).toEqual({
        project: 'a', epic: { id: 'e1', title: 'e1' }, episodeId: episode.id, arbitrationId: choice.id, ageMs: SEVEN_DAYS, planAfter: choice.planAfter,
      });
      for (const secret of [choice.reason, choice.planBefore, proof.reference, proof.observation, 'throughline_learning']) expect(response.body).not.toContain(secret);
    } finally {
      await app.close();
    }
  });
});
