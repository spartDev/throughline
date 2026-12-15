import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiSignal, DecisionLoad, DecisionQueue, DecisionQueueItem, Project, ProjectsResponse } from '../data/types';
import { LAST_VISIT_KEY } from '../lib/lastVisit';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue } from '../test/fixtures';
import { setBrowserLanguages } from '../test/languages';
import { failRequests, renderApp, stubApi } from '../test/render';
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
const OVER: DecisionLoad = { observed: 6, capacity: 5, state: 'over', unreadable: 0 };

/** La file que le faux serveur rend, comme le vrai : seules les demandes des Projets demandés, et le compte de tous. */
const queueOf =
  (items: DecisionQueueItem[], global: DecisionLoad, eligible = ['atelier', 'rivage']) =>
  (asked: string[]): DecisionQueue => ({
    items: items.filter((item) => asked.length === 0 || asked.includes(item.project)),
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
});

const queueRegion = () => screen.findByRole('region', { name: 'File de décisions' });
const rows = (region: HTMLElement) => within(within(region).getByRole('list', { name: /^Demandes/ })).getAllByRole('listitem');

describe('l’accueil : la File de décisions en tête', () => {
  it('dit le compte de tous les Projets contre la capacité, et ses demandes de la plus ancienne à la plus récente, la marque sur les seules de plus de 24 h', async () => {
    serve();
    renderApp('/');

    const region = await queueRegion();
    expect(text(region)).toContain('Tous Projets : 6 validations pour une capacité de 5');
    expect(text(region)).toContain('Porte humaine saturée');
    expect(text(region)).toMatch(/Calculée le 14 déc\. 2026, 13:00/);
    expect(rows(region).map((row) => row.getAttribute('data-queue-row'))).toEqual([
      'atelier/at-12',
      'rivage/ri-01',
      'atelier/at-13',
      'rivage/ri-02',
      'rivage/ri-03',
      'rivage/ri-04',
    ]);
    const marked = rows(region).filter((row) => text(row).includes('À valider depuis plus de 24 h'));
    expect(marked.map((row) => row.getAttribute('data-queue-row'))).toEqual(['atelier/at-12', 'rivage/ri-01']);
    expect(within(rows(region)[0]!).getByRole('link', { name: 'Titre de at-12' }).getAttribute('href')).toBe('/p/atelier/t/at-12');
    expect(text(rows(region)[0]!)).toMatch(/atelier\s*·\s*À valider depuis 1,1 j/);
  });

  it('vient avant les Questions bloquantes, puis « Depuis votre dernière visite », puis les Signaux, et la Validation qui attend n’a pas de groupe', async () => {
    const waiting: ApiSignal = { kind: 'waitingValidation', project: 'atelier', ticket: DEMO[0]!.ticket, since: DEMO[0]!.since, duration: 26 * HOUR };
    const drift: ApiSignal = { kind: 'drift', project: 'atelier', ticket: DEMO[0]!.ticket, cycleTime: 9 * 24 * HOUR, reference: 4 * 24 * HOUR, scope: 'type' };
    stubApi({
      projects: THREE,
      issues: { atelier: [issue({ id: 'g-1', title: 'Gate: human', type: 'gate', gate: { awaits: 'human' } }), issue({ id: 'at-1', title: 'Retenu', blockedBy: ['g-1'] })], rivage: [], colline: [] },
      signals: { atelier: [drift, waiting] },
      decisionQueue: queueOf([request('atelier', 'at-12', 26, { signals: ['drift'] })], { observed: 1, capacity: 5, state: 'under', unreadable: 0 }),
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
      global: { observed: 2, capacity: 5, state: 'under', unreadable: 0 },
    });
    renderApp('/');

    const [first, second] = rows(await queueRegion());
    expect(text(first!)).toContain('Intention écrite inconnue · Aucun Tour de relecture · Aucun Retour · Passage En intégration non observé');
    expect(text(second!)).toContain('Sans Intention écrite · 2 Tours de relecture · Retours : 1 de relecture, 2 de validation · Passage En intégration observé · Aussi : En Blocage, Boucle de Retours');
  });

  it('A13 : un Projet illisible, 4 validations vues : « au moins », état inconnu, jamais « Aucune validation » ni verdict rassurant', async () => {
    serve({
      projects: { projects: [...THREE.projects, project('brume', 'unreadable')], ignored: [] },
      items: DEMO.slice(0, 4),
      global: { observed: 4, capacity: 5, state: 'unknown', unreadable: 1 },
    });
    renderApp('/');

    const region = await queueRegion();
    expect(text(region)).toContain('Tous Projets : Au moins 4 validations pour une capacité de 5');
    expect(text(region)).toContain('État inconnu');
    expect(text(region)).toContain('Un Projet est illisible.');
    expect(text(region)).not.toMatch(/Sous la capacité|À capacité|Aucune validation/);
  });

  it('A13 : un Projet illisible, 6 validations vues : le dépassement est certain, la couverture partielle dite', async () => {
    serve({ projects: { projects: [...THREE.projects, project('brume', 'unreadable')], ignored: [] }, global: { observed: 6, capacity: 5, state: 'over', unreadable: 1 } });
    renderApp('/');

    const region = await queueRegion();
    expect(text(region)).toContain('Tous Projets : Au moins 6 validations pour une capacité de 5');
    expect(text(region)).toContain('Porte humaine saturée');
    expect(text(region)).toContain('Un Projet est illisible.');
  });

  it('A03 : 5 pour 5, à capacité : pas de saturation', async () => {
    serve({ items: DEMO.slice(0, 5), global: { observed: 5, capacity: 5, state: 'at', unreadable: 0 } });
    renderApp('/');

    const region = await queueRegion();
    expect(text(region)).toContain('Tous Projets : 5 validations pour une capacité de 5');
    expect(text(region)).toContain('À capacité');
    expect(text(region)).not.toContain('Porte humaine saturée');
  });

  it('A14 : file réellement vide et mesurée, aucun Projet suivi, tous illisibles : trois restitutions distinctes, aucun faux zéro', async () => {
    serve({ items: [], global: { observed: 0, capacity: 5, state: 'under', unreadable: 0 } });
    const empty = renderApp('/');
    const region = await queueRegion();
    expect(text(region)).toContain('Aucune validation en attente');
    expect(text(region)).toContain('Tous Projets : 0 validation pour une capacité de 5');
    empty.unmount();

    serve({ projects: { projects: [], ignored: [] } });
    const none = renderApp('/');
    expect(await screen.findByText('Aucun Projet trouvé')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'File de décisions' })).toBeNull();
    none.unmount();

    serve({ projects: { projects: [project('atelier', 'unreadable'), project('rivage', 'unreadable')], ignored: [] }, items: [], global: { observed: 0, capacity: 5, state: 'unknown', unreadable: 2 } });
    renderApp('/');
    const unavailable = await queueRegion();
    expect(text(unavailable)).toContain('File de décisions indisponible : aucun Projet n’a pu être lu.');
    expect(within(unavailable).getByRole('button', { name: 'Actualiser' })).toBeTruthy();
    expect(text(unavailable)).not.toMatch(/0 validation|Aucune validation/);
    expect(await screen.findByRole('status', { name: 'Signaux indisponibles' })).toBeTruthy();
    expect(screen.queryByText(/Rien à regarder/)).toBeNull();
  });

  it('aucun Projet n’a À valider : la page d’aujourd’hui, sans file', async () => {
    serve({ items: [], eligible: [], global: { observed: 0, capacity: 5, state: 'under', unreadable: 0 } });
    renderApp('/');

    expect(await screen.findByRole('status', { name: 'Rien à regarder' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'File de décisions' })).toBeNull();
  });
});

