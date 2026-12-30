import { actionList, choosePolicy, clock, exploration, localTasks, newGame, restoreCheckpoint, simulate, sky, timeLabel, units } from './engine.js';
import { SCHEMA, activeSlot, readSlot, rememberSlot, unpack, writeSlot } from './save.js';
import { exitRoutes, items, limits, meals, policies, regions, roads, sites, stocks, VERSION } from './world.js';

const el = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const groupLabels = { route: '地图', task: '调查', field: '地点功能', meal: '补给', rest: '休息', log: '手记' };
const bodyLabels = { hp: '生命值', food: '饱食', water: '水分', debt: '睡眠债', L: '肝糖原', M: '肌糖原', F: '脂肪', R: '磷酸肌酸' };
const empty = () => ({ raw: null, save: null });
let current = null;
let loaded = empty();
let slot = activeSlot();
el('slots').value = String(slot);
let group = 'route';
let selected = null;
let pendingAction = null;
let busy = false;
let loadFailed = false;

function status(message, error = false) {
  el('notice').textContent = message;
  el('notice').classList.toggle('error', error);
}

function updateSaveControls() {
  for (const id of ['slots', 'reload', 'import', 'export']) el(id).disabled = busy;
  el('export').disabled = busy || !loaded.raw;
}

function load(showNotice = true) {
  loadFailed = false;
  pendingAction = null;
  group = 'route';
  selected = null;
  try {
    loaded = readSlot(slot);
    current = loaded.save?.state ?? null;
    if (showNotice) status(current ? `存档 ${slot} 已载入 · ${timeLabel(current.t)}` : `存档 ${slot} 可用`);
  } catch (error) {
    loaded = empty();
    current = null;
    loadFailed = true;
    status(`无法读取该存档。可切换存档槽。 ${error instanceof SyntaxError ? '' : error.message}`, true);
  }
  render();
}

async function commit(state, message) {
  if (busy) return;
  busy = true;
  updateSaveControls();
  try {
    loaded = await writeSlot(slot, state, loaded);
    current = loaded.save.state;
    status(`已保存 · ${message} · ${timeLabel(current.t)}`);
  } catch (error) {
    status(`写入失败，进度保留在上一笔存档。 ${error.message}`, true);
  } finally {
    busy = false;
    render();
  }
}

function drawMap() {
  if (!current || el('atlas').hidden) return;
  const canvas = el('map').querySelector('canvas');
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  for (const [a, b, , , , gate] of roads) {
    const near = a === current.place || b === current.place;
    ctx.setLineDash(gate ? [6, 5] : []);
    ctx.strokeStyle = near ? '#ffc36b' : '#d6dacc99';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 3;
    ctx.lineWidth = near ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(sites[a].x * canvas.clientWidth / 100, sites[a].y * canvas.clientHeight / 100);
    ctx.lineTo(sites[b].x * canvas.clientWidth / 100, sites[b].y * canvas.clientHeight / 100);
    ctx.stroke();
  }
}

function renderMap(actions) {
  el('map').querySelector('.nodes').innerHTML = Object.entries(sites).map(([id, site]) => {
    const here = id === current.place;
    const route = actions.find(a => a.destination === id);
    const progress = exploration(current, id);
    const kind = here ? 'current' : route && !route.blocked ? 'reachable' : 'far';
    const attrs = here ? 'aria-current="location" data-group="' + (progress.complete ? 'field' : 'task') + '"' :
      route ? `data-map="${route.id}" aria-pressed="${selected === route.id}"` : 'disabled';
    return `<button class="node ${kind}" style="left:${site.x}%;top:${site.y}%" ${attrs}
      title="${escape(route?.blocked || site.mood)}">${site.name}<small>${here ? '所在 · ' : ''}${progress.complete ? '已解锁' : progress.done + '/' + progress.total}</small></button>`;
  }).join('');
  el('explored').textContent = `到访 ${current.seen.length}/${Object.keys(sites).length}　点击所在地点进入现场`;
  drawMap();
}

