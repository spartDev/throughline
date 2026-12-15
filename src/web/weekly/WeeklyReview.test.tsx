import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeLearning } from '../../domain/learning';
import { parseLearning } from '../../domain/learning-input';
import type { ProjectLearning } from '../../domain/weekly';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language';
import { metricsFixture, plain, shownText, spokenText, stubChartWidth, stubMetricsApi, warmUpMetricsPages } from '../metrics/testing';
import { FakeEventSource, installFakeEventSource } from '../test/eventSource';
import { issue, projectsResponse } from '../test/fixtures';
import { failRequests, renderApp } from '../test/render';
import { withTimeZone } from '../test/timeZone';

const epic = issue({ id: 'port-1', title: 'Sorties de nuit', type: 'epic', hasLearning: true });
const proof = {
  id: 'p', observation: 'Le vent retarde les départs.', verdict: 'refuted', sourceKind: 'metric',
  reference: 'fiche 14', availableAt: '2026-11-01T18:00:00Z',
};
const choice = {
  id: 'a', decidedAt: '2026-11-01T23:00:00Z', evidenceIds: ['p', 'appui'], decisiveEvidenceId: 'p',
  reason: 'Rafales persistantes', choice: 'adjust', planBefore: 'Ouvrir le quai', planAfter: 'Changer de quai',
};
const change = {
  id: 'c', arbitrationId: 'a', basis: 'history', effectiveAt: '2026-11-02T19:00:00Z', kind: 'declined_ticket' as const, reference: 'port-3',
};
const episode = {
  id: 'météo', hypothesis: 'La marée retarde les départs.', targetAtStart: 'Partir à l’heure.',
  evidence: [proof, { ...proof, id: 'appui', observation: 'Trois tempêtes.', reference: '/privé/essai' }],
  arbitrations: [choice], changes: [change], followUp: { question: 'Peut-on partir à l’heure ?' },
};
const now = Date.parse('2026-11-08T23:20:00Z'); // lundi à Paris
const path = '/p/bdesk/metrics';
const link = path + '?week=2026-11-02';
const api = '/api/projects/bdesk/learning';
const extra = {
  id: 'autre', evidence: [{ ...proof, observation: 'Le quai est vide.', availableAt: '2026-11-04T11:00:00Z' }],
};
function source(...episodes: unknown[]): ProjectLearning {
  const input = parseLearning({ version: 1, episodes });
  return {
    epicCount: 2, epics: [{ id: epic.id, title: epic.title, input }],
    traces: [{ id: 'port-3', kind: change.kind, at: Date.parse(change.effectiveAt) }],
  };
}
function serve(data = source(extra, episode)) {
  const fetch = stubMetricsApi({ projects: projectsResponse, issues: { bdesk: [epic] } }, () => metricsFixture());
  const base = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (input) => {
    if (input === api) return Response.json(data);
    if (input === '/api/projects/bdesk/issues/port-1/learning') {
      return Response.json({ learning: analyzeLearning(data.epics[0]!.input, now, data.traces) });
    }
    return base(input);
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

describe('le bilan hebdomadaire du Projet', () => {
  it('préserve les réglages du flux et ne charge que les sources nécessaires, y compris depuis la liste des Epics', async () => {
    const { reads } = serve();
    const filters = '?range=90d&by=type&tab=flow&autre=1';
    const { user, router } = renderApp(path + filters);
    const access = await screen.findByRole('link', { name: 'Bilan hebdomadaire' });
    expect(reads()).toBe(0);
    expect(FakeEventSource.alive).toHaveLength(0);
    await user.click(access);
    await screen.findByRole('heading', { name: 'Qu’avons-nous appris ?' });
    await screen.findByRole('heading', { name: 'Qualité des données' });
    expect(router.state.location.search).toBe(filters + '&week=2026-11-09');
    expect(reads()).toBe(1);
    await user.click(screen.getByRole('link', { name: 'Retour aux métriques' }));
    expect(router.state.location.search).toBe(filters);
    await screen.findByRole('button', { name: 'Copier le rapport' });
    await act(() => router.navigate('/p/bdesk/epics'));
    expect((await screen.findByRole('link', { name: 'Bilan hebdomadaire' })).getAttribute('href')).toBe(path + '?week=2026-11-09');
    expect(reads()).toBe(1);
  });

  it('les flèches et cette semaine se parcourent au clavier, sans changer de Projet ni relire l’historique', async () => {
    const { reads, fetch } = serve();
    const { user, router } = renderApp(link + '&autre=oui');
    const previous = await screen.findByRole('button', { name: 'Semaine précédente' });
    const next = screen.getByRole('button', { name: 'Semaine suivante' });
    await screen.findByRole('heading', { name: 'Qualité des données' });
    previous.focus();
    await user.keyboard('{Enter}');
    expect(router.state.location.search).toBe('?week=2026-10-26&autre=oui');
    expect(document.activeElement).toBe(previous);
    const report = () => screen.getByRole('region', { name: 'Faits de la semaine' });
    expect(report().textContent).not.toContain(choice.reason);
    expect(plain(shownText(report()))).toContain('En attente depuis 5 h');
    expect(plain(shownText(report())).match(/En attente depuis/g)).toHaveLength(1);
    for (const value of [proof.reference, 'Trois tempêtes.', '/privé/essai']) expect(report().textContent).toContain(value);
    next.focus();
    await user.keyboard(' ');
    const main = within(report()).getAllByRole('article')[0]!;
    for (const text of [proof.observation, 'Contexte antérieur', proof.reference, 'Hypothèse réfutée', choice.reason,
      choice.planBefore, choice.planAfter, 'Changement vérifié', 'Renoncement', 'port-3', '5 h pour décider', '20 h pour appliquer', '25 h']) {
      expect(plain(shownText(main))).toContain(text);
    }
    expect(spokenText(main)).toContain('25 heures');
    await user.click(screen.getByRole('button', { name: 'Cette semaine' }));
    expect(router.state.location.search).toBe('?week=2026-11-09&autre=oui');
    expect(screen.getByText('Semaine en cours')).toBeTruthy();
    expect(next.getAttribute('aria-disabled')).toBe('true');
    await user.click(next);
    expect(router.state.location.search).toBe('?week=2026-11-09&autre=oui');
    expect(reads()).toBe(1);
    expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/metrics'))).toBe(false);
  });

  it('ouvre le bon épisode au clavier, le deuxième, et conserve la semaine jusqu’au retour', async () => {
    serve();
    const { user, router } = renderApp(link + '&range=30d', { strict: true });
    const facts = await screen.findByRole('region', { name: 'Faits de la semaine' });
    const target = within(facts).getByRole('link', { name: 'Voir l’épisode météo de l’Epic port-1' });
    target.focus();
    await user.keyboard('{Enter}');
    const record = await screen.findByRole('article', { name: 'Épisode météo' });
    expect(record.id).toBe('episode-météo');
    expect(document.activeElement).toBe(record);
    await user.tab();
    expect(document.activeElement).toBe(within(record).getByRole('link', { name: 'Retour au bilan hebdomadaire' }));
    await user.keyboard('{Enter}');
    await screen.findByRole('heading', { name: 'Qu’avons-nous appris ?' });
    expect(router.state.location.search).toBe('?week=2026-11-02&range=30d');
  });

  it('même en cas d’échec de lecture de l’Epic, le retour garde la semaine et les filtres', async () => {
    const { fetch } = serve();
    failRequests(fetch, (url) => url === '/api/projects/bdesk/issues');
    const { user, router } = renderApp(link + '&range=30d');
    const facts = await screen.findByRole('region', { name: 'Faits de la semaine' });
    await user.click(within(facts).getByRole('link', { name: 'Voir l’épisode météo de l’Epic port-1' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Impossible');
    await user.click(screen.getByRole('link', { name: 'Bilan hebdomadaire' }));
    expect(router.state.location.search).toBe('?week=2026-11-02&range=30d');
  });

  it('l’essai reste dans les sources et la copie quand une observation arrive dans la même semaine', async () => {
    const experiment = {
      startedAt: '2026-11-02T10:00:00Z', observationAnchorAt: '2026-11-03T10:00:00Z', observeAfterDays: 7, description: 'Tester la voie nord',
    };
    serve(source({ ...extra, experiment }));
    const { user } = renderApp(link);
    const article = await screen.findByRole('article');
    expect(article.textContent).toContain('À décider');
    await user.click(screen.getByText('Aperçu du bilan'));
    const preview = screen.getByRole('region', { name: 'Aperçu du bilan' });
    for (const value of [experiment.description, 'Début de l’essai', 'Début du suivi', 'Observer après 7 jours']) {
      expect(article.querySelector('details')?.textContent).toContain(value);
      expect(preview.textContent).toContain(value);
    }
  });

  it('un ancien appui peut attendre son propre arbitrage avec un nouveau relevé', async () => {
    const latest = { ...extra.evidence[0]!, id: 'marée', reference: 'fiche 21' };
    const previous = { ...choice, choice: 'maintain', planAfter: choice.planBefore, decidedAt: '2026-11-01T21:00:00Z' };
    const next = {
      ...choice, id: 'suite', evidenceIds: ['appui', latest.id], decisiveEvidenceId: 'appui',
      reason: 'La marée est trop basse.', decidedAt: '2026-11-08T23:00:00Z',
    };
    serve(source({ id: episode.id, evidence: [...episode.evidence, latest], arbitrations: [previous, next] }));
    const { user } = renderApp(link);
    const facts = await screen.findByRole('region', { name: 'Faits de la semaine' });
    expect(facts.textContent).toContain(latest.observation);
    await user.click(screen.getByText('Aperçu du bilan'));
    const copy = screen.getByRole('region', { name: 'Aperçu du bilan' }).textContent!;
    expect(copy.match(/En attente depuis/g)).toHaveLength(1);
    for (const value of [previous.reason, proof.reference, 'Trois tempêtes.', latest.observation, latest.reference]) {
      expect(copy.split(value)).toHaveLength(2);
    }
    expect(copy).not.toContain(next.reason);
  });

  it('reprend le plan maintenu quand seul le plan après arbitrage est fourni', async () => {
    const planAfter = 'Garder le quai nord';
    serve(source({ ...episode, changes: [], arbitrations: [{ ...choice, choice: 'maintain', planBefore: undefined, planAfter }] }));
    const { user } = renderApp(link);
    const article = await screen.findByRole('article');
    expect(article.textContent).toContain('Plan maintenu');
    expect(article.textContent).toContain(planAfter);
    await user.click(screen.getByText('Aperçu du bilan'));
    expect(screen.getByRole('region', { name: 'Aperçu du bilan' }).textContent).toContain(planAfter);
  });

  it('signale l’ordre incertain des changements simultanés sans perdre leur vérification', async () => {
    const data = source({ ...episode, changes: [change, { ...change, id: 'autre', reference: 'port-4' }] });
    data.traces.push({ ...data.traces[0]!, id: 'port-4' });
    serve(data);
    renderApp(link);
    const article = await screen.findByRole('article');
    expect(article.querySelector('header')?.textContent).toContain('Changement vérifié');
    expect(article.textContent).toContain('Ordre des faits incertain');
    expect(article.textContent).not.toContain('Délai d’adaptation');
    expect(article.querySelector('details')?.textContent?.match(/Changement vérifié/g)).toHaveLength(2);
  });

  it('distingue les deux clôtures vérifiées de la suivante dont l’heure est inexacte', async () => {
    const later = { ...change, id: 'suite', reference: 'port-5', effectiveAt: '2026-11-04T10:00:00Z' };
    const data = source({ ...episode, changes: [change, { ...change, id: 'autre', reference: 'port-4' }, later] });
    const first = data.traces[0]!;
    data.traces.push({ ...first, id: 'port-4' }, { ...first, id: later.reference, at: Date.parse('2026-11-04T11:00:00Z') });
    serve(data);
    renderApp(link);
    const article = await screen.findByRole('article');
    const details = article.querySelector('details')?.textContent;
    expect(details?.match(/Changement vérifié/g)).toHaveLength(2);
    expect(details?.match(/Changement non vérifié/g)).toHaveLength(1);
    expect(article.textContent).not.toContain('Délai d’adaptation');
  });

  it('aperçus et copies identiques, y compris les observations repliées, sans divulgation dans la version anonyme', async () => {
    const ref = 'https://exemple.test/pièce';
    const declared = { ...episode, id: 'déclaré', changes: [{ ...change, basis: 'declared', reference: ref }] };
    serve(source(extra, episode, declared));
    const { user } = renderApp(link);
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    await screen.findByRole('heading', { name: 'Qualité des données' });
    expect(screen.getByText('Voir l’autre épisode').closest('details')?.open).toBe(false);
    expect(screen.queryAllByRole('link').some((item) => item.getAttribute('href')?.startsWith('https:'))).toBe(false);
    await user.click(screen.getByText('Aperçu du bilan'));
    const full = screen.getByRole('region', { name: 'Aperçu du bilan' }).textContent!;
    await user.click(screen.getByRole('button', { name: 'Copier le bilan' }));
    expect(write).toHaveBeenCalledWith(full);
    await user.click(screen.getByText('Aperçu de la version anonyme'));
    const anonymous = screen.getByRole('region', { name: 'Aperçu de la version anonyme' }).textContent!;
    await user.click(screen.getByRole('button', { name: 'Copier la version anonyme' }));
    expect(write).toHaveBeenLastCalledWith(anonymous);
    expect(screen.queryByRole('button', { name: 'Bilan copié' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copier le bilan' }));
    expect(write).toHaveBeenLastCalledWith(full);
    expect(screen.getByRole('button', { name: 'Bilan copié' })).toBeTruthy();
    expect(screen.queryByText('Version anonyme copiée')).toBeNull();
    for (const secret of [epic.id, epic.title, 'port-3', proof.reference, proof.observation, 'météo', '/privé/essai', 'Le quai est vide.', ref, choice.reason, episode.followUp.question]) {
      expect(full).toContain(secret);
      expect(anonymous).not.toContain(secret);
    }
    expect(anonymous).toBe('2 nov. – 8 nov. 2026\n\nFaits de la semaine · 3\nChangement vérifié · 1\nChangement déclaré · 1\nÀ décider · 1\n\nAttentes déjà ouvertes · 0');
    await user.click(screen.getByRole('button', { name: 'Semaine précédente' }));
    await user.click(screen.getByRole('button', { name: 'Copier le bilan' }));
    expect(write.mock.calls.at(-1)?.[0]).not.toContain(choice.reason);
  });

  it('suspend les deux copies tant que le presse-papiers n’a pas terminé l’écriture', async () => {
    serve();
    const { user } = renderApp(link);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockReturnValue(pending);
    const copy = await screen.findByRole('button', { name: 'Copier le bilan' });
    const anonymous = screen.getByRole('button', { name: 'Copier la version anonyme' });
    await user.click(anonymous);
    await user.click(copy);
    expect(write).toHaveBeenCalledTimes(1);
    expect(copy.getAttribute('aria-disabled')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Semaine précédente' }));
    const previous = screen.getByRole('button', { name: 'Copier le bilan' });
    await user.click(previous);
    expect(write).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    expect(previous.getAttribute('aria-disabled')).toBe('false');
    expect(screen.queryByText('Version anonyme copiée')).toBeNull();
  });

  it('ouvre un lundi invalide sur la semaine locale courante et permet de corriger l’adresse', async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    serve(source());
    const { user, router } = renderApp(path + '?week=2027-01-01', { languageSwitch: true });
    await screen.findByRole('heading', { name: 'What did we learn?' });
    expect(await screen.findByText(/Showing the current week/)).toBeTruthy();
    expect(await screen.findByText('Nov 9 – Nov 15, 2026')).toBeTruthy();
    expect(await screen.findByText(/No learning episodes recorded/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'This week' }));
    expect(router.state.location.search).toBe('?week=2026-11-09');
  });

  it('un commit invalide les épisodes et un échec de rafraîchissement conserve le bilan en signalant son âge', async () => {
    const data = source(episode);
    const { reads, fetch } = serve(data);
    const { queryClient } = renderApp(link);
    await screen.findByRole('heading', { name: 'Qualité des données' });
    act(() => FakeEventSource.latest.open());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    const initial = reads();
    data.traces = [];
    act(() => FakeEventSource.latest.emit());
    await waitFor(() => expect(screen.getByRole('article').textContent).toContain('Changement non vérifié'));
    expect(reads()).toBe(initial + 1);
    failRequests(fetch, (url) => url === api);
    act(() => FakeEventSource.latest.emit());
    expect(await within(screen.getByRole('region', { name: 'Qualité des données' })).findByText(/Les données affichées ne sont peut-être plus à jour\.$/)).toBeTruthy();
    expect(screen.getByRole('article').textContent).toContain(proof.observation);
  });

  it('un fait survenu depuis le premier affichage apparaît dès la relecture, sans attendre la minute suivante', async () => {
    const data = source();
    serve(data);
    const { queryClient } = renderApp(path + '?week=2026-11-09');
    await screen.findByText(/Aucun Épisode d’apprentissage renseigné/);
    vi.setSystemTime(now + 10_000);
    data.epics = source({ ...extra, evidence: [{ ...proof, availableAt: new Date(now + 10_000).toISOString() }] }).epics;
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['projects', 'bdesk', 'issues'] }); });
    expect(await screen.findByText(proof.observation)).toBeTruthy();
  });

  it('la semaine du bilan humain montre son effet non concluant, les actions passées seulement dans les sources', async () => {
    serve(source({
      ...episode, followUp: {
        question: 'Une amélioration ?', observedAt: '2026-11-08T23:05:00Z',
        observation: 'Pas assez de sorties.', verdict: 'inconclusive', reference: 'registre 2',
      },
    }));
    renderApp(path + '?week=2026-11-09');
    const article = await screen.findByRole('article');
    expect(article.textContent).toContain('Effet non concluant');
    expect(article.textContent).toContain('Pas assez de sorties.');
    expect(article.querySelector('details')?.textContent).toContain(choice.planAfter);
    expect(article.querySelector('details')?.open).toBe(false);
    expect(screen.queryByRole('region', { name: 'Que vérifier ensuite ?' })).toBeNull();
  });

  it('distingue une source cassée et une vérification absente d’un bilan silencieux', async () => {
    const data = source(episode, { id: 'illisible', evidence: 'cassé' });
    data.traces = [];
    data.historyUnavailable = true;
    serve(data);
    renderApp(link);
    const notes = await screen.findByRole('region', { name: 'Qualité des données' });
    expect(notes.textContent).toContain('Epics avec des données illisibles · 1');
    expect(notes.textContent).toContain('Épisodes avec un changement non vérifié · 1');
    expect(notes.textContent).toContain('L’historique n’a pas pu être vérifié au même commit.');
    expect(screen.getByRole('article').textContent).not.toContain('Changement vérifié');
  });

  it('aucune copie pendant le chargement ou l’échec, le réessai rend la lecture, un refus laisse l’aperçu', async () => {
    const { fetch } = serve();
    const restore = failRequests(fetch, (url) => url === api);
    const { user } = renderApp(link);
    expect((await screen.findByRole('alert')).textContent).toContain('Impossible de lire le bilan hebdomadaire');
    expect(screen.queryByRole('button', { name: 'Copier le bilan' })).toBeNull();
    restore();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    const copy = await screen.findByRole('button', { name: 'Copier le bilan' });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refus'));
    await user.click(copy);
    expect(await screen.findByText(/Sélectionnez le texte de l’aperçu/)).toBeTruthy();
    await user.click(screen.getByText('Aperçu du bilan'));
    expect(screen.getByRole('region', { name: 'Aperçu du bilan' }).textContent).toContain(choice.reason);
  });
});
