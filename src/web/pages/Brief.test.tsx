import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecisionLoad, DecisionQueue, DecisionQueueItem, Project, ProjectsResponse } from '../data/types';
import { plain, shownText, spokenText } from '../metrics/testing';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue } from '../test/fixtures';
import { faultsOf } from '../test/idLayout';
import { setBrowserLanguages } from '../test/languages';
import { failRequests, httpFailure, renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';

/**
 * Le Brief du matin (bdesk-3e9.11, CONTEXT.md) : la présentation de l'accueil. La bande (le titre de la page, le jour, l'instant du calcul, la salutation et la phrase qui dit
 * l'essentiel), la demande la plus ancienne en avant, puis les suivantes. Les données sont celles de la File de décisions (`SignalsResponse.decisionQueue`, testée côté serveur) :
 * ces tests disent ce que l'accueil en écrit, dans chaque état, et ce que la page d'un Projet garde.
 */

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');

const NBSP = /[\u00a0\u202f]/g;
const HOUR = 3_600_000;
/** Lundi 14 décembre 2026, 13:00 à Paris. */
const NOW = new Date('2026-12-14T12:00:00.000Z');
const text = (element: Element) => element.textContent?.replace(NBSP, ' ').replace(/\s+/g, ' ').trim() ?? '';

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
const WITH_UNREADABLE: ProjectsResponse = { projects: [...THREE.projects, project('brume', 'unreadable')], ignored: [] };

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

/** Le jeu de démonstration : at-12 depuis 26 h, ri-01 depuis 24 h et 1 ms, at-13 depuis 24 h pile, puis ri-02, ri-03, ri-04. */
const DEMO: DecisionQueueItem[] = [
  request('atelier', 'at-12', 26),
  request('rivage', 'ri-01', 24 + 1 / HOUR, { waitingValidation: true }),
  request('atelier', 'at-13', 24),
  request('rivage', 'ri-02', 2),
  request('rivage', 'ri-03', 1),
  request('rivage', 'ri-04', 0.75),
];
const load = (observed: number, state: DecisionLoad['state'], unreadable = 0, counted = 3): DecisionLoad => ({ observed, capacity: 5, state, counted, unreadable });
const OVER = load(6, 'over');

const serve = ({
  projects = THREE,
  items = DEMO,
  global = OVER,
  eligible = ['atelier', 'rivage'],
  undetailed = 0,
  gates = false,
}: { projects?: ProjectsResponse; items?: DecisionQueueItem[]; global?: DecisionLoad; eligible?: string[]; undetailed?: number; gates?: boolean } = {}) =>
  stubApi({
    projects,
    issues: {
      atelier: [
        issue({ id: 'at-12', title: 'Titre de at-12', status: 'awaiting_human' }),
        issue({ id: 'at-13', title: 'Titre de at-13', status: 'awaiting_human' }),
        ...(gates ? [issue({ id: 'g-1', title: 'Gate: human', type: 'gate', gate: { awaits: 'human', reason: 'Valider la maquette' } }), issue({ id: 'at-01', title: 'Retenu', blockedBy: ['g-1'] })] : []),
      ],
      rivage: [],
      colline: [],
    },
    decisionQueue: (asked): DecisionQueue => ({
      items: items.filter((item) => asked.length === 0 || asked.includes(item.project)),
      undetailed,
      eligible: eligible.filter((id) => asked.length === 0 || asked.includes(id)),
      global,
    }),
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

/** Le titre de la page ; son nom accessible dit où l'on est, sa description est la phrase du Brief. */
const pageTitle = () => screen.findByRole('heading', { level: 1, name: 'À regarder' });
const band = () => document.querySelector('[data-brief]') as HTMLElement;
/** La phrase du Brief, telle qu'un lecteur d'écran l'entend avec le titre de la page. */
const summary = async () => {
  const title = await pageTitle();
  const ids = title.getAttribute('aria-describedby') ?? '';
  return ids
    .split(' ')
    .map((id) => text(document.getElementById(id) as HTMLElement))
    .join(' ');
};
const decide = () => screen.findByRole('region', { name: 'À vous de décider' });
// Les demandes, dans l'ordre de lecture, y compris celles de la suite dépliable (mais pas les pièces de la carte).
const rows = (region: HTMLElement) => Array.from(region.querySelectorAll<HTMLElement>('[data-queue-row]'));
const featured = (region: HTMLElement) => region.querySelector('[data-featured]') as HTMLElement;

describe('la bande du Brief', () => {
  it('nomme la page « À regarder » par son premier titre, lui rattache la phrase du Brief, salue, date le jour et dit l’instant du calcul', async () => {
    serve();
    renderApp('/');

    const title = await pageTitle();
    await waitFor(async () => expect(await summary()).toBe('6 validations vous attendent, dont 2 depuis plus de 24 h, pour une capacité de 5. Porte humaine saturée'));
    expect(screen.getByRole('main').querySelector('h1, h2')).toBe(title);
    expect(text(band())).toContain('Bonjour');
    expect(text(band())).toContain('lundi 14 décembre');
    expect(text(band())).toContain('calculé à 13:00');
    expect(band().querySelector('time')?.getAttribute('dateTime')).toBe(NOW.toISOString());
    // La salutation n'est pas un titre : le nom de la page reste « À regarder », dans le titre du document aussi.
    expect(screen.queryByRole('heading', { name: /Bonjour/ })).toBeNull();
    expect(document.title).toMatch(/^À regarder/);
  });

  it.each([
    ['2026-12-14T16:59:00.000Z', 'Bonjour'],
    ['2026-12-14T17:00:00.000Z', 'Bonsoir'],
    ['2026-12-14T23:30:00.000Z', 'Bonjour'],
  ])('à %s (UTC), à l’heure de Paris, dit « %s »', async (instant, greeting) => {
    vi.setSystemTime(new Date(instant));
    serve();
    renderApp('/');

    await pageTitle();
    await waitFor(() => expect(text(band())).toContain(greeting));
    expect(text(band())).not.toContain(greeting === 'Bonjour' ? 'Bonsoir' : 'Bonjour');
  });

  it.each([
    ['2026-12-14T16:59:56.000Z', 'Bonjour', 'lundi 14 décembre', 'Bonsoir'],
    ['2026-12-14T22:59:56.000Z', 'Bonsoir', 'mardi 15 décembre', 'Bonjour'],
  ])('franchit le seuil local quatre secondes après l’ouverture à %s, sans relire la file', async (start, before, day, after) => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(start));
    const fetchMock = serve();
    renderApp('/');
    await decide();
    const requests = fetchMock.mock.calls.length;

    act(() => { vi.advanceTimersByTime(3_999); });
    expect(text(band())).toContain(before);
    act(() => { vi.advanceTimersByTime(1); });
    expect(text(band())).toContain(day);
    expect(text(band())).toContain(after);
    expect(band().querySelector('time')?.dateTime).toBe(start);
    expect(fetchMock.mock.calls).toHaveLength(requests);
  });

  it.each([
    ['2026-12-14T16:59:56.000Z', '2026-12-14T17:00:05.000Z', 'lundi 14 décembre', 'Bonsoir'],
    ['2026-12-14T22:59:56.000Z', '2026-12-14T23:00:05.000Z', 'mardi 15 décembre', 'Bonjour'],
  ])('« Actualiser » à la reprise de l’onglet ouvert à %s relit aussi l’heure locale', async (start, end, day, greeting) => {
    vi.setSystemTime(new Date(start));
    serve();
    const { user } = renderApp('/');
    await decide();

    // L'horloge a avancé sans que le minuteur de l'onglet ait tourné.
    vi.setSystemTime(new Date(end));
    await user.click(within(band()).getByRole('button', { name: 'Actualiser' }));
    await waitFor(() => expect(band().querySelector('time')?.dateTime).toBe(end));
    expect(text(band())).toContain(day);
    expect(text(band())).toContain(greeting);
  });

  it('dit la date du calcul quand il n’est pas d’aujourd’hui', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(NOW);
    serve();
    renderApp('/');
    await waitFor(async () => expect(await summary()).toContain('6 validations'));

    // Le lendemain, la page restée ouverte : l'accueil n'est pas relu en direct.
    act(() => vi.setSystemTime(new Date('2026-12-15T07:00:00.000Z')));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(text(band())).toContain('mardi 15 décembre');
    expect(text(band())).toContain('calculé le 14 déc. 2026, 13:00');
    expect(band().querySelector('time')?.dateTime).toBe(NOW.toISOString());
  });

  it('« Actualiser » relit le Brief ; une relecture qui échoue garde le calcul d’avant et le dit, sans seconde région d’annonce', async () => {
    const fetchMock = serve();
    const { user } = renderApp('/');
    await waitFor(async () => expect(await summary()).toContain('6 validations'));

    failRequests(fetchMock, (url) => url.startsWith('/api/signals'));
    await user.click(within(band()).getByRole('button', { name: 'Actualiser' }));

    await waitFor(() => expect(text(band())).toContain('Données du dernier calcul : l’actualisation a échoué.'));
    expect(await summary()).toContain('6 validations');
    expect(rows(await decide())).toHaveLength(6);
    expect(within(band()).queryAllByRole('status')).toEqual([]);
    expect(within(band()).queryAllByRole('alert')).toEqual([]);
  });
});

