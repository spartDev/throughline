import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '../data/hooks';
import type { Project } from '../data/types';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { setBrowserLanguages } from '../test/languages';
import { renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';
import { EVENING_KEY, readBook, writeNote } from './book';

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');
const now = new Date('2026-12-15T22:59:56Z');
const next = new Date('2026-12-15T23:00:00Z');
const project: Project = { id: 'lv', name: 'Les vélos', path: '/dev/secret', prefix: 'lv', mode: 'embedded', status: 'ok' };
const episode = { project: 'lv', epic: { id: 'lv-1', title: 'Les retours' }, episodeId: 'essai', arbitrationId: 'soir', planAfter: 'Décaler la fermeture.', ageMs: 800_000_000 };
const serve = (projects: Project[] = [project]) => stubApi({ projects: { projects, ignored: [] }, brief: () => ({ apply: [episode], effects: [], partial: false }) });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name });
const picker = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name });
const learned = () => field('Ce qu’on a appris');
const questions = () => field('Questions ouvertes');
const resume = () => screen.queryByRole('region', { name: 'À reprendre' });
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const wake = () => fireEvent(document, new Event('visibilitychange'));
type User = ReturnType<typeof renderApp>['user'];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function start(user: User) {
  await user.click(button('Brief du soir'));
  return screen.findByRole('dialog', { name: 'Brief du soir' });
}

