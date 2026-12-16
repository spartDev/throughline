import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { classesOf, declared, lengthOf, ownRules, rulesFor, type Rule } from '../test/compiledCss';
import { issue, projectsResponse } from '../test/fixtures';
import { renderApp, stubApi } from '../test/render';

/**
 * Le lien de retour aux Epics occupe sa ligne dans l’en-tête. Les deux actions sous le titre sont côte à côte au bureau
 * et empilées sur mobile. La cible des trois liens dépasse le minimum de 24 px (WCAG 2.5.8, bdesk-38k.85), même sur mobile.
 *
 * jsdom ne calcule pas la mise en page. On lit les déclarations des classes dans la vraie feuille compilée par Tailwind et
 * on refuse les formes qu’on ne sait pas interpréter, par exemple un raccourci de marge ou une condition autre que la largeur.
 * Les ancêtres, le retour à la ligne et le recouvrement lors du défilement restent à vérifier dans un navigateur.
 */

withAsyncTimeout(5_000);

/** La police racine du navigateur, en px : le `rem` des longueurs lues. */
const ROOT = 16;

/** Ce que ce test lit : les propriétés dont dépendent la boîte des liens et l'empilement de leur phrase. */
const READ = ['min-height', 'margin-block', 'padding-block', 'width', 'max-width', 'display', 'align-items', 'flex-direction', 'row-gap'];
/** Les écritures voisines qu'il ne sait pas lire : une règle d'une classe de l'élément qui en déclare une le fait échouer, au lieu de laisser passer en silence ce qu'elle change. */
const UNREAD_BOX = ['margin', 'margin-top', 'margin-bottom', 'padding', 'padding-top', 'padding-bottom'];
/** Sur la phrase, l'écart se lit par `row-gap` : le raccourci `gap` aussi serait refusé (sur un lien, `gap` espace l'icône de son texte : il ne dit rien de la boîte). */
const UNREAD_PHRASE = [...UNREAD_BOX, 'gap'];

/** Les règles de feuille de style d'un jeu de classes, compilées une fois par jeu : Tailwind met une centaine de millisecondes à le faire. */
const sheets = new Map<string, Promise<Rule[]>>();
const sheetOf = (element: Element) => {
  const classes = classesOf(element);
  const key = classes.join(' ');
  if (!sheets.has(key)) sheets.set(key, rulesFor(classes));
  return sheets.get(key) as Promise<Rule[]>;
};

/** Ce que les classes d'un élément déclarent, à une largeur de fenêtre : une longueur en px (`0` : aucune déclaration), ou le texte de la valeur. */
async function declarationsOf(element: Element, unreadable: readonly string[] = UNREAD_BOX) {
  const sheet = await sheetOf(element);
  const own = ownRules(sheet, element, READ, unreadable);
  const value = (property: string, viewport: number) => declared(own, [property], viewport);
  const length = (property: string, viewport: number) => lengthOf(sheet, value(property, viewport) ?? '0px', ROOT);
  return { value, length };
}

const LINKS = ['Epics', 'Ouvrir le ticket', 'Voir au kanban'];
const SENTENCE = ['Ouvrir le ticket', 'Voir au kanban'];
/** 375 px : un téléphone (la barre mobile) ; 1280 px : le bureau (le fil d'Ariane). */
const VIEWPORTS = [375, 1280];

const EPIC = issue({ id: 'bdesk-e1', title: 'Une Epic', type: 'epic', priority: 1 });

/** Se limiter à l’en-tête de page et son contenu, la navigation du projet contient aussi un lien « Epics ». */
async function openPage(path: string, title: string) {
  stubApi({ projects: projectsResponse, issues: { bdesk: [EPIC, issue({ id: 'bdesk-a', title: 'Un Enfant', parentId: EPIC.id })] } });
  renderApp(path);
  const heading = await screen.findByRole('heading', { level: 1, name: title });
  return within(heading.closest('header')?.parentElement as HTMLElement);
}

