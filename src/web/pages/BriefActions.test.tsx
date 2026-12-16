import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { briefOf, type BriefActions } from '../../domain/brief';
import { analyzeLearning } from '../../domain/learning';
import { parseLearning } from '../../domain/learning-input';
import { signalsQuery } from '../data/hooks';
import type { Issue, Project } from '../data/types';
import { plain, shownText, spokenText } from '../metrics/testing';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { classesOf, declared, lengthOf, ownRules, rulesFor } from '../test/compiledCss';
import { issue } from '../test/fixtures';
import { faultsOf } from '../test/idLayout';
import { setBrowserLanguages } from '../test/languages';
import { failRequests, renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');
const hour = 3_600_000;
const now = Date.parse('2026-12-01T10:00:00Z');
const atelier: Project = { id: 'at', name: 'Petit atelier', path: '/at', prefix: 'at', status: 'ok', mode: 'embedded' };
const epic = { id: 'at-1', title: 'Étiquetage des lots' };
const origin = { project: atelier.id, epic, episodeId: 'départ' };
const first = { ...origin, arbitrationId: 'scan', planAfter: 'Réserver une table de tri.', ageMs: 288 * hour };
const next = { ...origin, arbitrationId: 'tri', planAfter: 'Vérifier les lots dès l’arrivée.', ageMs: 168 * hour };
const effect: BriefActions['effects'][number] = {
  ...origin, subject: 'question', text: 'Les lots partent-ils à l’heure ?', ageMs: hour, status: 'verified', invalid: false, pendingPlan: true,
};
const actions = (): BriefActions => ({
  apply: [first, next], effects: [effect, { ...effect, episodeId: 'tri', ageMs: 10, status: 'declared', text: 'Combien de retards ?' }], partial: false,
});
const empty: BriefActions = { apply: [], effects: [], partial: false };
const address = '/p/at/epics?epic=at-1&episode=d%C3%A9part&brief=apply&arbitration=tri';
const signals = '/api/signals?timeZone=Europe%2FParis&include=decisionQueueAndBrief';
const apply = () => screen.findByRole('region', { name: 'À appliquer' });
const effects = () => screen.findByRole('region', { name: 'Effet à mesurer' });
const refresh = () => screen.getByRole('button', { name: 'Actualiser' });
const title = () => screen.getByRole('heading', { level: 1, name: 'À regarder' });
const article = () => screen.findByRole('article', { name: 'Épisode départ' });
const link = (plan: string) => screen.getByText(plan).closest('a')!;

function serve(data = actions(), name = atelier.name, extra: Issue[] = []) {
  const project = { ...atelier, name };
  const fetch = stubApi({
    projects: { projects: [project], ignored: [] },
    issues: { at: [issue({ ...epic, type: 'epic', hasLearning: true }), ...extra] },
    brief: () => data,
  });
  const base = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (url) => {
    if (url === '/api/projects/at/issues/at-1/learning') {
      const input = parseLearning({ version: 1, episodes: [{ id: origin.episodeId }, { id: 'tri' }] });
      return Response.json({ learning: analyzeLearning(input, now) });
    }
    return base(url);
  });
  return { fetch, reads: () => fetch.mock.calls.map(([url]) => String(url)), update: (value: BriefActions) => { data = value; } };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now }); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('Suites du Brief à l’accueil', () => {
  it('donne les deux prochaines actions sans clic, au nom du Projet et de l’Epic, avec leur origine et leur âge', async () => {
    const { reads } = serve();
    const { user } = renderApp('/');
    const plans = await apply();
    const checks = await effects();
    for (const [group, content] of [[plans, first.planAfter], [checks, effect.text]] as const) {
      const action = link(content);
      expect(group.querySelector('a')).toBe(action);
      expect(action.closest('details')).toBeNull();
      expect(plain(shownText(action))).toContain(atelier.name);
      expect(plain(shownText(action))).toContain(epic.title);
      expect(within(group).getByText('2')).toBeTruthy();
      const list = group.querySelector('details')!;
      expect(list.open).toBe(false);
      await user.click(list.querySelector('summary')!);
      expect(list.open).toBe(true);
    }
    expect(plain(shownText(link(first.planAfter)))).toMatch(/Arbitrage déclaré.*12 j/);
    expect(plain(spokenText(link(next.planAfter)))).toContain('7 jours');
    expect(plain(shownText(checks))).toMatch(/Changement vérifié.*1 h/);
    expect(plain(spokenText(checks))).toContain('moins d’une minute');
    expect(plain(shownText(checks))).toContain('Changement déclaré');
    expect(plain(shownText(checks))).toContain('Plan en partie appliqué');
    expect(link(effect.text).getAttribute('href')).toBe('/p/at/epics?epic=at-1&episode=d%C3%A9part&brief=effect');
    expect(link(next.planAfter).getAttribute('href')).toBe(address);
    expect(screen.queryByText('Rien à regarder')).toBeNull();
    expect(screen.getByText(/Aucun Projet n’utilise/)).toBeTruthy();
    expect(reads().filter((url) => url.startsWith('/api/signals') || url.includes('/learning'))).toEqual([signals]);
  });

  it('réserve sa requête et son cache à l’accueil, sans toucher au rapport ni à la page d’un Projet', async () => {
    const { reads } = serve();
    const { queryClient, router } = renderApp('/');
    await apply();
    const report = await queryClient.fetchQuery(signalsQuery(undefined, 'Europe/Paris', { decisionQueue: true }));
    expect(report).not.toHaveProperty('brief');
    await act(() => router.navigate('/p/at/signals'));
    await screen.findByRole('status', { name: 'Rien à regarder' });
    expect(screen.queryByText(first.planAfter)).toBeNull();
    expect(reads().filter((url) => url.startsWith('/api/signals'))).toEqual([
      signals, '/api/signals?timeZone=Europe%2FParis&include=decisionQueue', '/api/signals?project=at&timeZone=Europe%2FParis&include=decisionQueue',
    ]);
  });

  it('précise la portée d’une lecture partielle et distingue le relevé à vérifier du contrôle en attente', async () => {
    const { update } = serve({ ...actions(), partial: true, effects: [{ ...effect, subject: 'target', text: 'Partir à midi.', invalid: true }] });
    const { user } = renderApp('/');
    expect(within(await apply()).getByText('Au moins 2')).toBeTruthy();
    const checks = await effects();
    expect(within(checks).getByText('Au moins 1')).toBeTruthy();
    expect(plain(shownText(checks))).toContain('Bilan à vérifier');
    expect(plain(shownText(checks))).toContain('Partir à midi.');
    update({ ...empty, partial: true });
    await user.click(refresh());
    await waitFor(() => expect(screen.queryByText(first.planAfter)).toBeNull());
    expect(screen.getByText(/apprentissages.*incomplets ou invérifiables/)).toBeTruthy();
    expect(screen.queryByText('Rien à regarder')).toBeNull();
    expect(screen.queryByText(/Au moins 0/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'À appliquer' })).toBeNull();
    update(empty);
    await user.click(refresh());
    expect(await screen.findByText('Rien à regarder')).toBeTruthy();
    expect(screen.queryByText(/apprentissages.*incomplets ou invérifiables/)).toBeNull();
  });

  it('explique une lecture partielle sans inventer d’apprentissage en présence d’un Projet illisible', async () => {
    stubApi({
      projects: { projects: [atelier, { ...atelier, name: 'Plateau', id: 'pl', status: 'unreadable', reason: 'Dossier inaccessible' }], ignored: [] },
      issues: { at: [] },
      brief: () => ({ ...empty, partial: true }),
    });
    renderApp('/');
    expect(await screen.findByText('Lecture partielle des Projets. Des actions peuvent manquer.')).toBeTruthy();
    expect(screen.queryByText(/apprentissages.*incomplets ou invérifiables/)).toBeNull();
    expect(screen.queryByText('Rien à regarder')).toBeNull();
  });

  it('avertit d’un relevé prématuré sans inventer d’effet ni conclure que rien ne demande attention', async () => {
    const input = parseLearning({ version: 1, episodes: [{
      id: origin.episodeId,
      evidence: [{ id: 'p', availableAt: '2026-12-01T07:00:00Z', sourceKind: 'metric', reference: 'journal', observation: 'Deux retards.' }],
      arbitrations: [{
        id: 'tri', decisiveEvidenceId: 'p', evidenceIds: ['p'], decidedAt: '2026-12-01T08:00:00Z', choice: 'adjust',
        reason: 'Lots en retard.', planBefore: 'Attendre.', planAfter: next.planAfter,
      }],
      followUp: { question: effect.text, observedAt: '2026-12-01T09:00:00Z', reference: 'registre', observation: 'Un retard.', verdict: 'missed' },
    }] });
    const learning = { epicCount: 1, epics: [{ ...epic, input }], traces: [] };
    serve(briefOf([{ id: atelier.id, learning }], now));
    renderApp('/');
    await screen.findByRole('button', { name: 'Actualiser' });
    expect(screen.queryByText('Rien à regarder')).toBeNull();
    expect(screen.queryByText('Effet à mesurer')).toBeNull();
    expect(screen.getByText(/apprentissages.*incomplets ou invérifiables/)).toBeTruthy();
  });

  it('garde le calcul à l’écran si Actualiser échoue, puis retire les actions résolues au prochain calcul', async () => {
    const { fetch, update } = serve();
    const { user } = renderApp('/');
    await apply();
    const restore = failRequests(fetch, (url) => url === signals);
    await user.click(refresh());
    await screen.findByText(/l’actualisation a échoué/);
    expect(link(first.planAfter)).toBeTruthy();
    expect(document.activeElement).toBe(refresh());
    restore();
    update(empty);
    await user.click(refresh());
    await screen.findByText('Rien à regarder');
    expect(screen.queryByText(first.planAfter)).toBeNull();
    expect(document.activeElement).toBe(refresh());
  });

  it('garde la langue des actions, nomme un Projet sans nom et annonce les durées en anglais', async () => {
    setBrowserLanguages(['en-GB']);
    serve(actions(), '\u200b');
    renderApp('/', { languageSwitch: true });
    const plans = await screen.findByRole('region', { name: 'To implement' });
    expect(plain(spokenText(plans))).toContain('12 days');
    expect(plain(shownText(plans))).toContain(first.planAfter);
    expect(plain(shownText(plans))).toContain('An unnamed project');
    expect(plain(shownText(await screen.findByRole('region', { name: 'Effect to measure' })))).toContain('Verified change');
  });

  it.each([320, 375])('permet de couper un plan sans espaces et garde une cible tactile à %i px', async (viewport) => {
    const text = 'a'.repeat(2048);
    serve({ ...empty, apply: [{ ...first, planAfter: text }] }, 'b'.repeat(220));
    renderApp('/');
    const group = await apply();
    const paragraph = within(group).getByText(text);
    expect(await faultsOf(paragraph, { within: group, viewport })).toEqual([]);
    const action = link(text);
    const sheet = await rulesFor(classesOf(action));
    const height = declared(ownRules(sheet, action, ['min-height'], []), ['min-height'], viewport);
    expect(lengthOf(sheet, height ?? '0px', 16)).toBeGreaterThanOrEqual(44);
  });
});

