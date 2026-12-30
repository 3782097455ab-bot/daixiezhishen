import { canLoad } from './engine.js';
import { stocks } from './world.js';

export const SCHEMA = 2;
export const SLOTS = [1, 2, 3];
const namespace = 'dmf-open-island';
const activeKey = `${namespace}:active-slot`;
const storageKey = slot => {
  if (!SLOTS.includes(slot)) throw Error('存档槽无效');
  return `${namespace}:slot-${slot}`;
};

export function unpack(raw) {
  if (typeof raw !== 'string' || raw.length > 220000) throw Error('存档读取失败或文件过大');
  const save = JSON.parse(raw);
  if (save?.schema === 1) {
    for (const state of [save.state, save.state?.checkpoint]) {
      if (!state?.bag || !state.stock) throw Error('旧存档缺少物资记录');
      state.bag.meat = state.bag.eggs = 0;
      state.refillAt = {};
      for (const key of ['shoreScrap', 'bridgeHunt', 'capeEggs']) state.stock[key] = stocks[key].cap;
      for (const [key, entry] of Object.entries(stocks)) {
        if (state.stock[key] < entry.cap) state.refillAt[key] = state.t + entry.interval;
      }
    }
    save.schema = SCHEMA;
  }
  if (!save || save.schema !== SCHEMA || !Number.isSafeInteger(save.revision) ||
      save.revision < 1 || !canLoad(save.state)) throw Error('存档内容或版本无法读取');
  return save;
}

export function readSlot(slot, storage = globalThis.localStorage) {
  const raw = storage.getItem(storageKey(slot));
  return raw === null ? { raw: null, save: null } : { raw, save: unpack(raw) };
}

export function activeSlot(storage) {
  try {
    const slot = Number((storage ?? globalThis.localStorage).getItem(activeKey));
    return SLOTS.includes(slot) ? slot : 1;
  } catch {
    return 1;
  }
}

export function rememberSlot(slot, storage) {
  try {
    if (SLOTS.includes(slot)) (storage ?? globalThis.localStorage).setItem(activeKey, String(slot));
  } catch {
    // Slot selection can still be used in the current page if saving is unavailable.
  }
}

export async function writeSlot(slot, state, expected, storage = globalThis.localStorage, locks = globalThis.navigator?.locks) {
  if (!canLoad(state)) throw Error('游戏状态无法写入存档');
  const key = storageKey(slot);
  const commit = () => {
    const current = storage.getItem(key);
    if (current !== expected.raw) throw Error('这个存档已在另一页面更新。请先重载存档。');
    const save = { schema: SCHEMA, revision: (expected.save?.revision ?? 0) + 1,
      savedAt: new Date().toISOString(), state };
    const raw = JSON.stringify(save);
    storage.setItem(key, raw);
    return { raw, save };
  };
  return locks ? locks.request(key, commit) : commit();
}
