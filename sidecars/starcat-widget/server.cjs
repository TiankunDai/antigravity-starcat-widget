#!/usr/bin/env node
'use strict';

/**
 * Antigravity StarCat Widget — Sidecar & Host Server (v1.1.0)
 * 已纳入 Kimi K3.1 Pro 复核修复：
 * - P0-2: 向 desktopSupervisor 传递真实 Map 路由表（支持 .has() / .get() 与 asset 前缀）
 * - P0-3: 持久化 turnSeq 与短期回合历史（turn-state.json）
 * - P1-1: saveSize() 返回 { ok: true, ...next }，selectRole() 返回布尔值
 * - P1-2: 严格白名单 ID 校验 + path.relative() 防目录穿越 + 本机/安全 Origin 校验（关闭通配 * CORS）
 * - P1-7: 自定义角色缺表情帧时回退自身本体或 404，绝不串回内置星辉猫娘
 * - P1-11: 断线/无周额度时 totalBalance=null，不伪装 0% 触发误报
 * - P1-12/P1-13: 强制归一化旧 usage-settings（关闭峰谷/联网校时/旧预算/DeepSeek 充值文案，补齐 ttlSet）
 * - P2-3/P2-4: 删除角色时一并清理磁盘文件；有界去重 Set；返回多条历史回合事件
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const PLUGIN_ID = 'antigravity-starcat-widget';
const VERSION = '1.1.0';
const BIND_HOST = '127.0.0.1';
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function resolvePackageRoot() {
  const candidates = [
    path.resolve(__dirname, '..', '..'),
    path.resolve(__dirname, '..'),
    __dirname
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'assets', 'starcat-idle.png'))) return dir;
  }
  return path.resolve(__dirname, '..', '..');
}

const PACKAGE_ROOT = resolvePackageRoot();
const GEMINI_CONFIG_DIR = process.env.ANTIGRAVITY_CONFIG_DIR
  ? path.resolve(process.env.ANTIGRAVITY_CONFIG_DIR)
  : path.join(os.homedir(), '.gemini', 'config');
const PLUGIN_DIR = process.env.STARCAT_PLUGIN_DIR
  ? path.resolve(process.env.STARCAT_PLUGIN_DIR)
  : path.join(GEMINI_CONFIG_DIR, 'plugins', PLUGIN_ID);
const DATA_DIR = process.env.STARCAT_DATA_DIR
  ? path.resolve(process.env.STARCAT_DATA_DIR)
  : path.join(PLUGIN_DIR, 'data');
const RUNTIME_PTR_PATH = path.join(PLUGIN_DIR, 'runtime_server.json');

const { createTelemetryClient } = require(path.join(PACKAGE_ROOT, 'src', 'telemetry.cjs'));
const { BUILTIN_BUBBLE_IMAGES, createDefaultBubbleConfig } = require(path.join(PACKAGE_ROOT, 'src', 'merged-quotes.cjs'));

const ROLES_DIR = path.join(DATA_DIR, 'roles');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const BUBBLE_IMG_DIR = path.join(DATA_DIR, 'bubble-imgs');
const USER_MODS_DIR = path.join(DATA_DIR, 'mods');
const SIZE_FILE = path.join(DATA_DIR, 'size.json');
const BUBBLE_FILE = path.join(DATA_DIR, 'bubble.json');
const USAGE_SETTINGS_FILE = path.join(DATA_DIR, 'usage-settings.json');
const TURN_STATE_FILE = path.join(DATA_DIR, 'turn-state.json');
const PLACEMENT_FILE = path.join(DATA_DIR, 'desktop-placement.json');

const MIME_MAP = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8'
};

const SIZE_DEFAULTS = {
  scale: 1,
  sound: true,
  vol: 0.18,
  soundSet: 'nya',
  usageMode: 'ledger',
  peakMode: 'default',
  bubbleOn: true,
  pressOn: true,
  turnCostOn: true,
  turnCostCloseMs: 10000,
  scrollGapOn: false,
  scrollGapPx: 17,
  avoidSidePane: true,
  lowWeeklyThreshold: 20,
  lowWeeklyAlertOn: true,
  reviewAlertOn: true,
  reviewAlertSoundOn: true,
  menuBtnHide: false,
  opacity: 1,
  durationDefaultMs: 6000,
  mods: {
    enabled: { 'typing-hands': true, 'desktop-mode': true, 'audio-beat': false },
    settings: {}
  }
};

const PRESET_GROUPS = {
  nya: { id: 'nya', name: '软萌喵呜（默认）', press: 'nya_press', release: 'nya_release', preset: true },
  boing: { id: 'boing', name: 'Q 弹叮咚', press: 'boing_press', release: 'boing_release', preset: true },
  duck: { id: 'duck', name: '小黄鸭', press: 'ya1', release: 'ya2', preset: true },
  fx1: { id: 'fx1', name: '音效1', press: 'd1', release: 'd2', preset: true },
  pop: { id: 'pop', name: '泡泡1', press: 'pop_press', release: 'pop_release', preset: true },
  ciallo: { id: 'ciallo', name: 'ciallo1', press: 'ciallo', release: '', preset: true },
  pet: { id: 'pet', name: 'pet', press: 'pet_press', release: 'pet_release', preset: true },
  wula: { id: 'wula', name: '乌拉', press: 'wula', release: '', preset: true },
  deep: { id: 'deep', name: 'deep', press: 'deep_press', release: 'deep_release', preset: true }
};

const PRESET_FRAGMENTS = {
  nya_press: { id: 'nya_press', name: '喵呜·按下', preset: true, mime: 'audio/wav', rel: 'sounds/nya_press.wav' },
  nya_release: { id: 'nya_release', name: '喵呜·松开', preset: true, mime: 'audio/wav', rel: 'sounds/nya_release.wav' },
  boing_press: { id: 'boing_press', name: '叮咚·按下', preset: true, mime: 'audio/wav', rel: 'sounds/boing_press.wav' },
  boing_release: { id: 'boing_release', name: '叮咚·松开', preset: true, mime: 'audio/wav', rel: 'sounds/boing_release.wav' },
  review_alert: { id: 'review_alert', name: '审查提醒·星铃', preset: true, mime: 'audio/wav', rel: 'sounds/review_alert.wav' },
  combo_chime: { id: 'combo_chime', name: '彩蛋·星光叮', preset: true, mime: 'audio/wav', rel: 'sounds/combo_chime.wav' },
  ya1: { id: 'ya1', name: '小黄鸭·按下', preset: true, mime: 'audio/mpeg', rel: 'Ya1.mp3' },
  ya2: { id: 'ya2', name: '小黄鸭·松开', preset: true, mime: 'audio/mpeg', rel: 'Ya2.mp3' },
  d1: { id: 'd1', name: '音效1·按下', preset: true, mime: 'audio/mpeg', rel: 'D1.mp3' },
  d2: { id: 'd2', name: '音效1·松开', preset: true, mime: 'audio/mpeg', rel: 'D2.mp3' },
  exp_orb: { id: 'exp_orb', name: 'Minecraft·经验球', preset: true, mime: 'audio/wav', rel: 'minecraft-exp-orb.wav' },
  end_a: { id: 'end_a', name: 'A', preset: true, mime: 'audio/wav', rel: 'task-end-a.wav' },
  cost_a: { id: 'cost_a', name: '每轮消耗·默认', preset: true, mime: 'audio/wav', rel: 'cost-default.wav' },
  ask_a: { id: 'ask_a', name: '提问·默认', preset: true, mime: 'audio/wav', rel: 'ask-default.wav' },
  approve_a: { id: 'approve_a', name: '授权·默认', preset: true, mime: 'audio/wav', rel: 'approve-default.wav' },
  period_a: { id: 'period_a', name: '额度提醒·默认', preset: true, mime: 'audio/wav', rel: 'period-switch-default.wav' },
  entry_deep: { id: 'entry_deep', name: 'Deep', preset: true, mime: 'audio/wav', rel: 'entry-deep.wav' },
  entry_snow: { id: 'entry_snow', name: '雪铃轻摇', preset: true, mime: 'audio/wav', rel: 'entry-snow.wav' },
  pop_press: { id: 'pop_press', name: '泡泡1压', preset: true, mime: 'audio/wav', rel: 'pop-press.wav' },
  pop_release: { id: 'pop_release', name: '泡泡1松', preset: true, mime: 'audio/wav', rel: 'pop-release.wav' },
  ciallo: { id: 'ciallo', name: 'ciallo1', preset: true, mime: 'audio/wav', rel: 'ciallo.wav' },
  pet_press: { id: 'pet_press', name: 'pet1', preset: true, mime: 'audio/wav', rel: 'pet-press.wav' },
  pet_release: { id: 'pet_release', name: 'pet2', preset: true, mime: 'audio/wav', rel: 'pet-release.wav' },
  wula: { id: 'wula', name: '乌拉', preset: true, mime: 'audio/wav', rel: 'wula.wav' },
  minecraft_burp: { id: 'minecraft_burp', name: 'Minecraft-打嗝', preset: true, mime: 'audio/wav', rel: 'minecraft-burp.wav' },
  deep_press: { id: 'deep_press', name: 'deep1', preset: true, mime: 'audio/wav', rel: 'deep-press.wav' },
  deep_release: { id: 'deep_release', name: 'deep2', preset: true, mime: 'audio/wav', rel: 'deep-release.wav' },
  entry_ripple: { id: 'entry_ripple', name: '镜水涟漪', preset: true, mime: 'audio/wav', rel: 'entry-ripple.wav' },
  entry_sakura: { id: 'entry_sakura', name: '樱瓣旋舞', preset: true, mime: 'audio/wav', rel: 'entry-sakura.wav' },
  entry_maple: { id: 'entry_maple', name: '枫叶旋舞', preset: true, mime: 'audio/wav', rel: 'entry-maple.wav' },
  entry_feather: { id: 'entry_feather', name: '雪羽旋舞', preset: true, mime: 'audio/wav', rel: 'entry-feather.wav' }
};

const STARCAT_EXPR_FILES = {
  idle: 'starcat-idle.png',
  bubble: 'starcat-bubble.png',
  eat: 'starcat-eat.png',
  xd: 'starcat-xd.png',
  grin: 'starcat-grin.png',
  wait: 'starcat-wait.png',
  question: 'starcat-wait.png',
  approval: 'starcat-wait.png',
  review: 'starcat-wait.png',
  cost: 'starcat-grin.png',
  turnEnd: 'starcat-grin.png'
};

function isSafeId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id) && !id.includes('..') && !id.includes('/') && !id.includes('\\');
}

function safeChildPath(baseDir, fileName) {
  if (!fileName || typeof fileName !== 'string' || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
    return '';
  }
  const base = path.resolve(baseDir);
  const full = path.resolve(base, fileName);
  const rel = path.relative(base, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return full;
}

function resolveSafePath(baseDir, relPath) {
  let clean;
  try {
    clean = decodeURIComponent(String(relPath || '')).replace(/^[/\\]+/, '');
  } catch {
    return '';
  }
  if (!clean || clean.includes('\0') || clean.includes('..')) return '';
  const base = path.resolve(baseDir);
  const full = path.resolve(base, clean);
  const rel = path.relative(base, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return full;
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  try {
    const u = new URL(origin);
    if (u.protocol === 'file:' || u.protocol === 'vscode-webview:' || u.protocol === 'app:') return true;
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
}

function corsHeadersFor(req) {
  const origin = req && req.headers && req.headers.origin ? String(req.headers.origin) : '';
  if (origin && isAllowedOrigin(origin)) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return {};
}

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, obj) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.copyFileSync(tmp, file);
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(base, patch) {
  if (!isObj(base) || !isObj(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const k of Object.keys(patch)) {
    if (patch[k] === undefined) continue;
    out[k] = isObj(patch[k]) && isObj(out[k]) ? deepMerge(out[k], patch[k]) : patch[k];
  }
  return out;
}

function localClockStatus() {
  return { enabled: false, source: 'local', offset: 0, ageMs: 0, confirming: false };
}

function addBounded(set, key, max = 500) {
  set.add(key);
  if (set.size > max) {
    const first = set.values().next().value;
    if (first !== undefined) set.delete(first);
  }
}

/* ============================== size.json ============================== */