function meter(id, after) {
  const value = current.body[id];
  const delta = (after?.[id] ?? value) - value;
  const low = id === 'debt' ? value >= 750 : value <= (id.length === 1 ? 15 : 150);
  const good = id === 'debt' ? delta < 0 : delta > 0;
  return `<div class="meter ${low ? 'low' : ''}"><header><span>${bodyLabels[id]}</span><b>${units(value)}</b>
    <em class="${good ? 'positive' : ''}">${delta ? signed(delta) : ''}</em></header>
    <div role="meter" aria-label="${bodyLabels[id]}" aria-valuenow="${value / 10}" aria-valuemax="${limits[id] / 10}" aria-valuemin="0" class="track">
    <span style="width:${value / limits[id] * 100}%"></span></div></div>`;
}

function renderBody(result, action) {
  const after = result?.report?.after;
  el('body').innerHTML = Object.keys(bodyLabels).map(id => meter(id, after)).join('');
  const eating = action?.intake?.some(key => items[key].food);
  const compare = result?.report?.ticks.length;
  const options = Object.entries(policies).map(([id, policy]) => {
    const chosen = current.policy === id;
    const plan = compare && (chosen ? result : simulate(current, action.id, { policy: id }));
    const balance = plan?.report?.after;
    const detail = balance ? (plan.report.complete ? `${units(balance.M)} / ${units(balance.F)}` : '中断') : '';
    return `<button data-policy="${id}" aria-pressed="${chosen}">${policy.label}${detail ? `<small>${detail}</small>` : ''}</button>`;
  });
  el('controls').innerHTML = `${compare ? '<p class="muted">行动后剩余　肌糖原 / 脂肪</p>' : ''}
    <div class="policy">${options.join('')}
    </div><p class="muted">${policies[current.policy].note}</p>
    ${eating ? `<label>本餐入库 <select id="meal-policy">
    ${Object.entries(meals).map(([id, plan]) => `<option value="${id}" ${current.meal === id ? 'selected' : ''}>${plan.label}</option>`).join('')}
    </select></label>` : ''}`;
}

function stockLine(pool) {
  const entry = stocks[pool];
  const due = current.refillAt[pool];
  return `${items[entry.item].label} ${current.stock[pool]}/${entry.cap}　${due ? timeLabel(due) + ' 补 1' : '每 ' + entry.interval * 2 + ' 小时补 1'}`;
}

function renderActions(actions) {
  const progress = exploration(current);
  el('tabs').innerHTML = Object.entries(groupLabels).map(([key, name]) =>
    `<button data-group="${key}" aria-pressed="${group === key}">${name}${key === 'task' ? ' '+progress.done+'/'+progress.total : ''}</button>`).join('');
  el('atlas').hidden = group !== 'route';
  el('scene').hidden = group === 'route' || group === 'log';
  el('log').hidden = group !== 'log';
  const index = Object.keys(sites).indexOf(current.place);
  el('scene').querySelector('img').style.transform = `translate(${index % 2 * -50}%,${-10 - Math.floor(index/2) * 20}%)`;
  el('scene').querySelector('p').textContent = sites[current.place].text;
  if (group === 'route') renderMap(actions);
  const unlocks = actions.filter(a => a.group === 'field').map(a => a.label);
  if (sites[current.place].bed) unlocks.push('庇护休息');
  if (sites[current.place].safety) unlocks.push('检查点');
  if (current.place === 'spring' || current.place === 'cove') unlocks.push('近路');
  const notes = {
    task: (progress.complete ? '已解锁 ' : '调查完成后开放 ') + unlocks.join(' · '),
    field: progress.complete ? '每次成功采集获得 1 份，离开后按游戏时间补充。' : '还差 ' + (progress.total-progress.done) + ' 项调查，完成后开放本地功能。',
    rest: '短休恢复磷酸肌酸，睡眠还能减轻睡眠债。当前床位基础品质 ' + actions.find(a => a.sleep).bed + '%。',
    meal: '选好食物，再在右侧调整入库方式。单独饮水不占时间。'
  };
  el('action-note').textContent = notes[group] ?? '';
  const pending = actions.find(a => a.id === pendingAction);
  if (pending) {
    el('action-note').innerHTML = `<button id="resume" data-group="${pending.group}">← 返回${pending.label}</button> ${notes[group] ?? ''}`;
  }
  const shown = actions.filter(action => action.group === group);
  el('actions').innerHTML = shown.map(action => {
    const details = action.pool ? stockLine(action.pool) : action.blocked || action.description ||
      (action.intake ? action.intake.map(k => items[k].label + '余 ' + current.bag[k]).join(' · ') : '');
    return `<button class="action ${action.blocked ? 'locked' : ''}" data-action="${action.id}" aria-pressed="${selected === action.id}">
      <strong>${escape(action.label)} <span>${action.duration ? action.duration * 2 + ' 小时' : '即时'}</span></strong>
      <small>${escape(details)}</small></button>`;
  }).join('');
  if (group === 'meal' && !shown.length) el('actions').textContent = '行囊空了，查看手记寻找补给点。';
  if (group === 'task' && progress.done) {
    el('actions').innerHTML += `<p class="muted">已调查　${localTasks(current.place).filter(task => current.done.includes(task.id)).map(task => task.label).join('、')}</p>`;
  }
}

