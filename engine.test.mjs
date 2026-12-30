import assert from 'node:assert/strict';
import test from 'node:test';
import { actionList, canLoad, exploration, localTasks, newGame, restoreCheckpoint, simulate } from './web/engine.js';
import { activeSlot, readSlot, rememberSlot, unpack, writeSlot } from './web/save.js';
import { items, meals, roads, sites, stocks, tasks, policies } from './web/world.js';

function play(state, id, options) {
  const turn = simulate(state, id, options);
  assert.ok(turn.state, turn.error);
  return turn.state;
}

test('zero-time reading, independent departure and a return keep the exact first-visit progress', () => {
  let state = play(newGame(31), 'go:spring');
  const time = state.t;
  const body = { ...state.body };
  state = play(state, 'waterline');
  assert.equal(state.t, time);
  assert.deepEqual(state.body, body);
  assert.ok(simulate(state, 'waterline').error);
  state = play(state, 'pathpost');
  state = play(state, 'overhang');
  state = play(play(state, 'go:shore'), 'go:spring');
  assert.equal(state.done.length, 3);
  assert.ok(actionList(state).some(action => action.id === 'clearShelter' && !action.blocked));
});

function surveyed(place, t = 3) {
  return { ...newGame(30), t, place, seen: Object.keys(sites), done: tasks.map(task => task.id) };
}

test('all ten places require the last fixed encounter for facilities, including both ends of shortcuts', () => {
  for (const place of Object.keys(sites)) {
    const state = surveyed(place, 7);
    const last = localTasks(place).at(-1);
    assert.ok(last);
    state.done.splice(state.done.indexOf(last.id), 1);
    assert.equal(exploration(state).complete, false);
    const locked = actionList(state).filter(a => a.group === 'field');
    assert.ok(locked.some(a => a.pool));
    for (const action of locked) assert.match(simulate(state, action.id).error, /调查/);
    assert.equal(actionList(state).find(a => a.sleep).bed, 45);
    const full = play(state, last.id);
    assert.ok(exploration(full).complete);
    if (sites[place].safety) assert.equal(full.checkpoint.place, place);
    for (const action of actionList(full).filter(a => a.pool)) {
      const next = play(full, action.id);
      const pool = stocks[action.pool];
      assert.equal(next.stock[action.pool], pool.cap - 1);
      assert.equal(next.bag[pool.item], full.bag[pool.item] + 1);
      assert.equal(next.refillAt[action.pool], next.t + pool.interval);
      assert.ok(canLoad(next));
    }
  }
  for (const place of ['spring','bridge','dock','cove']) {
    const shortcut = actionList({ ...newGame(), place }).find(a => a.destination && a.gate);
    assert.match(shortcut.blocked, /调查/);
  }
});

test('midnight never resets stock, timers survive saves and travel, then stop at capacity', () => {
  let state = surveyed('spring', 11);
  for (let i = 0; i < 3; i++) state = play(state, 'gather:springWater');
  assert.equal(state.stock.springWater, 0);
  assert.equal(state.refillAt.springWater, 16);
  assert.match(simulate(state, 'gather:springWater').error, /补 1 份/);
  state = play(state, 'go:shore');
  state = unpack(JSON.stringify({schema: 2, revision: 1, state})).state;
  state = play(state, 'go:spring');
  assert.equal(state.t, 16);
  assert.equal(state.stock.springWater, 1);
  assert.equal(state.refillAt.springWater, 20);
  for (let i = 0; i < 3; i++) state = play(state, 'sleep:3');
  assert.equal(state.stock.springWater, 3);
  assert.deepEqual(state.refillAt, {});
  state.refillAt.springWater = state.t + 1;
  assert.ok(!canLoad(state));
});

