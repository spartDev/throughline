import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLearning } from '../../domain/learning-input';
import { queryKeys } from '../data/hooks';
import type { Project } from '../data/types';
import { withAsyncTimeout } from '../test/asyncTimeout';
import { FakeEventSource, installFakeEventSource } from '../test/eventSource';
import { setBrowserLanguages } from '../test/languages';
import { renderApp, stubApi } from '../test/render';
import { withTimeZone } from '../test/timeZone';
import { EVENING_KEY, readBook, writeNote } from './book';
import { contributionDraft, prepare, withoutContribution } from './contributions';
import { type Note, projectOrigin } from './notes';

withAsyncTimeout(5_000);
withTimeZone('Europe/Paris');
const now = new Date('2026-03-29T22:10:00Z'); // Lundi à Paris, après un dimanche de 23 heures.
const project: Project = { id: 'port', name: 'Les quais', path: '/dev/port', prefix: 'port', mode: 'embedded', status: 'ok' };
const other: Project = { ...project, id: 'mer', name: 'La mer', path: '/dev/mer', prefix: 'mer' };
const source = { ...project, origin: projectOrigin(project), canLink: true };
const note: Note = {
  version: 1, id: 'note-privee', day: '2026-03-29', created: 10,
  learned: 'À reprendre en privé', decisions: 'Choix confidentiel', questions: [{ text: 'Qui prévenir ?', resolved: false }],
  context: { project: project.id, origin: source.origin, episode: { epic: 'port-6', id: 'nord' } },
};
const observation = 'Les départs sont tardifs.\nLe quai est vide.';
const proof = 'Test de quai, séance 12';
const url = '/p/port/metrics?week=2026-03-23';
const form = { ...contributionDraft(note, [source]), observation, reference: proof, sourceKind: 'test_result' as const };
const prepared = prepare(note, form, [source])!;

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const field = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name });
const picker = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name });
const checkbox = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Inclure dans le bilan' });
const preview = () => screen.getByRole('region', { name: 'Aperçu du bilan' }).textContent!;
const enter = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const changed = () => fireEvent(window, new StorageEvent('storage', { key: EVENING_KEY + note.id }));
const stored = () => readBook().notes[0]!;

function serve(projects = [project, other]) {
  const requests = stubApi({ projects: { projects, ignored: [] } });
  const fallback = requests.getMockImplementation()!;
  requests.mockImplementation(async (input) => {
    const project = projects.find(({ id }) => input === `/api/projects/${id}/learning`);
    return project ? Response.json({ epics: [], traces: [], epicCount: 0, projectOrigin: projectOrigin(project) }) : fallback(input);
  });
  return requests;
}