function signed(value) {
  return `${value > 0 ? '+' : ''}${units(value)}`;
}

function renderPreview(action, result) {
  const confirm = el('confirm');
  confirm.innerHTML = '';
  el('decision-state').textContent = action ? '当前储备 / 预计变化' : '当前储备';
  if (current.ending || current.body.hp <= 0) {
    el('decision-state').textContent = '本局结果';
    el('preview').innerHTML = current.ending
      ? `<h3>${escape(current.ending)}</h3><p>${timeLabel(current.t)} 脱离孤岛，共执行 ${current.actions} 次行动。</p>`
      : `<h3>求生失败</h3><p>检查点位于 ${sites[current.checkpoint.place].name} · ${timeLabel(current.checkpoint.t)}。</p>`;
    if (!current.ending) confirm.innerHTML = '<button id="rewind" class="commit">返回检查点</button>';
    return;
  }
  if (!action || result.error) {
    const locked = group === 'field' && !exploration(current).complete;
    const full = group === 'task' && exploration(current).complete;
    el('preview').innerHTML = `<h3>${action?.label ?? groupLabels[group]}</h3><p>${result?.error ?? (full ? '调查完成，可以使用本地功能。' : '选择行动，查看身体储备与补给变化。')}</p>`;
    if (locked || full) confirm.innerHTML = `<button class="commit" data-group="${locked ? 'task' : 'field'}">${locked ? '继续调查' : '查看本地功能'}</button>`;
    return;
  }
  const { report } = result;
  const stock = Object.entries(report.bag).filter(([, value]) => value)
    .map(([key, value]) => `${items[key].label} ${value > 0 ? '+' : ''}${value}`).join('　');
  const sum = name => report.ticks.reduce((total, tick) => total + tick[name], 0);
  const warning = report.after.hp <= 0 ? '生命将耗尽，建议另选行动。' :
    sum('peakGap') ? '磷酸肌酸不足，行动会中断。先短休或睡眠。' :
    sum('quickGap') ? '肌糖原不足，行动会中断。先吃口粮并优先补肌糖原。' :
    !report.complete ? '供能不足，行动会中断。先补充食物。' :
    sum('gap') + sum('basalGap') > 0 ? '供能不足会损失生命，建议先补给。' :
    report.after.water <= 150 ? '水分过低，建议饮水。' :
    report.after.food <= 150 ? '饱食过低，建议进食。' :
    report.after.debt >= 750 ? '睡眠债过高，建议睡眠。' : '';
  const route = action.destination;
  const forecast = route && sky(current, route);
  const summary = route ? `${action.description} · ${regions[sites[route].region].name} · ${forecast.kind} ${forecast.temperature}°C` : action.description;
  el('preview').innerHTML = `<h3>${route ? '前往' : ''}${action.label}</h3>
    ${summary ? `<p class="muted">${summary}</p>` : ''}
    ${report.ticks.length ? `<div class="flow">
      <span>有氧需求 <b>${units(sum('aerobic'))}</b></span><span>快速供能 <b>${units(sum('quick'))}</b></span>
      <span>磷酸原 <b>${units(sum('peak'))}</b></span></div>
      <p>有氧支出　肌糖原 ${units(sum('musclePaid'))} · 脂肪 ${units(sum('fatPaid'))}</p>
      ${sum('quick') || sum('peak') ? '<p class="muted">快速段依赖肌糖原，爆发段依赖磷酸肌酸。切换偏好只调整有氧部分。</p>' : ''}
      <details><summary>供能明细 · 含基础消耗</summary>
      <table><thead><tr><th>起始</th><th>肝糖</th><th>肌糖</th><th>脂肪</th><th>磷酸原</th><th>缺口</th></tr></thead><tbody>
      ${report.ticks.map(tick => `<tr><td>${clock(tick.t).hour}:00</td><td>${units(tick.liverPaid)}</td>
      <td>${units(tick.musclePaid+tick.quickPaid)}</td><td>${units(tick.fatPaid+tick.basalFat)}</td><td>${units(tick.peakPaid)}</td>
      <td>${(tick.gap+tick.basalGap)/10}</td></tr>`).join('')}</tbody></table>
      <p>基础消耗每 8 小时结算一次。所有数值均为游戏单位。</p></details>` : '<p>即时完成，不推进时间。</p>'}
    ${stock ? `<p class="positive">行囊　${stock}</p>` : ''}
    ${report.event ? `<p class="muted">现场 · ${escape(report.event)}</p>` : ''}`;
  confirm.innerHTML = `${warning ? `<p class="warning">${warning}</p>` : ''}
    <button id="execute" class="commit" data-execute="${action.id}">${warning ? '仍要' : ''}${route ? '前往' : ''}${action.label}　·　${action.duration ? timeLabel(report.to) : '即时'}</button>`;
}