test('all roads, directions and policies reconcile time, each reserve and external costs', () => {
  for (const [a,b,duration,demand,,gate,fast=0,burst=0] of roads) {
    for (const [from,to] of [[a,b],[b,a]]) for (const policy of Object.keys(policies)) {
      const state = surveyed(from, gate === 'tide' ? 7 : 3);
      const id = actionList(state).find(a => a.destination === to).id;
      const result = simulate(state, id, {policy});
      assert.ok(result.report?.complete, id);
      assert.equal(result.state.t, state.t + duration);
      assert.equal(result.state.place, to);
      const expected = {...state.body};
      let cost = 0;
      for (const tick of result.report.ticks) {
        cost += demand * tick.multiplier / (100 * duration);
        assert.equal(tick.demand, tick.musclePaid + tick.fatPaid + tick.quickPaid + tick.peakPaid + tick.gap);
        assert.equal(tick.liverPaid + tick.basalFat/2 + tick.basalGap, (tick.t+1)%4 ? 0 : 10);
        expected.M -= tick.musclePaid + tick.quickPaid;
        expected.L -= tick.liverPaid;
        expected.F -= tick.fatPaid + tick.basalFat;
        expected.R -= tick.peakPaid;
        expected.hp -= tick.damage;
        expected.debt += 32;
        expected.water -= Math.round(32 + Math.max(0, tick.temperature-28)*2 + tick.demand*0.4);
        expected.food -= Math.round(30 + tick.demand*0.2);
      }
      assert.equal(result.report.ticks.reduce((sum,t) => sum+t.demand,0), Math.round(cost+1e-9)+fast+burst);
      assert.deepEqual(result.state.body, expected);
      assert.deepEqual(result, simulate(state, id, {policy}));
    }
  }
});

test('failed hunt consumes time but no prey, reward or cooldown', () => {
  const state = surveyed('bridge');
  state.body.R = 0;
  const result = simulate(state, 'gather:bridgeHunt');
  assert.equal(result.report.complete, false);
  assert.equal(result.state.t, state.t + 1);
  assert.deepEqual(result.state.stock, state.stock);
  assert.deepEqual(result.state.bag, state.bag);
  assert.deepEqual(result.state.refillAt, {});
});

test('old saves migrate both snapshots and preserve depleted stock', () => {
  const state = newGame();
  for (const s of [state, state.checkpoint]) {
    delete s.refillAt;
    delete s.bag.meat;
    delete s.bag.eggs;
    for (const key of ['shoreScrap','bridgeHunt','capeEggs']) delete s.stock[key];
    s.stock.springWater = 1;
  }
  const save = unpack(JSON.stringify({schema:1, revision:5, state}));
  assert.ok(canLoad(save.state));
  assert.equal(save.state.stock.springWater, 1);
  assert.equal(save.state.checkpoint.refillAt.springWater, 7);
});

test('meal split preserves reserve caps and later activity consumes from the same balances', () => {
  let state = newGame(31);
  Object.assign(state.body, { L: 110, M: 100, F: 40 });
  state = play(state, 'meal:ration', { policy: 'fat', meal: 'liver' });
  assert.equal(state.body.L, 110); // Refilled to 120 before the T=4 basal debit.
  assert.equal(state.body.M, 120);
  assert.ok(state.body.F > 60 && state.body.F <= 100);
  assert.equal(state.bag.ration, 2);
  assert.equal(state.bag.water, 2);
});

test('all food and storage plans allocate exactly once, including conversions and basal fallback', () => {
  for (const [key, item] of Object.entries(items).filter(([,item]) => item.food)) {
    for (const meal of Object.keys(meals)) {
      const state = newGame(31);
      state.t = 4;
      state.bag[key] = 1;
      Object.assign(state.body, { food: 100, water: 100, L: 40, M: 40, F: 0 });
      const { state: after, report } = simulate(state, 'meal:' + key, { meal });
      const [tick] = report.ticks;
      assert.equal(after.bag[key], 0);
      assert.equal(after.bag.water, state.bag.water - 1);
      const stored = after.body.L + after.body.M + tick.musclePaid - 80;
      assert.equal(stored, meal === 'reserve' ? Math.min(item.carbs,20) : item.carbs);
      assert.equal(after.body.F + tick.fatPaid, item.fat + Math.floor((item.carbs-stored)/2));
      assert.equal(after.body.food, 100 + item.food - Math.round(30 + tick.demand*0.2));
      assert.equal(after.body.water, 360 - Math.round(32 + Math.max(0,tick.temperature-28)*2 + tick.demand*0.4));
    }
  }
  const state = newGame();
  Object.assign(state.body, { L: 3, F: 11 });
  const {report} = simulate(state, 'rest');
  assert.equal(report.ticks[0].basalGap, 1.5);
  assert.equal(report.after.F, 0);
  assert.equal(report.after.hp, state.body.hp - 8);
});

