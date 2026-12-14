import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Issue } from '../data/types';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { issue, projectsResponse } from '../test/fixtures';
import { setBrowserLanguages } from '../test/languages';
import { renderApp, stubApi } from '../test/render';

/**
 * Le ticket qu'une Barrière ouverte retient (ADR 0010), sur le tableau et dans son panneau : il reste en Blocage, et dit ce qu'il attend (l'utilisateur, avec la
 * raison de la Barrière, ou une PR, un run de CI…), avec un lien qui ouvre le panneau de la Barrière. Elle-même n'est la carte d'aucune colonne ; son panneau dit
 * ce qu'elle attend.
 */

// Monter toute l'application prend plus d'une seconde quand la machine est chargée : voir `withAsyncTimeout`.
withAsyncTimeout(5_000);

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const NBSP = ' ';
const visible = (element: Element) => element.textContent?.replaceAll(NBSP, ' ') ?? '';

const ISSUES: Issue[] = [
  issue({ id: 'bdesk-g1', title: 'Gate: human', type: 'gate', gate: { awaits: 'human', reason: 'Relire la maquette' } }),
  issue({ id: 'bdesk-g2', title: 'Gate: gh:pr', type: 'gate', gate: { awaits: 'pr' } }),
  issue({ id: 'bdesk-g3', title: 'Gate: human', type: 'gate', status: 'closed', closedAt: ago(1), updatedAt: ago(1), gate: { awaits: 'human' } }),
  issue({ id: 'bdesk-g4', title: 'Gate: timer', type: 'gate', status: 'awaiting_human', gate: { awaits: 'timer' } }),
  issue({ id: 'bdesk-1', title: 'Publier la page', blockedBy: ['bdesk-g1'] }),
  issue({ id: 'bdesk-2', title: 'Fusionner la branche', status: 'in_progress', blockedBy: ['bdesk-g2', 'bdesk-5'] }),
  issue({ id: 'bdesk-5', title: 'Autre bloquant' }),
];

/** Le tableau de bdesk, une fois chargé ; `card` trouve la carte d'un ticket. */
async function openBoard(column: string, languageSwitch?: boolean) {
  stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
  const rendered = renderApp('/p/bdesk/kanban', languageSwitch ? { languageSwitch } : {});
  await screen.findByRole('region', { name: column });
  const card = (id: string) => {
    const item = document.querySelector<HTMLElement>(`li[data-card-id="${id}"]`);
    if (!item) throw new Error(`carte de « ${id} » introuvable`);
    return item;
  };
  return { ...rendered, card };
}

describe('le tableau : une Barrière n’est pas une carte, le ticket qu’elle retient dit ce qu’il attend', () => {
  it('ne fait la carte d’aucune Barrière, ouverte, levée ou au statut d’un relais', async () => {
    await openBoard('Prêt');

    expect(document.querySelectorAll('li[data-card-id^="bdesk-g"]')).toHaveLength(0);
    expect(screen.queryByText('Gate: human')).toBeNull();
    // Le statut awaiting_human d'une Barrière n'ouvre pas la colonne À valider : elle n'est pas un ticket qui attend une validation.
    expect(screen.queryByRole('region', { name: 'À valider' })).toBeNull();
  });

  it('garde en Blocage le ticket qu’une Barrière ouverte retient, et dit qu’il attend l’utilisateur, avec la raison et un lien vers elle', async () => {
    const { card } = await openBoard('Backlog');

    const held = card('bdesk-1');
    expect(within(screen.getByRole('region', { name: 'Backlog' })).getByRole('link', { name: 'Publier la page' })).toBeTruthy();
    expect(visible(held)).toContain('Attend l’utilisateur : Relire la maquette');

    const link = within(held).getByRole('link', { name: 'Barrière bdesk-g1' });
    expect(link.getAttribute('href')).toBe('/p/bdesk/t/bdesk-g1');
    // Le lien de la carte garde le titre pour seul nom.
    expect(within(held).getByRole('link', { name: 'Publier la page' }).textContent).toBe('Publier la page');
  });

  it('dit ce qu’attend une Barrière qui n’attend pas l’utilisateur, et nomme à part les autres tickets attendus', async () => {
    const { card } = await openBoard('Bloqué');

    const held = card('bdesk-2');
    expect(within(screen.getByRole('region', { name: 'Bloqué' })).getByRole('link', { name: 'Fusionner la branche' })).toBeTruthy();
    expect(visible(held)).toContain('Attend une PR');
    expect(visible(held)).toContain('Attend bdesk-5');
    expect(visible(held)).not.toContain('Attend bdesk-g2');
    expect(within(held).getByRole('link', { name: 'Barrière bdesk-g2' }).getAttribute('href')).toBe('/p/bdesk/t/bdesk-g2');
  });

  it('ouvre le panneau de la Barrière par son lien', async () => {
    const { card, user } = await openBoard('Backlog');

    await user.click(within(card('bdesk-1')).getByRole('link', { name: 'Barrière bdesk-g1' }));

    const dialog = await screen.findByRole('dialog', { name: /Gate: human/ });
    expect(within(dialog).getAllByText('bdesk-g1').length).toBeGreaterThan(0);
    expect(visible(dialog)).toContain('Barrière');
  });

  it('ne dit jamais le mot de l’outil : la Barrière se nomme Barrière', async () => {
    await openBoard('Prêt');

    expect(document.body.textContent ?? '').not.toMatch(/\bgate\b/i);
  });
});

