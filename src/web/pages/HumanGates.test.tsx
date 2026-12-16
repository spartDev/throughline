import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Issue } from '../data/types';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue, projectsResponse } from '../test/fixtures';
import { setBrowserLanguages } from '../test/languages';
import { renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';

/**
 * « Questions bloquantes » (ADR 0010) : les Barrières humaines ouvertes, sur l'accueil (tous les Projets) et sur la page « À regarder » d'un Projet (les siennes). Chacune
 * dit sa raison, son Projet, les tickets qu'elle retient et son âge, de la plus ancienne à la plus récente. Ni une Barrière levée, ni une qui attend autre chose
 * que l'utilisateur n'y sont ; sans Barrière humaine ouverte, la section n'est pas là. Le faux serveur les tire des tickets de chaque Projet par la règle du
 * serveur (`humanGatesOf`), dans la réponse des Signaux.
 */

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const NBSP = ' ';
const visible = (element: Element) => element.textContent?.replaceAll(NBSP, ' ') ?? '';
const human = (id: string, days: number, reason?: string, extra: Partial<Issue> = {}) =>
  issue({ id, title: 'Gate: human', type: 'gate', createdAt: ago(days), gate: { awaits: 'human', ...(reason === undefined ? {} : { reason }) }, ...extra });

const BDESK: Issue[] = [
  human('bdesk-g1', 3, 'Relire la maquette'),
  human('bdesk-g4', 10),
  // Ni levée, ni d'un autre genre : elles n'attendent pas l'utilisateur.
  human('bdesk-g3', 20, 'Déjà levée', { status: 'closed', closedAt: ago(1) }),
  issue({ id: 'bdesk-g2', title: 'Gate: gh:pr', type: 'gate', createdAt: ago(30), gate: { awaits: 'pr' } }),
  issue({ id: 'bdesk-1', title: 'Publier la page', blockedBy: ['bdesk-g1'] }),
  issue({ id: 'bdesk-2', title: 'Fusionner la branche', blockedBy: ['bdesk-g2'] }),
];
const MPM: Issue[] = [
  human('mpm-g1', 5, 'Choisir le nom'),
  issue({ id: 'mpm-1', title: 'Écrire l’annonce', blockedBy: ['mpm-g1'] }),
  issue({ id: 'mpm-2', title: 'Préparer la sortie', status: 'in_progress', blockedBy: ['mpm-g1'] }),
];

/** Une Barrière humaine posée sur une Epic : ses Enfants s'y rattachent par leur parent, un ticket dépend de l'Epic. */
const EPIC_HELD: Issue[] = [
  human('bdesk-g1', 3, 'Valider le périmètre'),
  issue({ id: 'bdesk-e1', title: 'Refonte de la page', type: 'epic', blockedBy: ['bdesk-g1'] }),
  issue({ id: 'bdesk-e1.1', title: 'Maquette', parentId: 'bdesk-e1' }),
  issue({ id: 'bdesk-2', title: 'Annoncer la refonte', blockedBy: ['bdesk-e1'] }),
];

/**
 * Les Projets lisibles de la liste : ces essais disent ce que la page écrit quand tout a été lu. Avec un Projet illisible, le compte de la File de décisions est
 * incomplet, et la page ne dit plus « Rien à regarder » (bdesk-3e9.6, relecture 1 : `SignalsPage.test.tsx`).
 */
const READ = { projects: projectsResponse.projects.filter(({ status }) => status === 'ok'), ignored: [] };
const stubGates = (issues: Record<string, Issue[]> = { bdesk: BDESK, mpm: MPM }) => stubApi({ projects: READ, issues, signals: {} });
const rows = (section: HTMLElement) => within(section).getAllByRole('listitem');

describe('« Questions bloquantes » sur l’accueil : les Barrières humaines ouvertes de tous les Projets', () => {
  it('montre les plus anciennes puis déplie les autres questions dans le même ordre', async () => {
    stubGates({ bdesk: [...BDESK, human('bdesk-g8', 2), human('bdesk-g9', 1)], mpm: MPM });
    const { user } = renderApp('/');
    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });
    const more = within(section).getByText('2 autres questions');
    expect(more.closest('details')?.open).toBe(false);
    await user.click(more);
    expect(more.closest('details')?.open).toBe(true);
    expect(rows(section).map((row) => row.getAttribute('data-human-gate'))).toEqual(['bdesk-g4', 'mpm-g1', 'bdesk-g1', 'bdesk-g8', 'bdesk-g9']);
  });

  it('les liste de la plus ancienne à la plus récente, tous Projets confondus, sans celles qui sont levées ou attendent autre chose', async () => {
    stubGates();
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });

    expect(rows(section).map((row) => row.getAttribute('data-human-gate'))).toEqual(['bdesk-g4', 'mpm-g1', 'bdesk-g1']);
    expect(visible(section)).not.toContain('Déjà levée');
    // bdesk-3e9.6 : « Vous attendent » est devenu « Questions bloquantes », avec son compte en Barrières.
    expect(visible(section)).toContain('Questions bloquantes3 Barrières');
  });

  it('dit de chacune sa raison, son Projet, les tickets qu’elle retient et son âge, et mène à elle comme à eux', async () => {
    stubGates();
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });
    const [oldest, middle, newest] = rows(section);
    if (!oldest || !middle || !newest) throw new Error('trois Barrières attendues');

    expect(visible(newest)).toContain('Relire la maquette');
    expect(visible(newest)).toContain('beads-desktop');
    expect(visible(newest)).toContain('retient Publier la page bdesk-1');
    expect(visible(newest)).toContain('posée il y a 3 j');
    expect(within(newest).getByRole('link', { name: 'Barrière bdesk-g1' }).getAttribute('href')).toBe('/p/bdesk/t/bdesk-g1');
    expect(within(newest).getByRole('link', { name: 'Publier la page' }).getAttribute('href')).toBe('/p/bdesk/t/bdesk-1');

    expect(visible(middle)).toContain('Mon-Pommier-Malin');
    expect(visible(middle)).toContain('retient Écrire l’annonce mpm-1, Préparer la sortie mpm-2');
    expect(within(middle).getByRole('link', { name: 'Préparer la sortie' }).getAttribute('href')).toBe('/p/mpm/t/mpm-2');

    expect(visible(oldest)).toContain('Sans raison donnée');
    expect(visible(oldest)).toContain('ne retient aucun ticket ouvert');
    expect(visible(oldest)).toContain('posée il y a 10 j');
  });

  it('ne nomme ni l’outil ni le titre par défaut d’une Barrière', async () => {
    stubGates();
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });

    expect(visible(section)).not.toMatch(/\bgate\b/i);
  });

  it('n’est pas là quand aucune Barrière humaine n’est ouverte', async () => {
    stubGates({ bdesk: BDESK.filter((ticket) => ticket.id !== 'bdesk-g1' && ticket.id !== 'bdesk-g4'), mpm: [] });
    renderApp('/');

    expect(await screen.findByText(/Rien à regarder/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Questions bloquantes' })).toBeNull();
  });

  it('sans Signal, ne dit pas « Rien à regarder » sous les Barrières qui attendent : il n’y a alors aucun Signal', async () => {
    stubGates();
    renderApp('/');

    await screen.findByRole('region', { name: 'Questions bloquantes' });
    expect(await screen.findByText('Aucun Signal')).toBeTruthy();
    expect(screen.queryByText('Rien à regarder')).toBeNull();
  });

  it('avec un Projet illisible, la section et son compte restent, et l’avis du bas ne dit que ce qui a été lu, jamais « Rien à regarder »', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: BDESK, mpm: MPM }, signals: {} });
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });
    expect(visible(section)).toContain('Questions bloquantes3 Barrières');
    expect(rows(section).map((row) => row.getAttribute('data-human-gate'))).toEqual(['bdesk-g4', 'mpm-g1', 'bdesk-g1']);
    expect(await screen.findByRole('status', { name: 'Aucun Signal dans les Projets lus' })).toBeTruthy();
    expect(screen.queryByText(/Rien à regarder/)).toBeNull();
  });

  it('nomme le travail que retient une Barrière à travers une autre Barrière, jamais cette autre Barrière', async () => {
    stubGates({
      bdesk: [
        human('bdesk-g1', 3, 'Relire la maquette'),
        issue({ id: 'bdesk-g5', title: 'Gate: timer', type: 'gate', gate: { awaits: 'timer' }, blockedBy: ['bdesk-g1'] }),
        issue({ id: 'bdesk-1', title: 'Publier la page', blockedBy: ['bdesk-g5'] }),
        human('bdesk-g2', 2, 'Seule'),
        issue({ id: 'bdesk-g6', title: 'Gate: timer', type: 'gate', gate: { awaits: 'timer' }, blockedBy: ['bdesk-g2'] }),
      ],
      mpm: [],
    });
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });
    const [held, alone] = rows(section);
    if (!held || !alone) throw new Error('deux Barrières attendues');

    expect(visible(held)).toContain('retient Publier la page bdesk-1');
    expect(visible(held)).not.toContain('bdesk-g5');
    expect(visible(alone)).toContain('ne retient aucun ticket ouvert');
    expect(visible(section)).not.toMatch(/\bgate\b/i);
  });

  it('nomme une Epic qui en dépend et mène à sa page, sans nommer ses Enfants ni le ticket qui dépend d’elle', async () => {
    stubGates({ bdesk: EPIC_HELD, mpm: [] });
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });
    const [row] = rows(section);
    if (!row) throw new Error('une Barrière attendue');

    expect(visible(row)).toContain('retient Epic Refonte de la page bdesk-e1');
    expect(visible(row)).not.toContain('ne retient aucun ticket ouvert');
    expect(within(row).getByRole('link', { name: 'Epic Refonte de la page' }).getAttribute('href')).toBe('/p/bdesk/epics?epic=bdesk-e1');
    // Les Enfants se rattachent à l'Epic par leur parent ; le ticket qui dépend d'elle attend qu'elle soit close, pas que la Barrière soit levée.
    expect(visible(row)).not.toMatch(/Maquette|Annoncer la refonte/);
  });

  it('dit l’âge d’une Barrière de plus de 30 jours par sa date, dans une phrase (« posée le 30 oct. »), et garde la durée en deçà', async () => {
    stubGates({ bdesk: [human('bdesk-g1', 45, 'Ancienne'), human('bdesk-g2', 3, 'Récente')], mpm: [] });
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });
    const [old, recent] = rows(section);
    if (!old || !recent) throw new Error('deux Barrières attendues');

    expect(visible(old)).toMatch(/posée le \d{1,2} \S+/);
    expect(visible(recent)).toContain('posée il y a 3 j');
  });
});

