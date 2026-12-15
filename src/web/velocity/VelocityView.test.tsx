import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeLearning } from '../../domain/learning';
import { parseLearning } from '../../domain/learning-input';
import type { ProjectLearning } from '../../domain/weekly';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language';
import { metricsFixture, metricsRequests, plain, shownText, spokenText, stubChartWidth, stubMetricsApi, warmUpMetricsPages } from '../metrics/testing';
import { FakeEventSource, installFakeEventSource } from '../test/eventSource';
import { issue, projectsResponse } from '../test/fixtures';
import { failRequests, renderApp } from '../test/render';
import { withTimeZone } from '../test/timeZone';

const path = '/p/bdesk/metrics';
const filters = '?from=2026-10-25&to=2026-10-25&by=priority&tab=flow&autre=oui';
const velocity = path + '?velocity=1';
const api = '/api/projects/bdesk/learning';
const hour = 3_600_000;
const available = Date.parse('2026-10-25T18:00:00Z');
const at = (hours: number) => new Date(available + hours * hour).toISOString();
const now = available + 144 * hour;
const epic = issue({ id: 'vitrail-3', title: 'Pose des panneaux', type: 'epic', hasLearning: true });
const proof = {
  id: 'relevé', observation: 'Le verre dépasse du cadre.', sourceKind: 'metric', reference: 'https://exemple.test/source', availableAt: at(0),
};
const choice = {
  id: 'd', choice: 'adjust', reason: 'Corriger les mesures.', planBefore: 'Poser le verre.', planAfter: 'Agrandir le cadre.',
  decisiveEvidenceId: proof.id, evidenceIds: [proof.id], decidedAt: at(5),
};
const change = {
  id: 'c', arbitrationId: choice.id, reference: 'vitrail-8', basis: 'history', kind: 'delivered_ticket' as const, effectiveAt: at(25),
};
const followUp = {
  question: 'Le panneau tient-il ?', observation: 'Le cadre a cédé.', observedAt: at(132), reference: 'registre 3', verdict: 'missed',
};
const episode = { id: 'largeur', evidence: [proof], arbitrations: [choice], changes: [change], followUp };
const observed = (id: string) => ({ id, evidence: [{ ...proof, observation: id }] });

function source(...episodes: unknown[]): ProjectLearning {
  return {
    epicCount: 4,
    epics: [{ id: epic.id, title: epic.title, input: parseLearning({ version: 1, episodes }) }],
    traces: [{ id: change.reference, kind: change.kind, at: Date.parse(change.effectiveAt) }],
  };
}

function serve(data = source(episode)) {
  const fetch = stubMetricsApi({ projects: projectsResponse, issues: { bdesk: [epic] } }, () => metricsFixture());
  const base = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (url) => {
    if (url === api) return Response.json(data);
    if (url === '/api/projects/mpm/learning') return Response.json(source(observed('pommes')));
    if (url === '/api/projects/bdesk/issues/vitrail-3/learning') {
      return Response.json({ learning: analyzeLearning(data.epics[0]!.input, Date.now(), data.traces) });
    }
    return base(url);
  });
  const reads = () => fetch.mock.calls.filter(([url]) => url === api).length;
  return { fetch, reads };
}

warmUpMetricsPages();
withTimeZone('Europe/Paris');
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  installFakeEventSource();
  stubChartWidth();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const text = () => plain(shownText(screen.getByRole('main')));
const ready = () => screen.findByRole('region', { name: 'Couverture du Projet' });

