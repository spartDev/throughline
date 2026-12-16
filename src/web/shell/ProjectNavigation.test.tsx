import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { projectsResponse } from '../test/fixtures';
import { renderApp, stubApi } from '../test/render';
import { projectDestination } from './navigation';

withAsyncTimeout(5_000);

describe('changer de Projet depuis la barre ou la palette', () => {
  it.each([
    ['/', '', '/p/autre/kanban'],
    ['/overview', '?topic=flow&range=7d&by=project', '/p/autre/metrics?topic=flow&range=7d'],
    ['/Overview/', '?from=2026-12-01&to=2026-12-09&by=priority', '/p/autre/metrics?from=2026-12-01&to=2026-12-09&by=priority'],
    ['/p/site/metrics', '?range=90d&tab=flow&topic=time', '/p/autre/metrics?range=90d&tab=flow&topic=time'],
    ['/p/site/metrics', '?week=2026-12-14&secret=test', '/p/autre/metrics?week=2026-12-14'],
    ['/p/site/metrics', '?velocity=1&velocityRange=7d', '/p/autre/metrics?velocity=1&velocityRange=7d'],
    ['/p/site/signals', '', '/p/autre/signals'],
    ['/p/site/epics', '?epic=site-43', '/p/autre/epics'],
    ['/p/site/t/site-55', '?epic=site-43', '/p/autre/kanban'],
  ])('conserve uniquement le contexte transposable depuis %s%s', (pathname, search, expected) => {
    expect(projectDestination({ pathname, search }, 'autre')).toBe(expected);
  });

  it('filtre par préfixe, garde la section et ferme le menu à la sélection', async () => {
    const extra = [1, 2, 3].map((n) => ({
      id: 'd' + n, prefix: 'sr' + n, path: '/demo/' + n, name: 'Démo ' + n, mode: 'embedded' as const, status: 'ok' as const,
    }));
    stubApi({ projects: { ...projectsResponse, projects: [...projectsResponse.projects, ...extra] }, issues: { bdesk: [], d2: [] } });
    const { user, router } = renderApp('/p/bdesk/epics');
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    const trigger = nav.querySelector('summary')!;
    await user.click(trigger);
    const filter = await within(nav).findByRole('searchbox', { name: 'Filtrer les projets' });
    await user.type(filter, 'SR2');
    expect(within(nav).queryByRole('link', { name: /Démo 1/ })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect((filter as HTMLInputElement).value).toBe(''));
    await user.click(trigger);
    expect(within(nav).getByRole('link', { name: /Démo 1/ })).toBeTruthy();
    await user.type(filter, 'SR2');
    await user.click(within(nav).getByRole('link', { name: /Démo 2/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/p/d2/epics'));
    expect(nav.querySelector('details')?.open).toBe(false);
    expect(nav.querySelector('summary')?.textContent).toContain('Démo 2');
  });

  it('rend le focus sur Échap et laisse un clic extérieur choisir sa cible', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: [] } });
    const { user } = renderApp('/p/bdesk/kanban');
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    const trigger = nav.querySelector('summary')!;
    const menu = trigger.closest('details')!;
    await user.click(trigger);
    expect(menu.open).toBe(true);
    await user.tab();
    await user.keyboard('{Escape}');
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
    await user.click(trigger);
    const current = within(nav).getByRole('link', { name: 'Kanban' });
    await user.click(current);
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(current);
  });
});
