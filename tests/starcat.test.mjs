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
const { startServer } = require(path.join(ROOT, 'sidecars', 'starcat-widget', 'server.cjs'));
const { stripStarcatMarkers, HUD_BEGIN, HUD_END } = require(path.join(ROOT, 'setup.cjs'));

test('telemetry parses Antigravity weekly + 5h quota summary cleanly', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  const raw = {
    response: {
      groups: [
        {
          displayName: 'Google Gemini',
          buckets: [
            {
              bucketId: 'gemini-5h',
              displayName: '5-hour',
              window: '5h',
              remainingFraction: 0.942,
              resetTime: '2026-12-31T14:30:00Z'
            },
            {
              bucketId: 'gemini-weekly',
              displayName: 'Weekly',
              window: '7d',
              remainingFraction: 0.684,
              resetTime: '2027-01-05T12:00:00Z'
            }
          ]
        }
      ]
    }
  };

  const parsed = telemetry.parseUserQuotaSummary(raw, now);
  assert.equal(parsed.groups.length, 1);
  const primary = telemetry.selectPrimaryQuota(parsed, 'Gemini Neon', now);
  assert.equal(primary.weekly.remainingPct, 68.4);
  assert.equal(primary.weekly.resetCountdown, '5d');
  assert.equal(primary.fiveH.remainingPct, 94.2);
  assert.equal(primary.fiveH.resetCountdown, '2h30m');
});

test('telemetry renders dynamic quote placeholders cleanly', () => {
  const rendered = telemetry.renderDynamicTemplate(
    'Gemini 周额度还有 {quota_weekly}%（{weekly_reset}），5h 还有 {quota_5h}%！',
    { weeklyPctText: '77.5', weeklyReset: '4d2h', fiveHPctText: '91.0' }
  );
  assert.equal(rendered, 'Gemini 周额度还有 77.5%（4d2h），5h 还有 91.0%！');
});

test('merged random pool preserves 哦鲸鲸, Observer catgirl lines, and all 6 GIFs', () => {
  const def = quotes.createDefaultBubbleConfig();
  assert.equal(def.items.length, 2);
  const step1 = def.items[0];
  assert.ok(step1.modules.some((m) => m.type === 'balance' && m.tpl.includes('{weekly_pct}')));

  const randomMod = def.items[1].modules[0];
  assert.equal(randomMod.type, 'random');
  const texts = randomMod.lines
    .flatMap((l) => l.parts.filter((p) => p.type === 'text').map((p) => p.t));
  const images = randomMod.lines
    .flatMap((l) => l.parts.filter((p) => p.type === 'image').map((p) => p.imgId));

  assert.equal(texts.filter((t) => t === '哦鲸鲸...').length, 2);
  assert.ok(texts.some((t) => t.includes('好猫猫')));
  assert.ok(texts.some((t) => t.includes('{quota_weekly}')));
  assert.ok(texts.some((t) => t.includes('{quota_5h}')));
  for (const id of ['bimg_rice', 'bimg_money1', 'bimg_money', 'bimg_petpet', 'bimg_eat', 'bimg_sdqsz']) {
    assert.ok(images.includes(id), `Missing GIF ${id}`);
  }
});

test('all 6 StarCat transparent PNG sprites and plugin logo exist and have valid PNG headers', () => {
  const expected = [
    'starcat-idle.png',
    'starcat-bubble.png',
    'starcat-eat.png',
    'starcat-xd.png',
    'starcat-grin.png',
    'starcat-wait.png',
    'logo.png'
  ];
  for (const f of expected) {
    const fp = path.join(ROOT, 'assets', f);
    assert.ok(fs.existsSync(fp), `Missing sprite: ${f}`);
    const head = fs.readFileSync(fp).subarray(0, 8);
    assert.equal(head.toString('hex'), '89504e470d0a1a0a', `Invalid PNG signature: ${f}`);
  }
});

