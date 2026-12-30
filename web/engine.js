import { DAY, gates, items, limits, meals, policies, projects, regions, roads, sites, startPlace, stocks, tasks } from './world.js';

export const clock = t => ({ day: 1 + Math.floor(t / DAY), hour: (t % DAY) * 2 });
export const timeLabel = t => {
  const { day, hour } = clock(t);
  return `第 ${day} 日 ${String(hour).padStart(2, '0')}:00`;
};
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const units = value => (value / 10).toFixed(1);
const foodItems = Object.keys(items).filter(key => items[key].food);
const snapshot = state => {
  const { checkpoint, ...current } = state;
  return structuredClone(current);
};
export const localTasks = place => tasks.filter(task => task.site === place);
const allTasks = [...tasks, ...projects];
export function exploration(state, place = state.place) {
  const fixed = localTasks(place);
  const done = fixed.filter(task => state.done.includes(task.id)).length;
  return { done, total: fixed.length, complete: done === fixed.length };
}

export function newGame(seed = 13573) {
  const state = {
    t: 3, seed: seed >>> 0, place: startPlace, policy: 'auto', meal: 'balanced',
    body: { hp: 900, food: 680, water: 730, debt: 180, L: 50, M: 60, F: 65, R: 40 },
    bag: Object.fromEntries(Object.keys(items).map(key => [key, { water: 3, ration: 3 }[key] ?? 0])),
    refillAt: {},
    stock: Object.fromEntries(Object.entries(stocks).map(([key, entry]) => [key, entry.cap])),
    done: [], seen: [startPlace], events: {}, journal: [], actions: 0, ending: null, checkpoint: null,
  };
  state.checkpoint = snapshot(state);
  return state;
}

function sample(seed, key) {
  let hash = (seed ^ 2166136261) >>> 0;
  for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507) >>> 0;
  return (hash ^ (hash >>> 13)) >>> 0;
}

export function sky(state, place = state.place, t = state.t) {
  const regionId = sites[place].region;
  const region = regions[regionId];
  const slot = Math.floor(t / 3);
  const roll = sample(state.seed, `weather:${regionId}:${slot}`) % 100;
  const kind = roll < region.storm ? '暴雨' : roll < region.storm + region.rain ? '小雨' : '晴';
  const { day, hour } = clock(t);
  const seasonal = [1, 3, 0, -2][Math.floor((day - 1) / 30) % 4];
  const fluctuation = sample(state.seed, `temp:${regionId}:${day}`) % 5 - 2;
  const temperature = region.temp + seasonal + [ -2, 0, 3, 0 ][slot % 4] + fluctuation;
  return { kind, temperature, hour, night: hour < 6 || hour >= 20, storm: kind === '暴雨' };
}

function openGate(state, id) {
  if (!id) return '';
  const gate = gates[id];
  if (gate.kind === 'waterLevel') {
    const lowWater = !sky(state, gate.site).storm && !sky(state, gate.site, Math.max(0, state.t - 3)).storm;
    return lowWater ? '' : gate.blocked;
  }
  if (gate.kind === 'tide') return gate.phases.includes(state.t % gate.period) ? '' : gate.blocked;
  const weather = sky(state);
  return weather.hour >= gate.hours[0] && weather.hour <= gate.hours[1] && !weather.storm ? '' : gate.blocked;
}

