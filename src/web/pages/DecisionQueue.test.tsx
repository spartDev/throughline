import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { InitialEntry } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiSignal, DecisionLoad, DecisionQueue, DecisionQueueItem, Project, ProjectsResponse } from '../data/types';
import { LAST_VISIT_KEY } from '../lib/lastVisit';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue } from '../test/fixtures';
import { faultsOf } from '../test/idLayout';
import { setBrowserLanguages } from '../test/languages';
import { failRequests, httpFailure, renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';

/**
 * La File de décisions sur les pages « À regarder » (bdesk-3e9.6) : ce que la page montre de la réponse des Signaux (`decisionQueue`, calculée et testée côté serveur :
 * `src/domain/decisionQueue.test.ts`, `src/server/metrics/decision-queue.test.ts`), dans quel ordre, et le trajet accueil → ticket → retour.
 */

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');

const NBSP = /[\u00a0\u202f]/g;
const HOUR = 3_600_000;
const NOW = new Date('2026-12-14T12:00:00.000Z');
const text = (element: Element) => element.textContent?.replace(NBSP, ' ') ?? '';

const project = (id: string, status: Project['status'] = 'ok', name = id): Project => ({
  id,
  name,
  path: `/dev/${name}`,
  prefix: id.slice(0, 2),
  mode: 'embedded',
  status,
  ...(status === 'unreadable' ? { reason: 'Base Dolt verrouillée par un autre processus' } : {}),
});
const THREE: ProjectsResponse = { projects: [project('atelier'), project('rivage'), project('colline')], ignored: [] };

const request = (projectId: string, id: string, hours: number, extra: Partial<DecisionQueueItem> = {}): DecisionQueueItem => ({
  project: projectId,
  ticket: { id, title: `Titre de ${id}`, type: 'task', priority: 2 },
  since: new Date(NOW.getTime() - hours * HOUR).toISOString(),
  duration: hours * HOUR,
  waitingValidation: hours > 24,
  writtenIntent: 'present',
  reviewRounds: 1,
  sendBacks: { review: 0, integration: 0, validation: 0 },
  integrationObserved: true,
  blocked: false,
  signals: [],
  ...extra,
});

/** Le jeu de démonstration : atelier (at-12 depuis 26 h, at-13 depuis 24 h pile), rivage (quatre demandes), colline sans Statut de relais. */
const DEMO: DecisionQueueItem[] = [
  request('atelier', 'at-12', 26),
  request('rivage', 'ri-01', 24 + 1 / HOUR, { waitingValidation: true }),
  request('atelier', 'at-13', 24),
  request('rivage', 'ri-02', 2),
  request('rivage', 'ri-03', 1),
  request('rivage', 'ri-04', 0.75),
];
const OVER: DecisionLoad = { observed: 6, capacity: 5, state: 'over', counted: 3, unreadable: 0 };

/** La file que le faux serveur rend, comme le vrai : seules les demandes des Projets demandés, et le compte de tous. */
const queueOf =
  (items: DecisionQueueItem[], global: DecisionLoad, eligible = ['atelier', 'rivage']) =>
  (asked: string[]): DecisionQueue => ({
    items: items.filter((item) => asked.length === 0 || asked.includes(item.project)),
    undetailed: 0,
    eligible: eligible.filter((id) => asked.length === 0 || asked.includes(id)),
    global,
  });

const serve = ({
  projects = THREE,
  items = DEMO,
  global = OVER,
  eligible,
  signals = {},
}: { projects?: ProjectsResponse; items?: DecisionQueueItem[]; global?: DecisionLoad; eligible?: string[]; signals?: Record<string, ApiSignal[]> } = {}) =>
  stubApi({
    projects,
    issues: {
      atelier: [issue({ id: 'at-12', title: 'Titre de at-12', status: 'awaiting_human' }), issue({ id: 'at-13', title: 'Titre de at-13', status: 'awaiting_human' })],
      rivage: [],
      colline: [],
    },
    signals,
    decisionQueue: queueOf(items, global, eligible),
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const queueRegion = () => screen.findByRole('region', { name: 'À vous de décider' });
const projectQueue = () => screen.findByRole('region', { name: 'File de décisions' });
const band = async () => (await screen.findByRole('button', { name: 'Actualiser' })).closest<HTMLElement>('[data-brief]')!;
const rows = (region: HTMLElement) => Array.from(region.querySelectorAll<HTMLElement>('[data-queue-row]'));

describe('l’accueil : la File de décisions en tête', () => {
  it('dit le compte de tous les Projets contre la capacité, et ses demandes de la plus ancienne à la plus récente, la marque sur les seules de plus de 24 h', async () => {
    serve();
    renderApp('/');

    const region = await queueRegion();
    const intro = await band();
    expect(text(intro)).toContain('6 validations vous attendent, dont 2 depuis plus de 24 h, pour une capacité de 5');
    expect(text(intro)).toContain('Porte humaine saturée');
    expect(text(intro)).toContain('calculé à 13:00');
    expect(intro.querySelector('time')?.dateTime).toBe(NOW.toISOString());
    expect(rows(region).map((row) => row.getAttribute('data-queue-row'))).toEqual([
      'atelier/at-12',
      'rivage/ri-01',
      'atelier/at-13',
      'rivage/ri-02',
      'rivage/ri-03',
      'rivage/ri-04',
    ]);
    const marked = rows(region).filter((row) => text(row).includes('plus de 24 h'));
    expect(marked.map((row) => row.getAttribute('data-queue-row'))).toEqual(['atelier/at-12', 'rivage/ri-01']);
    expect(within(rows(region)[0]!).getByRole('link', { name: 'Ouvrir le ticket' }).getAttribute('href')).toBe('/p/atelier/t/at-12');
    expect(text(rows(region)[0]!)).toMatch(/atelier.*À valider depuis 1,1 j, soit plus de 24 h/);
  });

  it('vient avant les Questions bloquantes, puis « Depuis votre dernière visite », puis les Signaux, et la Validation qui attend n’a pas de groupe', async () => {
    const waiting: ApiSignal = { kind: 'waitingValidation', project: 'atelier', ticket: DEMO[0]!.ticket, since: DEMO[0]!.since, duration: 26 * HOUR };
    const drift: ApiSignal = { kind: 'drift', project: 'atelier', ticket: DEMO[0]!.ticket, cycleTime: 9 * 24 * HOUR, reference: 4 * 24 * HOUR, scope: 'type' };
    stubApi({
      projects: THREE,
      issues: { atelier: [issue({ id: 'g-1', title: 'Gate: human', type: 'gate', gate: { awaits: 'human' } }), issue({ id: 'at-1', title: 'Retenu', blockedBy: ['g-1'] })], rivage: [], colline: [] },
      signals: { atelier: [drift, waiting] },
      decisionQueue: queueOf([request('atelier', 'at-12', 26, { signals: ['drift'] })], { observed: 1, capacity: 5, state: 'under', counted: 3, unreadable: 0 }),
    });
    renderApp('/');

    const queue = await queueRegion();
    const gates = await screen.findByRole('region', { name: 'Questions bloquantes' });
    const since = await screen.findByRole('region', { name: 'Depuis votre dernière visite' });
    const driftGroup = await screen.findByRole('region', { name: 'Dérive' });
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(queue, gates) && follows(gates, since) && follows(since, driftGroup)).toBe(true);
    expect(screen.queryByRole('region', { name: 'Validation qui attend' })).toBeNull();
    expect(text(rows(queue)[0]!)).toContain('Aussi : Dérive');
    expect(rows(queue)).toHaveLength(1); // une demande, une ligne : la Dérive n'en fait pas une seconde
  });

  it('dit les preuves de chaque demande en toutes lettres, l’inconnu comme inconnu', async () => {
    serve({
      items: [
        request('atelier', 'at-1', 3, { writtenIntent: 'unknown', reviewRounds: 0, integrationObserved: false }),
        request('atelier', 'at-2', 2, { writtenIntent: 'absent', reviewRounds: 2, sendBacks: { review: 1, integration: 0, validation: 2 }, blocked: true, signals: ['sendBackLoop'] }),
      ],
      global: { observed: 2, capacity: 5, state: 'under', counted: 3, unreadable: 0 },
    });
    renderApp('/');

    const [first, second] = rows(await queueRegion());
    expect(within(first!).getAllByRole('listitem').map(text)).toEqual(['Intention écrite inconnue', 'Aucun Tour de relecture', 'Aucun Retour', 'Passage En intégration non observé']);
    expect(text(second!)).toContain('Sans Intention écrite · 2 Tours de relecture · Retours : 1 de relecture, 2 de validation · Passage En intégration observé · Aussi : En Blocage, Boucle de Retours');
  });

  it('A13 : un Projet illisible, 4 validations vues : « au moins », état inconnu, jamais « Aucune validation » ni verdict rassurant', async () => {
    serve({
      projects: { projects: [...THREE.projects, project('brume', 'unreadable')], ignored: [] },
      items: DEMO.slice(0, 4),
      global: { observed: 4, capacity: 5, state: 'unknown', counted: 3, unreadable: 1 },
    });
    renderApp('/');

    const region = await band();
    expect(text(region)).toContain('Au moins 4 validations vous attendent, dont au moins 2 depuis plus de 24 h, pour une capacité de 5');
    expect(text(region)).toContain('État inconnu');
    expect(text(region)).toContain('Un Projet est illisible.');
    expect(text(region)).not.toMatch(/Sous la capacité|À capacité|Aucune validation/);
  });

  it('A13 : un Projet illisible, 6 validations vues : le dépassement est certain, la couverture partielle dite', async () => {
    serve({ projects: { projects: [...THREE.projects, project('brume', 'unreadable')], ignored: [] }, global: { observed: 6, capacity: 5, state: 'over', counted: 3, unreadable: 1 } });
    renderApp('/');

    const region = await band();
    expect(text(region)).toContain('Au moins 6 validations vous attendent, dont au moins 2 depuis plus de 24 h, pour une capacité de 5');
    expect(text(region)).toContain('Porte humaine saturée');
    expect(text(region)).toContain('Un Projet est illisible.');
  });

  it('A03 : 5 pour 5, à capacité : pas de saturation', async () => {
    serve({ items: DEMO.slice(0, 5), global: { observed: 5, capacity: 5, state: 'at', counted: 3, unreadable: 0 } });
    renderApp('/');

    const region = await band();
    expect(text(region)).toContain('5 validations vous attendent, dont 2 depuis plus de 24 h, pour une capacité de 5');
    expect(text(region)).toContain('À capacité');
    expect(text(region)).not.toContain('Porte humaine saturée');
  });

  it('A14 : file réellement vide et mesurée, aucun Projet suivi, tous illisibles : trois restitutions distinctes, aucun faux zéro', async () => {
    serve({ items: [], global: { observed: 0, capacity: 5, state: 'under', counted: 3, unreadable: 0 } });
    const empty = renderApp('/');
    const region = await band();
    expect(text(region)).toContain('Aucune validation ne vous attend.');
    expect(region.querySelector('[data-decision-load]')).toBeNull();
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
    empty.unmount();

    serve({ projects: { projects: [], ignored: [] } });
    const none = renderApp('/');
    expect(await screen.findByText('Aucun Projet trouvé')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
    none.unmount();

    serve({ projects: { projects: [project('atelier', 'unreadable'), project('rivage', 'unreadable')], ignored: [] }, items: [], global: { observed: 0, capacity: 5, state: 'unknown', counted: 0, unreadable: 2 } });
    renderApp('/');
    const unavailable = await band();
    expect(text(unavailable)).toContain('File de décisions indisponible : aucun Projet n’a pu être lu.');
    expect(within(unavailable).getByRole('button', { name: 'Actualiser' })).toBeTruthy();
    expect(text(unavailable)).not.toMatch(/0 validation|Aucune validation/);
    expect(await screen.findByRole('status', { name: 'Signaux indisponibles' })).toBeTruthy();
    expect(screen.queryByText(/Rien à regarder/)).toBeNull();
  });

  it('aucun Projet n’a À valider : la page d’aujourd’hui, sans file', async () => {
    serve({ items: [], eligible: [], global: { observed: 0, capacity: 5, state: 'under', counted: 3, unreadable: 0 } });
    renderApp('/');

    expect(await screen.findByRole('status', { name: 'Rien à regarder' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
  });
});

describe('la page « À regarder » d’un Projet', () => {
  it('A04 : ses seules lignes, son compte, et à côté la charge de tous les Projets nommée comme telle, jamais « 2 / 5 »', async () => {
    const fetchMock = serve();
    renderApp('/p/atelier/signals');

    const region = await projectQueue();
    expect(rows(region).map((row) => row.getAttribute('data-queue-row'))).toEqual(['atelier/at-12', 'atelier/at-13']);
    expect(text(region)).toContain('2 validations dans ce Projet');
    expect(text(region)).toContain('Tous Projets : 6 validations pour une capacité de 5');
    expect(text(region)).toContain('Porte humaine saturée');
    expect(text(region)).not.toMatch(/2\s*\/\s*5/);
    expect(text(region)).not.toMatch(/ri-0/);
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain('/api/signals?project=atelier&timeZone=Europe%2FParis&include=decisionQueue');
  });

  it('A11 : un Projet sans Statut de relais garde sa page, sans file locale ; la Porte humaine saturée établie ailleurs y est un Signal, qui mène à l’accueil', async () => {
    serve({ eligible: ['atelier', 'rivage'] });
    renderApp('/p/colline/signals');

    const saturated = await screen.findByRole('region', { name: 'Porte humaine saturée' });
    expect(text(saturated)).toContain('Tous Projets : 6 tickets À valider pour une Capacité de décision de 5');
    expect(within(saturated).getByRole('link', { name: 'Tous Projets' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('region', { name: 'File de décisions' })).toBeNull();
    expect(screen.queryByText(/Rien à regarder/)).toBeNull();
  });

  it('A11 : sans saturation ailleurs, la page d’un Projet sans Statut de relais est celle d’aujourd’hui', async () => {
    serve({ global: { observed: 5, capacity: 5, state: 'at', counted: 3, unreadable: 0 } });
    renderApp('/p/colline/signals');

    expect(await screen.findByRole('status', { name: 'Rien à regarder' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'File de décisions' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Porte humaine saturée' })).toBeNull();
  });

  it('le kanban ne demande pas la file : sa requête est celle d’avant', async () => {
    const fetchMock = serve();
    renderApp('/p/atelier/kanban');

    await waitFor(() => expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain('/api/signals?project=atelier&timeZone=Europe%2FParis'));
    expect(fetchMock.mock.calls.map(([input]) => String(input)).some((url) => url.includes('include='))).toBe(false);
  });
});

describe('la fraîcheur du calcul', () => {
  it('A05 : « Actualiser » relit la file, qui dit son nouveau compte et son nouvel instant', async () => {
    let global: DecisionLoad = OVER;
    let items = DEMO;
    const fetchMock = stubApi({ projects: THREE, issues: { atelier: [], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(items, global)(asked) });
    const { user } = renderApp('/');
    const region = await band();
    expect(text(region)).toContain('Porte humaine saturée');

    global = { observed: 5, capacity: 5, state: 'at', counted: 3, unreadable: 0 };
    items = DEMO.slice(0, 5);
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
    await user.click(within(region).getByRole('button', { name: 'Actualiser' }));

    await waitFor(() => expect(text(region)).toContain('5 validations vous attendent, dont 2 depuis plus de 24 h, pour une capacité de 5'));
    expect(text(region)).not.toContain('Porte humaine saturée');
    expect(text(region)).toContain('calculé à 13:05');
    expect(region.querySelector('time')?.dateTime).toBe('2026-12-14T12:05:00.000Z');
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('include=decisionQueue')).length).toBeGreaterThanOrEqual(2);
  });

  it('une relecture qui échoue garde le calcul d’avant et le dit, avec de quoi actualiser', async () => {
    const fetchMock = serve();
    const { user } = renderApp('/');
    const region = await band();

    failRequests(fetchMock, (url) => url.startsWith('/api/signals'));
    await user.click(within(region).getByRole('button', { name: 'Actualiser' }));

    await waitFor(() => expect(text(region)).toContain('Données du dernier calcul : l’actualisation a échoué.'));
    expect(rows(await queueRegion())).toHaveLength(6);
    // W5 (relecture 1) : le bandeau de l'échec l'annonce ; la ligne de la file le montre sans seconde région d'annonce.
    expect(within(region).queryAllByRole('status')).toEqual([]);
    expect(within(region).queryAllByRole('alert')).toEqual([]);
  });
});

describe('le trajet accueil → ticket → retour (A17)', () => {
  it('un départ par la file remplace la cible d’un retour au Brief sur la même entrée', async () => {
    serve();
    const { user, router } = renderApp({ pathname: '/', state: { briefTarget: 'ligne disparue' } });
    await user.click(within(rows(await queueRegion())[2]!).getByRole('link', { name: 'Titre de at-13' }));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Titre de at-13'));
  });

  it('ne reprend pas la ligne de la file après un autre départ depuis la même entrée', async () => {
    serve();
    const { user, router } = renderApp('/');
    await user.click(within(rows(await queueRegion())[2]!).getByRole('link', { name: 'Titre de at-13' }));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Titre de at-13'));
    await act(() => router.navigate('/p/atelier/t/at-12'));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await queueRegion();
    expect(document.activeElement?.closest('[data-queue-row]')).toBeNull();
  });

  it('recharger une question bloquante ne rend pas le focus à une demande quittée plus tôt', async () => {
    stubApi({
      projects: THREE,
      issues: {
        atelier: [
          issue({ id: 'at-13', title: 'Titre de at-13', status: 'awaiting_human' }),
          issue({ id: 'at-21', type: 'gate', title: 'Gate: human', gate: { awaits: 'human' } }),
        ],
        rivage: [], colline: [],
      },
      decisionQueue: queueOf(DEMO, OVER),
    });
    const view = renderApp('/');
    const { router, user } = view;
    await user.click(within(rows(await queueRegion())[2]!).getByRole('link', { name: 'Titre de at-13' }));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Titre de at-13'));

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
    await queueRegion();
    expect(document.activeElement?.closest('[data-queue-row]')).toBeNull();
  });

  it('fermer le Panneau ramène le focus sur le lien de la ligne d’où l’on vient', async () => {
    serve();
    const { user, router } = renderApp('/');
    const region = await queueRegion();

    await user.click(within(rows(region)[2]!).getByRole('link', { name: 'Titre de at-13' }));
    await screen.findByRole('dialog');
    expect(router.state.location.pathname).toBe('/p/atelier/t/at-13');
    await user.click(screen.getByRole('button', { name: 'Fermer le panneau' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Titre de at-13'));
    expect(document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row')).toBe('atelier/at-13');
  });

  it('W7 : la ligne retrouvée vient à l’écran entière, son attente et ses preuves avec son titre', async () => {
    const scrolled: Element[] = [];
    // jsdom ne met rien en page ni ne fait défiler : on note ce que la page demande d'amener à l'écran.
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      serve();
      const { user, router } = renderApp('/');
      const region = await queueRegion();
      await user.click(within(rows(region)[5]!).getByRole('link', { name: 'Titre de ri-04' }));
      await screen.findByRole('dialog');
      await act(() => router.navigate(-1));

      await waitFor(() => expect(document.activeElement?.textContent).toBe('Titre de ri-04'));
      expect(scrolled.at(-1)).toBe(document.querySelector('[data-queue-row="rivage/ri-04"]'));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('W6 : un clic qui ouvre un autre onglet (⌘, Ctrl, Maj, bouton du milieu) ne fait pas revenir le focus sur sa ligne au retour suivant', async () => {
    serve();
    const { router } = renderApp('/');
    const region = await queueRegion();
    const link = within(rows(region)[0]!).getByRole('link', { name: 'Ouvrir le ticket' });
    // jsdom ne suit pas un lien : un navigateur ouvrirait le ticket ailleurs, et la page resterait.
    const stay = (event: Event) => event.preventDefault();
    document.addEventListener('click', stay);
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) fireEvent.click(link, init);
    document.removeEventListener('click', stay);
    expect(router.state.location.pathname).toBe('/');

    // Plus tard, un ticket ouvert par un autre chemin que la file, puis « Retour ».
    await act(() => router.navigate('/p/atelier/t/at-13'));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await queueRegion();
    await act(async () => undefined);

    expect(document.activeElement?.closest('[data-queue-row]') ?? null).toBeNull();
  });

  it('W8 : un rechargement pendant le Panneau ne fait pas perdre la place : « Retour » ramène encore à la ligne', async () => {
    serve();
    const first = renderApp('/');
    const region = await queueRegion();
    // L'entrée de l'accueil telle que l'onglet la garde : avec l'état que le clic y écrit en la quittant.
    const home: InitialEntry[] = [];
    const stop = first.router.subscribe(({ location }) => void (location.pathname === '/' && home.push({ pathname: '/', state: location.state })));
    await first.user.click(within(rows(region)[2]!).getByRole('link', { name: 'Titre de at-13' }));
    await screen.findByRole('dialog');
    stop();
    first.unmount();

    // Le rechargement : les modules de l'application sont évalués de nouveau (ce qui ne vivait qu'en mémoire est perdu) ; l'historique de l'onglet et l'état de
    // chaque entrée restent.
    vi.resetModules();
    const reloaded = await import('../test/render');
    const { router } = reloaded.renderApp([home.at(-1)!, '/p/atelier/t/at-13']);
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row')).toBe('atelier/at-13'));
  });

  // Relecture 2 (E) : l'origine gardée dans le stockage de la session, sous la clé de l'entrée, revenait à toute page chargée à neuf dans l'onglet (clé « default »).
  it('E : une page chargée à neuf dans l’onglet (adresse tapée, favori) ne reçoit pas le focus d’une ligne quittée plus tôt sans retour', async () => {
    serve();
    const first = renderApp('/');
    await first.user.click(within(rows(await queueRegion())[5]!).getByRole('link', { name: 'Titre de ri-04' }));
    await screen.findByRole('dialog');
    // Depuis le Panneau, l'utilisateur part ailleurs dans l'app, sans revenir sur l'entrée de l'accueil.
    await act(() => first.router.navigate('/overview'));
    first.unmount();

    // Plus tard, dans le même onglet, il tape l'adresse de l'app : un document neuf, une entrée d'historique sans état.
    vi.resetModules();
    const fresh = await import('../test/render');
    fresh.renderApp('/');
    await queueRegion();
    await act(async () => undefined);

    expect(document.activeElement?.closest('[data-queue-row]') ?? null).toBeNull();
  });

  it('E : la page rechargée sur l’entrée même qu’une ligne a quittée n’y revient pas : un rechargement n’est pas un retour', async () => {
    serve();
    const first = renderApp('/');
    const home: InitialEntry[] = [];
    const stop = first.router.subscribe(({ location }) => void (location.pathname === '/' && home.push({ pathname: '/', state: location.state })));
    await first.user.click(within(rows(await queueRegion())[5]!).getByRole('link', { name: 'Titre de ri-04' }));
    await screen.findByRole('dialog');
    stop();
    first.unmount();
    expect(home.at(-1)).toBeDefined(); // l'entrée que le clic a quittée, avec ce qu'il y a écrit : celle que W8 retrouve par « Retour »

    vi.resetModules();
    const reloaded = await import('../test/render');
    reloaded.renderApp(home.at(-1)!);
    await queueRegion();
    await act(async () => undefined);

    expect(document.activeElement?.closest('[data-queue-row]') ?? null).toBeNull();
  });

  it('F : « Retour », « Suivant », « Retour » : chaque retour sur l’entrée ramène à la ligne', async () => {
    serve();
    const { user, router } = renderApp('/');
    await user.click(within(rows(await queueRegion())[4]!).getByRole('link', { name: 'Titre de ri-03' }));
    await screen.findByRole('dialog');

    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row')).toBe('rivage/ri-03'));
    await act(() => router.navigate(1));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row')).toBe('rivage/ri-03'));
  });

  it('F : le focus n’est rendu qu’une fois par retour, pas à chaque relecture des données qui remontre la file', async () => {
    let global = OVER;
    stubApi({ projects: THREE, issues: { atelier: [], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(DEMO, global)(asked) });
    const { user, router, queryClient } = renderApp('/');
    await user.click(within(rows(await queueRegion())[4]!).getByRole('link', { name: 'Titre de ri-03' }));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row')).toBe('rivage/ri-03'));

    // L'utilisateur clique dans le vide : plus rien n'a le focus. Puis la file devient indisponible et revient, sans qu'on quitte l'entrée.
    (document.activeElement as HTMLElement).blur();
    global = { observed: 0, capacity: 5, state: 'unknown', counted: 0, unreadable: 3 };
    await act(() => queryClient.invalidateQueries());
    const intro = await band();
    await waitFor(() => expect(text(intro)).toContain('File de décisions indisponible'));
    global = OVER;
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(rows(screen.getByRole('region', { name: 'À vous de décider' }))).toHaveLength(6));
    await act(async () => undefined);

    expect(document.activeElement?.closest('[data-queue-row]') ?? null).toBeNull();
  });

  it('« Retour » du navigateur ramène aussi à la ligne ; si elle a disparu entre-temps, au titre de la file', async () => {
    let items = DEMO;
    stubApi({ projects: THREE, issues: { atelier: [issue({ id: 'at-12', title: 'Titre de at-12' })], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(items, OVER)(asked) });
    const { user, router, queryClient } = renderApp('/');
    const region = await queueRegion();

    await user.click(within(rows(region)[0]!).getByRole('link', { name: 'Ouvrir le ticket' }));
    await screen.findByRole('dialog');
    items = DEMO.slice(1); // at-12 a reçu sa Décision pendant qu'on lisait son Panneau
    await queryClient.invalidateQueries();
    await act(() => router.navigate(-1));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('À vous de décider'));
  });

  it('« Tout vu » ne retire pas une demande non résolue, et un rechargement ne déplace pas la Dernière visite', async () => {
    serve();
    const { user, unmount } = renderApp('/');
    const region = await queueRegion();
    expect(localStorage.getItem(LAST_VISIT_KEY)).toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Tout vu' }));
    await waitFor(() => expect(localStorage.getItem(LAST_VISIT_KEY)).not.toBeNull());
    const marked = localStorage.getItem(LAST_VISIT_KEY);
    expect(rows(region)).toHaveLength(6);
    unmount();

    renderApp('/');
    expect(rows(await queueRegion())).toHaveLength(6);
    expect(localStorage.getItem(LAST_VISIT_KEY)).toBe(marked);
  });
});

describe('les textes difficiles (A18)', () => {
  it('un titre fait d’espaces s’écrit « Sans titre », un nom de Projet long passe à la ligne, et rien ne se dit par la seule couleur', async () => {
    const long = 'un-projet-au-nom-tres-long-qui-ne-tient-pas-sur-un-telephone-de-trois-cent-soixante-quinze-pixels';
    serve({
      projects: { projects: [project('atelier', 'ok', long), project('rivage'), project('colline')], ignored: [] },
      items: [request('atelier', 'at-12', 26, { ticket: { id: 'at-12', title: '   ', type: 'bug', priority: 0 } })],
      global: { observed: 1, capacity: 5, state: 'under', counted: 3, unreadable: 0 },
    });
    renderApp('/');

    const [row] = rows(await queueRegion());
    expect(within(row!).getByRole('heading', { level: 3, name: /Sans titre/ })).toBeTruthy();
    expect(within(row!).getByRole('link', { name: 'Ouvrir le ticket' }).getAttribute('href')).toBe('/p/atelier/t/at-12');
    expect(text(row!)).toContain(long);
    expect(text(row!)).toContain('À valider depuis 1,1 j, soit plus de 24 h'); // la marque est un texte, pas une couleur
    expect(row!.querySelector('.wrap-anywhere')).not.toBeNull();
  });

  it('se dit en anglais, avec les termes du glossaire', async () => {
    setBrowserLanguages(['en-US']);
    serve({ items: [request('atelier', 'at-12', 26, { writtenIntent: 'unknown' })], global: OVER });
    renderApp('/', { languageSwitch: true });

    const region = await screen.findByRole('region', { name: 'Yours to decide' });
    const intro = document.querySelector('[data-brief]')!;
    expect(text(intro)).toContain('6 tickets await your validation, 1 of them for over 24 hours, with a decision capacity of 5');
    expect(text(intro)).toContain('Decision capacity exceeded');
    expect(text(region)).toContain('Awaiting validation for 1.1 d, over 24 hours');
    expect(text(region)).toContain('Written intent unknown');
    expect(text(region)).toContain('In integration observed');
    expect(await screen.findByRole('region', { name: 'Since your last visit' })).toBeTruthy();
  });
});

describe('le contenu de la demande dans la carte et dans chaque ligne (ADR 0020)', () => {
  const structured = {
    source: 'structured', question: 'Quels lots contrôler ?', requestedAt: '2026-12-12T08:15:00Z', optionCount: 3,
    recommendation: { label: 'Les lots incomplets', reason: 'Ils partent en dernier.' },
  } as const;
  const reason = { source: 'barrier', id: 'at-20', question: 'Retenir <B> ou C ?', requestedAt: '2026-12-13T08:15:00Z' } as const;
  const contents = (decision: DecisionQueueItem['decision']) => ['at-12', 'at-13'].map((id, index) => request('atelier', id, 2 - index, { decision }));

  it.each([
    ['fr-FR', 'Demande structurée', 'Option recommandée'],
    ['en-US', 'Structured request', 'Recommended option'],
  ])('montre la question, le nombre de choix, la recommandation et sa raison avant toute ouverture (%s)', async (locale, source, recommended) => {
    setBrowserLanguages([locale]);
    serve({ items: contents(structured) });
    const { router } = renderApp('/', { languageSwitch: true });
    for (const path of ['/', '/p/atelier/signals']) {
      if (path !== '/') await act(() => router.navigate(path));
      const rendered = await screen.findAllByText(structured.question);
      expect(rendered).toHaveLength(2);
      for (const question of rendered) {
        const row = question.closest<HTMLElement>('[data-queue-row]')!;
        const { label, reason } = structured.recommendation;
        for (const word of [source, '3 options', recommended, `${label} — ${reason}`]) {
          expect(text(row)).toContain(word);
        }
        expect(text(row)).not.toMatch(/non renseignée|not provided/);
        expect(question.closest('details, a, button')).toBeNull();
        expect(row.querySelector('time[datetime="2026-12-12T08:15:00Z"]')?.textContent).toContain('09:15');
      }
    }
  });

  it.each([
    ['fr-FR', 'Raison de la Barrière humaine', '13 déc. 2026, 09:15'],
    ['en-US', 'Human Barrier reason', 'Dec 13, 2026, 09:15'],
  ])('date la raison brute sans déduire un choix ni doubler une date déjà visible (%s)', async (locale, source, instant) => {
    setBrowserLanguages([locale]);
    const items = contents(reason);
    items[0]!.gate = { id: reason.id, askedAt: reason.requestedAt, validationSince: items[0]!.since };
    items[0]!.since = reason.requestedAt;
    serve({ items });
    renderApp('/', { languageSwitch: true });
    const rendered = await screen.findAllByText(reason.question);
    expect(rendered).toHaveLength(2);
    for (const line of rendered) {
      expect(line.querySelector('b')).toBeNull();
      const row = line.closest('[data-queue-row]')!;
      expect(text(row)).toContain(source);
      expect(text(row)).not.toMatch(/option|recommand/i);
      expect(text(row)).toContain(instant);
      expect(text(row).match(/13 déc\.|Dec 13/g)).toHaveLength(1);
    }
  });

  it('distingue dans la File du Projet deux questions posées le même jour à un an d’écart', async () => {
    const askedAt = '2025-12-13T08:15:00Z';
    const item = request('atelier', 'at-12', (NOW.getTime() - Date.parse(askedAt)) / HOUR, {
      gate: { id: 'at-19', askedAt, validationSince: '2026-12-14T06:00:00Z' },
      decision: reason,
    });
    serve({ items: [item] });
    renderApp('/p/atelier/signals');

    const [row] = rows(await projectQueue());
    const first = within(row!).getByText('Question posée le 13 déc. 2025, 09:15', { selector: 'time' });
    expect(first.getAttribute('datetime')).toBe(askedAt);
    expect(first.hasAttribute('title')).toBe(false);
    expect(text(row!)).toContain('Raison de la Barrière humaine at-20 · 13 déc. 2026, 09:15');
    expect(await faultsOf(first, { within: row!, viewport: 375 })).toEqual([]);
  });

  it.each([['fr-FR', 'Demande illisible', 'Question non renseignée'], ['en-US', 'Unreadable request', 'Question not provided']])('distingue l’erreur de l’absence (%s)', async (locale, invalid, missing) => {
    setBrowserLanguages([locale]);
    const items = contents({ source: 'invalid' });
    items[1]!.decision = undefined;
    serve({ items });
    renderApp('/', { languageSwitch: true });
    expect(await screen.findByText(invalid)).toBeTruthy();
    expect(screen.getByText(missing)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Titre de at-13' })).toBeTruthy();
  });

  it('laisse passer à la ligne tous les textes longs à 375 px', async () => {
    const question = 'Q'.repeat(2048);
    const recommendation = { label: 'L'.repeat(2048), reason: 'R'.repeat(2048) };
    serve({ items: contents({ ...structured, question, recommendation }) });
    renderApp('/');
    for (const row of rows(await queueRegion())) {
      for (const value of [question, recommendation.label, recommendation.reason]) {
        expect(await faultsOf(within(row).getByText(value), { within: row, viewport: 375 })).toEqual([]);
      }
    }
  });
});

describe('une attente qui part d’une Barrière humaine (bdesk-3e9.12)', () => {
  /**
   * rivage-17 : la question (la Barrière rivage-18) posée le 2 décembre ; l'attente, bornée à une sortie d'À valider, part d'il y a 200 h, le 6 ; À valider depuis
   * le 12. at-12 : la question posée il y a 100 h, le 10 décembre, d'où part l'attente ; À valider depuis le 13. at-13, sans Barrière, À valider depuis 2 h.
   */
  const ITEMS = [
    request('rivage', 'rivage-17', 200, { gate: { id: 'rivage-18', askedAt: '2026-12-02T09:00:00.000Z', validationSince: '2026-12-12T12:00:00.000Z' } }),
    request('atelier', 'at-12', 100, { gate: { id: 'at-20', askedAt: '2026-12-10T08:00:00.000Z', validationSince: '2026-12-13T12:00:00.000Z' } }),
    request('atelier', 'at-13', 2),
  ];
  const UNDER: DecisionLoad = { observed: 3, capacity: 5, state: 'under', counted: 3, unreadable: 0 };

  it('la carte du Brief et les lignes disent « Vous attend » depuis le début de l’attente, l’instant de la question et le jour du passage À valider, et mènent à la Barrière', async () => {
    serve({ items: ITEMS, global: UNDER });
    renderApp('/');

    const [card, row, plain] = rows(await queueRegion());
    expect(text(card!)).toContain('Vous attend depuis 8,3 j, soit plus de 24 h');
    expect(card!.querySelector('time')?.title).toMatch(/^Vous attend depuis plus de 24 h · /);
    // Bornée, l'attente part du 6 ; la question, elle, date du jour de la Barrière, comme sous « Questions bloquantes » (relecture 1, constat B).
    expect(text(card!)).toContain('Question posée le 2 déc. 2026, 10:00 · À valider depuis le 12 déc. · Barrière rivage-18');
    expect(text(card!)).not.toContain('Question posée le 6 déc.');
    expect(text(card!)).not.toContain('À valider depuis 8,3 j');
    expect(within(card!).getByRole('link', { name: 'Barrière rivage-18' }).getAttribute('href')).toBe('/p/rivage/t/rivage-18');
    expect(text(row!)).toContain('Vous attend depuis 4,2 j, soit plus de 24 h');
    expect(text(row!)).toContain('Question posée le 10 déc. 2026, 09:00 · À valider depuis le 13 déc. · Barrière at-20');
    expect(within(row!).getByRole('link', { name: 'Barrière at-20' }).getAttribute('href')).toBe('/p/atelier/t/at-20');
    // Sans Barrière, rien ne change.
    expect(text(plain!)).toContain('À valider depuis 2 h');
    expect(text(plain!)).not.toMatch(/Question posée|Vous attend/);
    expect(within(plain!).queryByRole('link', { name: /Barrière/ })).toBeNull();
    // La plus ancienne attente, dans « Votre attention », est la même que celle de la carte.
    expect(text(await screen.findByRole('region', { name: 'Votre attention' }))).toContain('La plus ancienne attend depuis 8,3 j.');
  });

  it('se dit en anglais, sans le mot de l’outil', async () => {
    setBrowserLanguages(['en-US']);
    serve({ items: ITEMS, global: UNDER });
    renderApp('/', { languageSwitch: true });

    const [card, , plain] = rows(await screen.findByRole('region', { name: 'Yours to decide' }));
    expect(text(card!)).toContain('Awaiting you for 8.3 d, over 24 hours');
    expect(text(card!)).toContain('Question asked on Dec 2, 2026, 10:00 · awaiting validation since Dec 12 · Barrier rivage-18');
    expect(within(card!).getByRole('link', { name: 'Barrier rivage-18' }).getAttribute('href')).toBe('/p/rivage/t/rivage-18');
    expect(text(plain!)).toContain('Awaiting validation for 2');
    expect(text(plain!)).not.toMatch(/Question asked|Awaiting you/);
  });

  // Le lien de la Barrière précède celui du ticket, dans la carte comme dans la ligne : le retour vise le lien du ticket quitté (relecture 1, constat C).
  const GATED = [
    request('atelier', 'at-12', 30, { gate: { id: 'at-20', askedAt: '2026-12-13T06:00:00.000Z', validationSince: '2026-12-14T06:00:00.000Z' } }),
    request('atelier', 'at-13', 26, { gate: { id: 'at-21', askedAt: '2026-12-13T10:00:00.000Z', validationSince: '2026-12-14T08:00:00.000Z' } }),
  ];
  const TWO: DecisionLoad = { observed: 2, capacity: 5, state: 'under', counted: 3, unreadable: 0 };
  const focusedRow = () => document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row');

  it('« Précédent » ou la fermeture du Panneau rendent le focus au lien du ticket quitté, pas à celui de la Barrière : le titre de la ligne, « Ouvrir le ticket » de la carte', async () => {
    serve({ items: GATED, global: TWO });
    const { user, router } = renderApp('/');

    await user.click(within(rows(await queueRegion())[1]!).getByRole('link', { name: 'Titre de at-13' }));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(focusedRow()).toBe('atelier/at-13'));
    expect(document.activeElement?.textContent).toBe('Titre de at-13');

    await user.click(within(rows(await queueRegion())[0]!).getByRole('link', { name: 'Ouvrir le ticket' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Fermer le panneau' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(focusedRow()).toBe('atelier/at-12'));
    expect(document.activeElement?.textContent).toBe('Ouvrir le ticket');
  });

  it('une ligne qui devient la carte pendant que son titre a le focus le garde sur son lien du ticket, « Ouvrir le ticket », pas sur la Barrière', async () => {
    let items = GATED;
    stubApi({ projects: THREE, issues: { atelier: [], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(items, TWO)(asked) });
    const { queryClient } = renderApp('/');
    within(rows(await queueRegion())[1]!).getByRole('link', { name: 'Titre de at-13' }).focus();

    items = GATED.slice(1); // at-12 a reçu sa Décision : at-13 monte en carte
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(focusedRow()).toBe('atelier/at-13'));
    expect(document.activeElement?.textContent).toBe('Ouvrir le ticket');
  });
});

describe('lecture partielle, Projets illisibles et demandes sans ligne (bdesk-3e9.6, relecture 1)', () => {
  const read = (counted: number, unreadable: number, observed = 0): DecisionLoad => ({ observed, capacity: 5, state: observed > 5 ? 'over' : 'unknown', counted, unreadable });

  it('W1 : sur l’accueil, le seul Projet qui portait la file illisible, l’en-tête dit ce qui a été lu, l’état inconnu et le Projet qui manque ; jamais « Rien à regarder »', async () => {
    serve({ projects: { projects: [project('colline'), project('atelier', 'unreadable')], ignored: [] }, items: [], eligible: [], global: read(1, 1) });
    renderApp('/');

    const region = await band();
    expect(text(region)).toContain('Aucune validation dans les Projets lus, pour une capacité de 5');
    expect(text(region)).toContain('État inconnu');
    expect(text(region)).toContain('Un Projet est illisible.');
    expect(text(region)).not.toMatch(/Au moins 0|Aucune validation en attente/);
    expect(document.querySelector('[data-decision-load="unknown"]')).not.toBeNull();
    expect(await screen.findByRole('status', { name: 'Aucun Signal dans les Projets lus' })).toBeTruthy();
    expect(screen.queryByText(/Rien à regarder/)).toBeNull();
  });

  it('W1 : « Actualiser » pressé quand la relecture retire la file : le bouton du Brief reste en place et garde le focus', async () => {
    let eligible = ['atelier', 'rivage'];
    let items = DEMO;
    let global = OVER;
    stubApi({ projects: THREE, issues: { atelier: [], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(items, global, eligible)(asked) });
    const { user } = renderApp('/');
    const region = await band();
    await queueRegion();

    eligible = [];
    items = [];
    global = { observed: 0, capacity: 5, state: 'under', counted: 3, unreadable: 0 };
    await user.click(within(region).getByRole('button', { name: 'Actualiser' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull());
    expect(document.activeElement).toBe(within(region).getByRole('button', { name: 'Actualiser' }));
  });

  it('W1 : une relecture qui rend la file indisponible pendant que le lien de la carte a le focus le rend au titre de la page', async () => {
    let items = DEMO;
    let global = OVER;
    stubApi({ projects: THREE, issues: { atelier: [], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(items, global)(asked) });
    const { queryClient } = renderApp('/');
    const region = await queueRegion();
    within(rows(region)[0]!).getByRole('link', { name: 'Ouvrir le ticket' }).focus();

    items = [];
    global = read(0, 3);
    await act(() => queryClient.invalidateQueries());

    const intro = await band();
    await waitFor(() => expect(text(intro)).toContain('File de décisions indisponible : aucun Projet n’a pu être lu.'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'À regarder' })));
  });

  it('W2 : sous une file qui porte des Validations qui attendent et la Porte humaine saturée, l’avis dit « Aucun autre Signal »', async () => {
    const waiting = (item: DecisionQueueItem): ApiSignal => ({ kind: 'waitingValidation', project: item.project, ticket: item.ticket, since: item.since, duration: item.duration });
    serve({ signals: { atelier: [waiting(DEMO[0]!)], rivage: [waiting(DEMO[1]!)] } });
    renderApp('/');

    const region = await band();
    expect(text(region)).toContain('Porte humaine saturée');
    expect(await screen.findByRole('status', { name: 'Aucun autre Signal' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Aucun Signal' })).toBeNull();
  });

  it('W2 : sous une file qui n’en porte aucun (ni plus de 24 h, ni saturation), l’avis dit « Aucun Signal »', async () => {
    serve({ items: DEMO.slice(3), global: { observed: 3, capacity: 5, state: 'under', counted: 3, unreadable: 0 } });
    renderApp('/');

    await queueRegion();
    expect(await screen.findByRole('status', { name: 'Aucun Signal' })).toBeTruthy();
  });

  it('W3 : la page d’un Projet dont la lecture échoue dit que ce Projet n’a pas pu être lu, le compte de tous les Projets et la saturation certaine', async () => {
    stubApi({
      projects: THREE,
      issues: { atelier: [], rivage: [], colline: [] },
      signals: { colline: httpFailure(503, { message: 'Base Dolt verrouillée par un autre processus' }) },
      decisionQueue: () => ({ items: [], undetailed: 0, eligible: [], global: read(2, 1, 6) }),
    });
    renderApp('/p/colline/signals');

    const region = await projectQueue();
    expect(text(region)).toContain('Ce Projet n’a pas pu être lu en entier.');
    expect(text(region)).toContain('Tous Projets : Au moins 6 validations pour une capacité de 5');
    expect(text(region)).toContain('Porte humaine saturée');
    expect(await screen.findByRole('status', { name: 'Signaux indisponibles' })).toBeTruthy();
    expect(text(screen.getByRole('main'))).not.toMatch(/aucun Projet n’a pu être lu/i);
  });

  it('W3 : « indisponible » seulement quand aucun compte n’a pu être établi, sur la page d’un Projet comme sur l’accueil', async () => {
    stubApi({
      projects: THREE,
      issues: { atelier: [], rivage: [], colline: [] },
      signals: { colline: httpFailure(503, { message: 'Base Dolt verrouillée par un autre processus' }) },
      decisionQueue: () => ({ items: [], undetailed: 0, eligible: [], global: read(0, 3) }),
    });
    renderApp('/p/colline/signals');

    const region = await projectQueue();
    expect(text(region)).toContain('File de décisions indisponible : aucun Projet n’a pu être lu.');
    expect(text(region)).not.toMatch(/validation/);
  });

  it('S1 : des demandes comptées sans ligne sont dites en toutes lettres, sur l’accueil comme sur la page de leur Projet, jamais « Aucune validation en attente »', async () => {
    // L'historique de colline ne se lit pas, ses tickets si : ses deux demandes sont comptées par son résumé, sans ligne.
    const global: DecisionLoad = { observed: 6, capacity: 5, state: 'over', counted: 3, unreadable: 0 };
    stubApi({
      projects: THREE,
      issues: { atelier: [], rivage: [], colline: [] },
      signals: { colline: httpFailure(503, { message: 'La lecture a dépassé 60 s' }) },
      decisionQueue: (asked) =>
        asked.length === 0 ? { items: DEMO.slice(0, 4), undetailed: 2, eligible: ['atelier', 'rivage'], global } : { items: [], undetailed: 2, eligible: [], global },
    });
    const home = renderApp('/');

    const region = await band();
    expect(text(region)).toContain('6 validations vous attendent, dont au moins 2 depuis plus de 24 h, pour une capacité de 5');
    expect(text(region)).toContain('2 demandes comptées ne sont pas détaillées : leur Projet n’a pas pu être lu en entier.');
    expect(rows(await queueRegion())).toHaveLength(4);
    home.unmount();

    renderApp('/p/colline/signals');
    const own = await projectQueue();
    expect(text(own)).toContain('2 demandes comptées ne sont pas détaillées : leur Projet n’a pas pu être lu en entier.');
    expect(text(own)).toContain('Tous Projets : 6 validations pour une capacité de 5');
    expect(text(own)).not.toMatch(/Aucune validation/);
  });

  it('S1 : sur l’accueil, des demandes comptées et aucune ligne : la file est là, et ne se dit pas vide', async () => {
    stubApi({
      projects: THREE,
      issues: { atelier: [], rivage: [], colline: [] },
      signals: { atelier: httpFailure(503, { message: 'La lecture a dépassé 60 s' }) },
      decisionQueue: () => ({ items: [], undetailed: 1, eligible: [], global: { observed: 1, capacity: 5, state: 'under', counted: 3, unreadable: 0 } }),
    });
    renderApp('/');

    const region = await band();
    expect(text(region)).toContain('Une demande comptée n’est pas détaillée : son Projet n’a pas pu être lu en entier.');
    expect(text(region)).not.toContain('Aucune validation en attente');
  });

  it('W4 : la description de la page d’un Projet est courte et ne range plus les Validations qui attendent parmi ses Signaux', async () => {
    serve();
    renderApp('/p/atelier/signals');

    const description = await screen.findByText(/^Ce qui attend votre décision, puis ce qui mérite d’être regardé maintenant, dans .+\.$/);
    expect(text(description)).not.toMatch(/Validations qui attendent|Dérives/);
  });

  it('W9 : dit le type de chaque demande en toutes lettres, pas seulement par son pictogramme', async () => {
    serve({ items: [request('atelier', 'at-12', 2, { ticket: { id: 'at-12', title: 'Titre de at-12', type: 'feature', priority: 2 } })], global: { observed: 1, capacity: 5, state: 'under', counted: 3, unreadable: 0 } });
    renderApp('/');

    const [row] = rows(await queueRegion());
    expect(text(within(row!).getByRole('heading', { level: 3 }))).toBe('Fonctionnalité Titre de at-12');
  });
});

describe('lecture partielle : l’icône de l’avis (bdesk-3e9.6, relecture 2)', () => {
  const icon = (notice: HTMLElement) => [...(notice.querySelector('svg')?.classList ?? [])].find((name) => name.startsWith('lucide-'));
  const partial = () =>
    serve({ projects: { projects: [...THREE.projects, project('brume', 'unreadable')], ignored: [] }, items: DEMO.slice(0, 4), global: { observed: 4, capacity: 5, state: 'unknown', counted: 3, unreadable: 1 } });

  it('H : la page d’un Projet lu en entier, sans file, quand le compte d’un autre manque : « Aucun Signal dans ce Projet », avec l’icône de réussite', async () => {
    partial();
    renderApp('/p/colline/signals');

    const notice = await screen.findByRole('status', { name: 'Aucun Signal dans ce Projet' });
    expect(icon(notice)).toBe('lucide-circle-check');
    expect(screen.queryByRole('region', { name: 'File de décisions' })).toBeNull();
  });

  it('H : sur l’accueil, « Aucun Signal dans les Projets lus » garde l’icône d’alerte, sous l’avis qui dit le Projet illisible', async () => {
    partial();
    renderApp('/');

    const notice = await screen.findByRole('status', { name: /^Aucun (autre )?Signal dans les Projets lus$/ });
    expect(icon(notice)).toBe('lucide-circle-alert');
    expect(text(screen.getByRole('main'))).toContain('brume');
  });
});