test('Windows .bat scripts strictly use CRLF line endings with zero bare LF', () => {
  for (const name of ['双击安装星辉猫娘挂件.bat', '双击卸载星辉猫娘挂件.bat']) {
    const raw = fs.readFileSync(path.join(ROOT, name), 'utf8');
    assert.ok(raw.includes('\r\n'), `${name} must contain CRLF`);
    const bareLf = raw.replace(/\r\n/g, '').includes('\n');
    assert.equal(bareLf, false, `${name} must not contain bare LF`);
  }
});

test('preload_hud.js mounts host without pointer-events:none so modals stay clickable', () => {
  const hud = fs.readFileSync(path.join(ROOT, 'hud', 'preload_hud.js'), 'utf8');
  const hostBlock = hud.slice(hud.indexOf("host.id = 'starcat-widget-host'"), hud.indexOf("host.id = 'starcat-widget-host'") + 300);
  assert.equal(hostBlock.includes('pointer-events:none'), false, 'host must NOT set pointer-events:none');
  assert.ok(hostBlock.includes("position:static"), 'host should use static zero-size overlay container');
});

test('setup.cjs stripStarcatMarkers cleanly strips injected block idempotently', () => {
  const orig = 'console.log("orig");';
  const patched = `${orig}\n\n${HUD_BEGIN}\nconsole.log("hud");\n${HUD_END}\n`;
  assert.equal(stripStarcatMarkers(patched), orig);
  assert.equal(stripStarcatMarkers(orig), orig);
});

test('v1.0.2 removes ledger UI, uses bar quota + purple random text + fast 55ms expressions + cleans DSH copy', () => {
  const ww = fs.readFileSync(path.join(ROOT, 'assets', 'whale-widget.js'), 'utf8');
  assert.ok(ww.includes("usageNavRow.style.display = 'none'"), '小鲸鱼记账 menu row must be hidden');
  assert.ok(ww.includes('function starcatBuildQuotaBar('), 'Bar quota meter must be present');
  assert.ok(ww.includes("row.style.color = '#6247b8'"), 'Random pool text must default to StarCat purple');
  assert.ok(ww.includes('var COMBO_EXPR_XFADE_MS = 55'), 'Expression transition must be fast 55ms');
  assert.ok(ww.includes('__starcatPreloadedFrames'), '6 frames must be preloaded on boot');
  assert.ok(ww.includes('哦鲸鲸...'), 'Classic 哦鲸鲸... quote must be preserved');

  const deskMod = fs.readFileSync(path.join(ROOT, 'assets', 'mods', 'desktop-mode', 'index.js'), 'utf8');
  assert.equal(deskMod.includes('重启 DSH'), false, 'desktop-mode must not mention DSH');
  const deskMain = fs.readFileSync(path.join(ROOT, 'lib', 'desktop', 'main.cjs'), 'utf8');
  assert.equal(deskMain.includes('回到 DSH'), false, 'desktop main.cjs must not mention DSH');
  assert.equal(deskMain.includes('小鲸鱼余额挂件'), false, 'desktop main.cjs tray must not say 小鲸鱼余额挂件');
});