function normalizeSize(raw) {
  const s = deepMerge(SIZE_DEFAULTS, isObj(raw) ? raw : {});
  s.scale = Number.isFinite(Number(s.scale)) ? Math.max(0.25, Math.min(3, Number(s.scale))) : 1;
  s.vol = Number.isFinite(Number(s.vol)) ? Math.max(0, Math.min(1, Number(s.vol))) : 0.18;
  s.opacity = Number.isFinite(Number(s.opacity)) ? Math.max(0.2, Math.min(1, Number(s.opacity))) : 1;
  s.lowWeeklyThreshold = Number.isFinite(Number(s.lowWeeklyThreshold)) ? Math.max(1, Math.min(80, Math.round(Number(s.lowWeeklyThreshold)))) : 20;
  s.turnCostCloseMs = Number.isFinite(Number(s.turnCostCloseMs)) ? Math.max(0, Math.round(Number(s.turnCostCloseMs))) : 10000;
  s.durationDefaultMs = Number.isFinite(Number(s.durationDefaultMs)) ? Math.max(0, Math.round(Number(s.durationDefaultMs))) : 6000;
  s.avoidSidePane = s.avoidSidePane !== false;
  s.lowWeeklyAlertOn = s.lowWeeklyAlertOn !== false;
  s.reviewAlertOn = s.reviewAlertOn !== false;
  s.reviewAlertSoundOn = s.reviewAlertSoundOn !== false;
  if (!isObj(s.mods)) s.mods = { enabled: { ...SIZE_DEFAULTS.mods.enabled }, settings: {} };
  s.mods.enabled = { ...SIZE_DEFAULTS.mods.enabled, ...(isObj(s.mods.enabled) ? s.mods.enabled : {}) };
  if (!isObj(s.mods.settings)) s.mods.settings = {};
  return s;
}

function readSize() {
  return normalizeSize(readJson(SIZE_FILE, {}));
}

// Returns { ok: true, ...next } so desktopSupervisor's `if (!result.ok)` contract is satisfied (P1-1)
function saveSize(patch) {
  const next = normalizeSize(deepMerge(readSize(), isObj(patch) ? patch : {}));
  writeJsonAtomic(SIZE_FILE, next);
  return { ok: true, ...next };
}

/* ============================== bubble.json ============================== */

function readBubble() {
  const saved = readJson(BUBBLE_FILE, null);
  if (saved && Array.isArray(saved.items) && saved.items.length > 0) {
    if ((Number(saved.starcatRev) || 0) < 4 && !saved.userEdited) {
      const upgraded = createDefaultBubbleConfig();
      try { writeJsonAtomic(BUBBLE_FILE, upgraded); } catch {}
      return upgraded;
    }
    return saved;
  }
  return createDefaultBubbleConfig();
}

function saveBubble(body) {
  if (body && body.reset) {
    const def = createDefaultBubbleConfig();
    writeJsonAtomic(BUBBLE_FILE, def);
    return def;
  }
  const wrapped = isObj(body) && isObj(body.config) && body.items === undefined && body.lib === undefined;
  const payload = wrapped ? body.config : (isObj(body) ? body : {});
  const cur = readBubble();
  const next = deepMerge(cur, payload);
  next.v = 2;
  next.starcatRev = 4;
  next.userEdited = true;
  if (Array.isArray(payload.items)) next.items = payload.items;
  else if (!Array.isArray(next.items)) next.items = cur.items;
  if (Array.isArray(payload.lib)) next.lib = payload.lib;
  else if (!Array.isArray(next.lib)) next.lib = cur.lib || [];
  writeJsonAtomic(BUBBLE_FILE, next);
  return next;
}

