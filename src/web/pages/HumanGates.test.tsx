import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Issue } from '../data/types';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue, projectsResponse } from '../test/fixtures';
import { setBrowserLanguages } from '../test/languages';
import { renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';

/**
 * « Vous attendent » (ADR 0010) : les Barrières humaines ouvertes, sur l'accueil (tous les Projets) et sur la page « À regarder » d'un Projet (les siennes). Chacune
 * dit sa raison, son Projet, les tickets qu'elle retient et son âge, de la plus ancienne à la plus récente. Ni une Barrière levée, ni une qui attend autre chose
 * que l'utilisateur n'y sont ; sans Barrière humaine ouverte, la section n'est pas là.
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

const stubGates = (issues: Record<string, Issue[]> = { bdesk: BDESK, mpm: MPM }) => stubApi({ projects: projectsResponse, issues, signals: {} });
const rows = (section: HTMLElement) => within(section).getAllByRole('listitem');

describe('« Vous attendent » sur l’accueil : les Barrières humaines ouvertes de tous les Projets', () => {
  it('les liste de la plus ancienne à la plus récente, tous Projets confondus, sans celles qui sont levées ou attendent autre chose', async () => {
    stubGates();
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Vous attendent' });

    expect(rows(section).map((row) => row.getAttribute('data-human-gate'))).toEqual(['bdesk-g4', 'mpm-g1', 'bdesk-g1']);
    expect(visible(section)).not.toContain('Déjà levée');
  });

  it('dit de chacune sa raison, son Projet, les tickets qu’elle retient et son âge, et mène à elle comme à eux', async () => {
    stubGates();
    renderApp('/');

    const section = await screen.findByRole('region', { name: 'Vous attendent' });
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

    const section = await screen.findByRole('region', { name: 'Vous attendent' });

    expect(visible(section)).not.toMatch(/\bgate\b/i);
  });

  it('n’est pas là quand aucune Barrière humaine n’est ouverte', async () => {
    stubGates({ bdesk: BDESK.filter((ticket) => ticket.id !== 'bdesk-g1' && ticket.id !== 'bdesk-g4'), mpm: [] });
    renderApp('/');

    expect(await screen.findByText(/Rien à regarder/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Vous attendent' })).toBeNull();
  });
});

describe('« Vous attendent » sur la page « À regarder » d’un Projet', () => {
  it('ne liste que les Barrières humaines ouvertes de ce Projet', async () => {
    stubGates();
    renderApp('/p/mpm/signals');

    const section = await screen.findByRole('region', { name: 'Vous attendent' });

    expect(rows(section).map((row) => row.getAttribute('data-human-gate'))).toEqual(['mpm-g1']);
  });
});

describe('“Awaiting you”, in English', () => {
  beforeEach(() => {
    setBrowserLanguages(['en-US']);
  });

  it('says the reason, the project, the held tickets and the age, and names the Barrier', async () => {
    stubGates();
    renderApp('/', { languageSwitch: true });

    const section = await screen.findByRole('region', { name: 'Awaiting you' });
    const [oldest, , newest] = rows(section);
    if (!oldest || !newest) throw new Error('trois Barrières attendues');

    expect(visible(newest)).toContain('holds Publier la page bdesk-1');
    expect(visible(newest)).toContain('placed 3 days ago');
    expect(within(newest).getByRole('link', { name: 'Barrier bdesk-g1' })).toBeTruthy();
    expect(visible(oldest)).toContain('No reason given');
    expect(visible(oldest)).toContain('holds no open ticket');
    expect(visible(section)).not.toMatch(/\bgate\b/i);
  });
});
