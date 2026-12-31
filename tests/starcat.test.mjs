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

  // Preserves classic 哦鲸鲸 (both normal & candy rainbow)
  assert.equal(texts.filter((t) => t === '哦鲸鲸...').length, 2);
  // Merges Observer catgirl quotes + live placeholders
  assert.ok(texts.some((t) => t.includes('好猫猫')));
  assert.ok(texts.some((t) => t.includes('{quota_weekly}')));
  assert.ok(texts.some((t) => t.includes('{quota_5h}')));
  // Preserves all 6 built-in GIFs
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

test('setup.cjs stripStarcatMarkers cleanly strips injected block idempotently', () => {
  const orig = 'console.log("orig");';
  const patched = `${orig}\n\n${HUD_BEGIN}\nconsole.log("hud");\n${HUD_END}\n`;
  assert.equal(stripStarcatMarkers(patched), orig);
  assert.equal(stripStarcatMarkers(orig), orig);
});

test('sidecar server boots, serves quota/balance/bubble/roles/mods/expressions/audio', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starcat-test-'));
  process.env.STARCAT_PLUGIN_DIR = tmpDir;
  process.env.STARCAT_DATA_DIR = path.join(tmpDir, 'data');

  const inst = await startServer({ port: 0, writeRuntimePtr: false });
  try {
    const getJson = async (p) => {
      const r = await fetch(inst.url + p);
      assert.equal(r.status, 200, `GET ${p} failed`);
      return r.json();
    };

    const health = await getJson('/health');
    assert.equal(health.ok, true);

    const bal = await getJson('/dsh-whale/balance.json');
    assert.equal(bal.ok, true);
    assert.equal(bal.provider, 'antigravity');
    assert.equal(bal.currency, '%');

    const bubble = await getJson('/dsh-whale/bubble.json');
    assert.equal(bubble.ok, true);
    assert.equal(bubble.items.length, 2);

    const roles = await getJson('/dsh-whale/roles.json');
    assert.equal(roles.ok, true);
    assert.equal(roles.roles[0].name, '星辉猫娘');

    const mods = await getJson('/dsh-whale/mods.json');
    assert.equal(mods.ok, true);
    const modIds = mods.mods.map((m) => m.id).sort();
    assert.deepEqual(modIds, ['audio-beat', 'desktop-mode', 'typing-hands']);

    const exprRes = await fetch(inst.url + '/dsh-whale/role-expr.png?id=default&expr=eat');
    assert.equal(exprRes.status, 200);
    assert.equal(exprRes.headers.get('content-type'), 'image/png');

    const audio = await getJson('/dsh-whale/audio.json');
    assert.equal(audio.ok, true);
    assert.ok(audio.groups.some((g) => g.id === 'nya'));
    assert.ok(audio.groups.some((g) => g.id === 'duck'));
  } finally {
    inst.shutdown();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});