describe('la page « À regarder » d’un Projet', () => {
  it('A04 : ses seules lignes, son compte, et à côté la charge de tous les Projets nommée comme telle, jamais « 2 / 5 »', async () => {
    const fetchMock = serve();
    renderApp('/p/atelier/signals');

    const region = await queueRegion();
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
    serve({ global: { observed: 5, capacity: 5, state: 'at', unreadable: 0 } });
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
    const region = await queueRegion();
    expect(text(region)).toContain('Porte humaine saturée');

    global = { observed: 5, capacity: 5, state: 'at', unreadable: 0 };
    items = DEMO.slice(0, 5);
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
    await user.click(within(region).getByRole('button', { name: 'Actualiser' }));

    await waitFor(() => expect(text(region)).toContain('Tous Projets : 5 validations pour une capacité de 5'));
    expect(text(region)).not.toContain('Porte humaine saturée');
    expect(text(region)).toMatch(/Calculée le 14 déc\. 2026, 13:05/);
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('include=decisionQueue')).length).toBeGreaterThanOrEqual(2);
  });

  it('une relecture qui échoue garde le calcul d’avant et le dit, avec de quoi actualiser', async () => {
    const fetchMock = serve();
    const { user } = renderApp('/');
    const region = await queueRegion();

    failRequests(fetchMock, (url) => url.startsWith('/api/signals'));
    await user.click(within(region).getByRole('button', { name: 'Actualiser' }));

    await waitFor(() => expect(text(region)).toContain('Données du dernier calcul : l’actualisation a échoué.'));
    expect(rows(region)).toHaveLength(6);
  });
});

describe('le trajet accueil → ticket → retour (A17)', () => {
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

  it('« Retour » du navigateur ramène aussi à la ligne ; si elle a disparu entre-temps, au titre de la file', async () => {
    let items = DEMO;
    stubApi({ projects: THREE, issues: { atelier: [issue({ id: 'at-12', title: 'Titre de at-12' })], rivage: [], colline: [] }, decisionQueue: (asked) => queueOf(items, OVER)(asked) });
    const { user, router, queryClient } = renderApp('/');
    const region = await queueRegion();

    await user.click(within(rows(region)[0]!).getByRole('link', { name: 'Titre de at-12' }));
    await screen.findByRole('dialog');
    items = DEMO.slice(1); // at-12 a reçu sa Décision pendant qu'on lisait son Panneau
    await queryClient.invalidateQueries();
    await act(() => router.navigate(-1));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('File de décisions'));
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
      global: { observed: 1, capacity: 5, state: 'under', unreadable: 0 },
    });
    renderApp('/');

    const [row] = rows(await queueRegion());
    expect(within(row!).getByRole('link', { name: 'Sans titre' })).toBeTruthy();
    expect(text(row!)).toContain(long);
    expect(text(row!)).toContain('À valider depuis plus de 24 h'); // la marque est un texte, pas une couleur
    expect(row!.querySelector('.wrap-anywhere')).not.toBeNull();
  });

  it('se dit en anglais, avec les termes du glossaire', async () => {
    setBrowserLanguages(['en-US']);
    serve({ items: [request('atelier', 'at-12', 26, { writtenIntent: 'unknown' })], global: OVER });
    renderApp('/', { languageSwitch: true });

    const region = await screen.findByRole('region', { name: 'Decision queue' });
    expect(text(region)).toContain('All projects: 6 awaiting validation, capacity 5');
    expect(text(region)).toContain('Decision capacity exceeded');
    expect(text(region)).toContain('Awaiting validation for over 24 hours');
    expect(text(region)).toContain('Written intent unknown');
    expect(text(region)).toContain('In integration observed');
    expect(await screen.findByRole('region', { name: 'Since your last visit' })).toBeTruthy();
  });
});