export function actionList(state) {
  const place = sites[state.place];
  const actions = [];
  for (const [a, b, duration, demand, name, gate, fast = 0, burst = 0] of roads) {
    if (a !== state.place && b !== state.place) continue;
    const destination = a === state.place ? b : a;
    actions.push({
      id: `go:${destination}${gate ? `:${gate}` : ''}`, group: 'route',
      label: sites[destination].name,
      description: name ?? '沿普通路线步行',
      destination, duration, demand, fast, burst, gate, event: Boolean(gate),
    });
  }
  for (const task of allTasks) {
    if (task.site !== state.place || state.done.includes(task.id)) continue;
    actions.push({ ...task, group: projects.includes(task) ? 'field' : 'task', task: true });
  }
  for (const [pool, entry] of Object.entries(stocks)) {
    if (entry.site !== state.place) continue;
    actions.push({ id: `gather:${pool}`, label: entry.label, group: 'field', pool, duration: entry.duration ?? 1,
      demand: entry.demand ?? 5, fast: entry.fast ?? 0, burst: entry.burst ?? 0, event: true,
      description: `${items[entry.item].label} ×1 · 余 ${state.stock[pool]}/${entry.cap} · 每 ${entry.interval * 2} 小时补 1 份` });
  }
  // The same drinking/eating entry can use a single item or a combined field meal.
  if (state.bag.water > 0) actions.push({ id: 'drink', group: 'meal', label: '饮水', intake: ['water'], duration: 0 });
  for (const key of foodItems.filter(item => state.bag[item] > 0)) {
    actions.push({ id: `eat:${key}`, group: 'meal', label: `食用${items[key].label}`, intake: [key], duration: 1, demand: 5 });
    if (state.bag.water > 0) actions.push({ id: `meal:${key}`, group: 'meal', label: `${items[key].label} + 饮水`, intake: [key, 'water'], duration: 1, demand: 5 });
  }
  const bed = exploration(state).complete ? (place.bed ?? 45) : 45;
  actions.push(
    { id: 'rest', group: 'rest', label: '短休', duration: 1, demand: 5, rest: true, bed },
    { id: 'sleep:2', group: 'rest', label: '睡 4 小时', duration: 2, demand: 10, sleep: true, bed },
    { id: 'sleep:3', group: 'rest', label: '睡 6 小时', duration: 3, demand: 15, sleep: true, bed },
  );
  return actions.map(action => ({ ...action, blocked: actionBlock(state, action) }));
}

function actionBlock(state, action) {
  if (state.ending || state.body.hp <= 0) return '本局已结束';
  const required = action.group === 'field' ? state.place : action.destination && gates[action.gate]?.unlock;
  if (required) {
    const progress = exploration(state, required);
    if (!progress.complete) return `先完成${sites[required].name}调查，还差 ${progress.total - progress.done} 项`;
  }
  const missing = action.needs?.find(id => !state.done.includes(id));
  if (missing) {
    const task = allTasks.find(task => task.id === missing);
    return `先在${sites[task.site].name}完成「${task.label}」`;
  }
  const gate = openGate(state, action.gate);
  if (gate) return gate;
  if (action.pool && !state.stock[action.pool]) return `已采空，${timeLabel(state.refillAt[action.pool])} 补 1 份`;
  if (action.pool && state.bag[stocks[action.pool].item] >= 12) return '该物资已带满';
  const cost = Object.entries(action.costs ?? {}).find(([key, amount]) => state.bag[key] < amount);
  if (cost) return `需要 ${cost[1]} 份${items[cost[0]].label}`;
  const foodCount = foodItems.reduce((sum, key) => sum + state.bag[key], 0);
  if (action.voyage && (state.bag.water < 2 || foodCount < 2)) return '准备 2 份水与 2 份食物';
  return '';
}

function change(body, key, delta) {
  body[key] = clamp(body[key] + delta, 0, limits[key]);
}

function feed(state, key, mealPlan) {
  const item = items[key];
  const { body } = state;
  state.bag[key]--;
  change(body, 'food', item.food ?? 0);
  change(body, 'water', item.water ?? 0);
  change(body, 'F', item.fat ?? 0);
  let remaining = item.carbs ?? 0;
  const storageLimit = mealPlan.reserve ?? Infinity;
  const shares = mealPlan.split ? [Math.round(remaining / 2), Math.floor(remaining / 2)] : [Infinity, Infinity];
  for (const [index, store] of mealPlan.stores.entries()) {
    const used = Math.min(remaining, shares[index], storageLimit - body[store], limits[store] - body[store]);
    const amount = Math.max(0, used);
    body[store] += amount;
    remaining -= amount;
  }
  for (const store of mealPlan.stores) {
    const amount = Math.max(0, Math.min(remaining, storageLimit - body[store], limits[store] - body[store]));
    body[store] += amount;
    remaining -= amount;
  }
  if (mealPlan.fat) change(body, 'F', Math.floor(remaining / 2));
}

