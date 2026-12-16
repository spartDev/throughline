import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLearning } from '../../domain/learning-input';
import { queryKeys } from '../data/hooks';
import type { Project, ProjectLearningResponse } from '../data/types';
import { EVENING_KEY, readBook, writeNote } from '../evening/book';
import { changeDecision, contributionDraft, prepare, readContributions } from '../evening/contributions';
import { type Note, projectOrigin } from '../evening/notes';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { installFakeEventSource } from '../test/eventSource';
import { setBrowserLanguages } from '../test/languages';
import { renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');
const now = new Date('2026-03-30T10:05:00Z');
const project: Project = { id: 'vent', name: 'Les moulins', path: '/dev/moulins', prefix: 'vent', mode: 'embedded', status: 'ok' };
const source = { ...project, origin: projectOrigin(project), canLink: true };
const week = '2026-03-23';
const url = '/p/vent/metrics?week=' + week;
const note: Note = {
  id: 'ma-cle-privee', version: 1, day: '2026-03-26', created: 10, learned: 'Premier texte confidentiel', decisions: 'Choix confidentiel',
  questions: [{ text: 'Demander au voisin ?', resolved: false }],
  context: { project: project.id, origin: source.origin, episode: { epic: 'vent-5', id: 'vitesse' } },
};
const observation = 'Le relevé varie de 3 à 9.';
const reference = 'Feuille 87';
const draft = {
  choice: 'adjust' as const, reason: 'Les rafales faussent le relevé.', planBefore: 'Mesurer à midi', planAfter: 'Faire la moyenne',
  question: 'Quel écart demain ?', decidedAt: '2026-03-30T11:35', availableAt: '2026-03-27T12:40', confirmed: true,
};
const contribution = () => readContributions(source, week)[0]!;
const stored = () => readBook().notes[0]!;
const changed = () => fireEvent(window, new StorageEvent('storage', { key: EVENING_KEY + note.id }));
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const region = (name: string) => screen.getByRole('region', { name }).textContent!;
const secrets = [note.id, note.learned, note.decisions, note.questions[0]!.text, project.path, source.origin];

async function prepareNote(linked = true, decided = false) {
  const base = linked ? note : { ...note, context: { ...note.context!, episode: null } };
  const form = { ...contributionDraft(base, [source]), sourceKind: 'metric' as const, observation, reference };
  await writeNote(null, prepare(base, form, [source])!);
  if (decided) await changeDecision(source, week, contribution(), draft);
}

async function enterDecision(user: ReturnType<typeof renderApp>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Consigner la décision' }));
  await user.click(field('Maintenir'));
  fill('Raison du choix', draft.reason);
  fill('Plan initial', draft.planBefore);
  await user.click(field('Je confirme que nous avons pris cette décision ensemble.'));
}

function serve() {
  const data: ProjectLearningResponse = { projectOrigin: source.origin, epics: [], traces: [], epicCount: 1 };
  const requests = stubApi({ projects: { projects: [project], ignored: [] } });
  const fallback = requests.getMockImplementation()!;
  requests.mockImplementation(async (input) => input === '/api/projects/vent/learning' ? Response.json(data) : fallback(input));
  return { data, requests };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  installFakeEventSource();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Du bilan à la décision d’équipe', () => {
  it('consigne au clavier depuis une observation décochée, puis copie uniquement à la demande', async () => {
    await prepareNote();
    const { requests } = serve();
    const { user, router } = renderApp(url + '#weekly-copy', { strict: true });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const section = await screen.findByRole('region', { name: 'Du Brief du soir' });
    expect(document.activeElement).toBe(within(section).getByRole('heading'));
    const reads = requests.mock.calls.length;
    await user.click(screen.getByText('Aperçu du bilan'));
    await user.click(screen.getByText('Aperçu de la version anonyme'));
    const baseline = region('Aperçu du bilan');
    const anonymous = region('Aperçu de la version anonyme');
    expect(field('Inclure dans le bilan').checked).toBe(false);
    button('Consigner la décision').focus();
    await user.keyboard('{Enter}');
    const editor = screen.getByRole('dialog');
    expect(editor.textContent).toContain(observation);
    expect(editor.textContent).toContain(reference);
    const options = screen.getAllByRole<HTMLInputElement>('radio');
    expect(options).toHaveLength(5);
    expect(options.some((radio) => radio.checked)).toBe(false);
    expect(field('Date de la décision').value).toBe('2026-03-30T12:05');
    expect(field('Preuve disponible le').value).toBe('');
    await user.click(field('Ajuster'));
    fill('Raison du choix', draft.reason);
    fill('Plan initial', draft.planBefore);
    fill('Nouveau plan', draft.planBefore);
    expect(screen.getByRole('alert').textContent).toContain('ce qui change');
    fill('Nouveau plan', draft.planAfter);
    fill('Que vérifier ensuite ?', draft.question);
    fill('Date de la décision', draft.decidedAt);
    fill('Preuve disponible le', draft.decidedAt);
    expect(screen.getByRole('alert').textContent).toContain('avant la décision');
    fill('Preuve disponible le', draft.availableAt);
    expect(button('Enregistrer la décision').disabled).toBe(true);
    await user.click(field('Je confirme que nous avons pris cette décision ensemble.'));
    await user.click(button('Enregistrer la décision'));
    await screen.findByText('Consignée ici');
    await waitFor(() => expect(document.activeElement).toBe(button('Copier pour l’agent de l’Epic')));
    expect(section.textContent).toContain(draft.reason);
    expect(field('Inclure l’observation et la décision').checked).toBe(false);
    expect(region('Aperçu du bilan')).toBe(baseline);
    expect(write).not.toHaveBeenCalled();
    await user.click(field('Inclure l’observation et la décision'));
    const complete = region('Aperçu du bilan');
    expect(region('Aperçu de la version anonyme')).toBe(anonymous);
    for (const text of [observation, reference, draft.reason, draft.planBefore, draft.planAfter, draft.question, 'Ajuster']) {
      expect(complete).toContain(text);
      expect(anonymous).not.toContain(text);
    }
    await user.click(button('Copier le bilan'));
    expect(write).toHaveBeenLastCalledWith(complete);
    await user.click(button('Copier la version anonyme'));
    expect(write).toHaveBeenLastCalledWith(anonymous);
    await user.click(button('Copier pour l’agent de l’Epic'));
    const preview = region('Texte pour l’agent de l’Epic');
    expect(write).toHaveBeenCalledTimes(2);
    for (const secret of [...secrets, contribution().revision]) {
      expect(complete).not.toContain(secret);
      expect(preview).not.toContain(secret);
      expect(JSON.stringify(router.state.location)).not.toContain(secret);
      expect(JSON.stringify(requests.mock.calls)).not.toContain(secret);
    }
    expect(complete).not.toContain(contribution().decision!.id);
    await user.click(button('Copier le texte'));
    expect(write).toHaveBeenLastCalledWith(preview);
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Retrouvée sur l’Epic')).toBeNull();
    expect(requests.mock.calls).toHaveLength(reads);
    expect(contribution().decision).toMatchObject({ decidedAt: '2026-03-30T09:35:00.000Z', availableAt: '2026-03-27T11:40:00.000Z' });
  });

  it('ne suppose aucun décalage entre deux heures identiques et conserve les passages choisis à la modification', async () => {
    vi.setSystemTime(Date.parse('2026-10-25T01:30:28Z'));
    await prepareNote();
    serve();
    const { user } = renderApp(url);
    await enterDecision(user);
    const decision = 'Heure de la décision';
    const proof = 'Heure de la preuve';
    const first = '2026-10-25T00:30:00.000Z';
    const second = '2026-10-25T01:30:00.000Z';
    expect(field(decision).value).toBe(second);
    expect(screen.queryByLabelText(proof)).toBeNull();
    fill('Preuve disponible le', '2026-10-25T02:30');
    expect(field(proof).value).toBe('');
    expect(button('Enregistrer la décision').disabled).toBe(true);
    await user.selectOptions(field(proof), 'Second passage (UTC+01:00)');
    expect(screen.getByRole('alert').textContent).toContain('avant la décision');
    await user.selectOptions(field(proof), 'Premier passage (UTC+02:00)');
    await user.click(button('Enregistrer la décision'));
    expect(contribution().decision).toMatchObject({ availableAt: first, decidedAt: second });
    await user.click(button('Modifier la décision'));
    expect(field(decision).value).toBe(second);
    expect(field(proof).value).toBe(first);
    fill('Date de la décision', '2026-10-25T02:29');
    expect(field(decision).value).toBe('');
    await user.click(field('Je confirme que nous avons pris cette décision ensemble.'));
    expect(button('Enregistrer la décision').disabled).toBe(true);
    await user.selectOptions(field(decision), 'Second passage (UTC+01:00)');
    await user.click(button('Enregistrer la décision'));
    expect(contribution().decision).toMatchObject({ availableAt: first, decidedAt: '2026-10-25T01:29:00.000Z' });
  });

  it('retrouve le fragment relu après la semaine et perd le rapprochement si la preuve ou l’origine change', async () => {
    await prepareNote(true, true);
    const { data, requests } = serve();
    const { user, queryClient } = renderApp(url + '&range=90d#weekly-copy');
    await screen.findByText('Consignée ici');
    const reads = requests.mock.calls.length;
    await user.click(button('Copier pour l’agent de l’Epic'));
    const preview = region('Texte pour l’agent de l’Epic');
    const json = JSON.parse(preview.slice(preview.indexOf('{')));
    await user.click(button('Fermer'));
    const box = field('Inclure l’observation et la décision');
    await user.click(box);
    const update = (origin: string, reference: string) => {
      const entry = { id: json.episode, evidence: [{ ...json.evidence[0], reference }], arbitrations: json.arbitrations };
      const input = parseLearning({ version: 1, episodes: [entry] });
      expect(input.invalid).toBe(false);
      const epics = [{ id: json.epic, title: 'Mesures', input }];
      act(() => { queryClient.setQueryData(queryKeys.projectLearning(project.id), { ...data, epics, projectOrigin: origin }); });
    };
    update(source.origin, reference);
    await screen.findByText('Retrouvée sur l’Epic');
    const area = within(screen.getByRole('region', { name: 'Du Brief du soir' }));
    expect(area.getByRole('link').getAttribute('href')).toBe('/p/vent/epics?epic=vent-5&episode=vitesse&week=2026-03-23&range=90d');
    expect(document.activeElement).toBe(box);
    expect(region('Faits de la semaine')).not.toContain(draft.reason);
    update(source.origin, 'Feuille 88');
    await screen.findByText(/Des identifiants/);
    expect(screen.queryByText('Retrouvée sur l’Epic')).toBeNull();
    update('0000000000000000', reference);
    await waitFor(() => expect(screen.queryByText('Du Brief du soir')).toBeNull());
    expect(document.body.textContent).not.toContain(draft.reason);
    update(source.origin, reference);
    await screen.findByText('Retrouvée sur l’Epic');
    expect(field('Inclure l’observation et la décision').checked).toBe(false);
    expect(requests.mock.calls).toHaveLength(reads);
  });

  it('propose à l’agent la cible retrouvée et ferme l’aperçu si ce rapprochement change', async () => {
    await prepareNote(false, true);
    const { data } = serve();
    const { user, queryClient } = renderApp(url);
    const preview = async () => {
      await user.click(await screen.findByRole('button', { name: 'Copier pour l’agent de l’Epic' }));
      const text = region('Texte pour l’agent de l’Epic');
      return JSON.parse(text.slice(text.indexOf('{')));
    };
    const { evidence, arbitrations, episode } = await preview();
    expect(episode).toBeNull();
    const input = parseLearning({ version: 1, episodes: [{ id: 'ventilation', evidence, arbitrations }] });
    const update = async (...ids: string[]) => {
      const epics = ids.map((id) => ({ id, title: 'Mesures', input }));
      act(() => { queryClient.setQueryData(queryKeys.projectLearning(project.id), { ...data, epics }); });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await update('vent-17');
    expect(await preview()).toMatchObject({ epic: 'vent-17', episode: 'ventilation' });
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    const copy = button('Copier le texte');
    // Le clic peut précéder le rendu qui annonce la collision.
    const changed = update('vent-17', 'vent-24');
    fireEvent.click(copy);
    await changed;
    expect(write).not.toHaveBeenCalled();
    expect(await preview()).toMatchObject({ epic: null, episode: null });
    expect(contribution().episode).toBeNull();
  });

  it('en anglais, maintient le plan sans inventer d’épisode ou de disponibilité, même après un refus de copie', async () => {
    setBrowserLanguages(['en']);
    await prepareNote(false);
    serve();
    const { user } = renderApp(url, { languageSwitch: true });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Refus')).mockResolvedValue(undefined);
    await user.click(await screen.findByRole('checkbox', { name: 'Include in the review' }));
    await user.click(button('Record the decision'));
    await user.click(field('Maintain'));
    expect(screen.queryByText('New plan')).toBeNull();
    fill('Reason for the decision', 'It works');
    fill('Previous plan', 'Keep measuring');
    await user.click(field('I confirm that we made this decision together.'));
    await user.click(button('Save the decision'));
    await screen.findByText('Recorded here');
    expect(field('Include the observation and decision').checked).toBe(false);
    await user.click(button('Copy for the Epic’s agent'));
    const preview = region('Text for the Epic’s agent');
    expect(preview).toContain('Ask me to confirm');
    expect(preview).toContain('"epic": null');
    expect(preview).not.toContain('availableAt');
    expect(preview).not.toContain('planAfter');
    await user.click(button('Copy text'));
    await screen.findByText(/Copy failed/);
    expect(region('Text for the Epic’s agent')).toBe(preview);
    await user.click(button('Copy text'));
    expect(write).toHaveBeenLastCalledWith(preview);
    await screen.findByText(/Text copied/);
  });

  it('signale dans un autre aperçu l’échec de la copie précédente', async () => {
    await prepareNote(true, true);
    const other = { ...note, id: 'seconde', day: '2026-03-27' };
    const form = { ...contributionDraft(other, [source]), sourceKind: 'metric' as const, observation: 'Second relevé', reference };
    await writeNote(null, prepare(other, form, [source])!);
    await changeDecision(source, week, readContributions(source, week)[1]!, { ...draft, reason: 'Second choix' });
    serve();
    const { user } = renderApp(url);
    let reject!: () => void;
    const pending = new Promise<void>((_, fail) => { reject = () => fail(new DOMException('Refus')); });
    vi.spyOn(navigator.clipboard, 'writeText').mockReturnValueOnce(pending).mockRejectedValueOnce(new DOMException('Refus'));
    const [first, second] = await screen.findAllByRole('button', { name: 'Copier pour l’agent de l’Epic' });
    await user.click(first!);
    await user.click(button('Copier le texte'));
    await user.click(button('Fermer'));
    await user.click(second!);
    expect(button('Copier le texte').getAttribute('aria-disabled')).toBe('true');
    await act(async () => reject());
    const preview = within(screen.getByRole('dialog'));
    expect(preview.getByRole('alert').textContent).toBe('La copie précédente a échoué.');
    await user.click(button('Copier le texte'));
    expect(preview.getByRole('alert').textContent).toContain('Copie impossible');
  });

  it('garde la saisie en cas d’abandon, de quota et de conflit avec une autre fenêtre', async () => {
    await prepareNote();
    serve();
    const { user, router } = renderApp(['/', url]);
    await enterDecision(user);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.keyboard('{Escape}');
    await user.click(button('Continuer à écrire'));
    await act(() => router.navigate(-1));
    await user.click(button('Continuer à écrire'));
    const quota = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('Quota'); });
    await user.click(button('Enregistrer la décision'));
    await screen.findByText(/Modification non enregistrée/);
    expect(stored().version).toBe(2);
    quota.mockRestore();
    await changeDecision(source, week, contribution(), { ...draft, reason: 'La version de l’autre fenêtre' });
    changed();
    expect(screen.getByRole('alert').textContent).toContain('Cette contribution a changé');
    expect(button('Enregistrer la décision').disabled).toBe(true);
    expect(field('Raison du choix').value).toBe(draft.reason);
    expect(screen.getByRole('dialog').textContent).not.toContain(observation);
    await user.click(button('Annuler'));
    await user.click(button('Quitter sans enregistrer'));
    await screen.findByText('La version de l’autre fenêtre');
  });

  it('garde le brouillon mais masque la preuve quand l’origine devient incertaine, même pendant un verrou', async () => {
    await prepareNote();
    const { data } = serve();
    const { user, queryClient } = renderApp(url, { languageSwitch: true });
    await enterDecision(user);
    act(() => setBrowserLanguages(['en'], { notify: true }));
    expect(field('Reason for the decision').value).toBe(draft.reason);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const request = async (_key: string, operation: () => string) => { await pending; return operation(); };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    try {
      await user.click(button('Save the decision'));
      act(() => { queryClient.setQueryData(queryKeys.projectLearning(project.id), { ...data, projectOrigin: undefined }); });
      await screen.findByText(/This contribution changed/);
      expect(document.body.textContent).not.toContain(observation);
      expect(field('Reason for the decision').value).toBe(draft.reason);
      await act(async () => release());
      expect(button('Save the decision').disabled).toBe(true);
      expect(stored().version).toBe(2);
      act(() => { queryClient.setQueryData(queryKeys.projectLearning(project.id), data); });
      await waitFor(() => expect(button('Save the decision').disabled).toBe(false));
      expect(screen.queryByRole('alert')).toBeNull();
      await user.click(button('Save the decision'));
      expect(contribution().decision?.reason).toBe(draft.reason);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it.each([false, true])('réessaie une écriture invérifiable en protégeant la saisie suivante et toute version concurrente (%s)', async (concurrent) => {
    await prepareNote();
    serve();
    const { user } = renderApp(url);
    await enterDecision(user);
    const key = EVENING_KEY + note.id;
    const read = localStorage.getItem.bind(localStorage);
    const write = vi.spyOn(localStorage, 'setItem');
    const unverified = async () => {
      write.mockClear();
      const get = vi.spyOn(localStorage, 'getItem').mockImplementation((id) => {
        if (id === key && write.mock.calls.some(([written]) => written === id)) throw Error('Indisponible');
        return read(id);
      });
      await user.click(button('Enregistrer la décision'));
      get.mockRestore();
      expect(screen.getByRole('alert').textContent).toContain('Vous pouvez réessayer');
      expect(button('Enregistrer la décision').disabled).toBe(false);
      fireEvent(window, new Event('focus'));
    };
    await unverified();
    const first = stored();
    expect(first.contribution?.decision?.reason).toBe(draft.reason);
    fill('Raison du choix', 'Deuxième essai');
    await unverified();
    const second = stored();
    expect(second.contribution?.decision).toEqual({ ...first.contribution?.decision, reason: 'Deuxième essai' });
    fill('Raison du choix', 'Suite de la saisie');
    if (concurrent) await writeNote(second, { ...second, learned: 'Autre saisie privée' });
    fireEvent(window, new Event('focus'));
    await user.click(button('Enregistrer la décision'));
    if (concurrent) {
      expect(screen.getByRole('alert').textContent).toContain('Cette contribution a changé');
      expect(stored()).toEqual({ ...second, learned: 'Autre saisie privée' });
    } else {
      await screen.findByText('Suite de la saisie');
      expect(stored().contribution?.decision).toEqual({ ...first.contribution?.decision, reason: 'Suite de la saisie' });
    }
  });

  it('suspend le brouillon si le Projet ou le stockage manque et reprend sur la même origine', async () => {
    await prepareNote();
    serve();
    const { user, queryClient } = renderApp(url);
    await enterDecision(user);
    const update = (...projects: Project[]) => act(() => { queryClient.setQueryData(queryKeys.projects, { projects, ignored: [] }); });
    update();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    update({ ...project, path: '/dev/autre' });
    await screen.findByText(/Cette contribution a changé/);
    expect(document.body.textContent).not.toContain(observation);
    expect(screen.queryByLabelText('Raison du choix')).toBeNull();
    update(project);
    await screen.findByText(observation, { selector: '[role=dialog] *' });
    const get = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw Error('Indisponible'); });
    fireEvent(window, new Event('focus'));
    expect(button('Enregistrer la décision').disabled).toBe(true);
    get.mockRestore();
    fireEvent(window, new Event('focus'));
    expect(field('Raison du choix').value).toBe(draft.reason);
    expect(button('Enregistrer la décision').disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([false, true])('ferme l’éditeur au Retour entre semaines, après confirmation si nécessaire (%s)', async (dirty) => {
    await prepareNote();
    serve();
    const { user, router } = renderApp(['/p/vent/metrics?week=2026-03-16', url]);
    await user.click(await screen.findByRole('button', { name: 'Consigner la décision' }));
    if (dirty) fill('Raison du choix', draft.reason);
    await act(() => router.navigate(-1));
    if (dirty) await user.click(button('Quitter sans enregistrer'));
    await waitFor(() => expect(router.state.location.search).toBe('?week=2026-03-16'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('modifie et retire la décision seule après rechargement et protège la copie contre un changement non signalé', async () => {
    await prepareNote(true, true);
    serve();
    const { user } = renderApp(url);
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    await screen.findByText(draft.reason);
    const before = contribution();
    await user.click(field('Inclure l’observation et la décision'));
    await user.click(button('Modifier la décision'));
    expect(field('Je confirme que nous avons pris cette décision ensemble.').checked).toBe(false);
    fill('Raison du choix', 'Raison corrigée');
    await user.click(field('Je confirme que nous avons pris cette décision ensemble.'));
    await user.click(button('Enregistrer la décision'));
    await screen.findByText('Raison corrigée');
    expect(field('Inclure l’observation et la décision').checked).toBe(false);
    expect(contribution().decision?.id).toBe(before.decision?.id);
    await user.click(field('Inclure l’observation et la décision'));
    await user.click(button('Copier pour l’agent de l’Epic'));
    await changeDecision(source, week, contribution(), draft);
    await user.click(button('Copier le texte'));
    expect(write).not.toHaveBeenCalled();
    expect(field('Inclure l’observation et la décision').checked).toBe(false);
    await user.click(button('Retirer du bilan'));
    expect(screen.getByRole('alertdialog').textContent).toContain('La décision d’équipe sera aussi retirée');
    await user.click(button('Annuler'));
    await user.click(button('Retirer la décision'));
    await user.click(button('Confirmer le retrait'));
    await screen.findByText(/Décision retirée/);
    expect(button('Consigner la décision')).toBeTruthy();
    expect(stored().version).toBe(2);
    expect(stored().contribution?.observation).toBe(observation);
    expect(stored().learned).toBe(note.learned);
  });

  it('protège la preuve dans le Brief et conserve la copie strictement privée', async () => {
    await prepareNote(true, true);
    const before = contribution();
    serve();
    const { user } = renderApp('/');
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(await screen.findByRole('button', { name: /Demander au voisin/ }));
    await screen.findByText(/Pour modifier la contribution/);
    expect(screen.queryByRole('button', { name: 'Modifier la contribution' })).toBeNull();
    await user.click(button('Modifier'));
    fill('Ce qu’on a appris', 'Saisie suivante');
    await user.click(button('Enregistrer'));
    await screen.findByText('Note enregistrée.');
    expect(contribution()).toEqual(before);
    await user.click(button('Copier pour l’agent'));
    const privateText = write.mock.calls[0]![0];
    expect(privateText).toContain('Saisie suivante');
    expect(privateText).not.toContain(draft.reason);
    expect(privateText).not.toContain(observation);
    await user.click(button('Supprimer'));
    expect(screen.getByRole('alertdialog').textContent).toContain('La décision d’équipe sera aussi retirée');
    await user.click(button('Annuler'));
    await user.click(button('Retirer du bilan'));
    expect(screen.getByRole('alertdialog').textContent).toContain('La décision d’équipe sera aussi retirée');
    await user.click(button('Confirmer le retrait'));
    await screen.findByText('Contribution retirée du bilan.');
    expect(stored().version).toBe(1);
  });
});
