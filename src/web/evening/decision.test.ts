import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGS } from '../i18n';
import { withTimeZone } from '../test/timeZone';
import { EVENING_KEY, readBook, writeNote } from './book';
import { changeDecision, contributionDraft, contributionsText, prepare, readContributions, withdraw } from './contributions';
import { choices, decisionDraft, reviewDecision } from './decision';
import type { Note } from './notes';

withTimeZone('Europe/Paris');
const now = new Date('2026-03-30T09:00:00Z').getTime();
const project = { id: 'atelier', name: 'Atelier', origin: '0123456789abcdef', canLink: true };
const week = '2026-03-23';
const note: Note = {
  version: 1, id: 'cle-interne', day: week, created: 5, learned: 'Observation privée', decisions: 'Décision privée',
  questions: [{ text: 'Qui prévenir ?', resolved: true }], context: { project: project.id, origin: project.origin, episode: null },
};
const form = { ...contributionDraft(note, [project]), sourceKind: 'metric' as const, observation: 'Deux cartons', reference: 'Quai nord' };
const draft = {
  choice: 'adjust' as const, reason: 'Déplacer\n![image](https://test.invalid)', planBefore: 'Chercher', planAfter: 'Trier', question: 'Et demain ?',
  decidedAt: '2026-03-29T03:10', availableAt: '2026-03-29T01:50', confirmed: true,
};
const seen = () => readContributions(project, week)[0]!;
const stored = () => readBook().notes[0]!;
const key = EVENING_KEY + note.id;

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('La décision prise ensemble', () => {
  it('demande un choix, sa confirmation et de vrais instants dans le fuseau du navigateur', () => {
    expect(decisionDraft(undefined, now)).toMatchObject({ choice: '', confirmed: false, availableAt: '', decidedAt: '2026-03-30T11:00' });
    expect(reviewDecision(draft, now)).toEqual({ value: {
      choice: 'adjust', reason: draft.reason, planBefore: 'Chercher', planAfter: 'Trier', question: draft.question,
      decidedAt: '2026-03-29T01:10:00.000Z', availableAt: '2026-03-29T00:50:00.000Z',
    } });
    for (const choice of choices) {
      const result = reviewDecision({ ...draft, choice, availableAt: '', question: '' }, now);
      expect(result.value?.choice).toBe(choice);
      expect(result.value?.availableAt).toBeUndefined();
      expect(result.value?.question).toBeUndefined();
      expect(result.value?.planAfter).toBe(choice === 'maintain' ? undefined : 'Trier');
    }
    for (const invalid of [
      { choice: '' as const }, { confirmed: false }, { reason: '\u200b\u2800' }, { reason: 'r'.repeat(2049) },
      { planBefore: ' ' }, { planAfter: '\u0000' }, { planAfter: ' Chercher\u200b ' }, { question: '?\n'.repeat(1025) },
      { decidedAt: '' }, { decidedAt: '2026-03-30T11:01' }, { decidedAt: '2026-02-30T01:00' },
      { availableAt: '2026-03-29T02:00' }, { availableAt: '2026-03-29' }, { availableAt: draft.decidedAt },
      { availableAt: '2026-03-29T04:00' },
    ]) expect(reviewDecision({ ...draft, ...invalid }, now).problem).toBeTruthy();
  });

  it('garde la minute proposée au deuxième passage à 02 h 30, même après une longue saisie', () => {
    const at = Date.parse('2026-10-25T01:30:42.000Z');
    const proposed = { ...decisionDraft(undefined, at), choice: 'maintain' as const, confirmed: true, reason: 'Stable', planBefore: 'Trier' };
    expect(proposed.decidedAt).toBe('2026-10-25T02:30');
    expect(reviewDecision(proposed, at + 7_200_000).value?.decidedAt).toBe('2026-10-25T01:30:00.000Z');
    expect(reviewDecision({ ...proposed, decidedAt: '2026-10-25T01:15' }, at).value?.decidedAt).toBe('2026-10-24T23:15:00.000Z');
  });

  describe('recul d’une demi-heure', () => {
    withTimeZone('Australia/Lord_Howe');
    it('exige les deux choix et conserve les instants enregistrés à la milliseconde', () => {
      const local = '2026-04-05T01:45';
      const at = Date.parse('2026-04-06T00:00Z');
      const both = { ...draft, decidedAt: local, availableAt: local };
      expect(reviewDecision(both, at).problem).toBe('ambiguous');
      const previous = { ...draft, id: 'a', evidenceId: 'e',
        availableAt: '2026-04-04T14:45:12.300Z', decidedAt: '2026-04-04T15:15:18.900Z' };
      const edit = { ...decisionDraft(previous, at), confirmed: true };
      expect(edit).toMatchObject(both);
      expect(reviewDecision(edit, at, previous).value).toMatchObject({
        availableAt: previous.availableAt, decidedAt: previous.decidedAt,
      });
    });
  });

  it('préserve le carnet si la décision devient future pendant l’attente du verrou', async () => {
    const base = prepare(note, form, [project])!;
    await writeNote(null, base);
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (_key: string, write: () => unknown) => { vi.setSystemTime(Date.parse('2026-03-29T01:09:59Z')); return write(); },
    } });
    try {
      expect(await changeDecision(project, week, seen(), draft)).toBe('failed');
      expect(readBook()).toEqual({ notes: [base], problem: null });
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it('garde la preuve, ses identifiants et les corrections privées puis retire la décision seule', async () => {
    const base = prepare(note, form, [project])!;
    await writeNote(null, base);
    const first = seen();
    expect(await changeDecision(project, week, first, draft)).toBe('ok');
    const saved = seen();
    expect(saved.revision).not.toBe(first.revision);
    expect(saved.decision?.id).not.toBe(saved.decision?.evidenceId);
    expect(stored().version).toBe(3);
    expect(prepare(stored(), form, [project])).toBeUndefined();
    const protectedNote = stored();
    if (protectedNote.version !== 3) throw new Error('Décision attendue');
    const rewritten = { ...protectedNote, contribution: { ...protectedNote.contribution, reference: 'Autre registre' } };
    expect(await writeNote(protectedNote, rewritten)).toBe('failed');
    expect(stored()).toEqual(protectedNote);
    const copy = contributionsText([saved], CATALOGS.fr);
    for (const value of ['Ajuster', draft.planBefore, draft.planAfter, draft.question, '\n    ![image]']) expect(copy).toContain(value);
    for (const secret of [note.learned, note.id, note.decisions, note.questions[0]!.text, saved.revision, saved.decision!.id, project.origin]) {
      expect(copy).not.toContain(secret);
    }
    expect(await writeNote(stored(), { ...stored(), learned: 'Correction privée' })).toBe('ok');
    expect(seen()).toEqual(saved);
    const edit = decisionDraft(saved.decision, now);
    expect(edit).toEqual({ ...draft, confirmed: false });
    expect(await changeDecision(project, week, saved, { ...edit, reason: 'Autre motif', confirmed: true })).toBe('ok');
    expect(seen().decision).toEqual({ ...saved.decision, reason: 'Autre motif' });
    expect(await changeDecision(project, week, saved)).toBe('conflict');
    expect(await withdraw(project, week, saved)).toBe('conflict');
    expect(await changeDecision(project, week, seen())).toBe('ok');
    expect(stored().version).toBe(2);
    expect(seen()).toEqual({ ...first, revision: expect.not.stringMatching(first.revision) });
    expect(stored().learned).toBe('Correction privée');
  });

  it('ne remplace aucune clé en cas de quota, de mauvaise origine ou de conflit sous le verrou', async () => {
    const base = prepare(note, form, [project])!;
    await writeNote(null, base);
    const first = seen();
    expect(await changeDecision({ ...project, origin: 'fedcba9876543210' }, week, first, draft)).toBe('conflict');
    const quota = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('quota'); });
    expect(await changeDecision(project, week, first, draft)).toBe('failed');
    quota.mockRestore();
    expect(stored()).toEqual(base);
    const latest = { ...base, learned: 'Nouvelle saisie' };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (_key: string, write: () => unknown) => { localStorage.setItem(key, JSON.stringify(latest)); return write(); },
    } });
    try {
      expect(await changeDecision(project, week, first, draft)).toBe('conflict');
      expect(stored()).toEqual(latest);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it('isole les données illisibles, y compris une version 2 qui porte une décision', async () => {
    const base = prepare(note, form, [project])!;
    await writeNote(null, base);
    await changeDecision(project, week, seen(), draft);
    const saved = stored();
    const entry = seen();
    for (const change of [
      { version: 2 }, { version: 3, decision: null }, { evidenceId: 'cle-interne' }, { choice: 'maintain' }, { id: '' },
      { reason: '\u3164' }, { decidedAt: '2026-02-30T01:00:00.000Z' }, { availableAt: entry.decision!.decidedAt },
    ]) {
      const raw = JSON.stringify({ ...saved, version: 'version' in change ? change.version : 3, contribution: {
        ...saved.contribution, decision: 'decision' in change ? change.decision : { ...entry.decision, ...change },
      } });
      localStorage.setItem(key, raw);
      expect(readBook()).toEqual({ notes: [], problem: 'unreadable' });
      expect(await changeDecision(project, week, entry)).toBe('conflict');
      expect(localStorage.getItem(key)).toBe(raw);
    }
  });
});