test('raft costs and voyage supplies are separate, committed once, and restored from checkpoint', () => {
  const state = surveyed('dock', 3);
  Object.assign(state.bag, {rope:1, scrap:3, ration:1, meat:1, water:2});
  const built = play(state, 'raft');
  assert.equal(built.bag.rope + built.bag.scrap, 0);
  assert.ok(simulate(built, 'raft').error);
  const escaped = play(built, 'launch');
  assert.equal(escaped.ending, '顺潮出海');
  assert.equal(escaped.bag.water + escaped.bag.ration + escaped.bag.meat, 0);
  assert.deepEqual(escaped.checkpoint.bag, built.bag);
});

test('sprint allocates only eligible fuel and supply totals reconcile exactly', () => {
  const state = surveyed('spring');
  const ready = actionList(state).find(action => action.id.endsWith(':ford'));
  assert.equal(ready.blocked, '');
  const fat = simulate(state, ready.id, { policy: 'fat' });
  const sugar = simulate(state, ready.id, { policy: 'sugar' });
  assert.ok(fat.state.body.M > sugar.state.body.M);
  assert.equal(fat.state.place, 'bridge');
  for (const tick of fat.report.ticks) {
    assert.equal(tick.demand, tick.peakPaid + tick.quickPaid + tick.fatPaid + tick.musclePaid + tick.gap);
  }
  state.body.M = 5;
  const failed = simulate(state, ready.id, { policy: 'fat' });
  assert.equal(failed.report.complete, false);
  assert.equal(failed.state.place, 'spring');
  assert.equal(failed.state.t, state.t + 1);
});

test('death can restore a complete check-point without keeping rewards or world time', () => {
  const initial = newGame(31);
  const state = structuredClone(initial);
  Object.assign(state.body, { hp: 1, L: 0, M: 0, F: 0 });
  const dead = play(state, 'go:spring');
  assert.equal(dead.body.hp, 0);
  assert.equal(dead.place, 'shore');
  assert.deepEqual(restoreCheckpoint(dead), initial);
});

test('preview replay is pure and deterministic, valid state rejects missing ledger data', () => {
  const state = play(play(newGame(31), 'go:spring'), 'waterline');
  const raw = JSON.stringify(state);
  const id = 'waterSource';
  assert.deepEqual(simulate(state, id), simulate(JSON.parse(raw), id));
  assert.equal(JSON.stringify(state), raw);
  assert.ok(canLoad(state));
  delete state.body.F;
  assert.equal(canLoad(state), false);
});

test('crossing midnight towards a sheltered site yields a serializable ledger', () => {
  const state = { ...newGame(30), t: 11, place: 'bridge', seen: ['shore', 'bridge'] };
  const arrived = play(state, 'go:station');
  assert.equal(arrived.t, 13);
  assert.ok(canLoad(JSON.parse(JSON.stringify(arrived))));
});

test('separate slots, atomic snapshot write, corrupt imports, and stale writes', async () => {
  const memory = new Map();
  const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  const first = readSlot(1, storage);
  assert.equal(activeSlot(storage), 1);
  rememberSlot(2, storage);
  assert.equal(activeSlot(storage), 2);
  const state = play(newGame(31), 'go:spring');
  const saved = await writeSlot(1, state, first, storage, null);
  assert.deepEqual(unpack(saved.raw).state, state);
  assert.equal(readSlot(2, storage).raw, null);
  await assert.rejects(writeSlot(1, newGame(), first, storage, null), /另一页面/);
  assert.deepEqual(readSlot(1, storage).save.state, state);
  assert.throws(() => unpack('{"schema":55}'), /版本/);
  const blocked = { ...storage, setItem: () => { throw Error('quota'); } };
  await assert.rejects(writeSlot(1, newGame(), saved, blocked, null), /quota/);
  assert.deepEqual(readSlot(1, storage).save.state, state);
});