function environment(state, action) {
  const place = action.destination ?? state.place;
  const forecast = sky(state, place);
  const covered = action.bed >= 65;
  const hot = clamp(forecast.temperature - 28, 0, 10);
  const cold = clamp(18 - forecast.temperature, 0, 10);
  const wet = !covered && forecast.kind !== '晴';
  const night = !covered && forecast.night;
  const tired = !action.sleep && state.body.debt >= 600;
  const factor = clamp(100 + 1.5 * (hot + cold) + 10 * Number(wet) + 5 * Number(night) + 15 * Number(tired), 100, 150);
  const quality = clamp((action.bed ?? 45) - 15 * Number(wet) - 10 * Number(Boolean(forecast.night && sites[place].danger)), 20, 100);
  return { ...forecast, hot, wet, night, tired, factor, quality };
}

function fuel(body, aerobic, quick, peak, fatRate, preference) {
  const peakPaid = Math.min(body.R, peak);
  const quickPaid = Math.min(body.M, quick);
  body.R -= peakPaid;
  body.M -= quickPaid;
  const fatPaid = Math.min(body.F, fatRate, aerobic,
    Math.max(0, aerobic - body.M, Math.round(aerobic * preference / 100)));
  const musclePaid = Math.min(body.M, aerobic - fatPaid);
  body.F -= fatPaid;
  body.M -= musclePaid;
  return { peakPaid, quickPaid, fatPaid, musclePaid, gap: peak + quick + aerobic - peakPaid - quickPaid - fatPaid - musclePaid,
    quickGap: quick - quickPaid, peakGap: peak - peakPaid };
}

function replenishment(state) {
  for (const [key, due] of Object.entries(state.refillAt)) {
    if (state.t < due) continue;
    state.stock[key]++;
    if (state.stock[key] === stocks[key].cap) delete state.refillAt[key];
    else state.refillAt[key] += stocks[key].interval;
  }
  if (state.t % DAY !== 0) return;
  // Events in a past day cannot trigger again in this state.
  const firstToday = Math.floor(state.t / DAY) * (DAY / 3);
  for (const id of Object.keys(state.events)) {
    if (Number(id.split(':')[0]) < firstToday) delete state.events[id];
  }
}

function eventFor(state, action) {
  if (!action.event && !action.sleep) return null;
  const place = action.destination ?? state.place;
  const weather = sky(state, place);
  const channel = action.sleep ? 'bed' : 'field';
  const id = `${Math.floor(state.t / 3)}:${place}:${channel}`;
  if (Object.hasOwn(state.events, id)) return null;
  const eligible = action.sleep
    ? weather.night && action.bed < 65 && sites[place].danger
    : weather.kind !== '晴' || Boolean(action.fast);
  if (!eligible) return null;
  const roll = sample(state.seed, `event:${id}`) % 100;
  if (action.sleep) return { id, label: roll < 18 ? '夜间惊扰' : '安静过夜', damage: roll < 18 ? 35 : 0 };
  if (roll < 15) return { id, label: '湿滑失足', damage: 26 };
  if (roll < 35 && sites[place].driftwood) return { id, label: '冲来的漂木', item: 'scrap' };
  return { id, label: '平静经过', damage: 0 };
}

