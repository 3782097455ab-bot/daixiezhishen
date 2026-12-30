import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { actionList, canLoad, choosePolicy, clock, localTasks, newGame, simulate, timeLabel, units } from './web/engine.js';
import { SCHEMA, unpack } from './web/save.js';
import { sites } from './web/world.js';

const staples = ['ration', 'fish', 'shellfish', 'fruit', 'meat', 'eggs'];

export function expedition(seed, route, style) {
  let state = newGame(seed);
  const trace = [];
  let sessions = 1;
  let lowestHp = state.body.hp;
  let minFood = state.body.food;
  let minWater = state.body.water;

  function act(id) {
    const result = simulate(state, id);
    assert.ok(result.state, `${id} · ${result.error} · ${sites[state.place].name} · ${timeLabel(state.t)}`);
    assert.ok(result.report.complete, `${id} 中断 · ${timeLabel(state.t)} · ${JSON.stringify(result.report.after)}`);
    const dateBefore = clock(state.t).day;
    state = result.state;
    assert.ok(state.body.hp > 0, `在 ${timeLabel(state.t)} 生命耗尽`);
    lowestHp = Math.min(lowestHp, state.body.hp);
    minFood = Math.min(minFood, state.body.food);
    minWater = Math.min(minWater, state.body.water);
    for (const tick of result.report.ticks) {
      assert.equal(tick.demand, tick.peakPaid + tick.quickPaid + tick.fatPaid + tick.musclePaid + tick.gap);
    }
    trace.push({ id, policy: state.policy, time: timeLabel(state.t), place: sites[state.place].name, action: result.report.label,
      state: Object.entries(state.body).map(([k,v]) => `${k}=${units(v)}`).join(' '),
      event: result.report.event });
    if (clock(state.t).day > dateBefore) {
      state = unpack(JSON.stringify({ schema: SCHEMA, revision: sessions, state })).state;
      assert.ok(canLoad(state));
      sessions++;
    }
  }

  function feed(force = false) {
    const { body, bag } = state;
    const food = staples.find(key => bag[key] > 0);
    const needFood = force || body.food < 500 || body.L <= 5 || body.M < 16;
    const needWater = force || body.water < 480;
    if (food && bag.water > 0 && needFood && needWater && body.water <= 780 && body.food <= 790) act(`meal:${food}`);
    else if (food && needFood && body.food <= 790) act(`eat:${food}`);
    else if (bag.water > 0 && needWater && body.water <= 780) act('drink');
  }

  function sleep() {
    feed();
    state = choosePolicy(state, state.body.F < 28 ? 'sugar' : 'auto');
    act('sleep:3');
  }

  function trek(destinations) {
    for (const place of destinations) {
      feed();
      state = choosePolicy(state, state.body.F >= 60 && state.body.M < 80 ? 'fat' : 'auto');
      act(`go:${place}`);
    }
  }

  function waitFor(id) {
    for (let attempt = 0; attempt < 48; attempt++) {
      const action = actionList(state).find(entry => entry.id === id);
      if (!action?.blocked) break;
      if (!/暴雨|水位|低潮|08:00/.test(action.blocked)) throw Error(`${id} · ${action.blocked}`);
      if (state.body.debt >= 530 && id !== 'launch') sleep();
      else act('rest');
    }
    act(id);
  }

  function prepareDeparture() {
    // Provisions are separate from current physical needs. Replenish before scanning the tide window.
    if (state.body.water < 350 && state.bag.water > 0) act('drink');
    while (state.bag.water < 2 && state.stock.dockWater > 0) act('gather:dockWater');
    const foodOnHand = () => staples.reduce((total, key) => total + state.bag[key], 0);
    while (foodOnHand() < 2 && state.stock.dockFood > 0) act('gather:dockFood');
  }

  function explore() {
    for (const task of localTasks(state.place)) {
      if (state.done.includes(task.id)) continue;
      if (task.duration) feed();
      waitFor(task.id);
    }
  }

  explore();
  if (route === 'raft' || style === 'cautious') {
    trek(['cove']);
    explore();
    act('gather:coveFood');
    if (style === 'cautious') act('gather:coveFood');
    trek(['shore']);
  }
  trek(['spring']);
  explore();
  act('gather:springWater');
  if (state.bag.water < 3) act('gather:springWater');
  if (state.body.debt > 490) sleep();
  feed();
  act('gather:springFish');
  if (route === 'raft' && style === 'cautious') {
    feed();
    act('gather:springFish');
    sleep();
  }
  if (route === 'signal') {
    trek(['orchard']);
    explore();
    act('gather:orchardFruit');
    if (style === 'cautious' || state.bag.ration + state.bag.fish + state.bag.fruit < 3) act('gather:orchardFruit');
    trek(['bridge']);
    if (style === 'cautious') {
      explore();
      feed();
      if (simulate(state, 'gather:bridgeHunt').report.complete) act('gather:bridgeHunt');
      trek(['hut']);
      explore();
      act('gather:hutWater');
      if (state.bag.water < 3 && state.stock.hutWater > 0) act('gather:hutWater');
      sleep();
      trek(['bridge']);
    }
    trek(['station']);
    explore();
    if (state.bag.water < 3) act('gather:stationWater');
    if (state.bag.water < 2) act('gather:stationWater');
    if (state.body.debt >= 550) sleep();
    feed();
    if (state.body.debt >= 630) sleep();
    trek(['cape']);
    explore();
    feed();
    act('antenna');
    feed();
    waitFor('signal');
  } else {
    trek(['hut']);
    explore();
    if (state.bag.water < 4) act('gather:hutWater');
    if (state.bag.water < 4 && state.stock.hutWater > 0) act('gather:hutWater');
    if (state.body.debt >= 490) sleep();
    if (state.bag.water < 3 && state.stock.hutWater > 0) act('gather:hutWater');
    trek(['shed']);
    explore();
    if (state.bag.scrap < 3) act('gather:shedScrap');
    if (state.body.debt >= 680) sleep();
    feed();
    trek(['dock']);
    explore();
    feed();
    act('raft');
    prepareDeparture();
    waitFor('launch');
  }
  assert.ok(state.ending);
  return { seed, route, style, end: timeLabel(state.t), day: clock(state.t).day, hours: (state.t - 3) * 2,
    actions: state.actions, sessions, places: state.seen.length, lifeLow: units(lowestHp),
    foodLow: units(minFood), waterLow: units(minWater), trace };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const seeds = [30, 97, 221, 803, 1319, 2026, 4117, 8151];
  const results = [];
  let failed = 0;
  for (const seed of seeds) {
    for (const route of ['signal', 'raft']) {
      for (const style of ['direct', 'cautious']) {
        try {
          results.push(expedition(seed, route, style));
        } catch (error) {
          failed++;
          console.log(`失败 ${seed} ${route}/${style}: ${error.message}`);
        }
      }
    }
  }
  console.table(results.map(({ trace, ...row }) => row));
  if (process.argv.includes('--trace')) {
    const demo = results.find(row => row.route === 'signal' && row.style === 'cautious' && row.seed === 30);
    if (demo) console.table(demo.trace);
  }
  console.log(`通过 ${results.length} / ${results.length + failed} 条完整线路`);
  if (failed) process.exitCode = 1;
}