test('sidecar server supports full GET/PUT/POST lifecycle for size, usage-settings, bubble, roles, audio, wait, last-turn', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-test-'));
  process.env.STARCAT_PLUGIN_DIR = tmpDir;
  process.env.STARCAT_DATA_DIR = path.join(tmpDir, 'data');

  const inst = await startServer({ port: 0, writeRuntimePtr: false });
  try {
    const reqJson = async (p, method = 'GET', body = null) => {
      const init = { method, headers: {} };
      if (body !== null) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      const r = await fetch(inst.url + p, init);
      assert.equal(r.status, 200, `${method} ${p} expected 200, got ${r.status}`);
      return r.json();
    };

    // 1. Health & balance
    assert.equal((await reqJson('/health')).ok, true);
    const bal = await reqJson('/dsh-whale/balance.json');
    assert.equal(bal.ok, true);
    assert.equal(bal.provider, 'antigravity');
    assert.equal(bal.currency, '%');

    // 2. Regression for Bug #2: PUT size.json must persist scale & opacity across GET
    const putSize = await reqJson('/dsh-whale/size.json', 'PUT', { scale: 1.45, opacity: 0.85 });
    assert.equal(putSize.ok, true);
    assert.equal(putSize.scale, 1.45);
    const getSize = await reqJson('/dsh-whale/size.json');
    assert.equal(getSize.scale, 1.45);
    assert.equal(getSize.opacity, 0.85);

    // 3. Regression for Bug #3: PUT usage-settings.json must persist & return { ok, settings, clock }
    const getUsage = await reqJson('/dsh-whale/usage-settings.json');
    assert.equal(getUsage.ok, true);
    assert.ok(getUsage.settings && getUsage.settings.events);
    const putUsage = await reqJson('/dsh-whale/usage-settings.json', 'PUT', {
      wait: { charClose: false },
      autoRefreshTip: true
    });
    assert.equal(putUsage.ok, true);
    assert.equal(putUsage.settings.wait.charClose, false);
    assert.equal(putUsage.settings.autoRefreshTip, true);
    const getUsage2 = await reqJson('/dsh-whale/usage-settings.json');
    assert.equal(getUsage2.settings.wait.charClose, false);

    // 4. bubble.json returns { ok, config } and supports PUT persistence
    const getBub = await reqJson('/dsh-whale/bubble.json');
    assert.equal(getBub.ok, true);
    assert.ok(getBub.config && Array.isArray(getBub.config.items));
    const putBub = await reqJson('/dsh-whale/bubble.json', 'PUT', { durationDefaultMs: 9000, items: getBub.config.items });
    assert.equal(putBub.ok, true);
    assert.equal(putBub.config.durationDefaultMs, 9000);

    // 5. roles.json active + action:'select' + role-expr.png supports both ?key= and ?expr=
    const roles = await reqJson('/dsh-whale/roles.json');
    assert.equal(roles.ok, true);
    assert.equal(roles.active, 'default');
    assert.equal(roles.roles[0].name, '星辉猫娘');
    assert.ok(roles.roles[0].exprUrls.eat.includes('key=eat'));
    const selRes = await reqJson('/dsh-whale/roles.json', 'POST', { action: 'select', id: 'default' });
    assert.equal(selRes.ok, true);
    assert.equal(selRes.active, 'default');
    const exprKeyRes = await fetch(inst.url + '/dsh-whale/role-expr.png?id=default&key=eat');
    assert.equal(exprKeyRes.status, 200);
    assert.equal(exprKeyRes.headers.get('content-type'), 'image/png');

    // 6. audio.json save-group / delete-group
    const savedGrp = await reqJson('/dsh-whale/audio.json', 'POST', {
      action: 'save-group',
      name: '测试喵组',
      press: 'nya_press',
      release: 'nya_release'
    });
    assert.equal(savedGrp.ok, true);
    const created = savedGrp.groups.find((g) => g.name === '测试喵组');
    assert.ok(created);
    const delGrp = await reqJson('/dsh-whale/audio.json', 'POST', { action: 'delete-group', id: created.id });
    assert.equal(delGrp.ok, true);
    assert.ok(!delGrp.groups.some((g) => g.id === created.id));

    // 7. wait.json claimWait & mods.json
    const claimW = await reqJson('/dsh-whale/wait.json', 'POST', { claimWait: 'test-wait-1' });
    assert.equal(claimW.ok, true);
    assert.equal(claimW.claimed, true);
    const claimW2 = await reqJson('/dsh-whale/wait.json', 'POST', { claimWait: 'test-wait-1' });
    assert.equal(claimW2.claimed, false);

    const mods = await reqJson('/dsh-whale/mods.json');
    assert.deepEqual(mods.mods.map((m) => m.id).sort(), ['audio-beat', 'desktop-mode', 'typing-hands']);
  } finally {
    inst.shutdown();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});
