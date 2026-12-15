import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