describe('la page Epic : les liens du haut, lus dans la feuille de style', () => {
  it.each(VIEWPORTS.flatMap((viewport) => LINKS.map((name) => [viewport, name] as const)))('à %i px, « %s » garde une cible confortable en compensant les marges de 2 px', async (viewport, name) => {
    const page = await openPage('/p/bdesk/epics?epic=bdesk-e1', 'Une Epic');

    const { length } = await declarationsOf(page.getByRole('link', { name }));

    expect(length('min-height', viewport), `hauteur minimale à ${viewport} px`).toBeGreaterThanOrEqual(name === 'Epics' ? 32 : 40);
    expect(length('margin-block', viewport), `marge verticale à ${viewport} px`).toBe(-2);
  });

  it.each(VIEWPORTS)('à %i px, « Epics » prend toute la ligne, l’icône et le texte alignés', async (viewport) => {
    const page = await openPage('/p/bdesk/epics?epic=bdesk-e1', 'Une Epic');

    const { value } = await declarationsOf(page.getByRole('link', { name: 'Epics' }));

    expect(value('width', viewport), `largeur à ${viewport} px`).toBe('100%');
    expect(value('max-width', viewport) ?? 'none', `largeur maximale à ${viewport} px`).toBe('none');
    expect(value('display', viewport), `affichage à ${viewport} px`).toMatch(/^(inline-)?flex$/);
    expect(value('align-items', viewport), `alignement à ${viewport} px`).toBe('center');
  });

  it.each(VIEWPORTS.flatMap((viewport) => SENTENCE.map((name) => [viewport, name] as const)))('à %i px, le texte de « %s » reste en place : son rembourrage compense sa marge négative', async (viewport, name) => {
    const page = await openPage('/p/bdesk/epics?epic=bdesk-e1', 'Une Epic');

    const { length } = await declarationsOf(page.getByRole('link', { name }));

    expect(length('padding-block', viewport) + length('margin-block', viewport), `rembourrage et marge à ${viewport} px`).toBe(0);
  });

  it('range « Ouvrir le ticket » et « Voir au kanban » l’un sous l’autre sous 768 px, côte à côte dès 768 px', async () => {
    const page = await openPage('/p/bdesk/epics?epic=bdesk-e1', 'Une Epic');
    const phrase = page.getByRole('link', { name: 'Ouvrir le ticket' }).parentElement as HTMLElement;

    const { value } = await declarationsOf(phrase, UNREAD_PHRASE);

    expect(phrase.contains(page.getByRole('link', { name: 'Voir au kanban' })), 'les deux liens sont dans la même phrase').toBe(true);
    expect(value('display', 1280)).toBe('flex');
    for (const viewport of [175, 375, 767]) expect(value('flex-direction', viewport), `sens à ${viewport} px`).toBe('column');
    for (const viewport of [768, 1280]) expect(value('flex-direction', viewport) ?? 'row', `sens à ${viewport} px`).toBe('row');
  });

  it('écarte les deux liens empilés de 12 px sous 11 rem, puis de 8 px dès 11 rem', async () => {
    const page = await openPage('/p/bdesk/epics?epic=bdesk-e1', 'Une Epic');
    const phrase = page.getByRole('link', { name: 'Ouvrir le ticket' }).parentElement as HTMLElement;
    const { length } = await declarationsOf(phrase, UNREAD_PHRASE);
    const { length: margin } = await declarationsOf(page.getByRole('link', { name: 'Ouvrir le ticket' }));

    // Entre les boîtes de deux liens empilés : l'écart de la phrase, plus la marge négative du lien du dessus (en bas) et celle du lien du dessous (en haut).
    const between = (viewport: number) => length('row-gap', viewport) + 2 * margin('margin-block', viewport);

    expect(between(175), 'écart entre les boîtes à 175 px').toBeGreaterThanOrEqual(12);
    for (const viewport of [176, 375, 767]) expect(between(viewport), `écart entre les boîtes à ${viewport} px`).toBe(8);
  });

  it.each([
    ['d’une Epic introuvable', '/p/bdesk/epics?epic=bdesk-zzz', 'Epic introuvable'],
    ['d’un ticket qui n’est pas une Epic', '/p/bdesk/epics?epic=bdesk-a', 'Ce n’est pas une Epic'],
  ])('« Epics » est le même lien, de 32 px et sur toute la ligne, à 375 et à 1280 px, sur la page %s', async (_page, path, title) => {
    const page = await openPage(path, title);

    const { value, length } = await declarationsOf(page.getByRole('link', { name: 'Epics' }));

    for (const viewport of VIEWPORTS) {
      expect(length('min-height', viewport), `hauteur minimale à ${viewport} px`).toBeGreaterThanOrEqual(32);
      expect(length('margin-block', viewport), `marge verticale à ${viewport} px`).toBe(-2);
      expect(value('width', viewport), `largeur à ${viewport} px`).toBe('100%');
      expect(value('max-width', viewport) ?? 'none', `largeur maximale à ${viewport} px`).toBe('none');
    }
  });
});