describe('la phrase du Brief, dans chaque état (B02)', () => {
  const unread = { projects: WITH_UNREADABLE };
  const cases: [string, Parameters<typeof serve>[0], string][] = [
    ['6 dont 2, saturée', {}, '6 validations vous attendent, dont 2 depuis plus de 24 h, pour une capacité de 5. Porte humaine saturée'],
    ['5 à capacité', { items: DEMO.slice(0, 5), global: load(5, 'at') }, '5 validations vous attendent, dont 2 depuis plus de 24 h, pour une capacité de 5. À capacité'],
    [
      '« au moins 4 », état inconnu',
      { ...unread, items: DEMO.slice(0, 4), global: load(4, 'unknown', 1) },
      'Au moins 4 validations vous attendent, dont au moins 2 depuis plus de 24 h, pour une capacité de 5. Un Projet est illisible. État inconnu',
    ],
    [
      '« au moins 6 », saturée',
      { ...unread, global: load(6, 'over', 1) },
      'Au moins 6 validations vous attendent, dont au moins 2 depuis plus de 24 h, pour une capacité de 5. Un Projet est illisible. Porte humaine saturée',
    ],
    [
      'rien vu, lecture partielle',
      { ...unread, items: [], eligible: [], global: load(0, 'unknown', 2, 2) },
      'Aucune validation dans les Projets lus, pour une capacité de 5. 2 Projets sont illisibles. État inconnu',
    ],
    ['vide et mesurée', { items: [], global: load(0, 'under') }, 'Aucune validation ne vous attend.'],
    ['aucun Projet n’a À valider', { items: [], eligible: [], global: load(0, 'under') }, 'Aucun Projet n’utilise le statut « À valider ».'],
    ['une seule demande', { items: [request('rivage', 'ri-02', 2)], global: load(1, 'under') }, '1 validation vous attend, pour une capacité de 5. Sous la capacité'],
    ['une seule demande, de plus de 24 h', { items: [DEMO[0]!], global: load(1, 'under') }, '1 validation vous attend depuis plus de 24 h, pour une capacité de 5. Sous la capacité'],
    ['deux demandes, toutes deux de plus de 24 h', { items: DEMO.slice(0, 2), global: load(2, 'under') }, '2 validations vous attendent, toutes depuis plus de 24 h, pour une capacité de 5. Sous la capacité'],
    ['trois demandes, aucune de plus de 24 h', { items: DEMO.slice(3), global: load(3, 'under') }, '3 validations vous attendent, pour une capacité de 5. Sous la capacité'],
    [
      'des demandes non détaillées',
      { items: DEMO.slice(0, 4), undetailed: 2, global: load(6, 'over') },
      '6 validations vous attendent, dont au moins 2 depuis plus de 24 h, pour une capacité de 5. 2 demandes comptées ne sont pas détaillées : leur Projet n’a pas pu être lu en entier. Porte humaine saturée',
    ],
    [
      'une demande non détaillée, sans ligne',
      { items: [], eligible: [], undetailed: 1, global: load(1, 'under') },
      '1 validation vous attend, pour une capacité de 5. Une demande comptée n’est pas détaillée : son Projet n’a pas pu être lu en entier. Sous la capacité',
    ],
    [
      'tous illisibles',
      { projects: { projects: [project('atelier', 'unreadable'), project('rivage', 'unreadable')], ignored: [] }, items: [], eligible: [], global: load(0, 'unknown', 2, 0) },
      'File de décisions indisponible : aucun Projet n’a pu être lu.',
    ],
  ];

  it('un compte nul tiré du résumé ne prouve pas que le statut n’est pas suivi', async () => {
    stubApi({
      projects: THREE,
      issues: { atelier: [], rivage: [], colline: [] },
      signals: { atelier: httpFailure(503, { message: 'La lecture a dépassé 60 s' }) },
      decisionQueue: () => ({ items: [], undetailed: 0, eligible: [], global: load(0, 'under') }),
    });
    renderApp('/');

    await waitFor(async () => expect(await summary()).toBe('Aucune validation en attente. Le suivi des validations n’a pas pu être vérifié pour tous les Projets.'));
    expect(text(band())).not.toContain('Aucun Projet n’utilise');
  });

  it.each(cases)('%s', async (_case, fixture, expected) => {
    serve(fixture);
    renderApp('/');

    await waitFor(async () => expect(await summary()).toBe(expected));
  });

  const english: [string, Parameters<typeof serve>[0], string][] = [
    ['6, 2 of them overdue', {}, '6 tickets await your validation, 2 of them for over 24 hours, with a decision capacity of 5. Decision capacity exceeded'],
    ['one', { items: [request('rivage', 'ri-02', 2)], global: load(1, 'under') }, '1 ticket awaits your validation, with a decision capacity of 5. Under capacity'],
    ['one, overdue', { items: [DEMO[0]!], global: load(1, 'under') }, '1 ticket has awaited your validation for over 24 hours, with a decision capacity of 5. Under capacity'],
    ['two, both overdue', { items: DEMO.slice(0, 2), global: load(2, 'under') }, '2 tickets await your validation, all for over 24 hours, with a decision capacity of 5. Under capacity'],
    [
      'at least 4',
      { projects: WITH_UNREADABLE, items: DEMO.slice(0, 4), global: load(4, 'unknown', 1) },
      'At least 4 tickets await your validation, at least 2 of them for over 24 hours, with a decision capacity of 5. One project could not be read. State unknown',
    ],
    [
      'none read',
      { projects: WITH_UNREADABLE, items: [], eligible: [], global: load(0, 'unknown', 1) },
      'None awaiting validation in the projects read, capacity 5. One project could not be read. State unknown',
    ],
    ['no eligible project', { items: [], eligible: [], global: load(0, 'under') }, 'No project uses the “Awaiting validation” status.'],
    ['empty and measured', { items: [], global: load(0, 'under') }, 'No ticket awaits your validation.'],
  ];

  it.each(english)('en anglais : %s', async (_case, fixture, expected) => {
    setBrowserLanguages(['en-US']);
    serve(fixture);
    renderApp('/', { languageSwitch: true });

    await screen.findByRole('heading', { level: 1, name: 'Watch list' });
    await waitFor(async () => {
      const title = screen.getByRole('heading', { level: 1, name: 'Watch list' });
      const said = (title.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => text(document.getElementById(id) as HTMLElement))
        .join(' ');
      expect(said).toBe(expected);
    });
  });

  it('la Porte humaine saturée se dit en toutes lettres, pas par la seule couleur', async () => {
    serve();
    renderApp('/');

    await waitFor(() => expect(document.querySelector('[data-decision-load="over"]')).not.toBeNull());
    expect(text(document.querySelector('[data-decision-load="over"]') as HTMLElement)).toBe('Porte humaine saturée');
  });
});