/* ============================== usage-settings.json ============================== */

function defaultUsageSettings() {
  const sz = readSize();
  return {
    taskEnd: { on: true, sel: 'frag:cost_a' },
    subagent: { mute: true },
    networkClock: false,
    clockProbe: false,
    autoRefreshTip: false,
    wait: { charClose: true },
    events: {
      press: { vol: 0.18 },
      turnCost: { on: true, vol: 0.18, volSet: false, bubbleOn: true, autoClose: true, ttlSet: true, ttlSec: 10 },
      question: { on: true, vol: 0.22, soundOn: true, sel: 'frag:ask_a', bubbleOn: true, autoClose: true, ttlSet: true, ttlSec: 6 },
      approval: { on: true, vol: 0.25, soundOn: true, sel: 'frag:review_alert', bubbleOn: true, autoClose: true, ttlSet: true, ttlSec: 6 }
    },
    alert: {
      on: sz.lowWeeklyAlertOn !== false,
      below: sz.lowWeeklyThreshold || 20,
      currency: '%',
      msg: '周额度预警：当前周剩余已低于 {below}%',
      lines: [
        { type: 'text', text: '老大~ 你的 Antigravity 周额度', size: 5, bold: true },
        { type: 'text', text: '已低于 {below}% 啦~', size: 5, bold: true, rgb: 'rouge', row: 2 },
        { type: 'image', imgId: 'bimg_money1', size: 6, imgScale: 0.4 }
      ],
      autoClose: true,
      ttlSet: true,
      ttlSec: 6
    },
    budget: {
      on: false,
      amount: 100,
      currency: '%',
      msg: '提示',
      lines: [],
      autoClose: true,
      ttlSec: 6
    },
    turnCost: {
      frameId: '',
      lines: [
        { type: 'text', text: '本轮已完成 · 额度状态', size: 7, bold: true, rgb: 'galaxy' },
        { type: 'balance', view: 'bar', size: 10, bold: true, color: '#6247b8', tpl: '✦ 周额度' },
        { type: 'today', view: 'text', size: 4, color: '#7c5ce0', tpl: '5h {five_h_pct}% · 本轮周{turn_weekly}' }
      ]
    },
    periodTip: {
      on: false,
      systemNotify: false,
      switch: { on: false, soundOn: false, sel: 'frag:period_a', vol: 0.2, autoClose: true, ttlSec: 8, lines: [] },
      advance: { on: false, soundOn: false, sel: 'frag:period_a', vol: 0.2, minutes: [10, 5, 3, 1], autoClose: true, ttlSec: 8, lines: [] },
      open: { on: false, autoClose: true, ttlSec: 8, lines: [] }
    }
  };
}

function normalizeUsageSettings(raw) {
  const def = defaultUsageSettings();
  const s = deepMerge(def, isObj(raw) ? raw : {});
  // P1-12: Force disable obsolete DeepSeek/DSH features so legacy files never misfire
  s.networkClock = false;
  s.clockProbe = false;
  s.autoRefreshTip = false;
  s.budget = { ...def.budget, on: false };
  s.periodTip = {
    ...def.periodTip,
    on: false,
    systemNotify: false,
    switch: { ...def.periodTip.switch, on: false },
    advance: { ...def.periodTip.advance, on: false },
    open: { ...def.periodTip.open, on: false }
  };
  if (s.alert) {
    s.alert.currency = '%';
    const rawAlertStr = JSON.stringify(s.alert.lines || []);
    if (/platform\.deepseek\.com|DS余额|DS 余额/i.test(rawAlertStr)) {
      s.alert.lines = def.alert.lines;
    }
  }
  if (s.events) {
    for (const k of ['question', 'approval', 'turnCost']) {
      if (s.events[k] && s.events[k].autoClose === true && s.events[k].ttlSec > 0) {
        s.events[k].ttlSet = true;
      }
    }
  }
  return s;
}

function readUsageSettings() {
  return normalizeUsageSettings(readJson(USAGE_SETTINGS_FILE, {}));
}

function writeUsageSettings(patch) {
  const cur = readUsageSettings();
  const next = normalizeUsageSettings(deepMerge(cur, isObj(patch) ? patch : {}));
  writeJsonAtomic(USAGE_SETTINGS_FILE, next);
  // Keep lowWeeklyThreshold / lowWeeklyAlertOn in sync with alert config (P1-13)
  if (patch && patch.alert) {
    const szPatch = {};
    if (typeof next.alert.on === 'boolean') szPatch.lowWeeklyAlertOn = next.alert.on;
    if (Number.isFinite(Number(next.alert.below))) szPatch.lowWeeklyThreshold = Math.round(Number(next.alert.below));
    if (Object.keys(szPatch).length) saveSize(szPatch);
  }
  return { ok: true, settings: next, clock: localClockStatus() };
}

/* ============================== roles.json ============================== */

function builtinStarCatRole() {
  return {
    id: 'default',
    name: '星辉猫娘',
    format: 'png',
    pinnedAt: 1,
    createdAt: 0,
    expressionLayer: 'both',
    particleDensity: 3,
    particleCount: 10,
    expressionsOn: true,
    expressions: {
      bubble: { on: true, emojis: [], has: true },
      eat: { on: true, emojis: [], has: true },
      xd: { on: true, emojis: [], has: true },
      grin: { on: true, emojis: [], has: true },
      wait: { on: true, emojis: [], has: true },
      question: { on: true, emojis: [], has: true },
      approval: { on: true, emojis: [], has: true },
      cost: { on: true, emojis: [], has: true },
      turnEnd: { on: true, emojis: [], has: true }
    },
    frameId: '',
    bx: -416,
    by: -416,
    bubbleScale: 100,
    audioOn: false,
    qBounce: { mode: 'classic', level: 10 },
    entry: { effect: 'snow', soundOn: true, sound: 'frag:entry_snow', vol: 0.15 },
    collisionBox: { enabled: true, left: 4, right: 4, top: 8, bottom: 0 }
  };
}

function readRoleStore() {
  const idx = readJson(path.join(ROLES_DIR, 'roles.json'), { active: 'default', items: [] });
  const items = Array.isArray(idx.items) ? idx.items : [];
  const defaultMeta = items.find((r) => r && r.id === 'default');
  const mergedDefault = defaultMeta ? deepMerge(builtinStarCatRole(), defaultMeta) : builtinStarCatRole();
  const customs = items.filter((r) => r && isSafeId(r.id) && r.id !== 'default');
  const all = [mergedDefault, ...customs];
  const rawActive = idx.active || idx.selected || 'default';
  const active = all.some((r) => r.id === rawActive) ? rawActive : 'default';
  return { active, roles: all };
}

function saveRoleStore(active, roles) {
  writeJsonAtomic(path.join(ROLES_DIR, 'roles.json'), { active, selected: active, items: roles });
}

