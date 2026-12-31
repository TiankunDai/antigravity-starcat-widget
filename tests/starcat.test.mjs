import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const telemetry = require(path.join(ROOT, 'src', 'telemetry.cjs'));
const quotes = require(path.join(ROOT, 'src', 'merged-quotes.cjs'));
const { startServer, isSafeId, resolveSafePath } = require(path.join(ROOT, 'sidecars', 'starcat-widget', 'server.cjs'));
const { stripStarcatMarkers, HUD_BEGIN, HUD_END } = require(path.join(ROOT, 'setup.cjs'));

test('telemetry parses weekly + 5h strictly from same model group and never fakes daily as weekly (P1-8)', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  const raw = {
    response: {
      groups: [
        {
          displayName: 'Google Gemini',
          buckets: [
            { bucketId: 'gemini-5h', displayName: '5-hour', window: '5h', remainingFraction: 0.942, resetTime: '2026-12-31T14:30:00Z' },
            { bucketId: 'gemini-daily', displayName: 'Daily', window: '24h', remainingFraction: 0.5, resetTime: '2027-01-01T12:00:00Z' }
          ]
        },
        {
          displayName: 'Anthropic Claude',
          buckets: [
            { bucketId: 'claude-weekly', displayName: 'Weekly', window: '7d', remainingFraction: 0.684, resetTime: '2027-01-05T12:00:00Z' }
          ]
        }
      ]
    }
  };

  const parsed = telemetry.parseUserQuotaSummary(raw, now);
  const gemini = telemetry.selectPrimaryQuota(parsed, 'Gemini Neon', now);
  assert.equal(gemini.fiveH.remainingPct, 94.2);
  assert.equal(gemini.weekly, null, 'Must NOT borrow Claude weekly or fake Gemini daily as weekly');

  const claude = telemetry.selectPrimaryQuota(parsed, 'Claude Opus', now);
  assert.equal(claude.weekly.remainingPct, 68.4);
  assert.equal(claude.fiveH, null, 'Must NOT borrow Gemini 5h for Claude');
});

test('telemetry extracts generator metadata tokens & context percentage (P1-10)', () => {
  const extracted = telemetry.extractGeneratorUsage({
    generatorMetadata: [
      { chatModel: { contextWindowSize: 1000000, usage: { inputTokens: 120000, cacheReadTokens: 80000, responseOutputTokens: 3500 } } }
    ]
  });
  assert.equal(extracted.ctxPct, 20);
  assert.equal(extracted.totalTokens, 123500);
});