describe('« Questions bloquantes » sur la page « À regarder » d’un Projet', () => {
  it('ne liste que les Barrières humaines ouvertes de ce Projet', async () => {
    stubGates();
    renderApp('/p/mpm/signals');

    const section = await screen.findByRole('region', { name: 'Questions bloquantes' });

    expect(rows(section).map((row) => row.getAttribute('data-human-gate'))).toEqual(['mpm-g1']);
  });

  it('sans Signal, dit « Aucun Signal » sous ses Barrières, et sa description dit ce qui vous attend', async () => {
    stubGates();
    renderApp('/p/mpm/signals');

    await screen.findByRole('region', { name: 'Questions bloquantes' });
    expect(await screen.findByText('Aucun Signal')).toBeTruthy();
    expect(screen.queryByText('Rien à regarder')).toBeNull();
    expect(screen.getByText(/^Ce qui attend votre décision, puis ce qui mérite d’être regardé maintenant/)).toBeTruthy();
  });
});

describe('“Blocking questions”, in English', () => {
  beforeEach(() => {
    setBrowserLanguages(['en-US']);
  });

  it('says the reason, the project, the held tickets and the age, and names the Barrier', async () => {
    stubGates();
    renderApp('/', { languageSwitch: true });

    const section = await screen.findByRole('region', { name: 'Blocking questions' });
    const [oldest, , newest] = rows(section);
    if (!oldest || !newest) throw new Error('trois Barrières attendues');
    expect(visible(section)).toContain('3 Barriers');

    expect(visible(newest)).toContain('holds Publier la page bdesk-1');
    expect(visible(newest)).toContain('placed 3 days ago');
    expect(within(newest).getByRole('link', { name: 'Barrier bdesk-g1' })).toBeTruthy();
    expect(visible(oldest)).toContain('No reason given');
    expect(visible(oldest)).toContain('holds no open ticket');
    expect(visible(section)).not.toMatch(/\bgate\b/i);
    expect(await screen.findByText('No signals')).toBeTruthy();
  });

  it('names an Epic that depends on the Barrier and leads to its page', async () => {
    stubGates({ bdesk: EPIC_HELD, mpm: [] });
    renderApp('/', { languageSwitch: true });

    const section = await screen.findByRole('region', { name: 'Blocking questions' });

    expect(visible(section)).toContain('holds Epic Refonte de la page bdesk-e1');
    expect(within(section).getByRole('link', { name: 'Epic Refonte de la page' }).getAttribute('href')).toBe('/p/bdesk/epics?epic=bdesk-e1');
  });

  it('says the date of a Barrier older than 30 days in a sentence (“placed on Oct 30”)', async () => {
    stubGates({ bdesk: [human('bdesk-g1', 45, 'Old')], mpm: [] });
    renderApp('/', { languageSwitch: true });

    const section = await screen.findByRole('region', { name: 'Blocking questions' });

    expect(visible(section)).toMatch(/placed on [A-Z][a-z]{2} \d{1,2}/);
  });
});
