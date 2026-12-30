import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { actionList, timeLabel, units } from './web/engine.js';
import { expedition } from './playtest.mjs';
import { startServer } from './serve.mjs';

const edge = process.env.DMF_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const storageKey = 'dmf-open-island:slot-1';
const server = await startServer(0);
const tempRoot = await realpath(tmpdir());
const profile = await mkdtemp(join(tempRoot, 'dmf-browser-'));
const url = process.env.DMF_HTML ? pathToFileURL(resolve(process.env.DMF_HTML)).href : `http://127.0.0.1:${server.address().port}/`;
let running = null;
let browserLog = '';
const debug = message => { if (process.env.DMF_BROWSER_DEBUG) console.log(message); };

async function eventually(check, label, timeout = 5500) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(35);
  }
  throw Error(`等待超时: ${label}`);
}

async function socket(address) {
  const ws = new WebSocket(address);
  await new Promise((resolveSocket, reject) => {
    ws.addEventListener('open', resolveSocket, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let counter = 0;
  const pending = new Map();
  ws.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data);
    if (!pending.has(response.id)) return;
    const { resolveRequest, reject, timeout } = pending.get(response.id);
    clearTimeout(timeout);
    pending.delete(response.id);
    if (response.error) reject(Error(response.error.message));
    else resolveRequest(response.result);
  });
  ws.addEventListener('close', () => {
    for (const { reject, timeout } of pending.values()) {
      clearTimeout(timeout);
      reject(Error('浏览器连接已关闭'));
    }
    pending.clear();
  });
  return {
    close: () => ws.close(),
    send: (method, params) => new Promise((resolveRequest, reject) => {
      const id = ++counter;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(Error(`浏览器命令超时: ${method}`));
      }, 6500);
      pending.set(id, { resolveRequest, reject, timeout });
      ws.send(JSON.stringify({ id, method, params }));
    }),
  };
}