async function save(user: User) {
  await user.click(button('Enregistrer'));
  await screen.findByText('Note enregistrée.');
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Le Brief du soir depuis la page d’accueil', () => {
  it('rend le focus au bouton du paysage quand les signaux arrivent pendant la navigation au clavier', async () => {
    const requests = serve();
    const fetch = requests.getMockImplementation()!;
    const pending = deferred();
    requests.mockImplementation(async (url) => {
      if (String(url).startsWith('/api/signals')) await pending.promise;
      return fetch(url);
    });
    renderApp('/');
    (await screen.findByRole('button', { name: 'Brief du soir' })).focus();
    pending.resolve();
    await screen.findByText(episode.planAfter);
    expect(document.activeElement).toBe(button('Brief du soir'));
  });

  it('distingue deux Epics homonymes et efface la ligne de retour précédente en partant par la note', async () => {
    const other = { ...episode, epic: { ...episode.epic, id: 'lv-2' } };
    stubApi({ projects: { projects: [project], ignored: [] }, brief: () => ({ apply: [episode, other], effects: [], partial: false }) });
    const { user, router } = renderApp({ pathname: '/', state: { briefTarget: 'avant', leftFromQueueRow: 'lv/avant' } });
    await screen.findByRole('region', { name: 'À appliquer' });
    await start(user);
    const choices = picker('Projet (facultatif)');
    const options = within(choices).getAllByRole('option', { name: /Les retours.*essai/ });
    expect(options.map((option) => option.textContent)).toEqual([expect.stringContaining('lv-1'), expect.stringContaining('lv-2')]);
    await user.selectOptions(choices, options[1]!);
    change(learned(), 'Autre atelier');
    await save(user);
    let home = router.state.location;
    const stop = router.subscribe(({ location }) => { if (location.pathname === '/') home = location; });
    await user.click(screen.getByRole('link', { name: /essai/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?epic=lv-2&episode=essai'));
    stop();
    expect(home.state?.briefTarget).toBeUndefined();
    expect(home.state?.leftFromQueueRow).toBeUndefined();
  });

  it('s’ouvre au clavier, garde les réponses pendant la nuit et rappelle les questions depuis leur note', async () => {
    const requests = serve();
    const { user, router } = renderApp('/');
    await screen.findByText(episode.planAfter);
    button('Brief du soir').focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Brief du soir' });
    expect(dialog.textContent).toContain('dans ce navigateur');
    expect(document.activeElement).toBe(learned());
    expect((button('Enregistrer') as HTMLButtonElement).disabled).toBe(true);
    change(learned(), 'Les vélos sont en retard.');
    change(field('Décisions prises'), 'Ouvrir plus tard.');
    await user.type(questions(), 'Qui ?{Enter}Où ?');
    const context = picker('Projet (facultatif)');
    await user.selectOptions(context, within(context).getByRole('option', { name: /Les retours.*essai/ }));
    expect(questions().value).toBe('Qui ?\nOù ?');
    expect(readBook().notes).toHaveLength(0);
    vi.setSystemTime(next);
    wake();
    expect(picker('Date de la note').value).toBe('2026-12-15');
    await save(user);
    expect(screen.getByRole('link', { name: /essai/ }).getAttribute('href')).toBe('/p/lv/epics?epic=lv-1&episode=essai');
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(screen.getAllByRole('button', { name: 'Résoudre' })[0]!);
    await user.click(button('Copier pour l’agent'));
    await screen.findByText('Note copiée.');
    const text = copy.mock.calls[0]![0];
    for (const piece of ['2026-12-15', project.name, 'lv-1', 'essai', 'Les vélos sont en retard.', 'Ouvrir plus tard.', 'Où ?', 'Questions résolues', 'Qui ?']) {
      expect(text).toContain(piece);
    }
    expect(text).not.toContain(episode.planAfter);
    expect(text).not.toContain(project.path);
    const origin = readBook().notes[0]!.context!.origin!;
    expect(origin).toMatch(/^[0-9a-f]{16}$/);
    expect(text).not.toContain(origin);
    expect(dialog.innerHTML).not.toContain(origin);
    expect(JSON.stringify(readBook())).not.toContain(project.path);
    expect(router.state.location.search).toBe('');
    expect(requests.mock.calls.filter(([input]) => String(input).startsWith('/api/signals'))).toHaveLength(1);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(button('Brief du soir')));
    expect(resume()?.textContent).toContain('1 question ouverte');
    expect(resume()?.textContent).not.toContain('Qui ?');
    await user.click(within(resume()!).getByRole('button', { name: /Où/ }));
    await user.click(button('Rouvrir'));
    await user.click(button('Fermer'));
    expect(resume()?.textContent).toContain('2 questions ouvertes');
  });
});

describe('Les saisies et l’historique', () => {
  it('garde les identifiants sans nom ni lien quand une ancienne note ne donne pas son origine', async () => {
    serve();
    await writeNote(null, {
      version: 1, id: 'ancienne', day: '2026-12-14', created: 1, learned: '', decisions: '',
      context: { project: project.id, episode: { epic: episode.epic.id, id: episode.episodeId } },
      questions: [{ text: 'Quel atelier ?', resolved: false }],
    });
    const { user } = renderApp('/');
    await screen.findByText(episode.planAfter);
    await user.click(button(/Quel atelier/));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(project.id)).toBeTruthy();
    expect(dialog.queryByText(project.name)).toBeNull();
    expect(dialog.queryByRole('link')).toBeNull();
  });

  it.each(['Signaux', 'Projets'])('écarte l’épisode et le lien si seuls les %s ont vu le changement de dossier', async (source) => {
    const projects = [project];
    serve(projects);
    const { user, queryClient } = renderApp('/');
    await screen.findByText(episode.planAfter);
    await start(user);
    const choices = picker('Projet (facultatif)');
    await user.selectOptions(choices, within(choices).getByRole('option', { name: /Les retours/ }));
    change(learned(), 'Premier atelier');
    await save(user);
    await user.click(button('Fermer'));

    projects[0] = { ...project, name: 'LES VELOS', path: '/autre/atelier' };
    if (source === 'Signaux') {
      await user.click(button('Actualiser'));
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    } else {
      await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.projects }));
      await screen.findAllByText(projects[0].name);
    }
    const dialog = within(await start(user));
    expect(within(picker('Projet (facultatif)')).queryByRole('option', { name: /essai/ })).toBeNull();
    await user.click(button('Historique'));
    await user.click(button(/Premier atelier/));
    expect(dialog.queryByRole('link')).toBeNull();
    expect(dialog.getByText('lv-1 · essai')).toBeTruthy();
  });

  it('ne rattache jamais une note à un autre Projet au même identifiant et au même préfixe', async () => {
    serve();
    const view = renderApp('/');
    await screen.findByText(episode.planAfter);
    await start(view.user);
    const choices = picker('Projet (facultatif)');
    await view.user.selectOptions(choices, within(choices).getByRole('option', { name: /Les retours/ }));
    change(learned(), 'Ancienne note');
    await save(view.user);
    const saved = readBook().notes[0]!;
    view.unmount();

    const other = { ...project, path: '/autre/secret', name: 'Les livraisons' };
    serve([other]);
    const { user } = renderApp('/');
    await screen.findByText(episode.planAfter);
    const dialog = within(await start(user));
    await user.click(button('Historique'));
    expect(button(/Ancienne note/).textContent).not.toContain(other.name);
    await user.click(button(/Ancienne note/));
    expect(dialog.queryByRole('link')).toBeNull();
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(button('Copier pour l’agent'));
    expect(copy.mock.calls[0]![0]).not.toContain(other.name);
    expect(copy.mock.calls[0]![0]).toContain('lv-1');
    await user.click(button('Modifier'));
    const selected = picker('Projet (facultatif)').selectedOptions[0]!;
    expect(selected.textContent).toBe('lv · lv-1 · essai');
    change(learned(), 'Révision');
    await save(user);
    expect(readBook().notes[0]?.context).toEqual(saved.context);
    expect(dialog.queryByRole('link')).toBeNull();
  });

  it('garde la saisie lors d’une relecture et demande confirmation pour Échap, l’historique et le retour du navigateur', async () => {
    const projects = [project];
    serve(projects);
    const { user, router, queryClient } = renderApp(['/overview', '/'], { strict: true });
    await screen.findByText(episode.planAfter);
    await start(user);
    change(learned(), 'Piste en travaux');
    projects.length = 0;
    await act(() => queryClient.invalidateQueries());
    expect(learned().value).toBe('Piste en travaux');
    const reload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
    await user.keyboard('{Escape}');
    await screen.findByRole('alertdialog');
    expect(document.activeElement).toBe(button('Continuer à écrire'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(learned()));
    await user.click(button('Historique'));
    await user.click(button('Continuer à écrire'));
    await act(() => router.navigate(-1));
    await screen.findByRole('alertdialog');
    await user.click(button('Continuer à écrire'));
    expect(router.state.location.pathname).toBe('/');
    expect(learned().value).toBe('Piste en travaux');
    await act(() => router.navigate(-1));
    await user.click(button('Quitter sans enregistrer'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/overview'));
    expect(readBook().notes).toEqual([]);
  });

  it('retrouve plusieurs notes sur une journée, même après renommage ou retrait du Projet, et confirme la suppression', async () => {
    serve();
    const app = renderApp('/');
    await screen.findByText(episode.planAfter);
    await start(app.user);
    const context = picker('Projet (facultatif)');
    await app.user.selectOptions(context, within(context).getByRole('option', { name: project.name }));
    change(questions(), 'Quel itinéraire ?');
    await save(app.user);
    await app.user.click(button('Nouvelle note'));
    change(learned(), '<b>Première sortie</b>');
    await save(app.user);
    expect(screen.getByText('<b>Première sortie</b>').tagName).toBe('P');
    await app.user.click(button('Nouvelle note'));
    await app.user.selectOptions(picker('Date de la note'), '2026-12-14');
    change(learned(), 'La veille');
    await save(app.user);
    app.unmount();

    serve([{ ...project, name: 'Les cycles' }]);
    const renamed = renderApp('/');
    await screen.findByText(episode.planAfter);
    await start(renamed.user);
    await renamed.user.click(button('Historique'));
    const list = within(screen.getByRole('dialog')).getAllByRole('listitem');
    expect(list.map((item) => item.textContent)).toEqual(['Note générale<b>Première sortie</b>', 'Les cyclesQuel itinéraire ?', 'Note généraleLa veille']);
    await renamed.user.click(button(/Quel itinéraire/));
    await renamed.user.click(button('Modifier'));
    change(questions(), 'Quel trajet ?');
    await save(renamed.user);
    expect(readBook().notes).toHaveLength(3);
    renamed.unmount();

    serve([]);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    await start(user);
    await user.click(button('Historique'));
    await user.click(button(/Quel trajet/));
    expect(within(screen.getByRole('dialog')).getByText(project.id)).toBeTruthy();
    await user.click(button('Supprimer'));
    await user.click(button('Annuler'));
    expect(readBook().notes).toHaveLength(3);
    await user.click(button('Supprimer'));
    await user.click(button('Confirmer la suppression'));
    await screen.findByText('Note supprimée.');
    expect(readBook().notes.map((note) => note.learned)).toEqual(['<b>Première sortie</b>', 'La veille']);
  });

  it('affiche le rappel au passage de minuit, le recalcule dans un autre fuseau et le retire après résolution', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: now.getTime() - 60_000, shouldAdvanceTime: true });
    stubApi({ projects: { projects: [project], ignored: [] } });
    const { user, router } = renderApp('/');
    await screen.findByText('Rien à regarder');
    await start(user);
    change(questions(), 'Où garer le vélo ?');
    await save(user);
    await user.click(button('Fermer'));
    expect(resume()).toBeNull();
    act(() => vi.advanceTimersByTime(64_000));
    expect(resume()?.textContent).toContain('Où garer le vélo ?');
    expect(screen.queryByText('Rien à regarder')).toBeNull();
    try {
      process.env.TZ = 'America/New_York';
      fireEvent(window, new Event('focus'));
      expect(resume()).toBeNull();
    } finally {
      process.env.TZ = 'Europe/Paris';
      wake();
    }
    expect(resume()).not.toBeNull();
    await act(() => router.navigate('/p/lv/signals'));
    await screen.findByText('Rien à regarder');
    expect(resume()).toBeNull();
    expect(screen.queryByText('Brief du soir')).toBeNull();
    await act(() => router.navigate('/'));
    await user.click(button(/Où garer/));
    await user.click(button('Résoudre'));
    await user.click(button('Fermer'));
    await waitFor(() => expect(document.activeElement).toBe(button('Brief du soir')));
    expect(resume()).toBeNull();
    expect(await screen.findByText('Rien à regarder')).toBeTruthy();
  });

  it('garde un Brief du soir en anglais même en cas d’erreur du serveur', async () => {
    setBrowserLanguages(['en-US']);
    stubApi({ projects: new Error('indisponible') });
    const { user } = renderApp('/', { languageSwitch: true });
    await user.click(await screen.findByRole('button', { name: 'Evening brief' }));
    await screen.findByRole('dialog', { name: 'Evening brief' });
    expect(field('What we learned').placeholder).toContain('legend');
    change(field('Decisions made'), 'Open at noon');
    await user.click(button('Save'));
    expect(await screen.findByText('Note saved.')).toBeTruthy();
  });
});

