/**
 * Study data (notes, cards, quizzes, resume checks …) is kept in the browser. This keeps it apart per
 * ANVIL ID: when the account changes, the data of the old one is put aside and that of the new one
 * comes back. Settings such as the theme belong to the browser and stay as they are.
 */
import { DATA_OWNER_KEY } from '@/config/accountKeys';

const PARKED_PREFIX = 'anvil_account_';
const PENDING_KEY = 'anvil_account_switch';
const GUEST = 'guest';

const STUDY_KEYS =
  /^anvil_(user_name$|(notes|bookmarks|flashcards|annotations|interview|resume|progress)_|exam_(?!library_))/;

type Data = Record<string, unknown>;

export interface AccountStore {
  get(keys?: string | null): Promise<Data>;
  set(items: Data): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

const itemId = (item: unknown): unknown =>
  item && typeof item === 'object' && 'id' in item ? (item as { id: unknown }).id : JSON.stringify(item);

/** What was made while signed out is added to the account; where both have a value, the account's stays. */
export function addGuestData(account: Data, guest: Data): Data {
  const merged: Data = { ...guest, ...account };
  for (const [key, value] of Object.entries(guest)) {
    const own = account[key];
    if (!Array.isArray(value) || !Array.isArray(own)) continue;
    const known = new Set(own.map(itemId));
    merged[key] = [...own, ...value.filter((item) => !known.has(itemId(item)))];
  }
  return merged;
}

export function createAccountData(store: AccountStore) {
  let queue: Promise<void> = Promise.resolve();

  const parkedKey = (owner: string) => PARKED_PREFIX + owner;

  /** Can be repeated from the start: until it ends, nothing exists only in memory. */
  async function finishSwitch(from: string, to: string): Promise<void> {
    const all = await store.get(null);
    const left = (all[parkedKey(from)] as Data) ?? {};
    let next = (all[parkedKey(to)] as Data) ?? {};
    const adoptsGuest = from === GUEST;
    if (adoptsGuest) next = addGuestData(next, left);

    await store.remove(Object.keys(all).filter((key) => STUDY_KEYS.test(key) && !(key in next)));
    await store.set({ ...next, [DATA_OWNER_KEY]: to });
    await store.remove([PENDING_KEY, parkedKey(to), ...(adoptsGuest ? [parkedKey(from)] : [])]);
  }

  async function run(accountId: string | null): Promise<void> {
    const to = accountId ?? GUEST;
    let all = await store.get(null);

    const pending = all[PENDING_KEY] as { from: string; to: string } | undefined;
    if (pending) {
      await finishSwitch(pending.from, pending.to);
      all = await store.get(null);
    }

    const from = (all[DATA_OWNER_KEY] as string | undefined) ?? GUEST;
    if (from === to) {
      if (!all[DATA_OWNER_KEY]) await store.set({ [DATA_OWNER_KEY]: to });
      return;
    }
    const current = Object.fromEntries(Object.entries(all).filter(([key]) => STUDY_KEYS.test(key)));
    await store.set({ [parkedKey(from)]: current, [PENDING_KEY]: { from, to } });
    await finishSwitch(from, to);
  }

  /** null = signed out. Calls never overlap. */
  function switchTo(accountId: string | null): Promise<void> {
    const next = queue.then(() => run(accountId));
    queue = next.catch(() => undefined);
    return next;
  }

  /** Data saved by versions without owners belongs to whoever is signed in right now. */
  async function start(signedInId: string | null): Promise<void> {
    const all = await store.get(null);
    const pending = all[PENDING_KEY] as { to: string } | undefined;
    if (pending) return switchTo(pending.to === GUEST ? null : pending.to);
    if (!all[DATA_OWNER_KEY]) await store.set({ [DATA_OWNER_KEY]: signedInId ?? GUEST });
  }

  return { switchTo, start };
}