export function simulate(state, id, options = {}) {
  const action = actionList(state).find(entry => entry.id === id);
  if (!action || action.blocked) return { error: action?.blocked ?? '当前地点无法进行此动作' };
  const policy = options.policy ?? state.policy;
  const meal = options.meal ?? state.meal;
  if (!Object.hasOwn(policies, policy) || !Object.hasOwn(meals, meal)) return { error: '调节策略无效' };
  const next = structuredClone(state);
  next.policy = policy;
  next.meal = meal;
  const { body } = next;
  for (const key of action.intake ?? []) feed(next, key, meals[meal]);
  for (const [key, amount] of Object.entries(action.costs ?? {})) next.bag[key] -= amount;
  if (action.voyage) {
    next.bag.water -= 2;
    for (let count = 0; count < 2; count++) next.bag[foodItems.find(key => next.bag[key] > 0)]--;
  }
  const event = eventFor(next, action);
  if (event) next.events[event.id] = event.label;
  const ticks = [];
  let rawAerobic = 0;
  let meanQualitySum = 0;
  let complete = true;
  let recoveryEligible = true;
  for (let i = 0; i < action.duration; i++) {
    const ambient = environment(next, action);
    const rawBefore = rawAerobic;
    rawAerobic += action.demand * ambient.factor / (100 * action.duration);
    const aerobic = Math.round(rawAerobic + 1e-9) - Math.round(rawBefore + 1e-9);
    const split = value => Math.round((i + 1) * value / action.duration) - Math.round(i * value / action.duration);
    const quick = split(action.fast ?? 0);
    const peak = split(action.burst ?? 0);
    const demand = aerobic + quick + peak;
    const basal = (next.t + 1) % 4 === 0 ? 10 : 0;
    const liverPaid = Math.min(body.L, basal);
    body.L -= liverPaid;
    const basalFat = Math.min(body.F, (basal - liverPaid) * 2);
    body.F -= basalFat;
    const basalGapTwice = (basal - liverPaid) * 2 - basalFat;
    const paid = fuel(body, aerobic, quick, peak, action.fast ? 6 : (action.rest || action.sleep ? 8 : 12),
      policies[policy].percent);
    change(body, 'food', -Math.round(30 + demand * 0.2));
    change(body, 'water', -Math.round(32 + ambient.hot * 2 + demand * 0.4));
    change(body, 'debt', action.sleep ? -Math.round(160 * ambient.quality / 100) : 32);
    const pressure = body.food <= 150 || body.water <= 150 || body.debt >= 750;
    const hit = i === 0 ? (event?.damage ?? 0) : 0;
    const damage = 3 * paid.gap + Math.round(2.5 * basalGapTwice) + 20 * Number(pressure) + hit;
    change(body, 'hp', -damage);
    if (body.hp > 0 && action.sleep) change(body, 'R', Math.round(12 * ambient.quality / 100));
    if (body.hp > 0 && action.rest) change(body, 'R', 6);
    meanQualitySum += ambient.quality;
    recoveryEligible &&= paid.gap === 0 && basalGapTwice === 0;
    ticks.push({ t: next.t, demand, aerobic, quick, peak, ...paid, liverPaid, basalFat, basalGap: basalGapTwice / 2,
      quality: ambient.quality, weather: ambient.kind, temperature: ambient.temperature, multiplier: ambient.factor,
      damage, eventDamage: hit, pressure });
    next.t++;
    replenishment(next);
    if (body.hp <= 0 || paid.quickGap || paid.peakGap || (action.fast && paid.gap)) {
      complete = false;
      break;
    }
  }
  if (complete) {
    if (action.sleep && recoveryEligible && body.food > 150 && body.water > 150 && body.debt < 750) {
      change(body, 'hp', Math.round(20 * meanQualitySum / 100));
    }
    if (action.destination) next.place = action.destination;
    if (action.task) next.done.push(action.id);
    const grants = { ...action.grants };
    if (action.pool) {
      next.stock[action.pool]--;
      next.refillAt[action.pool] ??= next.t + stocks[action.pool].interval;
      const key = stocks[action.pool].item;
      grants[key] = (grants[key] ?? 0) + 1;
    }
    if (event?.item) grants[event.item] = (grants[event.item] ?? 0) + 1;
    for (const [key, amount] of Object.entries(grants)) next.bag[key] = Math.min(12, next.bag[key] + amount);
    next.ending = action.ending ?? null;
  }
  const firstVisit = !next.seen.includes(next.place);
  if (firstVisit) next.seen.push(next.place);
  const report = {
    id, label: action.label, from: state.t, to: next.t, place: next.place, complete,
    before: { ...state.body }, after: { ...body }, event: event?.label ?? null, ticks,
    bag: Object.fromEntries(Object.keys(items).map(key => [key, next.bag[key] - state.bag[key]])),
  };
  next.actions++;
  next.journal = [...next.journal.slice(-15), report];
  if (complete && (action.checkpoint || (action.group === 'task' && sites[next.place].safety && exploration(next).complete))) {
    next.checkpoint = snapshot(next);
  }
  return { state: next, report };
}