async function openNote(item: Note, projects?: Project[]) {
  await writeNote(null, item);
  serve(projects);
  const app = renderApp(['/overview', '/']);
  await app.user.click(await screen.findByRole('button', { name: /Qui prévenir/ }));
  await screen.findByRole('dialog', { name: 'Brief du soir' });
  return app;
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

describe('De la note au bilan', () => {
  it('prépare depuis l’historique, ouvre le bon lundi et ajoute uniquement la sélection à la copie complète, même sans fait', async () => {
    await writeNote(null, note);
    const requests = serve();
    const { user, router } = renderApp({ pathname: '/', state: { briefTarget: 'ancienne', leftFromQueueRow: 'avant' } }, { strict: true });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await screen.findByRole('button', { name: 'Actualiser' });
    await user.click(button('Brief du soir'));
    await user.click(await screen.findByRole('button', { name: 'Historique' }));
    await user.click(button(/À reprendre en privé/));
    const initial = requests.mock.calls.length;
    button('Préparer pour le bilan').focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Préparer pour le bilan' }));
    expect(field('Observation à partager').value).toBe(note.learned);
    expect(picker('Projet').value).toBe(project.id);
    expect(screen.getByText('Epic port-6 · Épisode nord')).toBeTruthy();
    expect(picker('Type de source').value).toBe('');
    expect(field('Référence de la preuve').value).toBe('');
    expect(button('Ajouter au bilan').disabled).toBe(true);
    const dialog = screen.getByRole('dialog');
    for (const secret of [note.decisions, note.questions[0]!.text, source.origin, project.path, note.id]) expect(dialog.innerHTML).not.toContain(secret);
    enter('Observation à partager', observation);
    await user.selectOptions(picker('Type de source'), 'test_result');
    enter('Référence de la preuve', '\u2800\u200b');
    expect(button('Ajouter au bilan').disabled).toBe(true);
    enter('Référence de la preuve', proof);
    await user.click(button('Ajouter au bilan'));
    const link = await screen.findByRole('link', { name: 'Voir le bilan' });
    expect(document.activeElement).toBe(link);
    expect(link.getAttribute('href')).toBe(url + '#weekly-copy');
    expect(screen.getByText(/Le bilan la masque/)).toBeTruthy();
    expect(stored().contribution).toMatchObject(form);
    expect(requests.mock.calls.length).toBe(initial);
    expect(write).not.toHaveBeenCalled();
    await user.click(button('Copier pour l’agent'));
    const personal = write.mock.calls[0]![0];
    expect(personal).toContain(note.decisions);
    expect(personal).not.toContain(proof);
    expect(personal).not.toContain(observation);
    let home = router.state.location;
    const stop = router.subscribe(({ location }) => { if (location.pathname === '/') home = location; });
    await user.click(link);
    const section = await screen.findByRole('region', { name: 'Du Brief du soir' });
    stop();
    const loaded = requests.mock.calls.length;
    expect(home.state?.briefTarget).toBeUndefined();
    expect(home.state?.leftFromQueueRow).toBeUndefined();
    expect(router.state.location.search).toBe('?week=2026-03-23');
    expect(document.activeElement).toBe(within(section).getByRole('heading', { name: 'Du Brief du soir' }));
    expect(section.textContent).toContain(proof);
    expect(checkbox().checked).toBe(false);
    expect(screen.getByRole('region', { name: 'Faits de la semaine' }).textContent).toContain('Aucun Épisode');
    await user.click(screen.getByText('Aperçu du bilan'));
    const original = preview();
    expect(original).not.toContain(proof);
    await user.click(screen.getByText('Aperçu de la version anonyme'));
    const anonymous = () => screen.getByRole('region', { name: 'Aperçu de la version anonyme' }).textContent!;
    const baseline = anonymous();
    expect(baseline).not.toContain('Brief');
    checkbox().focus();
    await user.keyboard(' ');
    expect(checkbox().checked).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    const full = preview();
    expect(full.startsWith(original)).toBe(true);
    for (const value of ['Du Brief du soir', note.day, 'Epic port-6 · Épisode nord', 'Le quai est vide.', 'Résultat de test', proof]) {
      expect(full).toContain(value);
      expect(anonymous()).not.toContain(value);
    }
    for (const secret of [note.id, note.learned, note.decisions, note.questions[0]!.text, project.path, source.origin, stored().contribution!.revision]) {
      expect(section.innerHTML).not.toContain(secret);
      expect(full).not.toContain(secret);
      expect(JSON.stringify(router.state.location)).not.toContain(secret);
      expect(JSON.stringify(requests.mock.calls)).not.toContain(secret);
    }
    await user.click(button('Copier le bilan'));
    expect(write).toHaveBeenLastCalledWith(full);
    await user.click(button('Copier la version anonyme'));
    expect(anonymous()).toBe(baseline);
    expect(write).toHaveBeenLastCalledWith(baseline);
    await user.click(button('Retirer du bilan'));
    await user.click(button('Annuler'));
    expect(checkbox().checked).toBe(true);
    await user.click(button('Retirer du bilan'));
    await user.click(button('Confirmer le retrait'));
    await screen.findByText('Contribution retirée du bilan.');
    expect(preview()).toBe(original);
    expect(stored()).toEqual(note);
    expect(requests.mock.calls.length).toBe(loaded);
  });

  it('part d’une question sans en reprendre le texte, garde la saisie à la fermeture, au retour et en cas de quota', async () => {
    const { user, router } = await openNote({ ...note, context: null, learned: '' });
    await user.click(await screen.findByRole('button', { name: 'Préparer pour le bilan' }));
    expect(picker('Projet').value).toBe('');
    expect(field('Observation à partager').value).toBe('');
    await user.selectOptions(picker('Type de source'), 'interview');
    enter('Référence de la preuve', proof);
    enter('Observation à partager', observation);
    expect(button('Ajouter au bilan').disabled).toBe(true);
    await user.selectOptions(picker('Projet'), other.id);
    const reload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(button('Continuer à écrire'));
    await user.click(button('Continuer à écrire'));
    await act(() => router.navigate(-1));
    await user.click(button('Continuer à écrire'));
    const blocked = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('Quota'); });
    await user.click(button('Ajouter au bilan'));
    await screen.findByText(/Modification non enregistrée/);
    expect(field('Référence de la preuve').value).toBe(proof);
    expect(field('Observation à partager').value).toBe(observation);
    expect(stored().contribution).toBeUndefined();
    blocked.mockRestore();
    await user.click(button('Ajouter au bilan'));
    await screen.findByText('Contribution enregistrée.');
    expect(stored().contribution?.context).toEqual({ project: other.id, origin: projectOrigin(other), episode: null });
    expect(stored().learned).toBe('');
    expect(stored().questions).toEqual(note.questions);
  });

  it('la date, les corrections et résolutions privées restent privées, le retrait ne supprime pas la note', async () => {
    const { user } = await openNote(prepared);
    await user.click(button('Résoudre'));
    await user.click(button('Modifier'));
    await user.selectOptions(picker('Date de la note'), '2026-03-30');
    enter('Ce qu’on a appris', 'Encore privé');
    await user.click(button('Enregistrer'));
    await screen.findByText('Note enregistrée.');
    expect(stored().day).toBe('2026-03-30');
    expect(stored().contribution).toEqual(prepared.contribution);
    expect(screen.getByRole('link', { name: 'Voir le bilan' }).getAttribute('href')).toBe(url + '#weekly-copy');
    await user.click(button('Modifier la contribution'));
    expect(field('Observation à partager').value).toBe(observation);
    expect(field('Référence de la preuve').value).toBe(proof);
    await user.selectOptions(picker('Projet'), other.id);
    expect(screen.queryByText(/Épisode nord/)).toBeNull();
    enter('Observation à partager', 'Éclairage insuffisant');
    await user.click(button('Enregistrer la contribution'));
    await screen.findByText('Contribution enregistrée.');
    expect(stored().contribution?.context.episode).toBeNull();
    expect(stored().contribution?.day).toBe(note.day);
    expect(stored().contribution?.observation).toBe('Éclairage insuffisant');
    expect(readBook().notes).toHaveLength(1);
    await user.click(button('Supprimer'));
    expect(screen.getByRole('alertdialog').textContent).toContain('aussi retirée du bilan');
    await user.click(button('Annuler'));
    await user.click(button('Retirer du bilan'));
    await user.click(button('Confirmer le retrait'));
    await screen.findByText('Contribution retirée du bilan.');
    expect(stored().contribution).toBeUndefined();
    expect(stored().learned).toBe('Encore privé');
    expect(stored().questions[0]?.resolved).toBe(true);
  });

  it('retrouve l’épisode de la note quand on choisit de nouveau son Projet', async () => {
    const next = { ...other, origin: projectOrigin(other), canLink: true };
    const redirected = prepare(prepared, { ...form, context: { project: next.id, origin: next.origin, episode: null } }, [next])!;
    const { user } = await openNote(redirected);
    await user.click(button('Modifier la contribution'));
    await user.selectOptions(picker('Projet'), project.id);
    expect(screen.getByText('Epic port-6 · Épisode nord')).toBeTruthy();
    await user.click(button('Enregistrer la contribution'));
    await screen.findByText('Contribution enregistrée.');
    expect(stored().contribution?.context).toEqual(note.context);
    await writeNote(stored(), prepared);
    changed();
    expect(screen.queryByText('Contribution enregistrée.')).toBeNull();
    await user.click(button('Retirer du bilan'));
    await user.click(button('Confirmer le retrait'));
    await screen.findByText('Contribution retirée du bilan.');
    await writeNote(stored(), prepared);
    changed();
    expect(screen.queryByText('Contribution retirée du bilan.')).toBeNull();
  });

  it.each([false, true])('garde le brouillon si sa semaine devient future (verrou en attente %s)', async (waiting) => {
    await writeNote(null, { ...note, day: '2026-03-30' });
    serve();
    const { user } = renderApp('/');
    await screen.findByRole('button', { name: 'Actualiser' });
    await user.click(button('Brief du soir'));
    await user.click(await screen.findByRole('button', { name: 'Historique' }));
    await user.click(button(/À reprendre en privé/));
    await user.click(button('Préparer pour le bilan'));
    await user.selectOptions(picker('Type de source'), 'test_result');
    enter('Référence de la preuve', proof);
    expect(button('Ajouter au bilan').disabled).toBe(false);
    let release!: () => void;
    const lock = new Promise<void>((resolve) => { release = resolve; });
    try {
      if (waiting) {
        const request = async (_key: string, write: () => string) => { await lock; return write(); };
        Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
        await user.click(button('Ajouter au bilan'));
        await screen.findByText('Enregistrement…');
      }
      process.env.TZ = 'America/New_York';
      if (waiting) await act(async () => release()); // Même sans retour au premier plan.
      else fireEvent(window, new Event('focus'));
      expect(button('Ajouter au bilan').disabled).toBe(true);
      expect(screen.getByText(/indisponible dans le fuseau actuel/)).toBeTruthy();
      expect(field('Référence de la preuve').value).toBe(proof);
      expect(stored().contribution).toBeUndefined();
      expect(screen.queryByText(/Modification non enregistrée/)).toBeNull();
    } finally {
      if (waiting) Reflect.deleteProperty(navigator, 'locks');
      process.env.TZ = 'Europe/Paris';
    }
  });

  it.each(['quota', 'conflit'])('protège le texte initial ressaisi après une écriture invérifiable et un réessai en échec (%s)', async (cause) => {
    const { user, router } = await openNote(prepared);
    await user.click(button('Modifier la contribution'));
    enter('Référence de la preuve', 'Fiche 18');
    const read = localStorage.getItem.bind(localStorage);
    const blocked = vi.spyOn(localStorage, 'getItem').mockImplementation((key) => {
      const value = read(key);
      if (key === EVENING_KEY + note.id && value?.includes('Fiche 18')) throw new DOMException('Accès');
      return value;
    });
    await user.click(button('Enregistrer la contribution'));
    await screen.findByText(/Vérification impossible/);
    blocked.mockRestore();
    enter('Référence de la preuve', proof);
    const saved = stored();
    if (cause === 'conflit') {
      // Autre onglet, notification en retard. La correction privée doit elle aussi survivre.
      await writeNote(saved, { ...saved, learned: 'Relevé corrigé' });
    } else vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('Quota'); });
    await user.click(button('Enregistrer la contribution'));
    await screen.findByText(cause === 'conflit' ? /autre onglet/ : /Modification non enregistrée/);
    changed();
    expect(stored().learned).toBe(cause === 'conflit' ? 'Relevé corrigé' : note.learned);
    expect(stored().contribution?.reference).toBe('Fiche 18');
    expect(field('Référence de la preuve').value).toBe(proof);
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(false);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    await user.click(button('Continuer à écrire'));
    await act(() => router.navigate(-1));
    await user.click(button('Continuer à écrire'));
    expect(field('Référence de la preuve').value).toBe(proof);
  });

  it('ne duplique pas une contribution en enregistrant une note en conflit à part', async () => {
    const { user } = await openNote(prepared);
    await user.click(button('Modifier'));
    enter('Ce qu’on a appris', 'Texte à part');
    await writeNote(prepared, { ...prepared, learned: 'Autre saisie' });
    changed();
    await user.click(button('Enregistrer à part'));
    await screen.findByText('Note enregistrée.');
    expect(readBook().notes.map((entry) => entry.contribution)).toEqual([undefined, prepared.contribution]);
  });

  it('ne remplace pas une correction concurrente pendant la préparation', async () => {
    const { user } = await openNote(prepared);
    await user.click(await screen.findByRole('button', { name: 'Modifier la contribution' }));
    enter('Référence de la preuve', 'Nouvelle preuve');
    await writeNote(prepared, withoutContribution(prepared));
    await user.click(button('Enregistrer la contribution'));
    await screen.findByText(/autre onglet/);
    expect(button('Enregistrer la contribution').disabled).toBe(true);
    expect(field('Référence de la preuve').value).toBe('Nouvelle preuve');
    expect(stored()).toEqual(note);
  });

  it('n’adresse jamais la contribution au dossier qui reprend le même identifiant, même pendant la saisie', async () => {
    const projects = [project];
    const { user, queryClient } = await openNote(prepared, projects);
    await user.click(await screen.findByRole('button', { name: 'Modifier la contribution' }));
    projects[0] = { ...project, path: '/nouveau/dossier' };
    await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.projects }));
    await screen.findByText(/Le Projet d’origine/);
    expect(button('Enregistrer la contribution').disabled).toBe(true);
    await user.click(button('Annuler'));
    expect(screen.queryByRole('link', { name: 'Voir le bilan' })).toBeNull();
    expect(button('Modifier')).toBeTruthy();
    await user.click(button('Supprimer'));
    await user.click(button('Confirmer la suppression'));
    expect(readBook().notes).toEqual([]);
  });
});

