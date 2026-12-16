import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { projectsResponse } from '../test/fixtures';
import { renderApp, stubApi } from '../test/render';
import { overviewDestination, projectDestination } from './navigation';

withAsyncTimeout(5_000);

const filters = '?range=7d&by=priority&topic=time&tab=flow';

describe('entre les Analyses d’un Projet et la Vue globale', () => {
  it.each([
    ['/p/site/metrics', filters + '&week=2026-12-14&velocity=1&velocityRange=7d&project=site&epic=site-2', '/overview' + filters],
    ['/p/site/metrics', '?from=2026-12-01&to=2026-12-09&by=type&topic=goals', '/overview?from=2026-12-01&to=2026-12-09&by=type&topic=goals'],
    ['/p/site/metrics', '?by=project&week=2026-12-14&secret=test', '/overview'],
    ['/p/site/kanban', filters, '/overview'],
  ])('ne transporte que les filtres communs depuis %s%s', (pathname, search, expected) => {
    expect(overviewDestination({ pathname, search })).toBe(expected);
  });

  it('garde les filtres par le menu, « g m » et « g v »', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: [] } });
    const { user, router } = renderApp('/p/bdesk/metrics' + filters);
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    await within(nav).findByRole('link', { name: /beads-desktop/ });
    await user.click(nav.querySelector('summary')!);
    await user.click(within(nav).getByRole('link', { name: 'Vue globale' }));
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/overview', search: filters }));
    await user.keyboard('gm');
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/p/bdesk/metrics', search: filters }));
    await user.keyboard('gv');
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/overview', search: filters }));
  });

  it('garde les filtres par les deux commandes de la palette', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: [], mpm: [] } });
    const { user, router } = renderApp('/p/bdesk/metrics' + filters);
    await screen.findByRole('button', { name: /beads-desktop, changer de Projet/ });
    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Vue globale/ }));
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/overview', search: filters }));
    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Analyses/ }));
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/p/bdesk/metrics', search: filters }));
  });

  it('sur mobile, Tab puis Entrée rejoint la Vue globale sans choisir le Projet sélectionné', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: [], mpm: [] } });
    const { user, router } = renderApp('/p/mpm/metrics' + filters);
    const opener = await screen.findByRole('button', { name: /Mon-Pommier-Malin, changer de Projet/ });
    await user.click(opener);
    const dialog = await screen.findByRole('dialog');
    const link = within(dialog).getByRole('link', { name: 'Vue globale' });
    expect(link.getAttribute('href')).toBe('/overview' + filters);
    expect(within(dialog).getAllByRole('option')).toHaveLength(projectsResponse.projects.length);
    await user.tab();
    expect(document.activeElement).toBe(link);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/overview', search: filters }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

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

  it('liste tous les Projets sur mobile et avec « g p », et limite la recherche générale à huit Projets', async () => {
    const projects = Array.from({ length: 12 }, (_, i) => ({
      id: 'p' + i, prefix: 'p' + i, path: '/demo/' + i, name: 'Démo ' + i, mode: 'embedded' as const, status: 'ok' as const,
    }));
    stubApi({ projects: { projects, ignored: [] }, issues: { p0: [], p11: [] } });
    const { user, router } = renderApp('/p/p0/kanban');
    const opener = await screen.findByRole('button', { name: /Démo 0, changer de Projet/ });
    await user.keyboard('{Control>}k{/Control}');
    const general = await screen.findByRole('dialog');
    const group = within(general).getByRole('group', { name: 'Projets' });
    expect(within(group).getAllByRole('option')).toHaveLength(8);
    await user.keyboard('{Escape}');
    await user.click(opener);
    const mobile = await screen.findByRole('dialog');
    expect(within(mobile).getAllByRole('option')).toHaveLength(12);
    await user.keyboard('demo');
    expect(within(mobile).getAllByRole('option')).toHaveLength(12);
    await user.keyboard('{Escape}');
    await user.keyboard('gp');
    const keyboard = await screen.findByRole('dialog');
    expect(within(keyboard).getAllByRole('option')).toHaveLength(12);
    await user.keyboard('{End}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/p/p11/kanban'));
  });

  it('rend le focus au résumé après le choix d’un Projet au clavier', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: [], mpm: [] } });
    const { user, router } = renderApp('/p/bdesk/kanban');
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    const trigger = nav.querySelector('summary')!;
    await user.click(trigger);
    const project = await within(nav).findByRole('link', { name: /Mon-Pommier-Malin/ });
    project.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/p/mpm/kanban'));
    expect(nav.querySelector('details')?.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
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