export function choosePolicy(state, policy, meal = state.meal) {
  if (!Object.hasOwn(policies, policy) || !Object.hasOwn(meals, meal)) throw Error('调节策略无效');
  return { ...state, policy, meal };
}

export function restoreCheckpoint(state) {
  if (state.body.hp > 0 || !state.checkpoint) throw Error('仅在本局失败后可以返回检查点');
  return { ...structuredClone(state.checkpoint), checkpoint: structuredClone(state.checkpoint) };
}

function validState(state, includeCheckpoint) {
  const validMap = (object, template) => object && Object.keys(template).every(key =>
    Number.isInteger(object[key]) && object[key] >= 0 && object[key] <= template[key]);
  if (!state || !Number.isSafeInteger(state.t) || state.t < 3 || state.t > 1000000 ||
      !Number.isInteger(state.seed) || state.seed < 0 || state.seed > 0xffffffff ||
      !Object.hasOwn(sites, state.place) || !Object.hasOwn(policies, state.policy) || !Object.hasOwn(meals, state.meal)) return false;
  if (!validMap(state.body, limits) || !validMap(state.bag, Object.fromEntries(Object.keys(items).map(k => [k, 12]))) ||
      !validMap(state.stock, Object.fromEntries(Object.entries(stocks).map(([k,v]) => [k, v.cap])))) return false;
  const validList = (input, allowed) => Array.isArray(input) && input.length === new Set(input).size &&
    input.every(key => allowed.includes(key));
  if (!state.refillAt || typeof state.refillAt !== 'object' || Array.isArray(state.refillAt) ||
      Object.keys(state.refillAt).some(key => !Object.hasOwn(stocks, key))) return false;
  for (const [key, entry] of Object.entries(stocks)) {
    const due = state.refillAt[key];
    if (state.stock[key] === entry.cap ? due !== undefined :
      !Number.isInteger(due) || due <= state.t || due > state.t + entry.interval) return false;
  }
  if (!validList(state.done, allTasks.map(task => task.id)) || !validList(state.seen, Object.keys(sites)) ||
      !state.seen.includes(state.place) || !Number.isInteger(state.actions) || state.actions < 0 ||
      ![null, ...projects.filter(task => task.ending).map(task => task.ending)].includes(state.ending)) return false;
  if (!state.events || Array.isArray(state.events) || typeof state.events !== 'object' ||
      Object.keys(state.events).length > 80 ||
      !Object.keys(state.events).every(id => /^\d+:[a-z]+:(bed|field)$/.test(id))) return false;
  if (!Array.isArray(state.journal) || state.journal.length > 16 ||
      !state.journal.every(record => record && typeof record.label === 'string' &&
        typeof record.id === 'string' && typeof record.complete === 'boolean' && Number.isInteger(record.to) &&
        validMap(record.before, limits) && validMap(record.after, limits) &&
        Array.isArray(record.ticks) && record.ticks.length <= 4 && record.ticks.every(tick =>
          tick && ['t','demand','aerobic','quick','peak','peakPaid','quickPaid','fatPaid','musclePaid','gap','liverPaid',
            'basalFat','basalGap','damage','multiplier','temperature','quality'].every(key => Number.isFinite(tick[key]))))) return false;
  return includeCheckpoint ? Boolean(state.checkpoint && validState(state.checkpoint, false) && state.checkpoint.body.hp > 0) :
    !Object.hasOwn(state, 'checkpoint');
}

export const canLoad = state => validState(state, true);