test('telemetry persists turnSeq monotonically across restarts (P0-3)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-seq-'));
  const stateFile = path.join(tmpDir, 'turn-state.json');
  try {
    fs.writeFileSync(stateFile, JSON.stringify({
      turnSeq: 100,
      lastTurn: { seq: 100, finishedAt: Date.now(), modelLabel: 'Gemini', weeklyDeltaPct: 0.5, fiveHDeltaPct: 1.2, turnTokens: 4200 },
      turnHistory: [{ seq: 100, finishedAt: Date.now(), modelLabel: 'Gemini', weeklyDeltaPct: 0.5, fiveHDeltaPct: 1.2, turnTokens: 4200 }]
    }), 'utf8');
    const cli = telemetry.createTelemetryClient({ stateFile });
    assert.equal(cli.getLastTurn().seq, 100);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

test('merged default bubble has bar weekly + bar 5h + turn status + purple merged random pool (P1-16)', () => {
  const def = quotes.createDefaultBubbleConfig();
  assert.equal(def.items.length, 2);
  const step1 = def.items[0];
  assert.ok(step1.modules.some((m) => m.type === 'balance' && m.view === 'bar' && m.size >= 8));
  assert.ok(step1.modules.some((m) => m.type === 'today' && m.view === 'bar' && m.size >= 7));
  assert.ok(step1.modules.some((m) => m.type === 'today' && m.view === 'text' && m.tpl.includes('{turn_weekly}')));

  const randomMod = def.items[1].modules[0];
  assert.equal(randomMod.color, '#6247b8');
  const texts = randomMod.lines.flatMap((l) => l.parts.filter((p) => p.type === 'text').map((p) => p.t));
  const images = randomMod.lines.flatMap((l) => l.parts.filter((p) => p.type === 'image').map((p) => p.imgId));
  assert.equal(texts.filter((t) => t === '哦鲸鲸...').length, 2);
  assert.ok(texts.some((t) => t.includes('好猫猫')));
  assert.ok(texts.some((t) => t.includes('{quota_weekly}')));
  assert.ok(texts.some((t) => t.includes('小鱼干')), 'Random pool should use catgirl 小鱼干 phrasing');
  assert.ok(texts.some((t) => t === '压力一只哈基米？！'), 'Random pool should use 哈基米 phrasing');
  for (const oldPhrase of ['吃大米', '吃白饭', '去吃饭', '饭是钢', '干饭喵', '大肥猫']) {
    assert.equal(texts.some((t) => t.includes(oldPhrase)), false, `Old phrase should be replaced: ${oldPhrase}`);
  }
  assert.equal(quotes.BUILTIN_BUBBLE_IMAGES.some((im) => im.name.includes('米') || im.name.includes('干饭')), false);
  for (const id of ['bimg_rice', 'bimg_money1', 'bimg_money', 'bimg_petpet', 'bimg_eat']) {
    assert.ok(images.includes(id), `Missing GIF ${id}`);
  }
  assert.equal(images.includes('bimg_sdqsz'), false, 'DeepSeek whale logo GIF must be removed');
});

test('all 6 StarCat transparent PNG sprites and plugin logo exist with valid PNG headers', () => {
  for (const f of ['starcat-idle.png', 'starcat-bubble.png', 'starcat-eat.png', 'starcat-xd.png', 'starcat-grin.png', 'starcat-wait.png', 'logo.png']) {
    const fp = path.join(ROOT, 'assets', f);
    assert.ok(fs.existsSync(fp), `Missing sprite: ${f}`);
    assert.equal(fs.readFileSync(fp).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
});

test('Windows .bat scripts strictly use CRLF and preload_hud fixes P0-1, P1-3, P1-4, P1-5', () => {
  for (const name of ['双击安装星辉猫娘挂件.bat', '双击卸载星辉猫娘挂件.bat']) {
    const raw = fs.readFileSync(path.join(ROOT, name), 'utf8');
    assert.ok(raw.includes('\r\n'));
    assert.equal(raw.replace(/\r\n/g, '').includes('\n'), false);
  }
  const hud = fs.readFileSync(path.join(ROOT, 'hud', 'preload_hud.js'), 'utf8');
  assert.ok(hud.includes('__DSHWhaleModsFactory('), 'P0-1: preload_hud must initialize Whale MOD runtime');
  assert.ok(hud.includes("document.querySelector('.dshwv-root')"), 'P1-3: right inset must target .dshwv-root');
  assert.ok(hud.includes('.dshwv-menu-open') && hud.includes('hasVisibleWhaleOverlay'), 'P1-4: overlay detection must use real visible classes');
  assert.ok(hud.includes('async function pollLoop()'), 'P1-5: single-flight poll loop');
  assert.equal(hud.includes('if (!directOk)'), false, 'v1.1.2: preload_hud must unconditionally install IPC fetch shim');
  const setupSrc = fs.readFileSync(path.join(ROOT, 'setup.cjs'), 'utf8');
  assert.ok(setupSrc.includes("'icon.png'"), 'v1.1.2: setup.cjs must sync icon.png for desktop tray');
});

test('electron-runtime.mjs no longer defaults to ~/.dsh and findElectron discovers runtime/electron/<ver> (P1-18, v1.1.2)', async () => {
  const er = fs.readFileSync(path.join(ROOT, 'lib', 'desktop', 'electron-runtime.mjs'), 'utf8');
  assert.equal(er.includes("'.dsh'"), false, 'electron-runtime.mjs must not write to ~/.dsh');
  assert.equal(er.includes('另一个 DSH 实例'), false, 'electron-runtime.mjs must not say DSH');
  const { findElectron, DEFAULT_ELECTRON_VERSION } = await import(new URL('../lib/desktop/electron-runtime.mjs', import.meta.url));
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-elec-'));
  const prevData = process.env.STARCAT_DATA_DIR;
  const prevEl = process.env.STARCAT_ELECTRON;
  const prevDshEl = process.env.DSH_WHALE_ELECTRON;
  const prevPetEl = process.env.DSH_PET_ELECTRON;
  const prevElDir = process.env.STARCAT_ELECTRON_DIR;
  const prevDshDir = process.env.DSH_WHALE_ELECTRON_DIR;
  try {
    process.env.STARCAT_DATA_DIR = tmpData;
    delete process.env.STARCAT_ELECTRON;
    delete process.env.DSH_WHALE_ELECTRON;
    delete process.env.DSH_PET_ELECTRON;
    delete process.env.STARCAT_ELECTRON_DIR;
    delete process.env.DSH_WHALE_ELECTRON_DIR;
    const verDir = path.join(tmpData, 'runtime', 'electron', DEFAULT_ELECTRON_VERSION);
    fs.mkdirSync(verDir, { recursive: true });
    const binName = process.platform === 'win32' ? 'electron.exe' : 'electron';
    const fakeBin = path.join(verDir, binName);
    fs.writeFileSync(fakeBin, 'stub', 'utf8');
    assert.equal(findElectron(), fakeBin, 'findElectron must discover binary in runtime/electron/<ver>');
  } finally {
    if (prevData === undefined) delete process.env.STARCAT_DATA_DIR; else process.env.STARCAT_DATA_DIR = prevData;
    if (prevEl !== undefined) process.env.STARCAT_ELECTRON = prevEl;
    if (prevDshEl !== undefined) process.env.DSH_WHALE_ELECTRON = prevDshEl;
    if (prevPetEl !== undefined) process.env.DSH_PET_ELECTRON = prevPetEl;
    if (prevElDir !== undefined) process.env.STARCAT_ELECTRON_DIR = prevElDir;
    if (prevDshDir !== undefined) process.env.DSH_WHALE_ELECTRON_DIR = prevDshDir;
    try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch {}
  }
});

test('v1.1.1 whale-widget.js removes DeepSeek/DSH/ledger/peak UI and preserves 哦鲸鲸', () => {
  const ww = fs.readFileSync(path.join(ROOT, 'assets', 'whale-widget.js'), 'utf8');
  assert.ok(ww.includes("usageNavRow.style.display = 'none'"));
  assert.ok(ww.includes('function starcatBuildQuotaBar('));
  assert.ok(ww.includes('--sc-fw'));
  assert.ok(ww.includes('tplHasPct'));
  assert.ok(ww.includes('isLegacyExact'), 'P1-4: exact legacy {balance_ds} must not suppress right percentage');
  assert.ok(ww.includes("var modLabel = String(m.name || m.id || '')"), 'P1-5: aboutRender must tolerate missing MOD name');
  assert.ok(ww.includes("'周额度剩余 ≤ '"), 'P2-2: alert editor uses Antigravity percent trigger label');
  assert.ok(ww.includes("if (source === '%' || (state && (state.antigravity || state.currency === '%'))) return Number(value)"));
  assert.ok(ww.includes('var COMBO_EXPR_XFADE_MS = 55'));
  assert.ok(ww.includes('哦鲸鲸...'));
  assert.ok(ww.includes('sndCloseX'), 'Sound settings modal must have top-right close button');
  assert.ok(ww.includes('closeAudioGroupPanel()'), 'openAudioGroupEditor must close audio dropdown');
  assert.equal(ww.includes('https://platform.deepseek.com/top_up'), false, 'P1-12: DeepSeek top_up link must be removed');
  assert.equal(ww.includes("btn('仓库', function () { aboutOpenLink('https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget') })"), false, 'P1-15: repo link updated');
  assert.equal(ww.includes("desktopHomeBtn.textContent = '↩ 回到 DSH'"), false, 'P1-15: desktop back button updated');
  assert.equal(ww.includes("row('DSH 版本'"), false, 'P1-15: about panel DSH row removed');
  assert.equal(ww.includes('网页端（dsh web / 浏览器）'), false, 'About client kind must not mention dsh web');
  assert.equal(ww.includes('保留原记账币种'), false, 'Usage editor help must not mention 记账币种');
  assert.equal(ww.includes("{ key: 'periodSwitch'"), false, 'Role audio rows must not include periodSwitch');
  assert.equal(ww.includes("{ key: 'period', label: '时段切换提示' }"), false, 'Role state rows must not include period');
  assert.equal(ww.includes('吃饱大米'), false, 'Rice quotes must be replaced with 小鱼干');
  assert.equal(ww.includes('吃白饭'), false, 'Rice quotes must be replaced with 小鱼干');
  assert.equal(ww.includes('压力一只蓝色大肥鱼'), false, 'Legacy RANDOM_GROUPS must be replaced with StarCat copy');
  assert.equal(ww.includes('大肥猫'), false, 'All 大肥猫 phrases should be replaced with 哈基米');
  assert.ok(ww.includes('压力一只哈基米？！'));
  assert.ok(ww.includes('吃饱小鱼干就继续干活喵！'));
});

test('path security helpers reject traversal and sibling-prefix bypasses (P1-2)', () => {
  assert.equal(isSafeId('../evil'), false);
  assert.equal(isSafeId('a\\b'), false);
  assert.equal(isSafeId('role_123-ok.v1'), true);
  const base = path.join(os.tmpdir(), 'starcat-base');
  assert.equal(resolveSafePath(base, '../starcat-base-other/secret.txt'), '');
});

test('setup.cjs stripStarcatMarkers is idempotent', () => {
  const orig = 'console.log("orig");';
  const patched = `${orig}\n\n${HUD_BEGIN}\nconsole.log("hud");\n${HUD_END}\n`;
  assert.equal(stripStarcatMarkers(patched), orig);
  assert.equal(stripStarcatMarkers(orig), orig);
});

test('sidecar server end-to-end: Map routes, PUT persistence, path traversal 400, foreign origin 403, custom role fallback, legacy usage sanitization', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-test-'));
  process.env.STARCAT_PLUGIN_DIR = tmpDir;
  process.env.STARCAT_DATA_DIR = path.join(tmpDir, 'data');

  // Seed a legacy DeepSeek usage-settings.json to verify P1-12 sanitization
  fs.mkdirSync(path.join(tmpDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'data', 'usage-settings.json'), JSON.stringify({
    networkClock: true,
    autoRefreshTip: true,
    budget: { on: true, amount: 5 },
    periodTip: { on: true, switch: { on: true } },
    alert: { on: true, below: 5, currency: 'CNY', lines: [{ type: 'link', url: 'https://platform.deepseek.com/top_up' }] }
  }), 'utf8');

  const inst = await startServer({ port: 0, writeRuntimePtr: false, pluginDir: tmpDir, dataDir: path.join(tmpDir, 'data') });
  try {
    // P0-2: desktopRoutes is a genuine Map with .has() and .get()
    assert.ok(inst.desktopRoutes instanceof Map);
    assert.equal(inst.desktopRoutes.has('/dsh-whale/widget.js'), true);
    assert.equal(inst.desktopRoutes.has('/dsh-whale/asset'), true);

    const reqRaw = (p, method = 'GET', body = null, extraHeaders = {}) => {
      const init = { method, headers: { ...extraHeaders } };
      if (body !== null) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return fetch(inst.url + p, init);
    };
    const reqJson = async (p, method = 'GET', body = null) => {
      const r = await reqRaw(p, method, body);
      assert.equal(r.status, 200, `${method} ${p} expected 200, got ${r.status}`);
      return r.json();
    };

    // P1-2: Foreign Origin rejected with 403
    const badOrigin = await reqRaw('/dsh-whale/size.json', 'PUT', { scale: 2 }, { Origin: 'https://evil.example.com' });
    assert.equal(badOrigin.status, 403);
    const badDesktopOrigin = await reqRaw('/dsh-whale/desktop.json', 'POST', { action: 'status' }, { Origin: 'https://evil.example.com' });
    assert.equal(badDesktopOrigin.status, 403);

    // v1.1.2: desktop.json supports cross-origin Antigravity/Electron origins with Access-Control-Allow-Origin
    for (const allowedOrigin of ['app://antigravity', 'vscode-file://vscode-app', 'http://127.0.0.1:9999']) {
      const optRes = await reqRaw('/dsh-whale/desktop.json', 'OPTIONS', null, { Origin: allowedOrigin });
      assert.equal(optRes.status, 204);
      assert.equal(optRes.headers.get('access-control-allow-origin'), allowedOrigin);
      const deskRes = await reqRaw('/dsh-whale/desktop.json', 'POST', { action: 'status' }, { Origin: allowedOrigin });
      assert.equal(deskRes.status, 200);
      assert.equal(deskRes.headers.get('access-control-allow-origin'), allowedOrigin, `desktop.json must emit ACAO for ${allowedOrigin}`);
      const deskJson = await deskRes.json();
      assert.equal(deskJson.ok, true);
    }

    // P1-2: Path traversal rejected with 400
    const badRole = await reqRaw('/dsh-whale/roles.json', 'POST', { role: { id: '../../pwn' }, image: 'data:image/png;base64,iVBORw0KGgo=' });
    assert.equal(badRole.status, 400);

    // P1-11: Disconnected balance returns totalBalance: null (never 0)
    const bal = await reqJson('/dsh-whale/balance.json');
    assert.equal(bal.ok, true);
    assert.equal(bal.provider, 'antigravity');
    if (!bal.connected) {
      assert.equal(bal.totalBalance, null);
    }

    // P1-12: Legacy DeepSeek usage-settings sanitized automatically
    const us = await reqJson('/dsh-whale/usage-settings.json');
    assert.equal(us.settings.networkClock, false);
    assert.equal(us.settings.autoRefreshTip, false);
    assert.equal(us.settings.budget.on, false);
    assert.equal(us.settings.periodTip.on, false);
    assert.equal(us.settings.alert.currency, '%');
    assert.equal(JSON.stringify(us.settings.alert.lines).includes('platform.deepseek.com'), false);

    // P1-1 & Bug #2: PUT size.json persists, returns ok:true, and does not write transient envelope keys to disk
    const putSize = await reqJson('/dsh-whale/size.json', 'PUT', { scale: 1.45, opacity: 0.85, ok: true, version: 'stale' });
    assert.equal(putSize.ok, true);
    assert.equal(putSize.scale, 1.45);
    assert.equal((await reqJson('/dsh-whale/size.json')).scale, 1.45);
    const diskSize = JSON.parse(fs.readFileSync(path.join(tmpDir, 'data', 'size.json'), 'utf8'));
    assert.equal('ok' in diskSize, false, 'size.json on disk must not store transient ok flag');
    assert.equal('version' in diskSize, false, 'size.json on disk must not store transient version');

    // v1.1.1 MOD manifest contract: every MOD has valid `file` & loadable `/dsh-whale/asset/mods/<file>`
    const modsRes = await reqJson('/dsh-whale/mods.json');
    assert.equal(modsRes.ok, true);
    assert.ok(Array.isArray(modsRes.mods) && modsRes.mods.length >= 3);
    for (const m of modsRes.mods) {
      assert.match(String(m.file || ''), /^[A-Za-z0-9][A-Za-z0-9._/-]*\.js$/, `MOD ${m.id} must have valid file field`);
      assert.equal(m.found, true);
      const scriptRes = await reqRaw(`/dsh-whale/asset/mods/${m.file}`);
      assert.equal(scriptRes.status, 200, `MOD script /dsh-whale/asset/mods/${m.file} must return 200`);
    }

    // v1.1.1 about.json structured payload for About / Self-Check drawer
    const aboutRes = await reqJson('/dsh-whale/about.json');
    assert.equal(aboutRes.ok, true);
    assert.ok(aboutRes.plugin && aboutRes.plugin.version && aboutRes.plugin.packageVersion === aboutRes.plugin.version);
    assert.ok(aboutRes.runtime && aboutRes.runtime.node && aboutRes.runtime.platform);
    assert.equal(aboutRes.build.host.found, true);
    assert.equal(aboutRes.build.widget.found, true);
    assert.ok(Array.isArray(aboutRes.data) && aboutRes.data.length >= 4);
    assert.ok(aboutRes.mods.every((m) => m.found === true));

    // v1.1.1 DeepSeek `deep` preset audio group removed & legacy audio URLs safely fall back to nya (200)
    const audioRes = await reqJson('/dsh-whale/audio.json');
    assert.equal(audioRes.groups.some((g) => g.id === 'deep'), false, 'deep preset audio group must be removed');
    assert.equal((await reqRaw('/dsh-whale/sound/press.mp3?set=deep')).status, 200);
    assert.equal((await reqRaw('/dsh-whale/audio-fragment?id=deep_press')).status, 200);

    // P1-5: User MOD without `name` loads via /dsh-whale/asset/mods/<id>/index.js and normalizes name in about.json
    const userModDir = path.join(tmpDir, 'data', 'mods', 'custom-nameless');
    fs.mkdirSync(userModDir, { recursive: true });
    fs.writeFileSync(path.join(userModDir, 'mod.json'), JSON.stringify({ id: 'custom-nameless', version: '0.1.0' }), 'utf8');
    fs.writeFileSync(path.join(userModDir, 'index.js'), '/* custom mod */\n', 'utf8');
    const modsWithUser = await reqJson('/dsh-whale/mods.json');
    const customMod = modsWithUser.mods.find((m) => m.id === 'custom-nameless');
    assert.ok(customMod, 'User MOD should be discovered');
    assert.equal(customMod.name, 'custom-nameless', 'Missing name must fall back to id');
    assert.equal((await reqRaw('/dsh-whale/asset/mods/custom-nameless/index.js')).status, 200);

    // P0-1: Symlink / Junction outside USER_MODS_DIR, AUDIO_DIR, and BUBBLE_IMG_DIR must never leak target content
    const outsideSecret = path.join(tmpDir, 'secret-outside.txt');
    fs.writeFileSync(outsideSecret, 'TOP_SECRET_DATA', 'utf8');
    const leakLink = path.join(tmpDir, 'data', 'mods', 'leak.txt');
    let symlinkCreated = false;
    try {
      fs.symlinkSync(outsideSecret, leakLink, 'file');
      symlinkCreated = true;
    } catch {
      try {
        const outsideDir = path.join(tmpDir, 'outside-dir');
        fs.mkdirSync(outsideDir, { recursive: true });
        fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'TOP_SECRET_DATA', 'utf8');
        fs.symlinkSync(outsideDir, path.join(tmpDir, 'data', 'mods', 'leak-dir'), 'junction');
        const resJ = await reqRaw('/dsh-whale/asset/mods/leak-dir/secret.txt');
        assert.equal(resJ.status, 404, 'Junction escape must return 404');
      } catch {}
    }
    if (symlinkCreated) {
      const resSym = await reqRaw('/dsh-whale/asset/mods/leak.txt');
      assert.equal(resSym.status, 404, 'Symlink escape must return 404');
      // Audio & bubble-img symlink containment (must fall back to default asset, NEVER return TOP_SECRET_DATA)
      fs.symlinkSync(outsideSecret, path.join(tmpDir, 'data', 'audio', 'leak_audio.wav'), 'file');
      const resAudioSym = await reqRaw('/dsh-whale/audio-fragment?id=leak_audio');
      assert.equal((await resAudioSym.text()).includes('TOP_SECRET_DATA'), false, 'Audio symlink escape must not leak target');
      fs.symlinkSync(outsideSecret, path.join(tmpDir, 'data', 'bubble-imgs', 'leak_img.png'), 'file');
      const resImgSym = await reqRaw('/dsh-whale/bubble-img.png?id=leak_img');
      assert.equal((await resImgSym.text()).includes('TOP_SECRET_DATA'), false, 'Bubble-img symlink escape must not leak target');
    }

    // P1-7: Custom role missing expression falls back to custom role's own image (not default StarCat)
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const createdRole = await reqJson('/dsh-whale/roles.json', 'POST', { name: '自定义测试', image: tinyPng, selectAfter: false });
    assert.equal(createdRole.ok, true);
    const customExprRes = await reqRaw(`/dsh-whale/role-expr.png?id=${encodeURIComponent(createdRole.id)}&key=eat`);
    assert.equal(customExprRes.status, 200);
    const customBytes = Buffer.from(await customExprRes.arrayBuffer());
    const defaultEatBytes = fs.readFileSync(path.join(ROOT, 'assets', 'starcat-eat.png'));
    assert.notEqual(customBytes.length, defaultEatBytes.length, 'Custom role must NOT fall back to default StarCat eat frame');

    // Cleanup role deletes disk files (P2-3)
    const delRes = await reqJson('/dsh-whale/role-delete.json', 'POST', { id: createdRole.id });
    assert.equal(delRes.ok, true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'data', 'roles', `${createdRole.id}.png`)), false);
  } finally {
    inst.shutdown();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});