async function startBrowser() {
  const portFile = join(profile, 'DevToolsActivePort');
  await unlink(portFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const child = spawn(edge, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-proxy-server',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--window-size=1366,885', url],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', chunk => { browserLog = (browserLog + chunk).slice(-3500); });
  const exited = new Promise(resolveExit => {
    child.once('exit', resolveExit);
    child.once('error', resolveExit);
  });
  running = { child, exited };
  const port = await eventually(async () => {
    const result = await readFile(portFile, 'utf8').catch(() => '');
    return /^\d+/.exec(result)?.[0];
  }, '浏览器调试端口', 12000);
  const root = `http://127.0.0.1:${port}`;
  const browser = await (await fetch(`${root}/json/version`)).json();
  debug(`浏览器调试就绪 · ${browser.Browser}`);
  const target = await eventually(async () => {
    const targets = await (await fetch(`${root}/json/list`)).json();
    return targets.find(entry => entry.type === 'page' && entry.url === url);
  }, '实际游戏标签页');
  const page = await socket(target.webSocketDebuggerUrl);
  const control = await socket(browser.webSocketDebuggerUrl);
  const evaluate = async expression => {
    const response = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  debug('已导航到本地游戏');
  await eventually(() => evaluate("Boolean(document.querySelector('#start, .location'))"), '游戏页面初始化');
  return { page, control, evaluate };
}

async function stopBrowser(web) {
  if (!running) return;
  if (web) {
    web.page.close();
    web.control.send('Browser.close').catch(() => {});
  } else {
    running.child.kill();
  }
  await Promise.race([running.exited, delay(3500)]);
  if (running.child.exitCode === null && running.child.signalCode === null) running.child.kill();
  await Promise.race([running.exited, delay(1000)]);
  running = null;
}

const timer = performance.now();
let web = null;
try {
  web = await startBrowser();
  async function select(selector) {
    assert.ok(await web.evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}); if(!b||b.disabled)return false;b.click();return true;})()`), selector);
  }
  async function savedAfter(revision) {
    return eventually(async () => {
      const value = await web.evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)}))`);
      return value?.revision > revision ? value : null;
    }, `实际浏览器保存版本 ${revision + 1}`);
  }
  async function capture(name) {
    if (!process.env.DMF_SCREENSHOT) return;
    const target = resolve(process.env.DMF_SCREENSHOT, name + '.png');
    await mkdir(dirname(target), { recursive: true });
    await delay(100);
    const image = await web.page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(target, Buffer.from(image.data, 'base64'));
  }
  await capture('start');
  await select('#start');
  debug('已点击开始求生');
  let saved = await savedAfter(0);
  await capture('map');
  await select('[data-map="go:cove"]');
  await select('[data-group="meal"]');
  await select('[data-action="eat:ration"]');
  assert.ok(await web.evaluate('Boolean(document.querySelector("#meal-policy"))'));
  await select('#resume');
  assert.equal(await web.evaluate('document.querySelector("#execute").dataset.execute'), 'go:cove');
  assert.equal(await web.evaluate('document.querySelectorAll(".policy small").length'), 3);
  await web.page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await capture('phone');
  assert.ok(await web.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#execute").getBoundingClientRect().bottom <= innerHeight'));
  await web.page.send('Emulation.clearDeviceMetricsOverride');
  const route = expedition(saved.state.seed, process.env.DMF_HTML ? 'raft' : 'signal', 'cautious');
  let resumed = false;
  for (const step of route.trace) {
    if (!resumed && saved.state.t >= 24) {
      const before = saved;
      await stopBrowser(web);
      web = await startBrowser();
      saved = await savedAfter(0);
      assert.deepEqual(saved, before);
      assert.ok((await web.evaluate("document.querySelector('.weather').textContent")).includes(timeLabel(saved.state.t)));
      console.log(`浏览器已退出并重开，完整恢复 ${timeLabel(saved.state.t)}，地点 ${saved.state.place}，存档版本 ${saved.revision}`);
      resumed = true;
    }
    if (saved.state.policy !== step.policy) {
      await select(`[data-policy="${step.policy}"]`);
      saved = await savedAfter(saved.revision);
    }
    const action = actionList(saved.state).find(entry => entry.id === step.id);
    debug(`实际点击 ${step.id} · ${step.time}`);
    await select(`[data-group="${action.group}"]`);
    const target = action.destination ? 'map' : 'action';
    await select(`[data-${target}="${step.id}"]`);
    if (step.id === 'gather:bridgeHunt') await capture('hunt');
    if (step.id === 'gather:springFish') await capture('spring');
    await select('#execute');
    saved = await savedAfter(saved.revision);
    assert.equal(saved.state.journal.at(-1).id, step.id);
    assert.equal(timeLabel(saved.state.t), step.time);
    const breakdown = Object.entries(saved.state.body).map(([key, value]) => `${key}=${units(value)}`).join(' ');
    assert.equal(breakdown, step.state);

  }
  assert.ok(resumed);
  assert.equal(saved.state.ending, route.route === 'raft' ? '顺潮出海' : '海上应答');
  await web.page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await delay(180);
  assert.ok(await web.evaluate('getComputedStyle(document.querySelector("#rotate")).display === "grid"'));
  console.log(`真实浏览器点击通关 ${route.end}，共 ${route.actions} 次行动。自动化用时 ${Math.round((performance.now()-timer)/1000)} 秒（含浏览器重启）。`);
} catch (error) {
  if (browserLog) console.error(browserLog);
  throw error;
} finally {
  await stopBrowser(web);
  await new Promise(resolveClose => server.close(resolveClose));
  // Remove only the profile created by this run, after validating its resolved path.
  const resolvedProfile = await realpath(profile);
  assert.equal(dirname(resolvedProfile), tempRoot);
  assert.ok(basename(resolvedProfile).startsWith('dmf-browser-'));
  await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 4 });
}