describe('Choix explicites dans le bilan', () => {
  it('oublie la sélection en changeant de semaine ou de Projet, garde les filtres et ne relit pas les faits de la semaine', async () => {
    await writeNote(null, prepared);
    const requests = serve();
    const { user, router } = renderApp(url + '&range=30d');
    await screen.findByRole('checkbox');
    await user.click(checkbox());
    await user.click(button('Semaine suivante'));
    expect(screen.queryByText('Du Brief du soir')).toBeNull();
    expect(router.state.location.search).toBe('?week=2026-03-30&range=30d');
    await user.click(button('Semaine précédente'));
    expect(checkbox().checked).toBe(false);
    expect(requests.mock.calls.filter(([input]) => String(input).endsWith('/learning'))).toHaveLength(1);
    await user.click(checkbox());
    await act(() => router.navigate('/p/mer/metrics?week=2026-03-23'));
    await screen.findByRole('button', { name: 'Copier le bilan' });
    expect(screen.queryByText('Du Brief du soir')).toBeNull();
    await act(() => router.navigate(-1));
    await screen.findByRole('checkbox');
    expect(checkbox().checked).toBe(false);
  });

  it('révoque seulement le choix modifié ou retiré dans un autre onglet, y compris si sa révision a été recopiée', async () => {
    const second = prepare({ ...note, id: 'seconde' }, { ...form, observation: 'Deuxième observation' }, [source])!;
    await writeNote(null, prepared);
    await writeNote(null, second);
    serve();
    const { user } = renderApp(url);
    await screen.findByText('Deuxième observation');
    await user.click(screen.getByText('Aperçu du bilan'));
    for (const item of screen.getAllByRole('checkbox')) await user.click(item);
    expect(preview()).toContain('Deuxième observation');
    expect(preview()).toContain('Le quai est vide.');
    screen.getByRole('checkbox', { description: /Le quai est vide/ }).focus();
    await user.keyboard('[Space>]');
    const modified = { ...prepared, version: 2 as const, contribution: { ...prepared.contribution!, observation: 'Observation inattendue' } };
    await writeNote(prepared, modified);
    changed();
    await user.keyboard('[/Space]');
    const row = screen.getByText('Observation inattendue').closest('li')!;
    expect(within(row).getByRole<HTMLInputElement>('checkbox').checked).toBe(false);
    expect(preview()).not.toContain('Observation inattendue');
    expect(preview()).not.toContain('Le quai est vide.');
    expect(preview()).toContain('Deuxième observation');
    await user.click(within(row).getByRole('checkbox'));
    await writeNote(modified, null);
    changed();
    expect(checkbox().checked).toBe(true);
    expect(preview()).not.toContain('Observation inattendue');
  });

  it('relit avant copie, refuse le contenu périmé avant même la notification et ne touche pas à la copie anonyme', async () => {
    await writeNote(null, prepared);
    serve();
    const { user } = renderApp(url);
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByText('Aperçu du bilan'));
    expect(preview()).toContain(proof);
    await writeNote(prepared, note);
    await user.click(button('Copier le bilan'));
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Vérifiez la sélection');
    expect(preview()).not.toContain(proof);
    await user.click(button('Copier la version anonyme'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0]).not.toContain('Brief');
  });

  it.each([true, false])('à la reconnexion, garde les faits sans y joindre la contribution d’un autre dossier (origine fournie %s)', async (marked) => {
    await writeNote(null, prepared);
    const requests = serve();
    const { user, queryClient } = renderApp(url);
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await screen.findByRole('checkbox');
    act(() => FakeEventSource.latest.open());
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    await user.click(checkbox());
    act(() => FakeEventSource.latest.fail({ retrying: true }));
    // La liste des Projets reste en cache. Seule la lecture des faits révèle le changement de dossier.
    const replacement = { ...project, path: '/ailleurs/port' };
    const fact = 'Le nouveau quai est couvert.';
    const input = parseLearning({ version: 1, episodes: [{ id: 'abri', evidence: [{
      id: 'mesure', observation: fact, sourceKind: 'metric', availableAt: '2026-03-28T18:00:00Z', reference: 'Relevé 2',
    }] }] });
    const base = requests.getMockImplementation()!;
    requests.mockImplementation(async (url) => String(url).endsWith('/learning')
      ? Response.json({ epics: [{ id: 'port-2', title: 'Abri', input }], traces: [], epicCount: 1, projectOrigin: marked ? projectOrigin(replacement) : undefined })
      : base(url));
    act(() => FakeEventSource.latest.open());
    await screen.findByText(fact);
    expect(screen.queryByText(/Le bilan la masque/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(document.body.textContent).not.toContain(proof);
    await user.click(button('Copier le bilan'));
    expect(write.mock.calls[0]?.[0]).toContain(fact);
    expect(write.mock.calls[0]?.[0]).not.toContain(proof);
    requests.mockImplementation(base);
    act(() => FakeEventSource.latest.emit());
    expect((await screen.findByRole<HTMLInputElement>('checkbox')).checked).toBe(false);
  });

  it('ne montre rien au Projet qui a repris le même identifiant', async () => {
    await writeNote(null, prepared);
    serve([{ ...project, path: '/ailleurs' }]);
    renderApp(url);
    await screen.findByRole('button', { name: 'Copier le bilan' });
    expect(screen.queryByText('Du Brief du soir')).toBeNull();
    expect(document.body.textContent).not.toContain(proof);
  });

  it('rend le focus au titre du partage quand le bouton de retrait disparaît pendant la confirmation', async () => {
    await writeNote(null, prepared);
    serve();
    const { user } = renderApp(url);
    await user.click(await screen.findByRole('button', { name: 'Retirer du bilan' }));
    await writeNote(prepared, note);
    changed();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Copier en texte' })));
  });

  it('rend le focus au partage même quand le retrait reste en attente et finit par échouer', async () => {
    setBrowserLanguages(['en']);
    await writeNote(null, prepared);
    serve();
    const { user } = renderApp(url, { languageSwitch: true });
    await user.click(await screen.findByRole('button', { name: 'Remove from review' }));
    let refuse!: () => void;
    const lock = new Promise<void>((_, reject) => { refuse = () => reject(new DOMException('Refus')); });
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: () => lock } });
    try {
      await user.click(button('Confirm removal'));
      const heading = screen.getByRole('heading', { name: 'Copy as text' });
      await waitFor(() => expect(document.activeElement).toBe(heading));
      await act(async () => refuse());
      await screen.findByText(/Changes not saved/);
      expect(document.activeElement).toBe(heading);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it.each(['sélection', 'semaine'])('signale un refus de copie tardif après changement de %s sans rétablir le texte', async (change) => {
    await writeNote(null, prepared);
    serve();
    const { user } = renderApp(url);
    let refuse!: () => void;
    const pending = new Promise<void>((_, reject) => { refuse = () => reject(new DOMException('Refus')); });
    vi.spyOn(navigator.clipboard, 'writeText').mockReturnValue(pending);
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByText('Aperçu du bilan'));
    expect(preview()).toContain(proof);
    await user.click(button('Copier le bilan'));
    if (change === 'semaine') {
      await user.click(button('Semaine suivante'));
      await user.click(screen.getByText('Aperçu du bilan'));
      await waitFor(() => expect(preview()).toContain('30 mars'));
    } else await user.click(checkbox());
    await act(async () => refuse());
    if (change === 'semaine') {
      expect(screen.getByText('La copie précédente a échoué.')).toBeTruthy();
      expect(screen.queryByText(/Sélectionnez le texte de l’aperçu/)).toBeNull();
    } else expect(screen.getByText(/Sélectionnez le texte de l’aperçu/)).toBeTruthy();
    expect(preview()).not.toContain(proof);
  });

  it('garde les sources en texte simple dans l’aperçu anglais après un refus du presse-papiers', async () => {
    setBrowserLanguages(['en']);
    const reference = 'https://example.test/quai';
    await writeNote(null, prepare(note, { ...form, reference }, [source])!);
    serve();
    const { user } = renderApp(url, { languageSwitch: true });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('Refus'));
    await user.click(await screen.findByRole('checkbox', { name: 'Include in the review' }));
    await user.click(button('Copy the review'));
    await screen.findByText(/Copy failed/);
    await user.click(screen.getByText('Review preview'));
    const preview = screen.getByRole('region', { name: 'Review preview' }).textContent;
    expect(write).toHaveBeenCalledWith(preview);
    expect(preview).toContain('From the evening brief');
    expect(preview).toContain('Test result');
    expect(preview).toContain(reference);
    expect(document.querySelector('a[href^="https://example.test"]')).toBeNull();
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(true));
  });
});
