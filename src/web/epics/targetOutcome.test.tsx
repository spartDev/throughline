import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Issue } from '../data/types';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue, projectsResponse } from '../test/fixtures';
import { renderApp, stubApi } from '../test/render';

/**
 * L'Outcome visé d'une Epic (bdesk-3e9.9, ADR 0009) : ce que son travail doit changer, que le serveur lit dans ses métadonnées au Dernier commit. Il est
 * en tête de la page de l'Epic, avant son Avancement, et dans le panneau de l'Epic ; sur la liste des Epics, une ligne coupée d'une ellipse, seulement
 * quand il y en a un. Sans lui, la page et le panneau le disent ; un ticket qui n'est pas une Epic n'en parle pas.
 */

// Monter toute l'application prend plus d'une seconde quand la machine est chargée : voir `withAsyncTimeout`.
withAsyncTimeout(5_000);

afterEach(() => {
  window.localStorage.clear();
});

const OUTCOME = 'Réduire le temps de chargement de la page d’accueil de 3 s à 1 s, mesuré sur le 85e centile des visites.';
const WITH = issue({ id: 'bdesk-e1', title: 'Une Epic qui vise', type: 'epic', targetOutcome: OUTCOME });
const WITHOUT = issue({ id: 'bdesk-e2', title: 'Une Epic sans but écrit', type: 'epic' });
const ISSUES: Issue[] = [
  WITH,
  WITHOUT,
  issue({ id: 'bdesk-a', title: 'Un Enfant', parentId: WITH.id }),
  issue({ id: 'bdesk-b', title: 'Un autre Enfant', parentId: WITHOUT.id }),
  issue({ id: 'bdesk-t', title: 'Une tâche seule' }),
];

const NONE = 'Aucun Outcome visé n’est écrit pour cette Epic.';

async function open(path: string, heading: string, options?: Parameters<typeof renderApp>[1]) {
  stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
  const app = renderApp(path, options);
  await screen.findByRole('heading', { level: 1, name: heading });
  return app;
}

/** Le panneau d'un ticket ouvert par son adresse, dès que sa fiche est là. */
async function openPanel(id: string, name: string) {
  stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
  renderApp(`/p/bdesk/t/${id}`);
  const dialog = await screen.findByRole('dialog', { name });
  await within(dialog).findByRole('heading', { level: 2 });
  return dialog;
}

describe('la page d’une Epic', () => {
  it('écrit son Outcome visé en tête, sous son nom et avant son Avancement', async () => {
    await open('/p/bdesk/epics?epic=bdesk-e1', 'Une Epic qui vise');

    const region = screen.getByRole('region', { name: 'Outcome visé' });
    expect(within(region).getByText(OUTCOME)).toBeTruthy();
    expect(within(region).queryByText(NONE)).toBeNull();
    const sections = within(screen.getByRole('main'))
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(sections[0]).toBe('Outcome visé');
    expect(sections.indexOf('Outcome visé')).toBeLessThan(sections.indexOf('Avancement'));
  });

  it('dit qu’il n’y en a pas, et où il s’écrit, sans nommer d’outil ni de commande', async () => {
    await open('/p/bdesk/epics?epic=bdesk-e2', 'Une Epic sans but écrit');

    const region = screen.getByRole('region', { name: 'Outcome visé' });
    expect(within(region).getByText(NONE)).toBeTruthy();
    expect(region.textContent).toContain('« outcome »');
    expect(region.textContent).not.toMatch(/\bbd\b|beads|--/i);
  });

  it('en anglais : Target outcome', async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    await open('/p/bdesk/epics?epic=bdesk-e2', 'Une Epic sans but écrit', { languageSwitch: true });

    const region = screen.getByRole('region', { name: 'Target outcome' });
    expect(within(region).getByText('No Target outcome is written for this Epic.')).toBeTruthy();
  });
});

describe('le panneau d’un ticket', () => {
  it('d’une Epic : son Outcome visé, juste sous son en-tête', async () => {
    const dialog = await openPanel('bdesk-e1', 'bdesk-e1 Une Epic qui vise');

    const section = within(dialog).getByRole('region', { name: 'Outcome visé' });
    expect(within(section).getByText(OUTCOME)).toBeTruthy();
  });

  it('d’une Epic qui n’en a pas : il le dit', async () => {
    const dialog = await openPanel('bdesk-e2', 'bdesk-e2 Une Epic sans but écrit');

    expect(within(within(dialog).getByRole('region', { name: 'Outcome visé' })).getByText(NONE)).toBeTruthy();
  });

  it('d’un ticket qui n’est pas une Epic : rien, ni section ni mention', async () => {
    const dialog = await openPanel('bdesk-t', 'bdesk-t Une tâche seule');

    expect(within(dialog).queryByRole('region', { name: 'Outcome visé' })).toBeNull();
    expect(dialog.textContent).not.toMatch(/Outcome/);
  });
});

describe('la liste des Epics', () => {
  /** L'élément de la liste d'une Epic, dès que la liste est là : le lien vers sa page. */
  const item = async (title: string) => {
    const link = await screen.findByRole('link', { name: new RegExp(title) });
    expect(link.getAttribute('href')).toMatch(/^\/p\/bdesk\/epics\?epic=/);
    return link;
  };

  it('donne une ligne à l’Outcome visé d’une Epic, coupée d’une ellipse : la phrase entière est sur sa page', async () => {
    await open('/p/bdesk/epics', 'Epics');

    const line = within(await item('Une Epic qui vise')).getByText(OUTCOME, { exact: false });
    expect(line.textContent).toBe(`Outcome visé : ${OUTCOME}`);
    expect(line.className).toContain('truncate');
  });

  it('n’écrit rien pour une Epic qui n’en a pas', async () => {
    await open('/p/bdesk/epics', 'Epics');

    expect((await item('Une Epic sans but écrit')).textContent).not.toMatch(/Outcome/);
  });
});