describe('le panneau du ticket qu’une Barrière retient', () => {
  it('dit ce qu’il attend, avec la raison, et mène à la Barrière', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
    renderApp('/p/bdesk/t/bdesk-1');

    const dialog = await screen.findByRole('dialog', { name: /Publier la page/ });
    const wait = await within(dialog).findByText((_, element) => element?.hasAttribute('data-gate-wait') ?? false);
    expect(visible(wait)).toContain('Attend l’utilisateur : Relire la maquette');
    expect(within(wait).getByRole('link', { name: 'Barrière bdesk-g1' }).getAttribute('href')).toBe('/p/bdesk/t/bdesk-g1');
  });

  it('dit ce qu’attend chaque Barrière, puis les autres tickets attendus', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
    renderApp('/p/bdesk/t/bdesk-2');

    const dialog = await screen.findByRole('dialog', { name: /Fusionner la branche/ });
    await within(dialog).findByText('Attend une PR');
    expect(visible(dialog)).toContain('Bloqué : attend bdesk-5');
    expect(visible(dialog)).not.toContain('attend bdesk-g2');
    expect(within(dialog).getByRole('link', { name: 'Barrière bdesk-g2' })).toBeTruthy();
  });
});

describe('le panneau de la Barrière', () => {
  it('dit ce qu’elle attend, avec sa raison, sans lien vers elle-même', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
    renderApp('/p/bdesk/t/bdesk-g1');

    const dialog = await screen.findByRole('dialog', { name: /Gate: human/ });
    const wait = await within(dialog).findByText((_, element) => element?.hasAttribute('data-gate-wait') ?? false);
    expect(visible(wait)).toBe('Attend l’utilisateur : Relire la maquette');
    expect(within(wait).queryByRole('link')).toBeNull();
  });

  it('ne le dit plus quand elle est levée : elle n’attend plus rien', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
    renderApp('/p/bdesk/t/bdesk-g3');

    const dialog = await screen.findByRole('dialog', { name: /Gate: human/ });
    await within(dialog).findAllByText('bdesk-g3');
    expect(dialog.querySelector('[data-gate-wait]')).toBeNull();
  });
});

describe('the ticket a Barrier holds, in English', () => {
  beforeEach(() => {
    setBrowserLanguages(['en-US']);
  });

  it('says what the card awaits, with the reason and a link to the Barrier', async () => {
    const { card } = await openBoard('Backlog', true);

    expect(visible(card('bdesk-1'))).toContain('Awaits the user: Relire la maquette');
    expect(within(card('bdesk-1')).getByRole('link', { name: 'Barrier bdesk-g1' }).getAttribute('href')).toBe('/p/bdesk/t/bdesk-g1');
    expect(visible(card('bdesk-2'))).toContain('Awaits a PR');
    expect(document.body.textContent ?? '').not.toMatch(/\bgate\b/i);
  });

  it('says it in the panel too', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
    renderApp('/p/bdesk/t/bdesk-2', { languageSwitch: true });

    const dialog = await screen.findByRole('dialog', { name: /Fusionner la branche/ });
    await within(dialog).findByText('Awaits a PR');
    expect(within(dialog).getByRole('link', { name: 'Barrier bdesk-g2' })).toBeTruthy();
  });

  it('says what the Barrier awaits in its own panel', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: ISSUES } });
    renderApp('/p/bdesk/t/bdesk-g1', { languageSwitch: true });

    const dialog = await screen.findByRole('dialog', { name: /Gate: human/ });
    const wait = await within(dialog).findByText((_, element) => element?.hasAttribute('data-gate-wait') ?? false);
    expect(visible(wait)).toBe('Awaits the user: Relire la maquette');
  });
});