describe('la demande mise en avant et les suivantes (B01, B03)', () => {
  it('met en avant la plus ancienne, puis les suivantes dans l’ordre de la file, sous un titre qui dit leur nombre', async () => {
    serve();
    renderApp('/');

    const region = await decide();
    expect(within(region).getByRole('list', { name: /^Demandes/ }).querySelectorAll(':scope > li')).toHaveLength(2);
    expect(region.querySelector('details')?.open).toBe(false);
    expect(region.querySelector('summary')?.textContent).toBe('4 autres demandes');
    expect(region.querySelector('details ol')?.getAttribute('start')).toBe('3');
    expect(rows(region).map((row) => row.getAttribute('data-queue-row'))).toEqual([
      'atelier/at-12',
      'rivage/ri-01',
      'atelier/at-13',
      'rivage/ri-02',
      'rivage/ri-03',
      'rivage/ri-04',
    ]);
    expect(featured(region)).toBe(rows(region)[0]);
    expect(region.querySelectorAll('[data-featured]')).toHaveLength(1);
    expect(text(region)).toContain('6 demandes');
    // L'aide dit que c'est la File de décisions.
    expect(within(region).getByRole('button', { name: 'À propos de À vous de décider' })).toBeTruthy();
    // Les suivantes : le contenu d'une ligne de la file, chacune son lien.
    expect(within(rows(region)[1]!).getByRole('link', { name: 'Titre de ri-01' }).getAttribute('href')).toBe('/p/rivage/t/ri-01');
    expect(text(rows(region)[1]!)).toMatch(/rivage\s*·\s*À valider depuis 1 j/);
    expect(text(rows(region)[1]!)).toContain('À valider depuis 1 j, soit plus de 24 h');
    expect(within(rows(region)[1]!).getByTitle(/^À valider depuis plus de 24 h/).tagName).toBe('TIME');
    expect(within(rows(region)[2]!).queryByTitle(/^À valider depuis plus de 24 h/)).toBeNull();
    expect(text(rows(region)[3]!)).not.toContain('plus de 24 h');
  });

  it('la carte : le Projet et l’identifiant, l’attente en évidence, le titre, « Question indisponible dans le Brief », ses pièces en toutes lettres, ses autres états et « Ouvrir le ticket »', async () => {
    serve({
      items: [
        request('atelier', 'at-12', 26, {
          ticket: { id: 'at-12', title: 'Faut-il arrondir au mètre carré ?', type: 'feature', priority: 1 },
          reviewRounds: 2,
          sendBacks: { review: 1, integration: 0, validation: 0 },
          blocked: true,
          signals: ['drift'],
        }),
        ...DEMO.slice(1),
      ],
    });
    renderApp('/');

    const card = featured(await decide());
    expect(text(card)).toContain('atelier');
    expect(text(card)).toContain('at-12');
    expect(text(card)).toContain('À valider depuis 1,1 j, soit plus de 24 h');
    expect(within(card).getByRole('heading', { level: 3 }).textContent?.replace(NBSP, ' ')).toBe('Fonctionnalité Faut-il arrondir au mètre carré ?');
    // Le titre d'un ticket n'est pas la question à trancher, même quand il en a la forme.
    expect(text(card)).toContain('Question indisponible dans le Brief');
    expect(text(card)).not.toMatch(/Question\s*:/);
    const pieces = within(within(card).getByRole('list', { name: 'Pièces' })).getAllByRole('listitem').map(text);
    expect(pieces).toEqual(['Intention écrite présente', '2 Tours de relecture', 'Retours : 1 de relecture', 'Passage En intégration observé']);
    expect(text(card)).toContain('Aussi : En Blocage, Dérive');
    const open = within(card).getByRole('link', { name: 'Ouvrir le ticket' });
    expect(open.getAttribute('href')).toBe('/p/atelier/t/at-12');
    // Le lien dit aussi quel ticket il ouvre : le titre de la carte le décrit.
    expect(document.getElementById(open.getAttribute('aria-describedby') ?? '')?.tagName).toBe('H3');
  });

  it('dit les pièces manquantes et inconnues en toutes lettres ; « non observé » n’est jamais « échoué »', async () => {
    serve({
      items: [request('atelier', 'at-12', 3, { writtenIntent: 'absent', reviewRounds: 0, integrationObserved: false }), request('atelier', 'at-13', 2, { writtenIntent: 'unknown' })],
      global: load(2, 'under'),
    });
    renderApp('/');

    const region = await decide();
    const card = featured(region);
    const pieces = within(within(card).getByRole('list', { name: 'Pièces' })).getAllByRole('listitem').map(text);
    expect(pieces).toEqual(['Intention écrite absente', 'Aucun Tour de relecture', 'Aucun Retour', 'Passage En intégration non observé']);
    expect(text(card)).toContain('À valider depuis 3 h');
    expect(text(card)).not.toContain('plus de 24 h');
    expect(text(rows(region)[1]!)).toContain('Intention écrite inconnue');
    expect(text(region)).not.toMatch(/échou|failed/i);
  });

  it.each([
    ['fr-FR', 'À vous de décider', 'À valider depuis < 1 min', 'À valider depuis moins d’une minute'],
    ['en-US', 'Yours to decide', 'Awaiting validation for < 1 min', 'Awaiting validation for less than a minute'],
  ])('la carte et la ligne disent une attente de quelques secondes sans lire le chevron (%s)', async (language, name, written, spoken) => {
    setBrowserLanguages([language]);
    serve({ items: [request('atelier', 'at-12', 10_000 / HOUR), request('atelier', 'at-13', 5_000 / HOUR)], global: load(2, 'under') });
    renderApp('/', { languageSwitch: true });

    const region = await screen.findByRole('region', { name });
    const times = region.querySelectorAll('[data-queue-row] time');
    expect(times).toHaveLength(2);
    for (const time of times) {
      expect(plain(shownText(time))).toBe(written);
      expect(plain(spokenText(time))).toBe(spoken);
    }
  });

  it('calcule la part des attentes longues sur les seules demandes détaillées, seuil strict compris', async () => {
    serve({ items: DEMO.slice(0, 4), global: OVER, undetailed: 2 });
    renderApp('/');

    const insight = await screen.findByRole('region', { name: 'Votre attention' });
    expect(text(insight)).toContain('50 %');
    expect(text(insight)).toContain('2 demandes sur 4');
    expect(text(insight)).toContain('La plus ancienne attend depuis 1,1 j.');
    expect(text(insight)).toContain('Seules les demandes détaillées sont prises en compte.');
    expect(within(insight).getByRole('link', { name: 'Explorer les analyses' }).getAttribute('href')).toBe('/overview');
    expect(await summary()).toContain('6 validations');
  });

  it('rouvre les demandes suivantes au retour du ticket choisi dans la liste dépliée', async () => {
    serve();
    const { user, router } = renderApp('/');
    const region = await decide();
    await user.click(within(region).getByText('4 autres demandes'));
    await user.click(within(region).getByRole('link', { name: 'Titre de ri-04' }));
    await screen.findByRole('dialog');
    await act(() => router.navigate(-1));
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Titre de ri-04'));
    expect(document.activeElement?.closest('details')?.open).toBe(true);
  });

  it('une seule demande : elle est en avant, sans liste', async () => {
    serve({ items: [DEMO[0]!], global: load(1, 'under') });
    renderApp('/');

    const region = await decide();
    expect(featured(region).getAttribute('data-queue-row')).toBe('atelier/at-12');
    expect(within(region).queryByRole('list', { name: /^Demandes/ })).toBeNull();
    expect(region.querySelectorAll('[data-queue-row]')).toHaveLength(1);
    expect(text(region)).toContain('1 demande');
  });

  it('se dit en anglais', async () => {
    setBrowserLanguages(['en-US']);
    serve();
    renderApp('/', { languageSwitch: true });

    const region = await screen.findByRole('region', { name: 'Yours to decide' });
    const card = featured(region);
    expect(text(region)).toContain('6 requests');
    const insight = screen.getByRole('region', { name: 'Your attention' });
    expect(text(insight)).toContain('2 requests out of 6');
    expect(text(insight)).toContain('33.3%');
    expect(text(card)).toContain('Awaiting validation for 1.1 d, over 24 hours');
    expect(spokenText(within(card).getByRole('heading', { level: 3 }))).toBe('Task Titre de at-12');
    const priority = within(card).getByTitle('Priority: Medium');
    expect(shownText(priority)).toBe('P2');
    expect(spokenText(priority)).toBe('P2Medium');
    expect(text(card)).toContain('Question unavailable in the brief');
    expect(within(within(card).getByRole('list', { name: 'Evidence' })).getAllByRole('listitem').map(text)[0]).toBe('Written intent present');
    expect(within(card).getByRole('link', { name: 'Open ticket' })).toBeTruthy();
    expect(text(band())).toContain('Good afternoon');
    expect(text(band())).toContain('Monday, December 14');
    expect(text(band())).toContain('computed at 13:00');
  });
});