function render() {
  updateSaveControls();
  el('game').hidden = !current;
  el('launch').hidden = Boolean(current);
  if (!current) {
    el('launch').innerHTML = `<section class="launch"><small>孤岛求生　/　生化策略　　V${VERSION}</small>
      <h2>代谢的花</h2><p>醒来时，船已搁浅。<br>沿海岸寻找出路，给下一次奔跑留点糖原。</p>
      ${loadFailed ? '' : '<button id="start" class="commit">开始求生　→</button>'}
      <p class="muted">进度自动保存在此浏览器</p></section>`;
    return;
  }
  const location = sites[current.place];
  const forecast = sky(current);
  el('location').innerHTML = `<div class="location"><h2>${location.name} <small>${regions[location.region].name}</small></h2>
    <div class="weather">${timeLabel(current.t)}　${forecast.kind} · ${forecast.temperature}°C</div></div>`;
  const actions = actionList(current);
  const shown = actions.filter(action => action.group === group);
  if (!shown.some(action => action.id === selected)) {
    selected = (shown.find(action => !action.blocked) ?? shown[0])?.id ?? null;
  }
  const action = shown.find(action => action.id === selected);
  const result = action && simulate(current, action.id);
  renderActions(actions);
  renderBody(result, action);
  renderPreview(action, result);
  if (group !== 'log') return;
  el('supplies').innerHTML = Object.entries(stocks).map(([key, entry]) => {
    const progress = exploration(current,entry.site);
    return `<div class="row"><span>${sites[entry.site].name} · ${progress.complete ? '开放' : progress.done + '/' + progress.total}</span><span>${stockLine(key)}</span></div>`;
  }).join('');
  el('bag').innerHTML = Object.entries(items).filter(([id]) => current.bag[id] > 0)
    .map(([id, item]) => `<div class="row"><span>${item.label}</span><b>${current.bag[id]}</b></div>`).join('')
    || '<p class="muted">行囊空了。</p>';
  const check = id => current.done.includes(id) ? '已备妥' : '待准备';
  el('goals').innerHTML = exitRoutes.map(route => `<p class="muted"><b>${sites[route.site].name}</b> ·
    ${route.steps.map(([id, label]) => `${label}${check(id)}`).join('，')}</p>`).join('');
  el('journal').innerHTML = [...current.journal].reverse().slice(0, 7)
    .map(entry => `<div class="row"><span>${escape(entry.label)}${entry.complete ? '' : ' · 已中断'}</span>
      <span>${timeLabel(entry.to)}</span></div>`).join('') || '<p class="muted">行动完成后，手记会记录时间与结果。</p>';
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || busy) return;
  if (button.id === 'start') {
    commit(newGame(crypto.getRandomValues(new Uint32Array(1))[0]), '开始求生');
  } else if (button.id === 'reload') {
    load();
  } else if (button.id === 'rewind') {
    pendingAction = null;
    group = 'route';
    selected = null;
    commit(restoreCheckpoint(current), '返回检查点');
  } else if (button.id === 'import') {
    if (loaded.raw || loadFailed) status('可切换到空存档槽后导入，现有进度会保留。');
    else el('file').click();
  } else if (button.id === 'export' && loaded.raw) {
    const url = URL.createObjectURL(new Blob([loaded.raw], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `DMF-slot-${slot}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else if (button.dataset.execute) {
    const result = simulate(current, button.dataset.execute);
    if (result.error) status(result.error, true);
    else {
      if (result.state.place !== current.place || (group === 'task' && exploration(result.state).complete)) {
        group = exploration(result.state).complete ? 'field' : 'task';
        selected = null;
        document.querySelector('.content').scrollTop = 0;
      }
      commit(result.state, result.report.label);
    }
  } else if (button.dataset.policy) {
    commit(choosePolicy(current, button.dataset.policy), policies[button.dataset.policy].label);
  } else if (button.dataset.group) {
    const navigation = ['task', 'route', 'field'];
    if (navigation.includes(group)) pendingAction = selected;
    group = button.dataset.group;
    document.querySelector('.content').scrollTop = 0;
    selected = button.id === 'resume' ? pendingAction : null;
    if (navigation.includes(group)) pendingAction = null;
    render();
    el('tabs').querySelector('[aria-pressed="true"]')?.focus();
  } else if (button.dataset.action || button.dataset.map) {
    selected = button.dataset.action || button.dataset.map;
    document.querySelector('.side .content').scrollTop = 0;
    if (button.dataset.map) group = 'route';
    render();
    el('actions').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }
});

document.addEventListener('change', async event => {
  if (event.target.id === 'slots') {
    slot = Number(event.target.value);
    rememberSlot(slot);
    load();
  } else if (event.target.id === 'meal-policy') {
    commit(choosePolicy(current, current.policy, event.target.value), '更新进食分配');
  } else if (event.target.id === 'file') {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy || loaded.raw || loadFailed) return;
    const targetSlot = slot;
    try {
      if (file.size > 220000) throw Error('存档文件过大');
      const save = unpack(await file.text());
      if (save.schema === SCHEMA && slot === targetSlot && !loaded.raw) await commit(save.state, '导入存档');
    } catch (error) {
      status(`无法导入。 ${error instanceof SyntaxError ? '文件不是有效的 JSON 存档。' : error.message}`, true);
    }
  }
});

window.addEventListener('storage', event => {
  if (event.key === null || event.key === `dmf-open-island:slot-${slot}`) {
    status('另一个页面更新了当前存档。重载后可继续。');
  }
});
new ResizeObserver(drawMap).observe(el('map'));
load();
