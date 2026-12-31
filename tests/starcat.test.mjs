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
  assert.ok(step1.modules.some((m) => m.type === 'balance' && m.view === 'bar' && m.size >= 10));
  assert.ok(step1.modules.some((m) => m.type === 'today' && m.view === 'bar' && m.size >= 7));
  assert.ok(step1.modules.some((m) => m.type === 'today' && m.view === 'text' && m.tpl.includes('{turn_weekly}')));

  const randomMod = def.items[1].modules[0];
  assert.equal(randomMod.color, '#6247b8');
  const texts = randomMod.lines.flatMap((l) => l.parts.filter((p) => p.type === 'text').map((p) => p.t));
  const images = randomMod.lines.flatMap((l) => l.parts.filter((p) => p.type === 'image').map((p) => p.imgId));
  assert.equal(texts.filter((t) => t === '哦鲸鲸...').length, 2);
  assert.ok(texts.some((t) => t.includes('好猫猫')));
  assert.ok(texts.some((t) => t.includes('{quota_weekly}')));
  for (const id of ['bimg_rice', 'bimg_money1', 'bimg_money', 'bimg_petpet', 'bimg_eat', 'bimg_sdqsz']) {
    assert.ok(images.includes(id), `Missing GIF ${id}`);
  }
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
});

test('electron-runtime.mjs no longer defaults to ~/.dsh (P1-18)', () => {
  const er = fs.readFileSync(path.join(ROOT, 'lib', 'desktop', 'electron-runtime.mjs'), 'utf8');
  assert.equal(er.includes("'.dsh'"), false, 'electron-runtime.mjs must not write to ~/.dsh');
  assert.equal(er.includes('另一个 DSH 实例'), false, 'electron-runtime.mjs must not say DSH');
});

test('v1.1.0 whale-widget.js removes DeepSeek/DSH/ledger/peak UI and preserves 哦鲸鲸', () => {
  const ww = fs.readFileSync(path.join(ROOT, 'assets', 'whale-widget.js'), 'utf8');
  assert.ok(ww.includes("usageNavRow.style.display = 'none'"));
  assert.ok(ww.includes('function starcatBuildQuotaBar('));
  assert.ok(ww.includes('--sc-fw'));
  assert.ok(ww.includes("if (source === '%' || (state && (state.antigravity || state.currency === '%'))) return Number(value)"));
  assert.ok(ww.includes('var COMBO_EXPR_XFADE_MS = 55'));
  assert.ok(ww.includes('哦鲸鲸...'));
  assert.equal(ww.includes('https://platform.deepseek.com/top_up'), false, 'P1-12: DeepSeek top_up link must be removed');
  assert.equal(ww.includes("btn('仓库', function () { aboutOpenLink('https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget') })"), false, 'P1-15: repo link updated');
  assert.equal(ww.includes("desktopHomeBtn.textContent = '↩ 回到 DSH'"), false, 'P1-15: desktop back button updated');
  assert.equal(ww.includes("row('DSH 版本'"), false, 'P1-15: about panel DSH row removed');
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

  const inst = await startServer({ port: 0, writeRuntimePtr: false });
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

    // P1-1 & Bug #2: PUT size.json persists and returns ok:true
    const putSize = await reqJson('/dsh-whale/size.json', 'PUT', { scale: 1.45, opacity: 0.85 });
    assert.equal(putSize.ok, true);
    assert.equal(putSize.scale, 1.45);
    assert.equal((await reqJson('/dsh-whale/size.json')).scale, 1.45);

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