function findCustomRoleImage(roleId) {
  if (!isSafeId(roleId) || roleId === 'default') return '';
  for (const ext of ['png', 'gif', 'webp', 'jpg']) {
    const p = safeChildPath(ROLES_DIR, `${roleId}.${ext}`);
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

function findCustomExprImage(roleId, key) {
  if (!isSafeId(roleId) || !isSafeId(key)) return '';
  for (const ext of ['png', 'gif', 'webp', 'jpg']) {
    const p = safeChildPath(ROLES_DIR, `${roleId}-${key}.${ext}`);
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

function roleExprExists(roleId, key) {
  if (findCustomExprImage(roleId, key)) return true;
  if (roleId === 'default' && STARCAT_EXPR_FILES[key]) return true;
  return false;
}

function rolesPayload() {
  const { active, roles } = readRoleStore();
  const mapped = roles.map((r) => {
    const expressions = {};
    const exprUrls = {};
    const rawExpr = isObj(r.expressions) ? r.expressions : {};
    for (const k of Object.keys(rawExpr)) {
      if (!isSafeId(k)) continue;
      const rec = isObj(rawExpr[k]) ? rawExpr[k] : {};
      const has = roleExprExists(r.id, k);
      expressions[k] = { on: rec.on !== false, emojis: Array.isArray(rec.emojis) ? rec.emojis : [], has };
      if (has) {
        exprUrls[k] = `/dsh-whale/role-expr.png?id=${encodeURIComponent(r.id)}&key=${encodeURIComponent(k)}`;
      }
    }
    return {
      ...r,
      builtin: r.id === 'default',
      url: r.id === 'default' ? '/dsh-whale/image.png' : `/dsh-whale/role-image.png?id=${encodeURIComponent(r.id)}`,
      pinned: Boolean(r.pinnedAt && r.pinnedAt > 0),
      pinnedAt: r.pinnedAt || null,
      expressions,
      exprUrls
    };
  });
  return { ok: true, active, selected: active, roles: mapped };
}

/* ============================== audio.json ============================== */

function readAudioStore() {
  const idx = readJson(path.join(AUDIO_DIR, 'audio.json'), { groups: [], fragments: [] });
  return {
    groups: Array.isArray(idx.groups) ? idx.groups : [],
    fragments: Array.isArray(idx.fragments) ? idx.fragments : []
  };
}

function saveAudioStore(store) {
  writeJsonAtomic(path.join(AUDIO_DIR, 'audio.json'), store);
}

function audioGroupsPayload() {
  const st = readAudioStore();
  return [...Object.values(PRESET_GROUPS), ...st.groups];
}

function audioFragmentsPayload() {
  const st = readAudioStore();
  return [
    ...Object.values(PRESET_FRAGMENTS).map(({ rel, ...rest }) => rest),
    ...st.fragments.map((f) => ({ ...f, preset: false, mime: f.mime || 'audio/wav' }))
  ];
}

function audioPayload() {
  return { ok: true, groups: audioGroupsPayload(), fragments: audioFragmentsPayload() };
}

/* ============================== bubble-imgs.json ============================== */

function readBubbleImgStore() {
  const arr = readJson(path.join(BUBBLE_IMG_DIR, 'index.json'), []);
  return Array.isArray(arr) ? arr : [];
}

function bubbleImgsPayload() {
  const builtins = BUILTIN_BUBBLE_IMAGES.map((d) => ({
    id: d.id,
    name: d.name,
    format: 'gif',
    url: `/dsh-whale/bubble-img.png?id=${encodeURIComponent(d.id)}`,
    createdAt: null,
    builtin: true
  }));
  const customs = readBubbleImgStore().map((im) => ({
    id: im.id,
    name: String(im.name || im.id),
    format: im.format === 'gif' ? 'gif' : 'png',
    url: `/dsh-whale/bubble-img.png?id=${encodeURIComponent(im.id)}`,
    createdAt: im.createdAt || null,
    builtin: false
  }));
  return { ok: true, images: builtins.concat(customs) };
}

/* ============================== mods.json ============================== */

function listMods() {
  const result = [];
  const seen = new Set();
  const scanDir = (dir, source) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory() || !isSafeId(ent.name)) continue;
      const manifestPath = path.join(dir, ent.name, 'mod.json');
      const entryPath = path.join(dir, ent.name, 'index.js');
      if (!fs.existsSync(manifestPath) || !fs.existsSync(entryPath)) continue;
      const manifest = readJson(manifestPath, null);
      if (!manifest || !manifest.id || seen.has(manifest.id)) continue;
      seen.add(manifest.id);
      result.push({
        ...manifest,
        source,
        entryUrl: source === 'builtin' ? `asset/mods/${ent.name}/index.js` : `asset/user-mods/${ent.name}/index.js`
      });
    }
  };
  scanDir(path.join(PACKAGE_ROOT, 'assets', 'mods'), 'builtin');
  scanDir(USER_MODS_DIR, 'user');
  result.sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100) || String(a.id).localeCompare(String(b.id)));
  return result;
}

/* ============================== HTTP helpers ============================== */

function sendJson(res, req, obj, code = 200) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...corsHeadersFor(req),
    'Content-Length': buf.length
  });
  res.end(buf);
}

function sendFile(res, req, filePath, contentType) {
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...corsHeadersFor(req) });
    res.end('not found');
    return;
  }
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': contentType || MIME_MAP[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    ...corsHeadersFor(req),
    'Content-Length': buf.length
  });
  res.end(buf);
}

async function readBody(req, maxBytes = 32 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}

function openFolderWindows(dir) {
  ensureDir(dir);
  try {
    if (process.platform === 'win32') execFile('explorer.exe', [dir]);
    else if (process.platform === 'darwin') execFile('open', [dir]);
    else execFile('xdg-open', [dir]);
  } catch {}
}

function detectExtFromMime(mimePart) {
  const m = String(mimePart || '').toLowerCase();
  if (m === 'jpeg' || m === 'jpg') return 'jpg';
  if (m === 'gif') return 'gif';
  if (m === 'webp') return 'webp';
  return 'png';
}

/* ============================== Server ============================== */

