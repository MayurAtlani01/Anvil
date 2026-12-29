import { beforeEach, describe, expect, it } from 'vitest';
import { AccountStore, createAccountData } from '@/background/accountData';
import { keepFilledOptions } from '@/utils/quizOptions';

let saved: Record<string, any>;
/** Stops after this many writes, like a browser that closes halfway. */
let writesLeft: number;

const write = () => {
  if (writesLeft-- <= 0) throw new Error('browser closed');
};
const store: AccountStore = {
  get: async () => structuredClone(saved),
  set: async (items) => {
    write();
    Object.assign(saved, structuredClone(items));
  },
  remove: async (keys) => {
    write();
    keys.forEach((key) => delete saved[key]);
  },
};
const notes = () => saved.anvil_notes_data?.map((n: { id: string }) => n.id);

beforeEach(() => {
  saved = { anvil_theme: 'dark', anvil_rail_position: 0.4 };
  writesLeft = Infinity;
});

describe('study data per account', () => {
  it('keeps two accounts apart and gives each its own data back', async () => {
    const data = createAccountData(store);
    await data.switchTo('a');
    Object.assign(saved, { anvil_notes_data: [{ id: 'a1' }], anvil_exam_quizzes_data: [{ id: 'q' }], anvil_resume_analysis_data: { score: 70 } });

    await data.switchTo(null);
    expect(notes()).toBeUndefined();
    expect(saved.anvil_resume_analysis_data).toBeUndefined();
    await data.switchTo('b');
    expect(saved.anvil_exam_quizzes_data).toBeUndefined();
    saved.anvil_notes_data = [{ id: 'b1' }];

    await data.switchTo('a');
    expect(notes()).toEqual(['a1']);
    expect(saved.anvil_resume_analysis_data).toEqual({ score: 70 });
    await data.switchTo('b');
    expect(notes()).toEqual(['b1']);
    expect(saved.anvil_theme).toBe('dark');
    expect(saved.anvil_rail_position).toBe(0.4);
  });

  it('adds what was made while signed out to the account, without losing either', async () => {
    const data = createAccountData(store);
    await data.switchTo('a');
    saved.anvil_notes_data = [{ id: 'a1' }];
    await data.switchTo(null);
    saved.anvil_notes_data = [{ id: 'g1' }];
    await data.switchTo('a');
    expect(notes()).toEqual(['a1', 'g1']);
    await data.switchTo(null);
    expect(notes()).toBeUndefined();
  });

  it('gives data of earlier versions to the signed-in account', async () => {
    saved.anvil_notes_data = [{ id: 'old' }];
    const data = createAccountData(store);
    await data.start('a');
    await data.switchTo('b');
    expect(notes()).toBeUndefined();
    await data.switchTo('a');
    expect(notes()).toEqual(['old']);
  });

  it('does nothing when the same account signs in again', async () => {
    const data = createAccountData(store);
    await data.switchTo('a');
    saved.anvil_notes_data = [{ id: 'a1' }];
    const before = structuredClone(saved);
    await data.switchTo('a');
    expect(saved).toEqual(before);
  });

  it.each([0, 1, 2, 3])('loses nothing when the browser closes after %i writes', async (writes) => {
    const setup = createAccountData(store);
    await setup.switchTo('b');
    saved.anvil_notes_data = [{ id: 'b1' }];
    await setup.switchTo('a');
    saved.anvil_notes_data = [{ id: 'a1' }];

    writesLeft = writes;
    await setup.switchTo('b').catch(() => undefined);
    writesLeft = Infinity;

    const restarted = createAccountData(store);
    await restarted.start('b');
    await restarted.switchTo('b');
    expect(notes()).toEqual(['b1']);
    await restarted.switchTo('a');
    expect(notes()).toEqual(['a1']);
  });
});

describe('quiz options', () => {
  it('keeps the right answer when blank options are left out', () => {
    expect(keepFilledOptions(['A', ' ', '', 'B '], 3)).toEqual({ options: ['A', 'B'], correctOptionIndex: 1 });
  });
  it('never picks another answer when the right one is blank or missing', () => {
    expect(keepFilledOptions(['A', '', 'B'], 1).correctOptionIndex).toBeNull();
    expect(keepFilledOptions(['A', 'B'], 7).correctOptionIndex).toBeNull();
  });
});