describe('ce que l’accueil ne remplit pas (B04)', () => {
  it('aucun Projet suivi : l’avis d’aujourd’hui, ni carte ni liste', async () => {
    serve({ projects: { projects: [], ignored: [] } });
    renderApp('/');

    expect(await screen.findByText('Aucun Projet trouvé')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
    expect(document.querySelector('[data-queue-row]')).toBeNull();
  });

  it('tous illisibles : indisponible, de quoi actualiser, ni carte, ni liste, ni zéro, ni réussite', async () => {
    serve({ projects: { projects: [project('atelier', 'unreadable'), project('rivage', 'unreadable')], ignored: [] }, items: [], eligible: [], global: load(0, 'unknown', 2, 0) });
    renderApp('/');

    await waitFor(async () => expect(await summary()).toBe('File de décisions indisponible : aucun Projet n’a pu être lu.'));
    expect(within(band()).getByRole('button', { name: 'Actualiser' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
    expect(text(screen.getByRole('main'))).not.toMatch(/0 validation|Aucune validation|Rien à regarder/);
    expect(await screen.findByRole('status', { name: 'Signaux indisponibles' })).toBeTruthy();
  });

  it('aucun Projet n’a À valider et tout est lu : la bande dit ce qui est vrai, puis la page d’aujourd’hui, sans carte ni liste', async () => {
    serve({ items: [], eligible: [], global: load(0, 'under') });
    renderApp('/');

    expect(await screen.findByRole('status', { name: 'Rien à regarder' })).toBeTruthy();
    expect(await summary()).toBe('Aucun Projet n’utilise le statut « À valider ».');
    expect(text(band())).not.toContain('Aucune validation ne vous attend');
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'File de décisions' })).toBeNull();
    expect(document.querySelector('[data-queue-row]')).toBeNull();
  });

  it('vide et mesurée : la phrase compacte, ni carte, ni liste, ni section vide', async () => {
    serve({ items: [], global: load(0, 'under') });
    renderApp('/');

    await waitFor(async () => expect(await summary()).toBe('Aucune validation ne vous attend.'));
    expect(screen.queryByRole('region', { name: 'À vous de décider' })).toBeNull();
    expect(document.querySelector('[data-queue-row]')).toBeNull();
  });

  it('la page d’un Projet garde la File de décisions de bdesk-3e9.6, sans Brief', async () => {
    serve();
    renderApp('/p/atelier/signals');

    const queue = await screen.findByRole('region', { name: 'File de décisions' });
    expect(text(queue)).toContain('Tous Projets : 6 validations pour une capacité de 5');
    expect(within(queue).getByRole('link', { name: 'Titre de at-12' })).toBeTruthy();
    expect(document.querySelector('[data-brief]')).toBeNull();
    expect(document.querySelector('[data-featured]')).toBeNull();
    expect(screen.queryByText(/Bonjour|Bonsoir/)).toBeNull();
  });
});

describe('le retour à sa place (B05)', () => {
  const backToCard = async (leave: (user: ReturnType<typeof renderApp>['user'], router: ReturnType<typeof renderApp>['router']) => Promise<void>) => {
    serve();
    const { user, router } = renderApp('/');
    const card = featured(await decide());
    await user.click(within(card).getByRole('link', { name: 'Ouvrir le ticket' }));
    await screen.findByRole('dialog');
    expect(router.state.location.pathname).toBe('/p/atelier/t/at-12');
    await leave(user, router);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    await waitFor(() => expect(document.activeElement?.closest('[data-queue-row]')?.getAttribute('data-queue-row')).toBe('atelier/at-12'));
    expect(document.activeElement?.textContent).toBe('Ouvrir le ticket');
  };

  it('le bouton de fermeture du Panneau rend le focus à la carte', () => backToCard((user) => user.click(screen.getByRole('button', { name: 'Fermer le panneau' }))));
  it('Échap rend le focus à la carte', () => backToCard((user) => user.keyboard('{Escape}')));
  it('« Retour » du navigateur rend le focus à la carte', () => backToCard(async (_user, router) => act(() => router.navigate(-1))));

  it('la carte retrouvée vient à l’écran entière', async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      serve();
      const { user, router } = renderApp('/');
      await user.click(within(featured(await decide())).getByRole('link', { name: 'Ouvrir le ticket' }));
      await screen.findByRole('dialog');
      await act(() => router.navigate(-1));

      await waitFor(() => expect(document.activeElement?.textContent).toBe('Ouvrir le ticket'));
      // Le navigateur peut rétablir le défilement au cours du retour, entre le premier ajustement et la prochaine image.
      const card = document.querySelector('[data-featured]');
      await waitFor(() => expect(scrolled.filter((item) => item === card)).toHaveLength(2));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('une demande toujours présente garde le focus quand elle devient la carte, puis redevient une ligne', async () => {
    let items = DEMO;
    stubApi({
      projects: THREE,
      issues: { atelier: [], rivage: [], colline: [] },
      decisionQueue: () => ({ items, undetailed: 0, eligible: ['atelier', 'rivage'], global: { ...OVER, observed: items.length } }),
    });
    const { queryClient } = renderApp('/');
    const section = await decide();
    const link = () => within(section).getByRole('link', { name: 'Titre de ri-01' });
    link().focus();

    items = DEMO.slice(1);
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(document.activeElement).toBe(within(featured(section)).getByRole('link', { name: 'Ouvrir le ticket' })));
    expect(featured(section).getAttribute('data-queue-row')).toBe('rivage/ri-01');

    items = DEMO;
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(document.activeElement).toBe(link()));
  });

  it('une demande disparue entre-temps rend le focus au titre de la section', async () => {
    let items = DEMO;
    stubApi({
      projects: THREE,
      issues: { atelier: [issue({ id: 'at-12', title: 'Titre de at-12' })], rivage: [], colline: [] },
      decisionQueue: () => ({ items, undetailed: 0, eligible: ['atelier', 'rivage'], global: OVER }),
    });
    const { user, router, queryClient } = renderApp('/');
    await user.click(within(featured(await decide())).getByRole('link', { name: 'Ouvrir le ticket' }));
    await screen.findByRole('dialog');
    items = DEMO.slice(1);
    await queryClient.invalidateQueries();
    await act(() => router.navigate(-1));

    await waitFor(() => expect(document.activeElement?.textContent).toBe('À vous de décider'));
    // La suivante a pris sa place en avant.
    expect(featured(await decide()).getAttribute('data-queue-row')).toBe('rivage/ri-01');
  });
});