describe('Learning Velocity à la demande', () => {
  it('reprend les dates des Métriques, change la période sans relire les sources et conserve les filtres du flux', async () => {
    vi.setSystemTime(now + 20 * 24 * hour);
    const { reads } = serve();
    const { user, router } = renderApp(path + filters);
    const access = await screen.findByRole('link', { name: 'Learning Velocity' });
    expect(reads()).toBe(0);
    expect(FakeEventSource.alive).toHaveLength(0);
    await user.click(access);
    await ready();
    expect(router.state.location.search).toBe(filters + '&velocity=1');
    expect(button('Dates des métriques').getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain(proof.observation);
    const seven = button('7 jours');
    seven.focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(seven);
    expect(text()).toContain('Aucune observation exploitable');
    expect(text()).not.toContain(proof.observation);
    expect(router.state.location.search).toBe(filters + '&velocity=1&velocityRange=7d');
    for (const name of ['30 jours', '90 jours', 'Dates des métriques']) {
      await user.click(button(name));
      expect(text()).toContain(proof.observation);
    }
    expect(reads()).toBe(1);
    await user.click(link('Retour aux métriques'));
    expect(router.state.location.search).toBe(filters);
    await screen.findByRole('button', { name: 'Copier le rapport' });
  });

  it.each(['lien', 'Précédent'])('rend le focus aux Métriques du Projet au retour par %s', async (back) => {
    serve();
    const { user, router } = renderApp(path + filters, { strict: true });
    (await screen.findByRole('link', { name: 'Learning Velocity' })).focus();
    await user.keyboard('{Enter}');
    await ready();
    if (back === 'lien') {
      await user.tab({ shift: true });
      expect(document.activeElement).toBe(link('Retour aux métriques'));
      await user.keyboard('{Enter}');
    } else await act(() => router.navigate(-1));
    await screen.findByRole('link', { name: 'Learning Velocity' });
    expect(router.state.location.search).toBe(filters);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Métriques' }));
    await user.tab();
    expect(screen.getByRole('main').contains(document.activeElement)).toBe(true);
  });

  it('ne reprend pas le focus déjà déplacé hors de l’analyse avant Précédent', async () => {
    serve();
    const { router } = renderApp([path, velocity]);
    await ready();
    const elsewhere = link('Aller au contenu');
    elsewhere.focus();
    await act(() => router.navigate(-1));
    await screen.findByRole('link', { name: 'Learning Velocity' });
    expect(document.activeElement).toBe(elsewhere);
  });

  it('depuis le Bilan, suit les observations après la semaine et retrouve au clavier le bon épisode et le bon cas', async () => {
    const { fetch, reads } = serve(source(observed('panneau'), episode));
    const origin = '?week=2026-10-19&range=7d&by=type&tab=flow';
    const { user, router } = renderApp(path + origin, { strict: true });
    await screen.findByRole('region', { name: 'Faits de la semaine' });
    const atReview = reads();
    expect(text()).not.toContain(change.reference);
    await user.click(link('Learning Velocity'));
    await ready();
    expect(button('Semaine du bilan').getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain('19 oct. – 25 oct. 2026');
    expect(text()).toContain('25 h');
    await user.click(button('90 jours'));
    const search = origin + '&velocity=1&velocityRange=90d';
    expect(router.state.location.search).toBe(search);
    const name = 'Voir l’épisode largeur de l’Epic vitrail-3';
    const row = screen.getByRole('article', { name: proof.observation });
    within(row).getByRole('link', { name }).focus();
    await user.keyboard('{Enter}');
    const article = await screen.findByRole('article', { name: 'Épisode largeur' });
    expect(document.activeElement).toBe(article);
    await user.tab();
    expect(document.activeElement).toBe(link('Retour à Learning Velocity'));
    await user.keyboard('{Enter}');
    await ready();
    expect(router.state.location.search).toBe(search);
    expect(document.activeElement).toBe(within(screen.getByRole('article', { name: proof.observation })).getByRole('link', { name }));
    await user.click(button('Semaine du bilan'));
    await user.click(link('Retour au bilan hebdomadaire'));
    expect(router.state.location.search).toBe(origin);
    expect(reads()).toBe(atReview);
    expect(metricsRequests(fetch)).toEqual([]);
  });

  it('rend lisibles six cas récents, leur âge et un bilan humain, sans inventer de part ni de médiane', async () => {
    serve(source(
      episode, { ...observed('déclaré'), arbitrations: [choice], changes: [{ ...change, basis: 'declared' }] },
      { ...observed('application'), arbitrations: [{ ...choice, decidedAt: at(12) }] },
      observed('mesure'), { ...observed('maintien'), arbitrations: [{ ...choice, choice: 'maintain', planAfter: choice.planBefore }] },
      { ...observed('inversé'), arbitrations: [{ ...choice, decidedAt: at(-1) }] },
    ));
    renderApp(velocity);
    await ready();
    expect(screen.getAllByRole('article')).toHaveLength(6);
    const open = within(screen.getByRole('region', { name: /Attentes en cours/ })).getAllByRole('article');
    expect(plain(shownText(open[0]!))).toContain('En attente depuis 144 h');
    expect(plain(shownText(open[1]!))).toContain('En attente depuis 132 h');
    for (const value of ['6 observations', 'Recul 144 h', 'Le plan a changé dans 2 cas.', '5 h pour décider', '20 h pour appliquer', '25 h',
      'Changement vérifié', 'Changement déclaré', 'Plan maintenu', 'Informations incohérentes', choice.planAfter,
      'la médiane exige 4', 'Pas encore 7 jours de recul', 'Outcome visé manqué', followUp.observation]) expect(text()).toContain(value);
    expect(plain(spokenText(screen.getByRole('main')))).toContain('25 heures');
    expect(text()).not.toContain('0 %');
    expect(text()).not.toMatch(/Médiane \d/);
    expect(screen.getAllByRole('link').some((item) => item.getAttribute('href')?.startsWith('https:'))).toBe(false);
  });

  it.each([
    ['fr', -1, '< 7 j', 'un peu moins de 7 jours'],
    ['fr', 0, '168 h', '168 heures'],
    ['fr', 1, '> 7 j', 'un peu plus de 7 jours'],
    ['en', -1000, '< 7 d', 'just under 7 days'],
    ['en', 0, '168 h', '168 hours'],
    ['en', 1000, '> 7 d', 'just over 7 days'],
  ] as const)('distingue le recul et le délai de 168 h à l’écran et à l’oral (%s, écart de %i ms)', async (language, delta, shown, spoken) => {
    const instant = available + 168 * hour + delta;
    vi.setSystemTime(instant);
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    serve(source({ ...episode, changes: [{ ...change, basis: 'declared', effectiveAt: new Date(instant).toISOString() }] }));
    renderApp(velocity, { languageSwitch: true });
    const row = await screen.findByRole('article', { name: proof.observation });
    const follow = language === 'fr' ? 'Recul' : 'Follow-up time';
    const changeLabel = language === 'fr' ? 'pour le changement déclaré' : 'for the reported change';
    for (const [read, value] of [[shownText, shown], [spokenText, spoken]] as const) {
      const all = plain(read(screen.getByRole('main')));
      expect(all).toContain(`${follow} ${value}`);
      expect(all).toContain(`${value} ${changeLabel}`);
      expect(plain(read(row))).toContain(value);
    }
  });

  it('sépare les deux origines, affiche les seuils atteints et le dénominateur complet à sept jours', async () => {
    vi.setSystemTime(available + 168 * hour);
    serve(source(
      episode, ...Array.from({ length: 10 }, (_, i) => ({
        ...observed('essai' + i), arbitrations: [choice], changes: [{ ...change, basis: 'declared', effectiveAt: at(6 + i) }],
      })),
      { ...observed('long'), arbitrations: [choice] },
    ));
    const { user, router } = renderApp(velocity);
    await ready();
    const horizon = plain(shownText(screen.getByRole('region', { name: 'Changements en 7 jours' })));
    expect(horizon).toContain('11 sur 12');
    expect(horizon).toContain('Vérifiés · 1 / Déclarés · 10');
    expect(horizon).toContain('Toujours à appliquer · 1');
    expect(text()).toContain('25 h pour le changement vérifié');
    expect(text()).toContain('10 h 30 de délai médian sur 10 changements déclarés');
    expect(text()).toContain('Médiane 10 h 30');
    expect(text()).toContain('P85 13 h 39');
    const disclosure = screen.getByText('Voir les 8 autres cas');
    expect(disclosure.closest('details')?.open).toBe(false);
    await user.click(disclosure);
    const target = 'Voir l’épisode essai7 de l’Epic vitrail-3';
    await user.click(link(target));
    await screen.findByRole('article', { name: 'Épisode essai7' });
    await act(() => router.navigate(-1));
    await ready();
    expect(document.activeElement).toBe(link(target));
    expect(link(target).closest('details')?.open).toBe(true);
  });

  it('un commit change la provenance et une actualisation en erreur préserve la dernière lecture', async () => {
    const data = source(episode);
    const { fetch, reads } = serve(data);
    const { queryClient, router } = renderApp(velocity);
    await ready();
    act(() => FakeEventSource.latest.open());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    const first = reads();
    data.traces = [];
    data.historyUnavailable = true;
    act(() => FakeEventSource.latest.emit());
    await screen.findByText('Changement non vérifié');
    expect(reads()).toBe(first + 1);
    expect(text()).toContain('L’historique n’a pas pu être vérifié');
    failRequests(fetch, (url) => url === api);
    act(() => FakeEventSource.latest.emit());
    await screen.findByText('Les données affichées ne sont peut-être plus à jour.');
    expect(text()).toContain(proof.observation);
    await act(() => router.navigate('/p/mpm/metrics?velocity=1'));
    await screen.findByRole('article', { name: 'pommes' });
    expect(text()).not.toContain(proof.observation);
  });

  it('propose le réessai et distingue absence, couverture partielle et preuves impossibles à situer', async () => {
    const data = source();
    const { fetch } = serve(data);
    const restore = failRequests(fetch, (url) => url === api);
    const { user, queryClient } = renderApp(velocity);
    expect((await screen.findByRole('alert')).textContent).toContain('Impossible de lire les observations');
    restore();
    await user.click(button('Réessayer'));
    await ready();
    expect(text()).toContain('Aucun Épisode d’apprentissage renseigné');
    data.epics = source({ ...episode, evidence: [{ ...proof, availableAt: undefined }] }, { id: '?', evidence: null }).epics;
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['projects', 'bdesk', 'issues'] }); });
    await screen.findByText(/Aucune observation exploitable/);
    expect(text()).toContain('Epics avec des données illisibles · 1');
    expect(text()).toContain('Observations du Projet impossibles à rattacher à une période');
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('garde le lien de retour à l’analyse quand l’Epic ne répond plus', async () => {
    const { fetch } = serve(source(observed('pli')));
    failRequests(fetch, (url) => url === '/api/projects/bdesk/issues');
    const { user, router } = renderApp(path + filters + '&velocity=1');
    await ready();
    await user.click(link('Voir l’épisode pli de l’Epic vitrail-3'));
    await screen.findByRole('alert');
    await user.click(link('Learning Velocity'));
    await ready();
    expect(router.state.location.search).toBe(filters + '&velocity=1');
  });

  it('les liens invalides en anglais indiquent le repli, sans lecture supplémentaire sur les Métriques', async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const { reads } = serve();
    const { router } = renderApp(velocity + '&velocity=1', { languageSwitch: true });
    await screen.findByText(/This Learning Velocity link is invalid/);
    expect(reads()).toBe(0);
    await act(() => router.navigate(velocity + '&from=2026-02-30&to=2026-02-31&velocityRange=xx'));
    await screen.findByRole('region', { name: 'Project coverage' });
    expect(text()).toContain('Invalid analysis period');
    expect(text()).toContain('The last 30 days are shown');
    expect(text()).toContain('Verified change');
    expect(text()).toContain('Target outcome missed');
    await act(() => router.navigate(velocity + '&week=2030-09-02'));
    expect(text()).toContain('Showing the current week');
    expect(text()).toContain('No usable observations became available');
    expect(reads()).toBe(1);
  });
});
