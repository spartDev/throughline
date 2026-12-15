import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeLearning } from '../../domain/learning';
import { parseLearning } from '../../domain/learning-input';
import { queryKeys } from '../data/hooks';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language';
import { shownText, spokenText } from '../metrics/testing';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { classesOf, declared, lengthOf, ownRules, rulesFor } from '../test/compiledCss';
import { issue, projectsResponse } from '../test/fixtures';
import { renderApp, stubApi } from '../test/render';

withAsyncTimeout(5_000);
afterEach(() => window.localStorage.clear());

const epic = issue({ id: 'bdesk-10', title: 'Les envois', type: 'epic', targetOutcome: 'Réduire les pertes', hasLearning: true });
const proof = { id: 'p', availableAt: '2026-10-05T09:00:00Z', observation: 'Les pertes précèdent le tri.', verdict: 'refuted', sourceKind: 'user_observation', reference: 'fiche-21' };
const decision = {
  id: 'd', evidenceIds: ['p'], decisiveEvidenceId: 'p', decidedAt: '2026-10-05T14:00:00Z', choice: 'stop',
  reason: 'Le tri est fiable.', planBefore: 'Acheter du papier', planAfter: 'Contrôler les lots',
};
const change = { id: 'c', arbitrationId: 'd', kind: 'declined_ticket', basis: 'history', reference: 'bdesk-11', effectiveAt: '2026-10-06T10:00:00Z' };
const episode = {
  id: 'essai', hypothesis: 'Les étiquettes sont illisibles.', targetAtStart: 'Éviter les retours', decisionRule: 'Arrêter si le tri est fiable.',
  evidence: [proof], arbitrations: [decision], changes: [change], followUp: { question: 'Les pertes ont-elles diminué ?' },
};
const now = Date.parse('2026-10-08T10:00:00Z');
const url = '/api/projects/bdesk/issues/bdesk-10/learning';

function open(data: unknown[] = [episode], enabled = true) {
  const child = issue({ id: 'bdesk-11', title: 'Relire les fiches', parentId: epic.id });
  const fetch = stubApi({ projects: projectsResponse, issues: { bdesk: [enabled ? epic : { ...epic, hasLearning: undefined }, child] } });
  const base = fetch.getMockImplementation()!;
  const learning = analyzeLearning(parseLearning({ version: 1, episodes: data }), now, [{ id: 'bdesk-11', kind: 'declined_ticket', at: Date.parse(change.effectiveAt) }]);
  fetch.mockImplementation(async (input) => String(input) === url ? new Response(JSON.stringify({ learning })) : base(input));
  return { ...renderApp('/p/bdesk/epics?epic=bdesk-10', { languageSwitch: true }), calls: () => fetch.mock.calls.filter(([path]) => path === url).length };
}