describe('la même demande, dans le Brief et dans la file de son Projet (B06)', () => {
  it('at-12 se lit sur l’accueil et sur la page d’atelier avec les mêmes faits', async () => {
    serve();
    const home = renderApp('/');
    const card = text(featured(await decide()));
    home.unmount();

    renderApp('/p/atelier/signals');
    const row = text(within(await screen.findByRole('region', { name: 'File de décisions' })).getAllByRole('listitem')[0]!);

    for (const fact of ['Titre de at-12', 'at-12', 'atelier', 'À valider depuis 1,1 j', 'plus de 24 h', '1 Tour de relecture', 'Aucun Retour', 'Passage En intégration observé']) {
      expect([fact, card.includes(fact), row.includes(fact)]).toEqual([fact, true, true]);
    }
    expect(card).toContain('Intention écrite présente');
    expect(row).toContain('Intention écrite ·');
  });
});

describe('clavier et textes difficiles (B07)', () => {
  it('l’ordre de tabulation : « Actualiser », l’aide, la carte, les lignes dépliées, les analyses et les Questions bloquantes', async () => {
    serve({ gates: true });
    const { user } = renderApp('/');
    const region = await decide();
    await screen.findByRole('region', { name: 'Questions bloquantes' });

    within(band()).getByRole('button', { name: 'Actualiser' }).focus();
    const order: string[] = [];
    for (let step = 0; step < 11; step++) {
      await user.tab();
      const active = document.activeElement as HTMLElement;
      order.push(active.getAttribute('aria-label') ?? text(active));
      if (active.tagName === 'SUMMARY') {
        await user.click(active);
        expect(active.closest('details')?.open).toBe(true);
      }
    }
    expect(order).toEqual([
      'À propos de À vous de décider',
      'Ouvrir le ticket',
      'Titre de ri-01',
      '4 autres demandes',
      'Titre de at-13',
      'Titre de ri-02',
      'Titre de ri-03',
      'Titre de ri-04',
      'Explorer les analyses',
      'Barrière g-1',
      'Retenu',
    ]);
    expect(region.contains(document.querySelector('[data-featured] a'))).toBe(true);
  });

  const LONG_TITLE = 'Réorganiser le calcul des surfaces irriguées de chaque parcelle pour tenir compte des canaux secondaires et des pentes fortes';
  const NO_SPACE = 'calcul-des-surfaces-irriguees-de-chaque-parcelle-pour-tenir-compte-des-canaux-secondaires-et-des-pentes'.replaceAll('-', '_');
  const LONG_NAME = 'un-projet-au-nom-tres-long-qui-ne-tient-pas-sur-un-telephone-de-trois-cent-soixante-quinze-pixels';

  it.each([375, 1280])('à %i px, un titre de 120 caractères, un titre sans espace et un nom de Projet très long tiennent dans la carte', async (viewport) => {
    expect(LONG_TITLE.length).toBeGreaterThanOrEqual(120);
    serve({
      projects: { projects: [project('atelier', 'ok', LONG_NAME), project('rivage'), project('colline')], ignored: [] },
      items: [request('atelier', 'at-12', 26, { ticket: { id: 'at-12', title: NO_SPACE, type: 'bug', priority: 0 } }), request('rivage', 'ri-01', 2, { ticket: { id: 'ri-01', title: LONG_TITLE, type: 'task', priority: 2 } })],
      global: load(2, 'under'),
    });
    renderApp('/');

    const region = await decide();
    const card = featured(region);
    const faults: Record<string, unknown> = {};
    for (const [place, element, within_] of [
      ['titre sans espace', within(card).getByText(NO_SPACE), card],
      ['nom de Projet', within(card).getByText(LONG_NAME), card],
      ['titre long, ligne suivante', within(rows(region)[1]!).getByText(LONG_TITLE), rows(region)[1]!],
    ] as const) {
      const found = await faultsOf(element, { within: within_, viewport });
      if (found.length > 0) faults[place] = found;
    }
    expect(faults).toEqual({});
  });
});