test('P1-1 concurrent server instances are completely isolated & P1-2/P1-3 migrations are non-destructive', async () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-isoA-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-isoB-'));
  fs.mkdirSync(path.join(dirA, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dirB, 'data'), { recursive: true });

  // Seed dirA with userEdited mixed random line (text + bimg_sdqsz) & custom turnCost lines
  fs.writeFileSync(path.join(dirA, 'data', 'bubble.json'), JSON.stringify({
    v: 2,
    starcatRev: 3,
    userEdited: true,
    items: [
      { kind: 'custom', modules: [{ type: 'balance', view: 'bar', size: 6, tpl: '周额度 {weekly_pct}%' }] },
      {
        kind: 'custom',
        modules: [{
          type: 'random',
          lines: [
            { w: 3, parts: [{ type: 'text', t: '我的自定义混合台词' }, { type: 'image', imgId: 'bimg_sdqsz' }] },
            { w: 3, parts: [{ type: 'text', t: '吃饱大米就继续干活喵！' }] },
            { w: 3, parts: [{ type: 'text', t: '压力一只星辉大肥猫？！' }] },
            { w: 3, parts: [{ type: 'image', imgId: 'bimg_sdqsz' }] }
          ]
        }]
      }
    ]
  }), 'utf8');
  fs.writeFileSync(path.join(dirA, 'data', 'usage-settings.json'), JSON.stringify({
    turnCost: {
      lines: [
        { type: 'text', text: '本轮已完成 · 额度状态', size: 7 },
        { type: 'balance', size: 12, tpl: '周剩余 {weekly_pct}%' },
        { type: 'text', text: '用户自加的自定义尾行', size: 4 }
      ]
    }
  }), 'utf8');

  const [instA, instB] = await Promise.all([
    startServer({ port: 0, writeRuntimePtr: false, pluginDir: dirA, dataDir: path.join(dirA, 'data') }),
    startServer({ port: 0, writeRuntimePtr: false, pluginDir: dirB, dataDir: path.join(dirB, 'data') })
  ]);
  try {
    // P1-1: Writing scale on A must NOT affect B
    await fetch(instA.url + '/dsh-whale/size.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scale: 2.2 })
    });
    await fetch(instB.url + '/dsh-whale/size.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scale: 0.75 })
    });
    const szA = await (await fetch(instA.url + '/dsh-whale/size.json')).json();
    const szB = await (await fetch(instB.url + '/dsh-whale/size.json')).json();
    assert.equal(szA.scale, 2.2);
    assert.equal(szB.scale, 0.75);

    // P1-3 & v1.1.4: Mixed line preserves user text and only removes bimg_sdqsz part; legacy rice & 大肥猫 quotes upgrade in-place
    const bubA = await (await fetch(instA.url + '/dsh-whale/bubble.json')).json();
    const randLines = bubA.config.items[1].modules[0].lines;
    assert.equal(randLines.length, 3);
    assert.equal(randLines[0].parts.length, 1);
    assert.equal(randLines[0].parts[0].t, '我的自定义混合台词');
    assert.equal(randLines[1].parts[0].t, '吃饱小鱼干就继续干活喵！');
    assert.equal(randLines[2].parts[0].t, '压力一只哈基米？！');

    // P1-2: Legacy turnCost items upgraded in-place while preserving user custom line; future user edits with '✦ 周额度' NOT wiped
    const usA = await (await fetch(instA.url + '/dsh-whale/usage-settings.json')).json();
    assert.equal(usA.settings.starcatUsageRev, 2);
    assert.equal(usA.settings.turnCost.lines.length, 3);
    assert.equal(usA.settings.turnCost.lines[0].text, '✦ 本轮已完成');
    assert.equal(usA.settings.turnCost.lines[1].tpl, '周额度');
    assert.equal(usA.settings.turnCost.lines[2].text, '用户自加的自定义尾行');

    // Re-saving custom line with '✦ 周额度' after rev=2 must NOT be overwritten
    await fetch(instA.url + '/dsh-whale/usage-settings.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        turnCost: { lines: [{ type: 'balance', view: 'bar', size: 12, tpl: '✦ 周额度' }, { type: 'text', text: '保持不变' }] }
      })
    });
    const usA2 = await (await fetch(instA.url + '/dsh-whale/usage-settings.json')).json();
    assert.equal(usA2.settings.turnCost.lines[0].tpl, '✦ 周额度');
    assert.equal(usA2.settings.turnCost.lines[1].text, '保持不变');
  } finally {
    instA.shutdown();
    instB.shutdown();
    try { fs.rmSync(dirA, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(dirB, { recursive: true, force: true }); } catch {}
  }
});