describe('De l’accueil à l’épisode et retour', () => {
  async function expectReturned() {
    await apply();
    await waitFor(() => expect(document.activeElement).toBe(link(next.planAfter)));
    expect(link(next.planAfter).closest('details')?.open).toBe(true);
  }

  it('retrouve la ligne après un rechargement sur l’épisode, sans la cibler au chargement de l’accueil même', async () => {
    serve();
    const view = renderApp({ pathname: '/', state: { leftFromQueueRow: 'at/at-2' } });
    let home = view.router.state.location;
    const stop = view.router.subscribe(({ location }) => {
      if (location.pathname === '/') home = location;
    });
    await view.user.click((await apply()).querySelector('summary')!);
    await view.user.click(link(next.planAfter));
    await article();
    const episode = view.router.state.location;
    stop();
    view.unmount();
    expect(home.state?.leftFromQueueRow).toBeUndefined();

    // Le navigateur garde l’état des entrées d’historique. L’application repart de zéro.
    vi.resetModules();
    const fresh = await import('../test/render');
    const reloaded = fresh.renderApp([home, episode]);
    await article();
    await act(() => reloaded.router.navigate(-1));
    await expectReturned();
    reloaded.unmount();
    fresh.renderApp(home);
    expect((await apply()).querySelector('details')!.open).toBe(false);
  });

  it('retrouve aussi la ligne par Suivant après un retour depuis un lien direct', async () => {
    serve();
    const { router, user } = renderApp(address);
    await article();
    await user.click(screen.getByRole('link', { name: 'Retour au Brief' }));
    await expectReturned();
    await act(() => router.navigate(-1));
    await article();
    await act(() => router.navigate(1));
    await expectReturned();
  });

  it.each(['Précédent', 'Retour au Brief'])('oublie la ligne après %s si on repart de la même entrée par une question bloquante', async (back) => {
    serve(actions(), atelier.name, [issue({ id: 'at-2', type: 'gate', title: 'Gate: human', gate: { awaits: 'human' } })]);
    const { router, user } = renderApp('/');
    await user.click((await apply()).querySelector('summary')!);
    await user.click(link(next.planAfter));
    await article();
    if (back === 'Précédent') await act(() => router.navigate(-1));
    else await user.click(screen.getByRole('link', { name: back }));
    await expectReturned();
    await user.click((await apply()).querySelector('summary')!);
    const gates = await screen.findByRole('region', { name: 'Questions bloquantes' });
    await user.click(within(gates).getByRole('link'));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect((await apply()).querySelector('details')!.open).toBe(false);
    expect(document.activeElement).not.toBe(link(next.planAfter));
  });

  it.each(['Précédent', 'Retour au Brief'])('après %s, recharger une question bloquante ne rouvre pas le groupe du Brief au retour', async (back) => {
    serve(actions(), atelier.name, [issue({ id: 'at-2', type: 'gate', title: 'Gate: human', gate: { awaits: 'human' } })]);
    const view = renderApp('/');
    const { router, user } = view;
    await user.click((await apply()).querySelector('summary')!);
    await user.click(link(next.planAfter));
    await article();
    if (back === 'Précédent') await act(() => router.navigate(-1));
    else await user.click(screen.getByRole('link', { name: back }));
    await expectReturned();
    await user.click((await apply()).querySelector('summary')!);

    let home = router.state.location;
    const stop = router.subscribe(({ location }) => {
      if (location.pathname === '/') home = location;
    });
    const gates = await screen.findByRole('region', { name: 'Questions bloquantes' });
    await user.click(within(gates).getByRole('link'));
    await screen.findByRole('dialog');
    stop();
    view.unmount();

    vi.resetModules();
    const fresh = await import('../test/render');
    const reloaded = fresh.renderApp([home, router.state.location]);
    await screen.findByRole('dialog');
    await act(() => reloaded.router.navigate(-1));
    expect((await apply()).querySelector('details')!.open).toBe(false);
    expect(document.activeElement).not.toBe(link(next.planAfter));
  });

  it('laisse les clics modifiés au navigateur sans marquer la ligne comme quittée', async () => {
    serve();
    const { router } = renderApp('/');
    await apply();
    const home = router.state.location;
    const stay = (event: Event) => event.preventDefault();
    document.addEventListener('click', stay);
    try {
      for (const init of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { button: 1 }]) {
        fireEvent.click(link(first.planAfter), init);
      }
    } finally {
      document.removeEventListener('click', stay);
    }
    expect(router.state.location).toEqual(home);
  });

  it('attend la réponse à jour si un calcul partiel sans la ligne est en cache', async () => {
    const { update, reads } = serve({ ...empty, partial: true });
    const { router, user } = renderApp(address);
    await article();
    await user.click(screen.getByRole('link', { name: 'Retour au Brief' }));
    await screen.findByText(/apprentissages.*incomplets ou invérifiables/);
    expect(document.activeElement).toBe(title());
    await act(() => router.navigate(-1));
    await article();
    update(actions());
    vi.setSystemTime(now + 20_000);
    await user.click(screen.getByRole('link', { name: 'Retour au Brief' }));
    await expectReturned();
    expect(reads().filter((url) => url === signals)).toHaveLength(2);
  });

  it('retrouve la ligne après Réessayer quand le premier retour a échoué', async () => {
    const { fetch } = serve();
    const restore = failRequests(fetch, (url) => url === signals);
    const { user } = renderApp(address);
    await article();
    await user.click(screen.getByRole('link', { name: 'Retour au Brief' }));
    const error = await screen.findByText('Impossible de lire les Signaux');
    expect(document.activeElement).toBe(title());
    restore();
    await user.click(within(error.closest('[role=alert]')!).getByRole('button', { name: 'Réessayer' }));
    await expectReturned();
  });

  it.each(['lien', 'Précédent', 'lien direct'])('rouvre la suite sur le bon Arbitrage du même épisode par %s', async (back) => {
    serve();
    const { user, router } = renderApp(back === 'lien direct' ? address : '/', { strict: true });
    if (back !== 'lien direct') {
      const more = (await apply()).querySelector('summary')!;
      await user.click(more);
      expect(more.closest('details')!.open).toBe(true);
      await user.tab();
      expect(document.activeElement).toBe(link(next.planAfter));
      await user.keyboard('{Enter}');
    }
    const selected = await article();
    expect(document.activeElement).toBe(selected);
    if (back === 'Précédent') await act(() => router.navigate(-1));
    else {
      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Retour au Brief' }));
      await user.keyboard('{Enter}');
    }
    await apply();
    expect(router.state.location.pathname).toBe('/');
    expect(document.activeElement).toBe(link(next.planAfter));
    expect(link(next.planAfter).closest('details')?.open).toBe(true);
  });

  it('rend le focus au titre si le contrôle a disparu pendant la lecture de l’épisode', async () => {
    const { update } = serve();
    const { user, router, queryClient } = renderApp('/');
    await effects();
    await user.click(link(effect.text));
    await article();
    update(empty);
    queryClient.removeQueries({ queryKey: ['signals'] });
    await act(() => router.navigate(-1));
    await screen.findByText('Rien à regarder');
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it('ne reprend pas le focus qu’une personne a déplacé avant le retour', async () => {
    serve();
    const { user, router } = renderApp('/');
    await effects();
    await user.click(link(effect.text));
    await article();
    const skip = screen.getByRole('link', { name: 'Aller au contenu' });
    skip.focus();
    await act(() => router.navigate(-1));
    await effects();
    expect(document.activeElement).toBe(skip);
  });

  it('suit le lien qui change de place à l’actualisation et retrouve le titre si le rappel disparaît', async () => {
    const { update } = serve();
    const { user, queryClient } = renderApp('/');
    const group = await apply();
    await user.click(group.querySelector('summary')!);
    link(next.planAfter).focus();
    update({ ...empty, apply: [next] });
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(document.activeElement).toBe(link(next.planAfter)));
    expect(link(next.planAfter).closest('details')).toBeNull();
    update(empty);
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it('revient aussi au Brief si l’Epic est devenue illisible et si le calcul de l’accueil échoue', async () => {
    const { fetch } = serve();
    failRequests(fetch, (url) => url.endsWith('/issues') || url === signals);
    const { user } = renderApp(address);
    await user.click(await screen.findByRole('link', { name: 'Brief du matin' }));
    await screen.findByText('Impossible de lire les Signaux');
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });
});
