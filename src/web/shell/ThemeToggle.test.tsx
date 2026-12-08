import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { classesOf, names, rulesFor, selectorOf, type Rule } from '../test/compiledCss';
import { bdeskIssues, mpmIssues, projectsResponse } from '../test/fixtures';
import { renderApp, stubApi } from '../test/render';

/**
 * Le sélecteur de thème, dans la barre latérale (`tone="side"`) et dans la barre du haut du mobile (`tone="page"`) : chaque bouton n'a qu'une encre par état, au repos comme survolé,
 * et le choix fait porte la sienne (bdesk-9tc). Quand deux classes d'un bouton posent sa couleur dans le même état, c'est l'ordre de la feuille compilée qui choisit, pas celui du
 * composant : Tailwind range `.text-mark-ink` avant `.text-side-ink-3`, et le choix fait, en encre claire sur le jaune de la marque, tombait à 1,3:1 (1,6:1 en sombre, mesuré dans Chromium).
 *
 * jsdom ne calcule aucun style : le test lit ce que Tailwind écrit pour les classes de chaque bouton dans la feuille de l'application (test/compiledCss.ts), règle par règle, et range
 * les couleurs qu'elles posent par état : la condition de la règle (ses blocs `@…` et son sélecteur, la classe remplacée par `&`). Le contraste de ces encres sur leurs fonds est
 * l'affaire de design/contrast.test.ts (`mark-ink` sur `mark`, `side-ink-3` sur la barre latérale…).
 */

withAsyncTimeout(5_000);

const HOVER = '@media (hover: hover) &:hover';

/** Ce que chaque bouton doit déclarer, par barre : sa couleur de texte et son fond, état par état ; le choix fait, puis les autres. */
const EXPECTED = {
  side: {
    chosen: { color: { '&': ['var(--mark-ink)'] }, background: { '&': ['var(--mark)'] } },
    other: { color: { '&': ['var(--side-ink-3)'], [HOVER]: ['var(--side-ink)'] }, background: {} },
  },
  page: {
    chosen: { color: { '&': ['var(--ink)'] }, background: { '&': ['var(--panel)'] } },
    other: { color: { '&': ['var(--ink-3)'], [HOVER]: ['var(--ink)'] }, background: {} },
  },
};

/** Les valeurs que les classes du bouton posent pour `property`, par état (condition de la règle, la classe remplacée par `&`). */
function declaredByState(rules: readonly Rule[], button: HTMLElement, property: string): Record<string, string[]> {
  const states: Record<string, string[]> = {};
  for (const selector of classesOf(button).map(selectorOf))
    for (const rule of rules) {
      const value = rule.declarations[property];
      if (value !== undefined && names(rule, selector)) (states[[...rule.within, rule.selector.replace(selector, '&')].join(' ')] ??= []).push(value);
    }
  return states;
}

describe('sélecteur de thème', () => {
  it('une seule encre par bouton et par état, le choix fait compris, dans la barre latérale comme dans la barre du haut', async () => {
    stubApi({ projects: projectsResponse, issues: { bdesk: bdeskIssues, mpm: mpmIssues } });
    const { user } = renderApp('/overview');
    await screen.findByRole('navigation', { name: 'Navigation principale' });

    for (const choice of ['Thème clair', 'Thème sombre', 'Thème du système']) {
      const groups = screen.getAllByRole('group', { name: 'Thème' });
      const side = groups.find((group) => group.closest('aside'));
      await user.click(within(side!).getByRole('button', { name: choice }));

      // Les deux sélecteurs, celui de la barre latérale et celui de la barre du haut (que seul le mobile affiche).
      expect(groups.map((group) => (group.closest('aside') ? 'side' : group.closest('header') ? 'page' : 'ailleurs')).sort()).toEqual(['page', 'side']);
      for (const group of groups) {
        const tone = group.closest('aside') ? 'side' : 'page';
        const buttons = within(group).getAllByRole('button');
        const rules = await rulesFor(buttons.flatMap(classesOf));
        for (const button of buttons) {
          const chosen = button.getAttribute('aria-label') === choice;
          expect({
            choice,
            tone,
            button: button.getAttribute('aria-label'),
            pressed: button.getAttribute('aria-pressed'),
            color: declaredByState(rules, button, 'color'),
            background: declaredByState(rules, button, 'background-color'),
          }).toEqual({ choice, tone, button: button.getAttribute('aria-label'), pressed: String(chosen), ...EXPECTED[tone][chosen ? 'chosen' : 'other'] });
        }
      }
    }
  });
});