async function startServer(opts = {}) {
  ensureDir(DATA_DIR);
  ensureDir(ROLES_DIR);
  ensureDir(AUDIO_DIR);
  ensureDir(BUBBLE_IMG_DIR);
  ensureDir(USER_MODS_DIR);

  const telemetry = createTelemetryClient({
    lowWeeklyThresholdPct: readSize().lowWeeklyThreshold,
    stateFile: TURN_STATE_FILE
  });

  const claimedWaits = new Set();
  const claimedTurnSeqs = new Set();
  let desktop = null;

  function buildQuotaBalancePayload(snap) {
    const w = snap.weekly;
    const f = snap.fiveH;
    const wPct = (snap.connected && w && typeof w.remainingPct === 'number') ? w.remainingPct : null;
    const fPct = (snap.connected && f && typeof f.remainingPct === 'number') ? f.remainingPct : null;
    const wStr = wPct != null ? `${wPct.toFixed(1)}%` : '--%';
    const fStr = fPct != null ? `${fPct.toFixed(1)}%` : '--%';
    const wReset = (w && w.resetCountdown) ? w.resetCountdown : '待同步';
    const fReset = (f && f.resetCountdown) ? f.resetCountdown : '待同步';
    const turnStr = (snap.lastTurn && (snap.lastTurn.weeklyDeltaPct > 0 || snap.lastTurn.fiveHDeltaPct > 0))
      ? `本轮 周-${snap.lastTurn.weeklyDeltaPct}% · 5h-${snap.lastTurn.fiveHDeltaPct}%`
      : `模型 ${snap.modelLabel || 'Gemini'}`;
    return {
      ok: true,
      connected: Boolean(snap.connected),
      stale: Boolean(snap.stale),
      is_available: Boolean(snap.connected),
      provider: 'antigravity',
      error: snap.error || '',
      modelLabel: snap.modelLabel || 'Gemini',
      weekly: w,
      fiveH: f,
      groups: snap.groups || [],
      lowWeeklyThresholdPct: snap.lowWeeklyThresholdPct,
      lowWeeklyAlert: Boolean(snap.lowWeeklyAlert),
      isThinking: Boolean(snap.isThinking),
      waiting: Boolean(snap.waiting),
      waitSeq: snap.waitSeq,
      waitingItems: snap.waitingItems || [],
      lastTurn: snap.lastTurn,
      templateCtx: snap.templateCtx,
      clock: localClockStatus(),
      // P1-11: Send null (NEVER 0) when disconnected/unavailable so alerts never false-trigger
      totalBalance: wPct,
      balance: wStr,
      balanceNum: wPct,
      currency: '%',
      todayUsage: fPct,
      todayUsageCurrency: '%',
      usageLabel: snap.stale ? 'Antigravity 遥测（缓存）' : 'Antigravity 遥测',
      version: VERSION,
      versionLabel: `v${VERSION} · StarCat`,
      peakNextChangeAt: (w && w.resetMs) ? Math.floor(w.resetMs / 1000) : null,
      weeklyPct: wPct != null ? wPct.toFixed(1) : '--',
      fiveHPct: fPct != null ? fPct.toFixed(1) : '--',
      weeklyReset: wReset,
      fiveHReset: fReset,
      today: `周重置 ${wReset} · 5h ${fStr} (${fReset})`,
      todaySummary: turnStr,
      peakStatus: snap.lowWeeklyAlert ? '周额度偏低' : (snap.connected ? '周额度充裕' : '等待同步'),
      peakCountdown: snap.connected ? `周重置 ${wReset}` : '等待连入 Antigravity',
      isPeak: Boolean(snap.lowWeeklyAlert)
    };
  }

  async function handleQuotaOrBalance(req, res, url) {
    const force = url.searchParams.get('force') === '1' || url.searchParams.get('refresh') === '1';
    const sz = readSize();
    const snap = await telemetry.getSnapshot(force, sz.lowWeeklyThreshold);
    sendJson(res, req, buildQuotaBalancePayload(snap));
  }

  async function handleRequest(req, res) {
    const origin = req && req.headers && req.headers.origin ? String(req.headers.origin) : '';
    const method = String(req.method || 'GET').toUpperCase();
    if (origin && !isAllowedOrigin(origin)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'forbidden origin' }));
      return;
    }

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        ...corsHeadersFor(req),
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${BIND_HOST}`);
    const pathname = url.pathname;
    const isWrite = method === 'POST' || method === 'PUT';

    if (pathname === '/' || pathname === '/index.html') {
      return sendFile(res, req, path.join(__dirname, 'ui.html'), 'text/html; charset=utf-8');
    }
    if (pathname === '/health') {
      return sendJson(res, req, { ok: true, plugin: PLUGIN_ID, version: VERSION, pid: process.pid, port: currentPort });
    }
    if (!pathname.startsWith('/dsh-whale/')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const sub = pathname.slice('/dsh-whale/'.length);

    try {
      if (sub === 'quota.json' || sub === 'balance.json') {
        return await handleQuotaOrBalance(req, res, url);
      }

      if (sub === 'last-turn.json') {
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const seq = Number(body && body.claimSeq);
          const valid = Number.isSafeInteger(seq) && seq > 0;
          const claimed = valid && !claimedTurnSeqs.has(seq);
          if (claimed) addBounded(claimedTurnSeqs, seq);
          return sendJson(res, req, { ok: valid, claimed }, valid ? 200 : 400);
        }
        await telemetry.getSnapshot(false);
        const lt = telemetry.getLastTurn();
        const toNotice = (t) => (t && t.seq > 0 && t.finishedAt > 0
          ? {
              ok: true,
              claimNotice: true,
              seq: t.seq,
              turn: t.seq,
              amount: t.weeklyDeltaPct || 0,
              tokens: t.turnTokens || 0,
              ts: t.finishedAt,
              sessionName: t.modelLabel || 'Gemini',
              model: t.modelLabel || 'Gemini',
              provider: 'antigravity',
              currency: '%',
              weeklyDeltaPct: t.weeklyDeltaPct || 0,
              fiveHDeltaPct: t.fiveHDeltaPct || 0,
              usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, total: t.turnTokens || 0 }
            }
          : { ok: true, seq: 0, turn: null, amount: null, tokens: null, ts: null, model: null, currency: '%', usage: null });
        const payload = toNotice(lt);
        const since = url.searchParams.get('since');
        const fresh = url.searchParams.get('fresh') === '1';
        if (since !== null && Number.isSafeInteger(+since) && +since >= 0) {
          const hist = Array.isArray(lt.history) ? lt.history : [];
          payload.events = hist
            .filter((t) => t && t.seq > +since && t.finishedAt > 0 && !(fresh && claimedTurnSeqs.has(t.seq)))
            .map(toNotice);
        }
        return sendJson(res, req, payload);
      }

      if (sub === 'wait.json') {
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const key = String((body && body.claimWait) || '');
          const claimed = Boolean(key) && !claimedWaits.has(key);
          if (claimed) addBounded(claimedWaits, key);
          return sendJson(res, req, { ok: true, claimed });
        }
        const ws = await telemetry.getWaitState(false);
        const pendings = (ws.items || []).map((it) => {
          const key = `${it.convId}:${it.kind}:${it.stepIndex}:${it.updatedAtMs || 0}`;
          return {
            kind: it.kind === 'question' ? 'question' : 'approval',
            id: key,
            key,
            session: it.convId,
            sessionName: it.projectName || it.title || 'Antigravity',
            ts: it.updatedAtMs || Date.now(),
            claimed: claimedWaits.has(key),
            label: it.label
          };
        });
        return sendJson(res, req, {
          ...ws,
          pending: pendings[0] || null,
          pendings,
          sessionName: ws.projectName || ws.title || ''
        });
      }

      if (sub === 'token-usage.json') {
        const snap = await telemetry.getSnapshot(false);
        return sendJson(res, req, {
          ok: true,
          today: { date: new Date().toISOString().slice(0, 10), total: snap.sessionTokens || 0, amount: 0 },
          all: { total: snap.sessionTokens || 0, amount: 0 },
          last: snap.lastTurn && snap.lastTurn.finishedAt ? { tokens: snap.lastTurn.turnTokens || 0, amount: snap.lastTurn.weeklyDeltaPct || 0 } : null,
          modelLabel: snap.modelLabel,
          weekly: snap.weekly,
          fiveH: snap.fiveH
        });
      }

      if (sub === 'size.json') {
        if (isWrite) {
          const patch = await readJsonBody(req);
          if (!isObj(patch)) return sendJson(res, req, { ok: false, error: 'invalid size config' }, 400);
          const saved = saveSize(patch);
          return sendJson(res, req, { ...saved, version: VERSION, versionLabel: `v${VERSION} · StarCat` });
        }
        return sendJson(res, req, { ok: true, ...readSize(), version: VERSION, versionLabel: `v${VERSION} · StarCat` });
      }

      if (sub === 'bubble.json') {
        if (isWrite) {
          const body = await readJsonBody(req);
          if (!isObj(body)) return sendJson(res, req, { ok: false, error: 'invalid bubble config' }, 400);
          const cfg = saveBubble(body);
          return sendJson(res, req, { ok: true, config: cfg, ...cfg });
        }
        const cfg = readBubble();
        return sendJson(res, req, { ok: true, config: cfg, ...cfg });
      }

      if (sub === 'usage-settings.json') {
        if (isWrite) {
          const parsed = await readJsonBody(req);
          if (method === 'POST' && parsed && parsed.action === 'calibrateClock') {
            return sendJson(res, req, { ok: true, checked: false, clock: localClockStatus() });
          }
          return sendJson(res, req, writeUsageSettings(parsed));
        }
        return sendJson(res, req, { ok: true, settings: readUsageSettings(), clock: localClockStatus() });
      }

      if (sub === 'roles.json') {
        if (isWrite) {
          const body = await readJsonBody(req);
          const store = readRoleStore();
          if (body.action === 'select' || body.select) {
            const targetId = String(body.id || body.select || '');
            if (!isSafeId(targetId) || !store.roles.some((r) => r.id === targetId)) {
              return sendJson(res, req, { ok: false, error: 'role not found' }, 404);
            }
            saveRoleStore(targetId, store.roles);
            return sendJson(res, req, rolesPayload());
          }
          const copyFromDefault = body.copyFrom === 'default';
          const name = String(body.name || (body.role && body.role.name) || '').trim().slice(0, 24) || '星辉猫娘(副本)';
          const rawId = body.role && body.role.id;
          const id = rawId ? String(rawId) : `role_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          if (!isSafeId(id) || id === 'default') {
            return sendJson(res, req, { ok: false, error: 'invalid role id' }, 400);
          }
          const imageStr = String(body.image || body.imageDataUrl || '');
          let format = 'png';
          if (imageStr) {
            const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(imageStr);
            if (!m) return sendJson(res, req, { ok: false, error: 'invalid image data' }, 400);
            format = detectExtFromMime(m[1]);
            const dst = safeChildPath(ROLES_DIR, `${id}.${format}`);
            if (!dst) return sendJson(res, req, { ok: false, error: 'invalid path' }, 400);
            fs.writeFileSync(dst, Buffer.from(m[2], 'base64'));
          } else if (copyFromDefault) {
            const dst = safeChildPath(ROLES_DIR, `${id}.png`);
            if (!dst) return sendJson(res, req, { ok: false, error: 'invalid path' }, 400);
            fs.copyFileSync(path.join(PACKAGE_ROOT, 'assets', 'starcat-idle.png'), dst);
          } else {
            return sendJson(res, req, { ok: false, error: 'invalid image data' }, 400);
          }
          const baseMeta = copyFromDefault ? builtinStarCatRole() : { ...builtinStarCatRole(), expressions: {} };
          const newRole = { ...baseMeta, ...(isObj(body.role) ? body.role : {}), id, name, format, pinnedAt: null, createdAt: Date.now() };
          const roles = store.roles.filter((r) => r.id !== id).concat([newRole]);
          saveRoleStore(body.selectAfter === false ? store.active : id, roles);
          return sendJson(res, req, { ...rolesPayload(), id });
        }
        return sendJson(res, req, rolesPayload());
      }

      if (sub === 'role-pin.json' && isWrite) {
        const body = await readJsonBody(req);
        if (!isSafeId(body.id)) return sendJson(res, req, { ok: false, error: 'invalid role id' }, 400);
        const store = readRoleStore();
        const pinned = body.pinned !== undefined ? Boolean(body.pinned) : Boolean(body.pin);
        const roles = store.roles.map((r) => (r.id === body.id ? { ...r, pinnedAt: pinned ? Date.now() : null } : r));
        saveRoleStore(store.active, roles);
        return sendJson(res, req, rolesPayload());
      }

      if (sub === 'role-delete.json' && isWrite) {
        const body = await readJsonBody(req);
        if (!isSafeId(body.id) || body.id === 'default') {
          return sendJson(res, req, { ok: false, error: '内置星辉猫娘不可删除或无效 ID' }, 400);
        }
        const store = readRoleStore();
        const roles = store.roles.filter((r) => r.id !== body.id);
        const nextActive = store.active === body.id ? 'default' : store.active;
        saveRoleStore(nextActive, roles);
        // Clean up role image + expression files on disk (P2-3)
        try {
          for (const fname of fs.readdirSync(ROLES_DIR)) {
            if (fname.startsWith(`${body.id}.`) || fname.startsWith(`${body.id}-`)) {
              const target = safeChildPath(ROLES_DIR, fname);
              if (target) fs.rmSync(target, { force: true });
            }
          }
        } catch {}
        return sendJson(res, req, rolesPayload());
      }

      if (sub === 'role-combo.json' && isWrite) {
        const body = await readJsonBody(req);
        const store = readRoleStore();
        const id = String(body.id || store.active);
        if (!isSafeId(id)) return sendJson(res, req, { ok: false, error: 'invalid role id' }, 400);
        const patch = isObj(body.patch) ? body.patch : body;
        const idx = store.roles.findIndex((r) => r.id === id);
        if (idx < 0) return sendJson(res, req, { ok: false, error: 'role not found' }, 404);
        const target = { ...store.roles[idx] };
        if (typeof patch.image === 'string' && patch.image && id !== 'default') {
          const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(patch.image);
          if (m) {
            const ext = detectExtFromMime(m[1]);
            const dst = safeChildPath(ROLES_DIR, `${id}.${ext}`);
            if (!dst) return sendJson(res, req, { ok: false, error: 'invalid path' }, 400);
            fs.writeFileSync(dst, Buffer.from(m[2], 'base64'));
            target.format = ext;
          }
        }
        const { image: _ignoreImg, ...restPatch } = patch;
        const merged = deepMerge(target, restPatch);
        if (patch.bx === null) delete merged.bx;
        if (patch.by === null) delete merged.by;
        if (patch.audio === null) delete merged.audio;
        store.roles[idx] = merged;
        saveRoleStore(store.active, store.roles);
        return sendJson(res, req, rolesPayload());
      }

      if (sub === 'role-expression.json' && isWrite) {
        const body = await readJsonBody(req);
        const id = String(body.id || 'default');
        const key = String(body.key || body.expr || 'bubble');
        if (!isSafeId(id) || !isSafeId(key)) {
          return sendJson(res, req, { ok: false, error: 'invalid role or expression key' }, 400);
        }
        const store = readRoleStore();
        const role = store.roles.find((r) => r.id === id);
        if (!role) return sendJson(res, req, { ok: false, error: 'role not found' }, 404);
        if (!isObj(role.expressions)) role.expressions = {};
        if (body.remove === true) {
          for (const ext of ['png', 'gif', 'webp', 'jpg']) {
            const p = safeChildPath(ROLES_DIR, `${id}-${key}.${ext}`);
            if (p) { try { fs.rmSync(p, { force: true }); } catch {} }
          }
          role.expressions[key] = { ...(role.expressions[key] || {}), has: false };
          saveRoleStore(store.active, store.roles);
          return sendJson(res, req, rolesPayload());
        }
        const imgData = String(body.image || body.dataUrl || '');
        const m = /^data:image\/(png|jpeg|webp|gif|apng);base64,([A-Za-z0-9+/=]+)$/i.exec(imgData);
        if (!m) return sendJson(res, req, { ok: false, error: 'invalid image data' }, 400);
        const ext = detectExtFromMime(m[1]);
        const dst = safeChildPath(ROLES_DIR, `${id}-${key}.${ext}`);
        if (!dst) return sendJson(res, req, { ok: false, error: 'invalid path' }, 400);
        fs.writeFileSync(dst, Buffer.from(m[2], 'base64'));
        role.expressions[key] = { on: true, emojis: [], ...(role.expressions[key] || {}), has: true };
        saveRoleStore(store.active, store.roles);
        return sendJson(res, req, rolesPayload());
      }

      if (sub === 'roles-folder.json' && isWrite) {
        openFolderWindows(ROLES_DIR);
        return sendJson(res, req, { ok: true, path: ROLES_DIR });
      }

      if (sub === 'image.png') {
        const store = readRoleStore();
        const customImg = findCustomRoleImage(store.active);
        if (customImg) return sendFile(res, req, customImg);
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'starcat-idle.png'), 'image/png');
      }

      if (sub === 'role-image.png') {
        const id = String(url.searchParams.get('id') || 'default');
        if (!isSafeId(id)) return sendJson(res, req, { ok: false, error: 'invalid role id' }, 400);
        if (id !== 'default') {
          const customImg = findCustomRoleImage(id);
          if (customImg) return sendFile(res, req, customImg);
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('role image not found');
          return;
        }
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'starcat-idle.png'), 'image/png');
      }

      if (sub === 'role-expr.png') {
        const id = String(url.searchParams.get('id') || 'default');
        const key = String(url.searchParams.get('key') || url.searchParams.get('expr') || 'bubble');
        if (!isSafeId(id) || !isSafeId(key)) return sendJson(res, req, { ok: false, error: 'invalid id or key' }, 400);
        const customFile = findCustomExprImage(id, key);
        if (customFile) return sendFile(res, req, customFile);
        // P1-7: Custom role missing expression falls back to custom role's own base image (never default StarCat!)
        if (id !== 'default') {
          const ownBase = findCustomRoleImage(id);
          if (ownBase) return sendFile(res, req, ownBase);
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('expression not found');
          return;
        }
        const builtinFile = STARCAT_EXPR_FILES[key] || STARCAT_EXPR_FILES.bubble;
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', builtinFile), 'image/png');
      }

      if (sub === 'rua.gif') {
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'rua.gif'), 'image/gif');
      }

      if (sub === 'bubble-imgs.json') {
        return sendJson(res, req, bubbleImgsPayload());
      }

      if (sub === 'bubble-img.png') {
        const id = String(url.searchParams.get('id') || '');
        const builtin = BUILTIN_BUBBLE_IMAGES.find((x) => x.id === id);
        if (builtin) return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', builtin.file), builtin.mime);
        if (!isSafeId(id)) return sendJson(res, req, { ok: false, error: 'invalid image id' }, 400);
        for (const ext of ['gif', 'png', 'webp', 'jpg']) {
          const p = safeChildPath(BUBBLE_IMG_DIR, `${id}.${ext}`);
          if (p && fs.existsSync(p)) return sendFile(res, req, p);
        }
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'bubble-rice.gif'), 'image/gif');
      }

      if (sub === 'bubble-img-upload.json' && isWrite) {
        const body = await readJsonBody(req);
        const action = String(body.action || 'upload');
        const list = readBubbleImgStore();
        if (action === 'delete') {
          const id = String(body.id || '');
          if (!isSafeId(id)) return sendJson(res, req, { ok: false, error: 'invalid image id' }, 400);
          const next = list.filter((x) => x.id !== id);
          writeJsonAtomic(path.join(BUBBLE_IMG_DIR, 'index.json'), next);
          for (const ext of ['png', 'gif', 'webp', 'jpg']) {
            const p = safeChildPath(BUBBLE_IMG_DIR, `${id}.${ext}`);
            if (p) { try { fs.rmSync(p, { force: true }); } catch {} }
          }
          return sendJson(res, req, bubbleImgsPayload());
        }
        const rawData = String(body.data || body.dataUrl || '');
        const m = /^data:image\/(png|gif|webp|jpeg);base64,([A-Za-z0-9+/=]+)$/i.exec(rawData);
        if (!m) return sendJson(res, req, { ok: false, error: 'invalid image data' }, 400);
        const format = detectExtFromMime(m[1]);
        const id = `bimg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const dst = safeChildPath(BUBBLE_IMG_DIR, `${id}.${format}`);
        if (!dst) return sendJson(res, req, { ok: false, error: 'invalid path' }, 400);
        fs.writeFileSync(dst, Buffer.from(m[2], 'base64'));
        list.push({ id, name: String(body.name || '自定义图片').slice(0, 40), format, createdAt: Date.now() });
        writeJsonAtomic(path.join(BUBBLE_IMG_DIR, 'index.json'), list);
        return sendJson(res, req, { ...bubbleImgsPayload(), uploadedId: id });
      }

      if (sub === 'audio.json') {
        if (isWrite) {
          const body = await readJsonBody(req);
          const action = String(body.action || '');
          const st = readAudioStore();
          if (action === 'upload-fragment') {
            const name = String(body.name || '').trim().slice(0, 40) || '未命名音频';
            const audio = String(body.audio || body.dataUrl || '');
            const m = /^data:audio\/([a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(audio);
            if (!m) return sendJson(res, req, { ok: false, error: 'invalid audio data' }, 400);
            const ext = m[1].includes('mpeg') || m[1] === 'mp3' ? 'mp3' : (m[1].includes('ogg') ? 'ogg' : 'wav');
            const id = `audio_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const dst = safeChildPath(AUDIO_DIR, `${id}.${ext}`);
            if (!dst) return sendJson(res, req, { ok: false, error: 'invalid path' }, 400);
            fs.writeFileSync(dst, Buffer.from(m[2], 'base64'));
            st.fragments.push({ id, name, ext, mime: `audio/${m[1]}`, createdAt: Date.now() });
            saveAudioStore(st);
            return sendJson(res, req, { ok: true, id, fragments: audioFragmentsPayload() });
          }
          if (action === 'save-group') {
            const id = String(body.id || '');
            const name = String(body.name || '').trim().slice(0, 20) || '未命名音效组';
            const press = String(body.press ?? '');
            const release = String(body.release ?? '');
            const existing = id ? st.groups.find((g) => g.id === id) : null;
            if (existing) {
              existing.name = name;
              existing.press = press;
              existing.release = release;
            } else {
              const gid = `group_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
              st.groups.push({ id: gid, name, press, release, pinnedAt: null, createdAt: Date.now() });
            }
            saveAudioStore(st);
            return sendJson(res, req, { ok: true, groups: audioGroupsPayload() });
          }
          if (action === 'delete-group') {
            const id = String(body.id || '');
            if (!isSafeId(id) || PRESET_GROUPS[id]) return sendJson(res, req, { ok: false, error: 'cannot delete preset group' }, 400);
            st.groups = st.groups.filter((g) => g.id !== id);
            saveAudioStore(st);
            return sendJson(res, req, { ok: true, groups: audioGroupsPayload() });
          }
          if (action === 'delete-fragment') {
            const id = String(body.id || '');
            if (!isSafeId(id) || PRESET_FRAGMENTS[id]) return sendJson(res, req, { ok: false, error: 'cannot delete preset fragment' }, 400);
            st.fragments = st.fragments.filter((f) => f.id !== id);
            saveAudioStore(st);
            for (const ext of ['wav', 'mp3', 'ogg']) {
              const p = safeChildPath(AUDIO_DIR, `${id}.${ext}`);
              if (p) { try { fs.rmSync(p, { force: true }); } catch {} }
            }
            return sendJson(res, req, { ok: true, fragments: audioFragmentsPayload(), groups: audioGroupsPayload() });
          }
          if (action === 'pin-group') {
            const id = String(body.id || '');
            const g = st.groups.find((x) => x.id === id);
            if (!g) return sendJson(res, req, { ok: false, error: 'group not found' }, 404);
            g.pinnedAt = body.pinned === true ? Date.now() : null;
            saveAudioStore(st);
            return sendJson(res, req, { ok: true, groups: audioGroupsPayload() });
          }
          return sendJson(res, req, audioPayload());
        }
        return sendJson(res, req, audioPayload());
      }

      if (sub === 'audio-fragment' || sub === 'audio-fragment.wav') {
        const id = String(url.searchParams.get('id') || '');
        if (!isSafeId(id)) return sendJson(res, req, { ok: false, error: 'invalid audio id' }, 400);
        const preset = PRESET_FRAGMENTS[id];
        if (preset) return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', preset.rel), preset.mime);
        for (const ext of ['wav', 'mp3', 'ogg']) {
          const p = safeChildPath(AUDIO_DIR, `${id}.${ext}`);
          if (p && fs.existsSync(p)) return sendFile(res, req, p);
        }
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'sounds', 'nya_press.wav'), 'audio/wav');
      }

      if (sub === 'sound/press.mp3' || sub === 'sound/release.mp3') {
        const setId = String(url.searchParams.get('set') || readSize().soundSet || 'nya');
        const grp = audioGroupsPayload().find((g) => g.id === setId) || PRESET_GROUPS.nya;
        const fid = sub.includes('press') ? grp.press : (grp.release || grp.press);
        const preset = PRESET_FRAGMENTS[fid];
        if (preset) return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', preset.rel), preset.mime);
        if (isSafeId(fid)) {
          for (const ext of ['wav', 'mp3', 'ogg']) {
            const p = safeChildPath(AUDIO_DIR, `${fid}.${ext}`);
            if (p && fs.existsSync(p)) return sendFile(res, req, p);
          }
        }
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'sounds', 'nya_press.wav'), 'audio/wav');
      }

      if (sub === 'mods.json') {
        return sendJson(res, req, { ok: true, mods: listMods(), userModsDir: USER_MODS_DIR });
      }
      if (sub === 'mods-folder.json' && isWrite) {
        openFolderWindows(USER_MODS_DIR);
        return sendJson(res, req, { ok: true, path: USER_MODS_DIR, opened: true });
      }
      if (sub === 'desktop.json') {
        if (!desktop) return sendJson(res, req, { ok: false, error: '桌面模式正在初始化，请稍后重试' }, 503);
        return await desktop.handler(req, res);
      }

      if (sub === 'widget.js') {
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'whale-widget.js'), 'application/javascript; charset=utf-8');
      }
      if (sub === 'mods.js') {
        return sendFile(res, req, path.join(PACKAGE_ROOT, 'assets', 'whale-mods.js'), 'application/javascript; charset=utf-8');
      }
      if (sub.startsWith('asset/')) {
        const rel = sub.slice('asset/'.length);
        if (rel.startsWith('user-mods/')) {
          return sendFile(res, req, resolveSafePath(USER_MODS_DIR, rel.slice('user-mods/'.length)));
        }
        return sendFile(res, req, resolveSafePath(path.join(PACKAGE_ROOT, 'assets'), rel));
      }

      if (sub === 'about.json') {
        return sendJson(res, req, {
          ok: true,
          name: PLUGIN_ID,
          displayName: '星辉猫娘额度挂件',
          version: VERSION,
          versionLabel: `v${VERSION} · StarCat`,
          platform: 'Google Antigravity',
          dataDir: DATA_DIR,
          port: currentPort,
          mods: listMods()
        });
      }
      if (sub === 'update-check.json') {
        return sendJson(res, req, { ok: true, current: VERSION, latest: VERSION, hasUpdate: false });
      }
      if (sub === 'api-models.json') {
        return sendJson(res, req, { ok: true, models: [] });
      }
      if (sub === 'usage-records.json') {
        return sendJson(res, req, { ok: true, settings: readUsageSettings(), records: [], days: [] });
      }
      if (sub === 'balance-adjustments.json') {
        return sendJson(res, req, { ok: true, days: [] });
      }

      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: `Unknown route: ${pathname}` }));
    } catch (err) {
      sendJson(res, req, { ok: false, error: err && err.message ? err.message : String(err) }, 500);
    }
  }

  // P0-2: Real Map-compatible route table for desktopSupervisor (.has() & .get())
  function buildDesktopRoutesMap() {
    const map = new Map();
    const exactRoutes = [
      '/dsh-whale/size.json', '/dsh-whale/roles.json', '/dsh-whale/image.png', '/dsh-whale/rua.gif',
      '/dsh-whale/balance.json', '/dsh-whale/quota.json', '/dsh-whale/last-turn.json', '/dsh-whale/wait.json',
      '/dsh-whale/about.json', '/dsh-whale/update-check.json', '/dsh-whale/usage-records.json',
      '/dsh-whale/usage-settings.json', '/dsh-whale/api-models.json', '/dsh-whale/role-image.png',
      '/dsh-whale/role-expr.png', '/dsh-whale/audio.json', '/dsh-whale/audio-fragment',
      '/dsh-whale/audio-fragment.wav', '/dsh-whale/sound/press.mp3', '/dsh-whale/sound/release.mp3',
      '/dsh-whale/bubble.json', '/dsh-whale/token-usage.json', '/dsh-whale/bubble-imgs.json',
      '/dsh-whale/bubble-img.png', '/dsh-whale/widget.js', '/dsh-whale/mods.js', '/dsh-whale/mods.json'
    ];
    for (const r of exactRoutes) {
      map.set(r, (req, res) => {
        const origUrl = req.url || '/';
        const qIdx = origUrl.indexOf('?');
        req.url = r + (qIdx >= 0 ? origUrl.slice(qIdx) : '');
        return handleRequest(req, res);
      });
    }
    // Asset prefix handler preserves full /dsh-whale/asset/... req.url
    map.set('/dsh-whale/asset', (req, res) => {
      if (!String(req.url || '').startsWith('/dsh-whale/asset')) {
        req.url = '/dsh-whale/asset/' + String(req.url || '').replace(/^\/+/, '');
      }
      return handleRequest(req, res);
    });
    return map;
  }

  const desktopRoutes = buildDesktopRoutesMap();
  try {
    const supUrl = pathToFileURL(path.join(PACKAGE_ROOT, 'lib', 'desktop', 'supervisor.mjs')).href;
    const mod = await import(supUrl);
    if (mod && typeof mod.desktopSupervisor === 'function') {
      desktop = mod.desktopSupervisor({
        root: PACKAGE_ROOT,
        routes: desktopRoutes,
        saveSize,
        readSize,
        placementFile: PLACEMENT_FILE,
        // P1-1: selectRole explicitly returns boolean
        selectRole: (roleId) => {
          if (!isSafeId(roleId)) return false;
          const st = readRoleStore();
          if (!st.roles.some((r) => r.id === roleId)) return false;
          saveRoleStore(roleId, st.roles);
          return true;
        }
      });
    }
  } catch (err) {
    console.warn('[starcat-sidecar] desktopSupervisor unavailable:', err && err.message ? err.message : err);
  }

  const server = http.createServer(handleRequest);
  const preferredPort = Number(opts.port != null ? opts.port : (process.env.STARCAT_PORT || process.env.SIDECAR_PORT || 0));
  let currentPort = 0;

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      if (preferredPort !== 0 && err && err.code === 'EADDRINUSE') {
        server.removeListener('error', onError);
        server.listen(0, BIND_HOST, resolve);
        return;
      }
      reject(err);
    };
    server.once('error', onError);
    server.listen(preferredPort, BIND_HOST, resolve);
  });

  currentPort = server.address().port;
  const runtimeInfo = {
    plugin: PLUGIN_ID,
    version: VERSION,
    pid: process.pid,
    port: currentPort,
    url: `http://${BIND_HOST}:${currentPort}`,
    startedAt: new Date().toISOString()
  };

  if (opts.writeRuntimePtr !== false) {
    try { writeJsonAtomic(RUNTIME_PTR_PATH, runtimeInfo); } catch {}
  }

  function shutdown() {
    try { desktop && desktop.dispose && desktop.dispose(); } catch {}
    try { server.close(); } catch {}
    if (opts.writeRuntimePtr !== false) {
      try {
        const cur = readJson(RUNTIME_PTR_PATH, null);
        if (cur && cur.pid === process.pid) fs.rmSync(RUNTIME_PTR_PATH, { force: true });
      } catch {}
    }
  }

  return {
    server,
    port: currentPort,
    url: runtimeInfo.url,
    telemetry,
    desktopRoutes,
    shutdown
  };
}

if (require.main === module) {
  startServer().then((inst) => {
    console.log(`[antigravity-starcat-widget] Sidecar listening on ${inst.url}`);
    process.on('SIGINT', () => { inst.shutdown(); process.exit(0); });
    process.on('SIGTERM', () => { inst.shutdown(); process.exit(0); });
  }).catch((err) => {
    console.error('[antigravity-starcat-widget] Sidecar failed to start:', err);
    process.exit(1);
  });
}

module.exports = { startServer, isSafeId, safeChildPath, resolveSafePath };