describe('Échecs locaux et accès depuis un autre onglet', () => {
  const note = {
    version: 1 as const, id: 'livraison', day: '2026-12-14', created: 1, learned: 'Pièces en retard', decisions: '',
    context: null, questions: [{ text: 'Qui prévient ?', resolved: false }],
  };
  const changed = () => fireEvent(window, new StorageEvent('storage', { key: EVENING_KEY + note.id }));

  it.each(['dernière question', 'résumé', 'autre bouton'])('replace le focus seulement si son repère disparaît (%s)', async (target) => {
    serve();
    await writeNote(null, note);
    if (target === 'résumé') await writeNote(null, { ...note, id: 'autre', questions: [{ text: 'Quel jour ?', resolved: false }] });
    const { user } = renderApp('/');
    await screen.findByText(episode.planAfter);
    const trigger = button('Brief du soir');
    const focused = target === 'résumé' ? screen.getByText('Voir les autres questions')
      : target === 'dernière question' ? button(/Qui prévient/) : button('Actualiser');
    focused.focus();
    expect(document.activeElement).toBe(focused);
    await writeNote(note, null);
    changed();
    if (target === 'résumé') {
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'À reprendre' }));
      await user.keyboard('{Enter}');
      expect(screen.queryByRole('dialog')).toBeNull();
    } else {
      expect(resume()).toBeNull();
      expect(document.activeElement).toBe(target === 'autre bouton' ? focused : trigger);
    }
  });

  it.each(['clavier', 'souris'])('ne rouvre la question qu’après un nouvel appui si la résolution arrive pendant le geste (%s)', async (gesture) => {
    serve([]);
    await writeNote(null, note);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    await user.click(button(/Qui prévient/));
    const resolve = await screen.findByRole('button', { name: 'Résoudre' });
    resolve.focus();
    if (gesture === 'clavier') await user.keyboard('[Space>]');
    else await user.pointer({ keys: '[MouseLeft>]', target: resolve });
    await writeNote(note, { ...note, questions: [{ text: 'Qui prévient ?', resolved: true }] });
    changed();
    const reopen = button('Rouvrir');
    expect(document.activeElement).toBe(reopen);
    if (gesture === 'clavier') await user.keyboard('[/Space]');
    else await user.pointer({ keys: '[/MouseLeft]', target: reopen });
    expect(readBook().notes[0]!.questions[0]!.resolved).toBe(true);
    if (gesture === 'clavier') await user.keyboard('[Space]');
    else await user.click(reopen);
    expect(readBook().notes[0]!.questions[0]!.resolved).toBe(false);
    expect(document.activeElement).toBe(button('Résoudre'));
  });

  it.each(['clavier', 'souris'])('exige un nouvel appui pour enregistrer à part quand un conflit survient pendant le geste (%s)', async (gesture) => {
    serve([]);
    await writeNote(null, note);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    await user.click(button(/Qui prévient/));
    await user.click(await screen.findByRole('button', { name: 'Modifier' }));
    change(learned(), 'Livraison demain');
    const save = button('Enregistrer');
    save.focus();
    if (gesture === 'clavier') await user.keyboard('[Space>]');
    else await user.pointer({ keys: '[MouseLeft>]', target: save });
    await writeNote(note, { ...note, learned: 'Livraison vendredi' });
    changed();
    const separate = button('Enregistrer à part');
    expect(document.activeElement).toBe(separate);
    if (gesture === 'clavier') await user.keyboard('[/Space]');
    else await user.pointer({ keys: '[/MouseLeft]', target: separate });
    expect(readBook().notes.map(({ learned }) => learned)).toEqual(['Livraison vendredi']);
    expect(learned().value).toBe('Livraison demain');
    if (gesture === 'clavier') await user.keyboard('[Space]');
    else await user.click(separate);
    expect(readBook().notes.map(({ learned }) => learned)).toEqual(['Livraison demain', 'Livraison vendredi']);
  });

  it('protège le texte initial ressaisi après une écriture non vérifiée, même si la relecture confirme ensuite cette écriture', async () => {
    serve([]);
    await writeNote(null, note);
    const { user, router } = renderApp(['/overview', '/']);
    await screen.findByText('Aucun Projet trouvé');
    await user.click(button(/Qui prévient/));
    await user.click(await screen.findByRole('button', { name: 'Modifier' }));
    change(learned(), 'Pièces reçues');
    const get = localStorage.getItem.bind(localStorage);
    const blocked = vi.spyOn(localStorage, 'getItem').mockImplementation((key) => {
      const value = get(key);
      if (key === EVENING_KEY + note.id && value?.includes('Pièces reçues')) throw new DOMException('Accès');
      return value;
    });
    await user.click(button('Enregistrer'));
    expect(screen.getByText(/Vérification impossible/)).toBeTruthy();
    blocked.mockRestore();
    change(learned(), note.learned);
    const reload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
    await user.keyboard('{Escape}');
    await user.click(button('Continuer à écrire'));
    await act(() => router.navigate(-1));
    await user.click(button('Continuer à écrire'));
    expect(readBook().notes[0]!.learned).toBe('Pièces reçues');
    changed();
    expect(learned().value).toBe(note.learned);
    expect(screen.queryByText(/Vérification impossible/)).toBeNull();
    await save(user);
    expect(readBook().notes[0]!.learned).toBe(note.learned);
  });

  it('suit la question au clavier et au retour du dialogue quand elle change de place dans les rappels', async () => {
    const other = { ...note, id: 'atelier', created: 2, learned: 'Atelier fermé' };
    await writeNote(null, note);
    serve([]);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    const changed = () => fireEvent(window, new StorageEvent('storage', { key: EVENING_KEY + other.id }));
    button(/Qui prévient/).focus();
    await writeNote(null, other);
    changed();
    expect(resume()?.querySelector('details')?.open).toBe(true);
    await user.keyboard('{Enter}');
    expect((await screen.findByRole('dialog')).textContent).toContain(note.learned);
    await writeNote(other, null);
    changed();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(button(/Qui prévient/)));

    await writeNote(null, other);
    await writeNote(note, null);
    changed();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([2, 3])('confirme la note après %i refus de vérification si le carnet retrouve exactement la version écrite', async (refusals) => {
    serve([]);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    await start(user);
    change(questions(), 'Quand ouvrir ?');
    const get = localStorage.getItem.bind(localStorage);
    let remaining = refusals;
    vi.spyOn(localStorage, 'getItem').mockImplementation((key) => {
      const value = get(key);
      if (key.startsWith(EVENING_KEY) && value && remaining-- > 0) throw new DOMException('Accès');
      return value;
    });
    await user.click(button('Enregistrer'));
    expect(screen.queryByText(/Modification non enregistrée/)).toBeNull();
    if (refusals === 3) {
      expect(screen.getByText(/Vérification impossible/)).toBeTruthy();
      fireEvent(window, new Event('pageshow'));
    }
    expect(await screen.findByText('Note enregistrée.')).toBeTruthy();
    await user.click(button('Fermer'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(readBook().notes).toHaveLength(1);
  });

  it('ne résout pas la question qui remplace celle qui avait le focus dans un autre onglet', async () => {
    serve([]);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    await start(user);
    change(questions(), 'Quand ?\nOù ?\nQuand ?');
    await save(user);
    const note = readBook().notes[0]!;
    screen.getAllByRole('button', { name: 'Résoudre', description: 'Quand ?' })[0]!.focus();
    const [first, second, third] = note.questions;
    await writeNote(note, { ...note, questions: [second!, first!, third!] });
    fireEvent(window, new StorageEvent('storage', { key: EVENING_KEY + note.id }));
    await user.keyboard('{Enter}');
    expect(readBook().notes[0]!.questions[0]).toEqual(second);
    expect(readBook().notes[0]!.questions[2]).toEqual(third);
  });

  it.each([true, false])('ne demande d’abandonner le texte après Retour que si l’écriture échoue (succès %s)', async (success) => {
    serve([]);
    const { user, router } = renderApp(['/overview', '/']);
    await screen.findByText('Aucun Projet trouvé');
    await start(user);
    change(learned(), 'Retard');
    const pending = deferred();
    const request = async (_key: string, write: () => string) => {
      await pending.promise;
      if (!success) throw new DOMException('Accès');
      return write();
    };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    try {
      await user.click(button('Enregistrer'));
      await screen.findByText('Enregistrement…');
      await act(() => router.navigate(-1));
      await act(async () => pending.resolve());
      if (success) {
        await screen.findByText('Note enregistrée.');
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(readBook().notes[0]?.learned).toBe('Retard');
      } else {
        await screen.findByRole('alertdialog');
        await user.click(button('Continuer à écrire'));
        expect(learned().value).toBe('Retard');
        expect(readBook().notes).toEqual([]);
      }
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it.each([
    { edit: false, refresh: false },
    { edit: true, refresh: false },
    { edit: true, refresh: true },
  ])('garde la clé après un refus de vérification persistant (suite de la saisie $edit, relecture $refresh)', async ({ edit, refresh }) => {
    serve([]);
    const { user } = renderApp('/');
    await screen.findByText('Aucun Projet trouvé');
    await start(user);
    change(questions(), 'Quand ?');
    const get = localStorage.getItem.bind(localStorage);
    const blocked = vi.spyOn(localStorage, 'getItem').mockImplementation((key) => {
      const value = get(key);
      if (key.startsWith(EVENING_KEY) && value) throw new DOMException('Accès');
      return value;
    });
    await user.click(button('Enregistrer'));
    expect(screen.getByText(/Vérification impossible/)).toBeTruthy();
    await user.click(button('Fermer'));
    expect(screen.getByRole('alertdialog').textContent).not.toContain('Vous perdrez');
    await user.click(button('Continuer à écrire'));
    expect(questions().value).toBe('Quand ?');
    blocked.mockRestore();
    const id = readBook().notes[0]!.id;
    if (edit) change(questions(), 'Quand ?\nOù ?');
    if (refresh) {
      fireEvent(window, new Event('pageshow'));
      expect(questions().value).toBe('Quand ?\nOù ?');
      expect(screen.queryByText(/Vérification impossible/)).toBeNull();
    }
    await save(user);
    const notes = readBook().notes;
    expect(notes).toMatchObject([{ id }]);
    expect(notes[0]!.questions.map(({ text }) => text)).toEqual(edit ? ['Quand ?', 'Où ?'] : ['Quand ?']);
  });

  it('signale une note illisible sans la modifier, puis garde la saisie en cas de quota dépassé et propose la copie manuelle', async () => {
    localStorage.setItem(EVENING_KEY + 'future', '{"version":2}');
    serve();
    const { user } = renderApp('/');
    await screen.findByText(episode.planAfter);
    await start(user);
    expect(screen.getByText(/Certaines notes sont illisibles/)).toBeTruthy();
    const text = 'Les pièces manquent.';
    change(learned(), text);
    const blocked = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('Quota'); });
    await user.click(button('Enregistrer'));
    await screen.findByText(/Modification non enregistrée/);
    expect(learned().value).toBe(text);
    expect(screen.queryByText('Note enregistrée.')).toBeNull();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('Refus'));
    await user.click(button('Copier pour l’agent'));
    await screen.findByText(/Copie impossible/);
    expect(field('Texte à copier').value).toContain(text);
    expect(field('Texte à copier').value).not.toContain('Décisions prises');
    blocked.mockRestore();
    await save(user);
    expect(localStorage.getItem(EVENING_KEY + 'future')).toBe('{"version":2}');
    expect(readBook().notes).toHaveLength(1);
  });

  it('actualise la lecture, signale une modification concurrente et permet de sauver son texte à part', async () => {
    serve();
    const { user } = renderApp('/');
    await screen.findByText(episode.planAfter);
    await start(user);
    change(learned(), 'Sur place');
    await save(user);
    const original = readBook().notes[0]!;
    const key = EVENING_KEY + original.id;
    const changed = () => fireEvent(window, new StorageEvent('storage', { key }));
    const updated = { ...original, learned: 'Première correction' };
    await writeNote(original, updated);
    changed();
    await screen.findByText('Première correction');
    await user.click(button('Modifier'));
    change(learned(), 'Ma version');
    await writeNote(updated, { ...updated, learned: 'Autre version' });
    changed();
    await screen.findByText(/autre onglet/);
    expect(learned().value).toBe('Ma version');
    await user.click(button('Enregistrer à part'));
    await screen.findByText('Note enregistrée.');
    expect(readBook().notes.map((note) => note.learned)).toEqual(['Ma version', 'Autre version']);
  });
});
