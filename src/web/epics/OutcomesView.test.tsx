import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeLearning } from '../../domain/learning';
import { parseLearning } from '../../domain/learning-input';
import { assessTargetOutcome } from '../../domain/outcomes';
import { queryKeys } from '../data/hooks';
import type { ProjectOutcomesResponse } from '../data/types';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language';
import { refreshProject } from '../live/refresh';
import { agentChainFixture, metricsFixture, plain, shownText, stubChartWidth, stubMetricsApi, warmUpMetricsPages } from '../metrics/testing';
import { issue, projectsResponse } from '../test/fixtures';
import { failRequests, renderApp } from '../test/render';
import { withTimeZone } from '../test/timeZone';

const path = '/p/bdesk/epics';
const tracking = path + '?outcomes=1';
const api = '/api/projects/bdesk/outcomes';
const list = '/api/projects/bdesk/issues';
const detail = list + '/lot-1/learning';
const target = 'Préparer les colis en dix minutes.';
const epic = issue({ id: 'lot-1', title: 'Expédition', type: 'epic', status: 'closed', targetOutcome: target, hasLearning: true });
const pending = issue({ id: 'lot-2', title: 'Stock', type: 'epic', status: 'closed', targetOutcome: 'Réduire les pertes.' });
const followUp = {
  question: 'Délai tenu ?', observedAt: '2026-11-07T12:00:00Z', observation: 'Neuf minutes en moyenne.',
  reference: 'https://exemple.test/<script>', verdict: 'achieved',
};
const episode = {
  id: 'tri', targetAtStart: target, followUp,
  evidence: [{ id: 'p', availableAt: '2026-11-01T12:00:00Z', observation: 'Le tri est rapide.', sourceKind: 'metric', reference: 'fiche 8' }],
  arbitrations: [{ id: 'a', choice: 'maintain', evidenceIds: ['p'], decisiveEvidenceId: 'p', decidedAt: '2026-11-01T15:00:00Z' }],
};
const learning = analyzeLearning(parseLearning({ version: 1, episodes: [episode] }), Date.parse('2026-11-08T12:00:00Z'));
const outcome = assessTargetOutcome(target, 'closed', learning, Date.parse('2026-11-02T12:00:00Z'))!;
const rows = [
  { ...outcome, id: epic.id, title: epic.title },
  { ...assessTargetOutcome(pending.targetOutcome, pending.status)!, id: pending.id, title: pending.title },
  { ...assessTargetOutcome(target, 'open', learning)!, id: 'lot-3', title: 'Arrivages' },
];

function serve(report: ProjectOutcomesResponse = { rows }, handoff = false) {
  const issues = [epic, pending, { ...epic, id: 'lot-3', title: 'Arrivages', status: 'open' }];
  const fetch = stubMetricsApi({ projects: projectsResponse, issues: { bdesk: issues } }, () => handoff ? agentChainFixture() : metricsFixture());
  const base = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (url) => {
    if (url === api) return Response.json(report);
    if (url === detail) return Response.json({ learning: { ...learning, outcome } });
    return base(url);
  });
  return { fetch, issues, calls: (path: string) => fetch.mock.calls.filter(([input]) => input === path).length };
}

warmUpMetricsPages();
withTimeZone('Europe/Paris');
beforeEach(() => stubChartWidth());
afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});
const ready = () => screen.findByRole('region', { name: 'Couverture du suivi' });
const main = () => within(screen.getByRole('main'));
const link = (name: string | RegExp) => main().getByRole('link', { name });
const proof = 'Voir l’épisode tri de l’Epic lot-1';

