import { afterEach, describe, expect, it, vi } from 'vitest';
import { answers, draftOf, hasAnswer, type Note, toResume } from './notes';
import { EVENING_KEY, readBook, writeNote } from './book';

const sample: Note = {
  version: 1, id: 'abcd', created: 10, day: '2026-12-15', context: null,
  learned: 'Les vélos arrivent en retard.', decisions: '',
  questions: [{ text: 'Pourquoi ?', resolved: true }, { text: 'Où ?', resolved: true }, { text: 'Pourquoi ?', resolved: false }],
};

describe('Le Brief du soir', () => {
  it('ne prend ni le contexte ni les caractères invisibles pour une réponse', () => {
    const draft = { ...draftOf('2026-12-15'), context: { project: 'roue', episode: null }, learned: '\u200b', decisions: '\u2800', questions: '\n  \n\u3164' };
    expect(hasAnswer(draft)).toBe(false);
    expect(hasAnswer({ ...draft, questions: 'Quand ?' })).toBe(true);
  });

  it('conserve les réponses longues et multi-lignes et rend le texte simple à modifier', () => {
    const note = { ...sample, learned: 'A'.repeat(10_000) + '\nFin' };
    expect(answers(draftOf(note.day, note), note)).toMatchObject({ learned: note.learned, questions: note.questions });
  });

  it('garde chaque résolution par texte et rang du doublon, même en déplaçant les lignes', () => {
    const draft = { ...draftOf(sample.day, sample), questions: ' Où ? \r\n\nPourquoi ?\nQuand ?\nPourquoi ?\nPourquoi ?\n' };
    expect(answers(draft, sample).questions).toEqual([
      sample.questions[1], sample.questions[0], { text: 'Quand ?', resolved: false }, sample.questions[2], { text: 'Pourquoi ?', resolved: false },
    ]);
  });

  it('ne rappelle que les questions des jours passés encore ouvertes', () => {
    const notes = [sample, { ...sample, id: 'autre', day: '2026-12-16' }];
    expect(toResume(notes, '2026-12-15')).toHaveLength(0);
    expect(toResume(notes, '2026-12-16')).toEqual([{ note: sample, index: 2, key: 'abcd/2/Pourquoi ?' }]);
    expect(toResume(notes, '2026-12-17')).toHaveLength(2);
  });
});

describe('Le carnet de ce navigateur', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sauve plusieurs notes par jour, les relit par date puis création décroissantes et ne retire que la note choisie', async () => {
    const other = { ...sample, created: 11, id: 'autre' };
    const older = { ...sample, day: '2026-12-14', created: 12, id: 'anc' };
    await Promise.all([writeNote(null, sample), writeNote(null, other), writeNote(null, older)]);
    expect(readBook().notes).toEqual([other, sample, older]);
    expect(await writeNote(sample, null)).toBe('ok');
    expect(readBook().notes).toEqual([other, older]);
  });

  it('empêche une modification ou suppression concurrente d’écraser la nouvelle version', async () => {
    const edited = { ...sample, decisions: 'Décaler la remise des clés.' };
    await writeNote(null, sample);
    await writeNote(sample, edited);
    expect(await writeNote(sample, null)).toBe('conflict');
    expect(await writeNote(sample, { ...sample, learned: 'Nouveau' })).toBe('conflict');
    expect(readBook().notes).toEqual([edited]);
    await writeNote(edited, null);
    expect(await writeNote(edited, sample)).toBe('conflict');
    expect(readBook().notes).toEqual([]);
  });

  it('compare les données d’une note relue même si son JSON a été indenté', async () => {
    const key = EVENING_KEY + sample.id;
    localStorage.setItem(key, JSON.stringify(sample, null, 2));
    const edited = { ...sample, decisions: 'Ouvrir plus tard.' };
    expect(await writeNote(readBook().notes[0]!, edited)).toBe('ok');
    localStorage.setItem(key, JSON.stringify(edited, null, 2));
    expect(await writeNote(sample, null)).toBe('conflict');
    expect(await writeNote(edited, null)).toBe('ok');
  });

  it('confirme une écriture par une seconde lecture après un refus passager', async () => {
    const get = localStorage.getItem.bind(localStorage);
    vi.spyOn(localStorage, 'getItem').mockReturnValueOnce(null)
      .mockImplementationOnce(() => { throw new DOMException('Accès'); }).mockImplementation(get);
    expect(await writeNote(null, sample)).toBe('ok');
    expect(readBook().notes).toEqual([sample]);
  });

  it('ne remplace pas une correction concurrente au réessai d’une écriture non vérifiée', async () => {
    const corrected = { ...sample, learned: 'Autre onglet' };
    expect(await writeNote(null, corrected)).toBe('ok');
    expect(await writeNote(null, { ...sample, learned: 'Suite' }, sample)).toBe('conflict');
    expect(readBook().notes).toEqual([corrected]);
  });

  it.each([
    '!', 'null', '[]', JSON.stringify({ ...sample, version: 2 }), JSON.stringify({ ...sample, id: 'autre' }),
    JSON.stringify({ ...sample, day: '2026-02-29' }), JSON.stringify({ ...sample, context: { project: 42 } }),
    JSON.stringify({ ...sample, created: Number.MAX_SAFE_INTEGER }), JSON.stringify({ ...sample, created: -1 }),
    JSON.stringify({ ...sample, context: { project: 'lv', origin: '/dev/secret', episode: null } }),
    JSON.stringify({ ...sample, questions: [{ text: 'Quand ?', resolved: 'non' }] }),
    JSON.stringify({ ...sample, questions: [], learned: '\u200B' }),
  ])('isole et protège une note illisible (%s)', async (raw) => {
    const key = EVENING_KEY + sample.id;
    localStorage.setItem(key, raw);
    const valid = { ...sample, id: 'lisible' };
    expect(await writeNote(null, valid)).toBe('ok');
    expect(readBook()).toEqual({ problem: 'unreadable', notes: [valid] });
    expect(await writeNote(null, sample)).toBe('conflict');
    expect(localStorage.getItem(key)).toBe(raw);
  });

  it('ne prétend pas avoir écrit si le navigateur refuse le stockage ou ne conserve rien', async () => {
    vi.spyOn(localStorage, 'setItem').mockReturnValueOnce(undefined).mockImplementation(() => { throw new DOMException('Quota'); });
    expect(await writeNote(null, sample)).toBe('failed');
    expect(await writeNote(null, sample)).toBe('failed');
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new DOMException('Accès'); });
    expect(await writeNote(null, sample)).toBe('failed');
  });
});
