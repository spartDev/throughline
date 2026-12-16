import { describe, expect, it, vi } from 'vitest';
import { CATALOGS } from '../i18n';
import { EVENING_KEY, readBook, writeNote } from './book';
import { contributionDraft, contributionsText, prepare, readContributions, withdraw } from './contributions';
import { type Note, type NoteProject } from './notes';

const project: NoteProject = { id: 'dune', name: 'Dune', origin: '0123456789abcdef', canLink: true };
const other = { ...project, id: 'plage', origin: 'abcdef0123456789' };
const episode = { epic: 'dune-42', id: 'maree' };
const day = '2026-03-29'; // Dimanche du changement d'heure en Europe.
const week = '2026-03-23';
const note: Note = {
  version: 1, id: 'carnet', created: 100, day, learned: 'Premier relevé', decisions: 'Ne pas diffuser',
  questions: [{ text: 'Qui vient ?', resolved: false }], context: { project: project.id, origin: project.origin, episode },
};
const form = { ...contributionDraft(note, [project]), observation: 'Trois départs.', sourceKind: 'metric' as const, reference: 'Fiche 10' };
const saved = prepare(note, form, [project])!;

describe('Une contribution du Brief du soir', () => {
  it('ne déduit ni l’observation, ni la preuve, ni un Projet incertain', () => {
    const empty = { ...note, learned: '', context: null };
    expect(contributionDraft(empty, [project])).toEqual({ day, observation: '', reference: '', sourceKind: '', context: null });
    expect(contributionDraft(note, [other]).context).toBeNull();
    expect(contributionDraft(note, [{ ...project, canLink: false }]).context).toBeNull();
    expect(contributionDraft(note, [{ ...project, origin: other.origin }]).context).toBeNull();
    expect(prepare(note, form, [{ ...project, origin: other.origin }])).toBeUndefined();
    for (const text of ['', '  \r\n ', '\u2800\u200B\u3164', '\u0001']) {
      expect(prepare(note, { ...form, reference: text }, [project])).toBeUndefined();
      expect(prepare(note, { ...form, observation: text }, [project])).toBeUndefined();
    }
    expect(prepare(note, { ...form, sourceKind: '' }, [project])).toBeUndefined();
  });

  it('isole une seule version par note et par semaine civile, sans exposer le carnet au bilan', async () => {
    expect(await writeNote(null, saved)).toBe('ok');
    const edited = { ...saved, day: '2026-03-30', context: null, learned: 'Nouveau relevé' };
    expect(await writeNote(saved, edited)).toBe('ok');
    expect(contributionDraft(edited, [project])).toEqual(form);
    expect(readContributions(project, '2026-03-30')).toEqual([]);
    expect(readContributions(other, week)).toEqual([]);
    expect(readContributions({ ...project, origin: other.origin }, week)).toEqual([]);
    const entries = readContributions(project, week);
    expect(entries).toEqual([{ day, observation: form.observation, reference: form.reference, sourceKind: 'metric', episode, revision: expect.any(String) }]);
    const copy = contributionsText(entries, CATALOGS.fr);
    for (const value of [day, form.observation, form.reference, episode.epic, episode.id, 'Du Brief du soir', 'Mesure']) expect(copy).toContain(value);
    for (const value of [note.id, note.learned, edited.learned, note.decisions, note.questions[0]!.text, project.origin, entries[0]!.revision]) {
      expect(copy).not.toContain(value);
    }
    expect(contributionsText([], CATALOGS.fr)).toBe('');
    expect(await withdraw(project, week, entries[0]!)).toBe('ok');
    expect(readBook().notes).toEqual([{ ...note, day: edited.day, context: null, learned: edited.learned }]);
  });

  it('une semaine devenue future suspend la nouvelle révision, la note reste modifiable et le retrait possible', async () => {
    await writeNote(null, saved);
    const revision = prepare(saved, { ...form, reference: 'Relevé 11' }, [project])!;
    const [entry] = readContributions(project, week);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-19T12:00:00Z') });
    try {
      expect(await writeNote(saved, revision)).toBe('failed');
      const edited = { ...saved, learned: 'Correction privée' };
      expect(await writeNote(saved, edited)).toBe('ok');
      expect(await withdraw(project, week, entry!)).toBe('ok');
      expect(readBook().notes).toEqual([{ ...note, learned: edited.learned }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exige un nouveau choix après remplacement, même à texte identique', async () => {
    await writeNote(null, saved);
    const entry = readContributions(project, week)[0]!;
    const same = prepare(saved, form, [project])!;
    expect(await writeNote(saved, same)).toBe('ok');
    expect(readContributions(project, week)[0]!.revision).not.toBe(entry.revision);
    expect(await withdraw(project, week, entry)).toBe('conflict');
    expect(readBook().notes).toEqual([same]);
  });

  it('garde chaque ligne personnelle littérale, même un lien, du HTML et une clôture Markdown', () => {
    const text = contributionsText([{
      ...form, day, episode, revision: 'local', observation: '# Titre\r\n![abc](https://site.test/)\n~~~', reference: '<img src="http://ex.test">\u2028> essai',
    }], CATALOGS.en);
    expect(text).toContain('From the evening brief');
    expect(text).toContain('Measurement');
    for (const line of ['# Titre', '![abc]', '~~~', '<img', '> essai']) expect(text).toContain('\n    ' + line);
  });

  it.each([
    { context: null }, { context: { project: 'dune', episode } }, { context: { ...note.context, origin: '/privé' } },
    { day: '2026-02-29' }, { sourceKind: 'constructor' }, { reference: '\u3164' }, { observation: '\n' }, { revision: '' },
  ])('isole la valeur invalide %o et protège sa clé', async (invalid) => {
    const raw = JSON.stringify({ ...saved, contribution: { ...saved.contribution, ...invalid } });
    const key = EVENING_KEY + note.id;
    localStorage.setItem(key, raw);
    expect(readBook()).toEqual({ problem: 'unreadable', notes: [] });
    expect(readContributions(project, week)).toEqual([]);
    expect(await writeNote(saved, note)).toBe('conflict');
    expect(localStorage.getItem(key)).toBe(raw);
  });
});