describe('la page Epic, entre Outcome visé et Avancement', () => {
  it('montre le changement, son motif, l’effet encore à vérifier, les durées en heures et le ticket, puis les sources dans un volet accessible au clavier', async () => {
    const { user, queryClient, calls } = open();
    await screen.findByText(proof.observation);
    const block = screen.getByRole('region', { name: 'Apprentissage' });
    expect(within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).slice(0, 3).map((node) => node.textContent))
      .toEqual(['Outcome visé', 'Apprentissage', 'Avancement']);
    for (const line of ['Changement vérifié', 'Hypothèse réfutée', episode.hypothesis, 'Arrêter', decision.reason, decision.planBefore, decision.planAfter, 'À vérifier', episode.followUp.question]) {
      expect(block.textContent).toContain(line);
    }
    expect(shownText(block)).toContain('25 h');
    expect(shownText(block)).toContain('5 h');
    expect(shownText(block)).toContain('20 h');
    expect(spokenText(block)).toContain('25 heures');
    expect(within(block).getByRole('link').getAttribute('href')).toBe('/p/bdesk/t/bdesk-11');
    const summary = block.querySelector('summary')!;
    // jsdom n'associe pas la touche Entrée au clic d'un résumé natif. Le parcours et l'ouverture se testent séparément.
    within(block).getByRole('link').focus();
    await user.tab();
    expect(document.activeElement).toBe(summary);
    await user.click(summary);
    expect(summary.closest('details')?.open).toBe(true);
    for (const label of [episode.targetAtStart, episode.decisionRule, proof.reference]) expect(block.textContent).toContain(label);
    expect(calls()).toBe(1);
    await act(async () => { await queryClient.invalidateQueries({ queryKey: queryKeys.issues('bdesk') }); });
    await waitFor(() => expect(calls()).toBe(2));
  });

  it.each(['Échap', 'Retour'])('%s rend le focus à la trace et la remet à l’écran, sans détourner le retour depuis la liste des Enfants', async (close) => {
    const { user, router } = open();
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    try {
      const trace = await screen.findByRole('link', { name: change.reference });
      trace.focus();
      await user.keyboard('{Enter}');
      await screen.findByRole('dialog');
      if (close === 'Échap') await user.keyboard('{Escape}');
      else await act(() => router.navigate(-1));
      const returned = await screen.findByRole('link', { name: change.reference });
      expect(document.activeElement).toBe(returned);
      expect(scrolled).toContain(returned);
      await user.click(screen.getByRole('link', { name: /Relire les fiches/ }));
      await screen.findByRole('dialog');
      await user.keyboard('{Escape}');
      const other = await screen.findByRole('link', { name: change.reference });
      expect(document.activeElement).not.toBe(other);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('laisse la page et les lectures intactes sans clé', async () => {
    const { calls } = open([], false);
    await screen.findByRole('heading', { name: 'Avancement' });
    expect(screen.queryByRole('region', { name: 'Apprentissage' })).toBeNull();
    expect(calls()).toBe(0);
  });

  it('en anglais distingue le verdict humain de celui de l’hypothèse, et une référence libre n’est jamais un lien ni du balisage', async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const reference = 'https://example.org/a<script>abc</script>';
    const followUp = { ...episode.followUp, observedAt: '2026-10-07T10:00:00Z', observation: 'Aucune perte.', reference, verdict: 'achieved' };
    open([{ ...episode, evidence: [{ ...proof, sourceKind: 'test_result' }], changes: [{ ...change, basis: 'declared', kind: 'control_applied', reference }], followUp }]);
    await screen.findByText(proof.observation);
    const block = screen.getByRole('region', { name: 'Learning' });
    for (const line of ['Hypothesis refuted', 'Reported change', 'Target outcome achieved', 'Test result', 'Human assessment', followUp.observation, reference]) expect(block.textContent).toContain(line);
    expect(block.querySelector('a, script')).toBeNull();
  });

  it('garde le résultat déclaré et sa cible initiale quand le ticket ne confirme pas le changement', async () => {
    const followUp = { ...episode.followUp, observedAt: '2026-10-07T10:00:00Z', observation: 'Deux pertes.', reference: 'fiche-35', verdict: 'missed' };
    open([{ ...episode, evidence: [{ ...proof, sourceKind: 'interview' }], changes: [{ ...change, reference: 'p-88' }], followUp }]);
    await screen.findByText(proof.observation);
    const block = screen.getByRole('region', { name: 'Apprentissage' });
    for (const line of ['Entretien', 'Changement non vérifié', 'Bilan humain', 'Outcome visé manqué']) expect(block.textContent).toContain(line);
    expect(within(block).queryByRole('link')).toBeNull();
    expect(within(block).getByText(episode.targetAtStart).closest('details')).toBeNull();
  });

  it('distingue des épisodes ouverts et signale un épisode ambigu sans déduire d’effet', async () => {
    open([{ ...episode, changes: [] }, { ...episode, id: 'seul', arbitrations: [], changes: [] }, { id: 'illisible', supersedesId: 'avant' }]);
    await screen.findByText('À décider');
    expect(screen.getByText('À appliquer')).toBeTruthy();
    expect(screen.getByText('Une partie de l’apprentissage est illisible.')).toBeTruthy();
    expect(screen.queryByText('Outcome visé atteint')).toBeNull();
  });

  it('prévoit à 320 et 375 px des cibles d’au moins 24 px et le retour à la ligne des textes sans espaces', async () => {
    const long = 'a'.repeat(1800);
    open([{ ...episode, evidence: [{ ...proof, observation: long }] }]);
    const title = await screen.findByText(long);
    const region = screen.getByRole('region', { name: 'Apprentissage' });
    for (const target of [region.querySelector('summary')!, within(region).getByRole('link'), region]) {
      const sheet = await rulesFor(classesOf(target));
      const own = ownRules(sheet, target, ['min-height', 'min-width', 'overflow-wrap'], []);
      for (const width of [320, 375]) {
        if (target === region) {
          expect(target.contains(title)).toBe(true);
          expect(declared(own, ['overflow-wrap'], width)).toBe('anywhere');
        } else {
          expect(lengthOf(sheet, declared(own, ['min-height'], width) ?? '0px', 16)).toBeGreaterThanOrEqual(target.tagName === 'A' ? 44 : 24);
          if (target.tagName === 'A') expect(lengthOf(sheet, declared(own, ['min-width'], width) ?? '0px', 16)).toBeGreaterThanOrEqual(44);
        }
      }
    }
  });
});