describe('suivi à la demande des objectifs des Epics', () => {
  it('part des Epics sans relais et revient au même lien après une lecture groupée, sans lire chaque épisode', async () => {
    const { calls } = serve();
    const { user, router } = renderApp(path);
    const entry = await screen.findByRole('link', { name: 'Suivre les objectifs' });
    expect(calls(api)).toBe(0);
    await user.click(entry);
    const coverage = await ready();
    expect(router.state.location.search).toBe('?outcomes=1');
    expect(coverage.textContent).toContain('1 sur 2');
    expect(within(coverage).getByText('Atteint').nextElementSibling?.textContent).toBe('1');
    expect(main().getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['lot-2 Stock', 'lot-1 Expédition', 'lot-3 Arrivages']);
    expect(main().getByRole('region', { name: /Epics ouvertes · hors calcul/ }).textContent).toContain(followUp.observation);
    expect(calls(api)).toBe(1);
    expect(calls(detail)).toBe(0);
    expect(calls('/api/projects/bdesk/learning')).toBe(0);
    expect(screen.getByRole('main').querySelector('script, a[href^="https:"]')).toBeNull();
    await user.click(link('Epics'));
    await waitFor(() => expect(document.activeElement).toBe(link('Suivre les objectifs')));
  });

  it.each(['lien', 'Précédent'])('retrouve le bon épisode puis sa ligne au clavier avec %s', async (back) => {
    serve();
    const { user, router } = renderApp(tracking + '&clé=1', { strict: true });
    await ready();
    link(proof).focus();
    await user.keyboard('{Enter}');
    const article = await screen.findByRole('article', { name: 'Épisode tri' });
    expect(document.activeElement).toBe(article);
    const target = screen.getByRole('region', { name: 'Outcome visé' });
    expect(plain(shownText(target))).toContain('Délai de suivi · 5 j');
    for (const text of [followUp.reference, followUp.observation, 'Outcome visé atteint', '7 nov. 2026']) expect(target.textContent).toContain(text);
    if (back === 'lien') {
      await user.tab();
      expect(document.activeElement).toBe(link('Retour au suivi des objectifs'));
      await user.keyboard('{Enter}');
    } else await act(() => router.navigate(-1));
    await ready();
    expect(new URLSearchParams(router.state.location.search).get('clé')).toBe('1');
    expect(document.activeElement).toBe(link(proof));
    if (back === 'lien') {
      await act(() => router.navigate(-1));
      await screen.findByRole('article', { name: 'Épisode tri' });
      await act(() => router.navigate(1));
      await ready();
      expect(document.activeElement).toBe(link(proof));
    }
  });

  it.each([false, true])('conserve les paramètres et le focus depuis les analyses, avec relais %s', async (handoff) => {
    const { calls } = serve({ rows }, handoff);
    const filters = (handoff ? '?tab=decisions' : '?topic=goals') + '&by=priority&range=7d&autre=1&autre=2';
    const { user, router } = renderApp('/p/bdesk/metrics' + filters);
    const entry = await screen.findByRole('link', { name: 'Suivre les objectifs' });
    expect(calls(api)).toBe(0);
    await user.click(entry);
    await ready();
    await user.click(link('Retour aux analyses'));
    const again = await screen.findByRole('link', { name: 'Suivre les objectifs' });
    expect(again).toBe(document.activeElement);
    expect(router.state.location.search).toBe(filters);
    await act(() => router.navigate(-1));
    await ready();
    await act(() => router.navigate(1));
    expect(await screen.findByRole('link', { name: 'Suivre les objectifs' })).toBe(document.activeElement);
    expect(router.state.location.search).toBe(filters);
  });

  it('retrouve la preuve déplacée à la réouverture, puis l’Epic si la preuve disparaît', async () => {
    const report = { rows: [...rows] };
    serve(report);
    const { user, queryClient, router } = renderApp(tracking);
    await ready();
    await user.click(link(proof));
    await screen.findByRole('article', { name: 'Épisode tri' });
    report.rows[0] = { ...rows[0]!, ...assessTargetOutcome(target, 'open', learning)! };
    await act(() => refreshProject(queryClient, 'bdesk'));
    await act(() => router.navigate(-1));
    const open = await screen.findByRole('region', { name: /Epics ouvertes/ });
    await within(open).findByRole('link', { name: proof });
    expect(document.activeElement).toBe(link(proof));
    report.rows[0] = { ...rows[0]!, ...assessTargetOutcome(target, 'open')! };
    await act(() => refreshProject(queryClient, 'bdesk'));
    await waitFor(() => expect(document.activeElement).toBe(link(/lot-1 Expédition/)));
  });

  it.each([
    [list, 'Epic indisponible'], [detail, 'Apprentissage'],
  ])('garde un repère après l’échec de %s et rejoint la preuve au réessai', async (request, heading) => {
    const { fetch } = serve();
    const recover = failRequests(fetch, (url) => url === request);
    const { user } = renderApp(tracking);
    await ready();
    await user.click(link(proof));
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    expect(document.activeElement).toBe(main().getByRole('heading', { name: heading }));
    recover();
    await user.click(retry);
    expect(await screen.findByRole('article', { name: 'Épisode tri' })).toBe(document.activeElement);
  });

  it('retrouve la ligne au réessai du retour au suivi', async () => {
    const { fetch } = serve();
    const recover = failRequests(fetch, (url) => url === api);
    const { user } = renderApp(tracking + '&epic=lot-1&episode=tri');
    await user.click(await screen.findByRole('link', { name: 'Retour au suivi des objectifs' }));
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    recover();
    await user.click(retry);
    await ready();
    expect(document.activeElement).toBe(link(proof));
  });

  it.each([
    ['avant', 'Epic introuvable'], ['pendant', 'Ce n’est pas une Epic'],
  ])('retrouve le titre si l’Epic disparaît %s la consultation de la preuve', async (when, name) => {
    const { issues } = serve();
    const { user, queryClient } = renderApp(tracking);
    await ready();
    if (when === 'avant') issues.shift();
    await user.click(link(proof));
    if (when === 'pendant') {
      await screen.findByRole('article', { name: 'Épisode tri' });
      issues[0] = { ...epic, type: 'task' };
      await act(() => refreshProject(queryClient, 'bdesk'));
    }
    expect(await screen.findByRole('heading', { name, level: 1 })).toBe(document.activeElement);
    await user.click(link('Suivi des objectifs'));
    await ready();
    expect(document.activeElement).toBe(link(proof));
  });

  it('relit la liste contredite par le premier bilan, même à la même milliseconde, puis garde les réponses concordantes', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    const { calls, issues } = serve();
    issues[0] = { ...epic, hasLearning: undefined };
    const { user } = renderApp(path);
    await screen.findByText(epic.title);
    issues[0] = epic;
    await user.click(link('Suivre les objectifs'));
    await ready();
    link(proof).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('article', { name: 'Épisode tri' })).toBe(document.activeElement);
    await user.click(link('Retour au suivi des objectifs'));
    await ready();
    await user.click(link(/lot-1 Expédition/));
    expect((await screen.findByRole('region', { name: 'Outcome visé' })).textContent).toContain(followUp.observation);
    expect([calls(list), calls(detail), calls(api)]).toEqual([2, 1, 1]);
  });

  it('relit la liste quand l’apprentissage révèle la suppression de la cible', async () => {
    const { calls, fetch, issues } = serve();
    const base = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url) => url === detail ? Response.json({ learning }) : base(url));
    const { user } = renderApp(path + '?epic=lot-1');
    await screen.findByRole('article', { name: 'Épisode tri' });
    issues[0] = { ...epic, targetOutcome: undefined };
    await user.click(link('Epics'));
    await waitFor(() => expect(link(/Expédition/).textContent).not.toContain(target));
    expect([calls(list), calls(detail)]).toEqual([2, 1]);
  });

  it('relit l’apprentissage au retour sur la fiche quand la liste révèle une nouvelle cible', async () => {
    const { calls, fetch, issues } = serve();
    issues[0] = { ...epic, targetOutcome: undefined };
    const base = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url) => url === detail ? Response.json({ learning }) : base(url));
    const { user, queryClient, router } = renderApp(path + '?epic=lot-1');
    await screen.findByRole('article', { name: 'Épisode tri' });
    await user.click(link('Epics'));
    await screen.findByText(epic.title);
    issues[0] = epic;
    fetch.mockImplementation(base);
    await act(() => queryClient.refetchQueries({ queryKey: queryKeys.issues('bdesk'), exact: true }));
    await act(() => router.navigate(-1));
    const goal = await screen.findByRole('region', { name: 'Outcome visé' });
    await within(goal).findByText(followUp.observation);
    expect([calls(list), calls(detail)]).toEqual([2, 2]);
  });

  it('retrouve le premier bilan par Précédent, sans devoir suivre le lien de la preuve', async () => {
    const { calls, issues } = serve();
    issues[0] = { ...epic, hasLearning: undefined };
    const { user, router } = renderApp(tracking + '&epic=lot-1');
    await screen.findByText('Bilan en attente');
    issues[0] = epic;
    await user.click(link('Suivi des objectifs'));
    await ready();
    expect(calls(list)).toBe(1);
    await act(() => router.navigate(-1));
    await screen.findByRole('article', { name: 'Épisode tri' });
    expect(main().getByRole('region', { name: 'Outcome visé' }).textContent).toContain(followUp.observation);
    expect([calls(list), calls(detail), calls(api)]).toEqual([2, 1, 1]);
  });

  it.each(['suivi', 'fiche'])('relit au retour la réponse dont la source a été corrigée, en partant de la vue %s', async (start) => {
    const { calls, fetch } = serve();
    const fromReport = start === 'suivi';
    const { user, router } = renderApp(fromReport ? tracking : tracking + '&epic=lot-1&episode=tri');
    const article = () => screen.findByRole('article', { name: 'Épisode tri' });
    await (fromReport ? ready() : article());
    const reference = 'Registre corrigé';
    const corrected = { ...episode, followUp: { ...followUp, reference } };
    const data = analyzeLearning(parseLearning({ version: 1, episodes: [corrected] }), Date.parse('2026-11-08T12:00:00Z'));
    const revised = assessTargetOutcome(target, 'closed', data, Date.parse('2026-11-02T12:00:00Z'))!;
    const base = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url) => {
      if (url === api) return Response.json({ rows: [{ ...rows[0], ...revised }, ...rows.slice(1)] });
      if (url === detail) return Response.json({ learning: { ...data, outcome: revised } });
      return base(url);
    });
    await user.click(link(fromReport ? proof : 'Retour au suivi des objectifs'));
    await (fromReport ? article() : ready());
    expect([calls(list), calls(detail), calls(api)]).toEqual([1, 1, 1]);
    if (fromReport) await user.click(link('Retour au suivi des objectifs'));
    else await act(() => router.navigate(-1));
    await (fromReport ? ready() : article());
    const result = fromReport ? link(proof).closest('li')! : main().getByRole('region', { name: 'Outcome visé' });
    expect(result.textContent).toContain(reference);
    expect([calls(list), calls(detail), calls(api)]).toEqual(fromReport ? [1, 1, 2] : [1, 2, 1]);
  });

  it.each([false, true])('rejoint la preuve revenue après un réessai sans épisode, sauf si le focus a changé (%s)', async (moved) => {
    const { fetch } = serve();
    const base = fetch.getMockImplementation()!;
    const recover = failRequests(fetch, (url) => url === detail);
    const { user, queryClient } = renderApp(tracking);
    await ready();
    await user.click(link(proof));
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    recover();
    fetch.mockImplementation(async (url) => url === detail ? Response.json({ learning: null }) : base(url));
    await user.click(retry);
    await screen.findByText(/Impossible de vérifier le bilan/);
    const back = link('Suivi des objectifs');
    if (moved) back.focus();
    fetch.mockImplementation(base);
    await act(() => refreshProject(queryClient, 'bdesk'));
    const article = await screen.findByRole('article', { name: 'Épisode tri' });
    expect(document.activeElement).toBe(moved ? back : article);
  });

  it('écarte un ancien apprentissage en ouvrant l’Epic, sans reprendre le focus à l’arrivée du bilan', async () => {
    const { fetch, calls } = serve();
    const base = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url) => url === detail ? Response.json({ learning: null }) : base(url));
    const { user } = renderApp(path + '?epic=lot-1');
    await screen.findByText(/Impossible de vérifier le bilan/);
    await user.click(link('Epics'));
    await user.click(link('Suivre les objectifs'));
    await ready();
    let resolve!: (response: Response) => void;
    const held = new Promise<Response>((done) => { resolve = done; });
    fetch.mockImplementation((url) => url === detail ? held : base(url));
    await user.click(link(/lot-1 Expédition/));
    await screen.findByRole('status', { name: 'Chargement de l’apprentissage' });
    const back = link('Suivi des objectifs');
    back.focus();
    resolve(await base(detail));
    await screen.findByRole('article', { name: 'Épisode tri' });
    expect(calls(detail)).toBe(2);
    expect(document.activeElement).toBe(back);
  });

  it('évite une fausse attente si la cible a changé et que les épisodes ont été effacés', async () => {
    const { fetch } = serve();
    const base = fetch.getMockImplementation()!;
    const reset = { invalid: false, episodes: [], outcome: assessTargetOutcome('Nouvelle cible', 'closed') };
    fetch.mockImplementation((url) => url === detail ? Promise.resolve(Response.json({ learning: reset })) : base(url));
    const { user } = renderApp(tracking);
    await ready();
    await user.click(link(proof));
    await screen.findByText(/Impossible de vérifier le bilan/);
    expect(document.activeElement).toBe(main().getByRole('heading', { name: 'Outcome visé' }));
    expect(main().queryByText('Bilan en attente')).toBeNull();
  });

  it('montre le bilan sous la cible sans nouvelle requête, et le retire quand la cible change', async () => {
    const { calls, issues } = serve();
    const { queryClient } = renderApp(path + '?epic=lot-1');
    const target = await screen.findByRole('region', { name: 'Outcome visé' });
    await within(target).findByText(followUp.observation);
    expect(calls(detail)).toBe(1);
    expect(calls(api)).toBe(0);
    issues[0] = { ...epic, targetOutcome: 'Moins de dix retours.' };
    await act(() => refreshProject(queryClient, 'bdesk'));
    await within(target).findByText(/Impossible de vérifier le bilan/);
    expect(target.textContent).not.toContain(followUp.observation);
  });

  it('garde l’attente explicite et le retour à la ligne sans apprentissage', async () => {
    const { calls } = serve();
    const { user } = renderApp(tracking);
    await ready();
    await user.click(link(/lot-2 Stock/));
    const target = await screen.findByRole('region', { name: 'Outcome visé' });
    expect(target.textContent).toContain('Bilan en attente');
    expect(calls('/api/projects/bdesk/issues/lot-2/learning')).toBe(0);
    await user.click(link('Suivi des objectifs'));
    await ready();
    expect(document.activeElement).toBe(link(/lot-2 Stock/));
  });

  it('indique une lecture partielle en anglais, même sans Epic fermée', async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    serve({ rows: rows.slice(2), historyUnavailable: true });
    renderApp(tracking, { languageSwitch: true });
    await screen.findByText('No Epic with a current target is closed.');
    expect(main().getByText(/History unavailable/)).toBeTruthy();
    expect(main().getByText('Target outcome achieved')).toBeTruthy();
    expect(main().queryByText('Follow-up coverage')).toBeNull();
  });

  it('signale les statuts inconnus hors des Epics ouvertes et du calcul', async () => {
    serve({ rows: [{ ...rows[0]!, closed: null }] });
    renderApp(tracking);
    const group = await screen.findByRole('region', { name: /Epics au statut inconnu · hors calcul/ });
    expect(group.textContent).toContain(epic.title);
    expect(main().queryByText(/Epics ouvertes|Couverture du suivi/)).toBeNull();
  });

  it('sépare les anciennes cibles et les bilans sans cible, et garde les épisodes consultables', async () => {
    const previous = 'Préparer les colis en vingt minutes.';
    const episodes = [{ ...episode, targetAtStart: previous }, { ...episode, id: 'autre', targetAtStart: undefined }];
    const data = analyzeLearning(parseLearning({ version: 1, episodes }), Date.parse('2026-11-08T12:00:00Z'));
    const unmatched = assessTargetOutcome(target, 'closed', data)!;
    const { fetch } = serve({ rows: [{ id: epic.id, title: epic.title, ...unmatched }] });
    const base = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url) => url === detail ? Response.json({ learning: { ...data, outcome: unmatched } }) : base(url));
    const { user } = renderApp(tracking);
    await ready();
    expect(main().getByText('Un bilan porte sur une autre cible.')).toBeTruthy();
    expect(main().getByText('Un bilan ne précise pas sa cible.')).toBeTruthy();
    expect(main().queryByText('Outcome visé atteint')).toBeNull();
    await user.click(link(/Expédition/));
    await screen.findByText(previous);
    const goal = screen.getByRole('region', { name: 'Outcome visé' });
    expect(goal.textContent).toContain('Un bilan porte sur une autre cible.');
    expect(goal.textContent).toContain('Un bilan ne précise pas sa cible.');
    expect(goal.textContent).not.toContain('Outcome visé atteint');
  });

  it('permet de réessayer après un échec et distingue l’absence de cibles', async () => {
    const { fetch } = serve({ rows: [] });
    const restore = failRequests(fetch, (url) => url === api);
    const { user } = renderApp(tracking);
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    restore();
    await user.click(retry);
    await screen.findByText('Aucune cible écrite dans ce Projet');
    expect(main().queryByText('Couverture du suivi')).toBeNull();
  });

  it('attend les résultats puis relit le Projet au changement de commit sans faire de requête par Epic', async () => {
    const { fetch, calls } = serve();
    const base = fetch.getMockImplementation()!;
    let resolve!: (response: Response) => void;
    const held = new Promise<Response>((done) => { resolve = done; });
    fetch.mockImplementation((url) => url === api ? held : base(url));
    const { queryClient } = renderApp(tracking);
    await screen.findByRole('status', { name: 'Chargement du suivi des objectifs' });
    expect(main().queryByText('Aucune cible écrite dans ce Projet')).toBeNull();
    resolve(Response.json({ rows: [] }));
    await screen.findByText('Aucune cible écrite dans ce Projet');
    fetch.mockImplementation(base);
    await act(() => refreshProject(queryClient, 'bdesk'));
    await ready();
    expect(calls(api)).toBe(2);
    expect(calls(detail)).toBe(0);
  });
});
