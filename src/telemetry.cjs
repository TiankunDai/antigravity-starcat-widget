'use strict';

/**
 * Antigravity Language Server 遥测模块（参考 antigravity-observer）
 * 负责读取当前模型的周额度 / 5h 额度 / 重置倒计时、思考中状态、待确认步骤与每轮消耗。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');

const DAEMON_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'daemon');
const PROJECTS_DIR = path.join(os.homedir(), '.gemini', 'config', 'projects');

const QUOTA_FAMILY_RULES = [
  { key: 'gemini', label: 'Google Gemini', re: /gemini|google/i, excludeRe: /argon/i },
  { key: 'claude', label: 'Anthropic Claude', re: /claude|anthropic|opus|sonnet|haiku/i },
  { key: 'argon', label: 'Gemini 4 Argon', re: /argon/i },
  { key: 'openai', label: 'OpenAI', re: /openai|\bgpt|codex/i }
];

const QUOTA_WINDOW_ORDER = { '5h': 0, daily: 1, weekly: 2, monthly: 3, other: 4 };
const QUOTA_WINDOW_LABELS = { '5h': '5-hour', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
const QUOTA_DURATION_UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function readJsonSafe(fp) {
  try {
    if (!fs.existsSync(fp)) return null;
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return null;
  }
}

function classifyQuotaFamilies(...texts) {
  const joined = texts.filter((t) => typeof t === 'string' && t).join(' ');
  if (!joined) return [];
  return QUOTA_FAMILY_RULES.filter((r) => r.re.test(joined) && (!r.excludeRe || !r.excludeRe.test(joined)));
}

function parseQuotaWindowSeconds(windowText) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*([smhdw])\s*$/i.exec(windowText || '');
  return m ? Number(m[1]) * QUOTA_DURATION_UNIT_SECONDS[m[2].toLowerCase()] : 0;
}

function classifyQuotaWindow(windowText, ...hints) {
  const seconds = parseQuotaWindowSeconds(windowText);
  if (seconds > 0) {
    if (Math.abs(seconds - 18000) < 60) return { kind: '5h', label: QUOTA_WINDOW_LABELS['5h'] };
    if (Math.abs(seconds - 86400) < 60) return { kind: 'daily', label: QUOTA_WINDOW_LABELS.daily };
    if (Math.abs(seconds - 604800) < 60) return { kind: 'weekly', label: QUOTA_WINDOW_LABELS.weekly };
    const hours = seconds / 3600;
    const label = hours >= 48 && hours % 24 === 0 ? `${hours / 24}-day` : `${Number(hours.toFixed(1))}-hour`;
    return { kind: 'other', label };
  }
  const text = [windowText, ...hints].filter((t) => typeof t === 'string' && t).join(' ').toLowerCase();
  if (/week|7\s*-?\s*d(ay)?\b|168\s*h/.test(text)) return { kind: 'weekly', label: QUOTA_WINDOW_LABELS.weekly };
  if (/(^|[^\d.])5\s*-?\s*h(our|r)?s?\b|five[\s_-]*hour/.test(text)) return { kind: '5h', label: QUOTA_WINDOW_LABELS['5h'] };
  if (/\bdaily\b|\bday\b|24\s*-?\s*h/.test(text)) return { kind: 'daily', label: QUOTA_WINDOW_LABELS.daily };
  if (/month|30\s*-?\s*d/.test(text)) return { kind: 'monthly', label: QUOTA_WINDOW_LABELS.monthly };
  return { kind: 'other', label: '' };
}

function formatCountdown(resetMs, nowMs = Date.now()) {
  const target = Number(resetMs);
  if (!Number.isFinite(target) || target <= 0) return '';
  const diff = target - nowMs;
  if (diff <= 0) return '已刷新/待同步';
  const totalMin = Math.max(1, Math.ceil(diff / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days}d${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function normalizeQuotaBucket(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const hasFraction = raw.remainingFraction !== undefined && raw.remainingFraction !== null && Number.isFinite(Number(raw.remainingFraction));
  const hasAmount = raw.remainingAmount !== undefined && raw.remainingAmount !== null && Number.isFinite(Number(raw.remainingAmount));
  if (!hasFraction && !hasAmount && !raw.disabled) return null;

  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  const bucketId = typeof raw.bucketId === 'string' ? raw.bucketId.trim() : '';
  const windowText = typeof raw.window === 'string' ? raw.window.trim() : '';
  const win = classifyQuotaWindow(windowText, bucketId, displayName);
  const remainingPct = hasFraction ? Math.min(100, Math.max(0, Number(raw.remainingFraction) * 100)) : null;
  const resetMs = typeof raw.resetTime === 'string' ? Date.parse(raw.resetTime) || 0 : (Number(raw.resetMs) || 0);
  return {
    id: bucketId || displayName || windowText,
    label: displayName,
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    windowKind: win.kind,
    windowLabel: win.label || displayName || windowText || 'Quota',
    usedPct: remainingPct === null ? null : Number((100 - remainingPct).toFixed(1)),
    remainingPct: remainingPct === null ? null : Number(remainingPct.toFixed(1)),
    remainingAmount: hasAmount ? Number(raw.remainingAmount) : null,
    resetMs,
    resetIso: typeof raw.resetTime === 'string' ? raw.resetTime : (resetMs > 0 ? new Date(resetMs).toISOString() : ''),
    resetCountdown: formatCountdown(resetMs, nowMs),
    disabled: Boolean(raw.disabled)
  };
}

function parseUserQuotaSummary(res, nowMs = Date.now()) {
  if (!res || typeof res !== 'object' || res.error) return null;
  const root = res.response && typeof res.response === 'object' ? res.response : res;
  const groupMap = new Map();

  function addBucket(familyRules, fallbackLabel, bucket, explicitKey, orderIndex, desc) {
    const primary = familyRules[0] || null;
    const key = explicitKey || (primary ? primary.key : (fallbackLabel || 'general').toLowerCase());
    let group = groupMap.get(key);
    if (!group) {
      group = {
        key,
        family: primary ? primary.key : '',
        families: familyRules.map((r) => r.key),
        label: fallbackLabel || (primary ? primary.label : 'General'),
        description: desc || '',
        orderIndex: typeof orderIndex === 'number' ? orderIndex : 9999,
        buckets: []
      };
      groupMap.set(key, group);
    }
    group.buckets.push(bucket);
  }

  const rawGroups = Array.isArray(root.groups) ? root.groups : [];
  for (let gi = 0; gi < rawGroups.length; gi++) {
    const g = rawGroups[gi];
    if (!g || typeof g !== 'object') continue;
    const groupLabel = typeof g.displayName === 'string' ? g.displayName.trim() : '';
    const rawBuckets = Array.isArray(g.buckets) ? g.buckets : [];
    const hints = rawBuckets.flatMap((b) => [b && b.displayName, b && b.bucketId]);
    let familyRules = classifyQuotaFamilies(groupLabel);
    if (!familyRules.length) familyRules = classifyQuotaFamilies(g.description);
    if (!familyRules.length) familyRules = classifyQuotaFamilies(...hints);
    const primaryKey = familyRules[0] ? familyRules[0].key : '';
    const baseKey = primaryKey || (groupLabel ? groupLabel.toLowerCase().replace(/[^a-z0-9_]+/g, '_') : `group_${gi}`);
    const existing = groupMap.get(baseKey);
    const groupKey = existing && existing.label && groupLabel && existing.label !== groupLabel ? `${baseKey}_${gi}` : baseKey;
    for (const rb of rawBuckets) {
      const bucket = normalizeQuotaBucket(rb, nowMs);
      if (bucket) addBucket(familyRules, groupLabel, bucket, groupKey, gi, typeof g.description === 'string' ? g.description.trim() : '');
    }
  }

  const rawTopBuckets = Array.isArray(root.buckets) ? root.buckets : [];
  for (const rb of rawTopBuckets) {
    const bucket = normalizeQuotaBucket(rb, nowMs);
    if (!bucket) continue;
    const familyRules = classifyQuotaFamilies(rb.displayName, rb.bucketId, rb.description);
    addBucket(familyRules, '', bucket, '', 9999, '');
  }

  const groups = [];
  for (const g of groupMap.values()) {
    if (!g.buckets.length) continue;
    g.buckets.sort((a, b) => (QUOTA_WINDOW_ORDER[a.windowKind] ?? 9) - (QUOTA_WINDOW_ORDER[b.windowKind] ?? 9) || (a.resetMs || 0) - (b.resetMs || 0));
    groups.push(g);
  }
  const familyRank = (k) => {
    const i = QUOTA_FAMILY_RULES.findIndex((r) => r.key === k);
    return i === -1 ? QUOTA_FAMILY_RULES.length : i;
  };
  groups.sort((a, b) => a.orderIndex - b.orderIndex || familyRank(a.family) - familyRank(b.family));
  return { source: 'quota_summary', groups };
}

function selectPrimaryQuota(parsedQuota, preferredModelText = '', nowMs = Date.now()) {
  const empty = {
    modelGroup: 'Google Gemini',
    weekly: null,
    fiveH: null,
    groups: []
  };
  if (!parsedQuota || !Array.isArray(parsedQuota.groups) || !parsedQuota.groups.length) return empty;

  const prefFamilies = classifyQuotaFamilies(preferredModelText);
  const prefKey = prefFamilies[0] ? prefFamilies[0].key : 'gemini';
  let chosen = parsedQuota.groups.find((g) => g.family === prefKey || (Array.isArray(g.families) && g.families.includes(prefKey)));
  if (!chosen) chosen = parsedQuota.groups.find((g) => g.buckets.some((b) => b.windowKind === 'weekly')) || parsedQuota.groups[0];

  const allBuckets = parsedQuota.groups.flatMap((g) => g.buckets);
  const findBucket = (kind) => {
    const b = (chosen && chosen.buckets.find((x) => x.windowKind === kind && !x.disabled))
      || allBuckets.find((x) => x.windowKind === kind && !x.disabled)
      || null;
    if (!b) return null;
    return {
      ...b,
      resetCountdown: formatCountdown(b.resetMs, nowMs)
    };
  };

  let weekly = findBucket('weekly');
  let fiveH = findBucket('5h');
  if (!weekly && chosen && chosen.buckets.length) {
    const alt = chosen.buckets.find((x) => x.windowKind !== '5h' && !x.disabled) || chosen.buckets[0];
    if (alt) weekly = { ...alt, resetCountdown: formatCountdown(alt.resetMs, nowMs) };
  }

  return {
    modelGroup: chosen ? chosen.label : 'Google Gemini',
    weekly,
    fiveH,
    groups: parsedQuota.groups.map((g) => ({
      key: g.key,
      label: g.label,
      buckets: g.buckets.map((b) => ({
        ...b,
        resetCountdown: formatCountdown(b.resetMs, nowMs)
      }))
    }))
  };
}

function classifyWaitingStep(ws) {
  if (!ws || typeof ws !== 'object') return { kind: 'approval', label: '等待主人确认' };
  const raw = JSON.stringify(ws).toLowerCase();
  if (/ask_question|question|user_input|clarif/.test(raw)) {
    return { kind: 'question', label: '提问等待主人回答', stepIndex: Number(ws.stepIndex || ws.index || 0) };
  }
  if (/review|plan|proceed|artifact|walkthrough/.test(raw)) {
    return { kind: 'review', label: '方案审查待确认', stepIndex: Number(ws.stepIndex || ws.index || 0) };
  }
  return { kind: 'approval', label: '权限/命令待确认', stepIndex: Number(ws.stepIndex || ws.index || 0) };
}

function formatTokensCompact(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(Math.round(num));
}

function renderDynamicTemplate(tpl, ctx) {
  const s = String(tpl == null ? '' : tpl);
  if (!s || !s.includes('{')) return s;
  const c = ctx || {};
  const map = {
    quota_weekly: c.weeklyPctText != null ? c.weeklyPctText : '--',
    quota_5h: c.fiveHPctText != null ? c.fiveHPctText : '--',
    weekly_reset: c.weeklyReset || '--',
    five_h_reset: c.fiveHReset || '--',
    ctx_pct: c.ctxPctText != null ? c.ctxPctText : '--',
    tokens: c.tokensText || '0',
    model: c.modelLabel || 'Gemini',
    turn_weekly: c.turnWeeklyDeltaText || '0%',
    turn_5h: c.turnFiveHDeltaText || '0%'
  };
  return s.replace(/\{([a-z0-9_]+)\}/gi, (m, key) => {
    const k = String(key).toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, k) ? String(map[k]) : m;
  });
}

function httpJsonRequest({ hostname = '127.0.0.1', port, path: reqPath, method = 'POST', headers = {}, body = {}, useHttps = false, timeoutMs = 3500 }) {
  return new Promise((resolve) => {
    const mod = useHttps ? https : http;
    const bodyBuf = Buffer.from(JSON.stringify(body || {}), 'utf8');
    const req = mod.request(
      {
        hostname,
        port,
        path: reqPath,
        method,
        rejectUnauthorized: false,
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'Content-Length': bodyBuf.length,
          ...headers
        },
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8').trim();
          if (res.statusCode < 200 || res.statusCode >= 300) {
            resolve({ ok: false, statusCode: res.statusCode, error: `HTTP ${res.statusCode}: ${raw.slice(0, 200)}` });
            return;
          }
          if (!raw) return resolve({ ok: true, data: {} });
          try {
            resolve({ ok: true, data: JSON.parse(raw) });
          } catch {
            resolve({ ok: false, error: 'Invalid JSON response' });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'Request timed out' });
    });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.write(bodyBuf);
    req.end();
  });
}

function createTelemetryClient(options = {}) {
  const lowWeeklyThresholdPct = Number.isFinite(Number(options.lowWeeklyThresholdPct)) ? Number(options.lowWeeklyThresholdPct) : 20;
  let cachedDaemon = { info: null, checkedAt: 0 };
  let quotaCache = { fetchedAt: 0, parsed: null, modelLabel: 'Gemini', error: '' };
  let trajCache = { fetchedAt: 0, isThinking: false, waitingItems: [], activeConv: null };

  // Turn tracking for turn-end broadcast & per-turn quota delta
  let wasThinking = false;
  let turnBaseline = null;
  let turnSeq = 0;
  let lastTurn = {
    seq: 0,
    finishedAt: 0,
    modelLabel: 'Gemini',
    weeklyDeltaPct: 0,
    fiveHDeltaPct: 0,
    weeklyRemainingPct: null,
    fiveHRemainingPct: null,
    turnTokens: 0
  };
  let waitSeq = 0;
  let lastWaitSig = '';

  function discoverEndpoint() {
    const envAddr = (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
    const envCsrf = (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
    if (envAddr && envCsrf) {
      const base = /^https?:\/\//i.test(envAddr) ? envAddr : `http://${envAddr}`;
      try {
        const u = new URL(base);
        return {
          source: 'env',
          hostname: u.hostname === 'localhost' ? '127.0.0.1' : u.hostname,
          httpPort: u.protocol === 'http:' ? Number(u.port || 80) : 0,
          httpsPort: u.protocol === 'https:' ? Number(u.port || 443) : 0,
          csrfToken: envCsrf
        };
      } catch {}
    }

    const now = Date.now();
    if (cachedDaemon.info && now - cachedDaemon.checkedAt < 8000 && isPidAlive(cachedDaemon.info.pid)) {
      return cachedDaemon.info;
    }
    try {
      if (!fs.existsSync(DAEMON_DIR)) return null;
      const files = fs.readdirSync(DAEMON_DIR)
        .filter((n) => /^(hub_|ls_).+\.json$/i.test(n))
        .map((n) => {
          const fp = path.join(DAEMON_DIR, n);
          try {
            return { fp, mtimeMs: fs.statSync(fp).mtimeMs, priority: n.startsWith('hub_') ? 0 : 1 };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => a.priority - b.priority || b.mtimeMs - a.mtimeMs);
      for (const f of files) {
        const info = readJsonSafe(f.fp);
        if (info && info.csrfToken && (info.httpPort || info.httpsPort) && isPidAlive(info.pid)) {
          const ep = {
            source: 'daemon',
            pid: info.pid,
            hostname: '127.0.0.1',
            httpPort: Number(info.httpPort || 0),
            httpsPort: Number(info.httpsPort || 0),
            csrfToken: info.csrfToken
          };
          cachedDaemon = { info: ep, checkedAt: now };
          return ep;
        }
      }
    } catch {}
    return null;
  }

  async function callRpc(method, payload = {}, timeoutMs = 3500) {
    const ep = discoverEndpoint();
    if (!ep) return { ok: false, error: 'Antigravity Language Server 未运行或未就绪' };
    const reqPath = `/exa.language_server_pb.LanguageServerService/${method}`;
    const headers = { 'x-codeium-csrf-token': ep.csrfToken };
    if (ep.httpPort) {
      const r = await httpJsonRequest({ hostname: ep.hostname, port: ep.httpPort, path: reqPath, headers, body: payload, useHttps: false, timeoutMs });
      if (r.ok) return r;
    }
    if (ep.httpsPort) {
      const r = await httpJsonRequest({ hostname: ep.hostname, port: ep.httpsPort, path: reqPath, headers, body: payload, useHttps: true, timeoutMs });
      if (r.ok) return r;
    }
    return { ok: false, error: `RPC ${method} 调用失败` };
  }

  async function refreshQuota(force = false) {
    const now = Date.now();
    if (!force && quotaCache.parsed && now - quotaCache.fetchedAt < 15000) {
      return quotaCache;
    }
    const metaPayload = { metadata: { ideName: 'antigravity', extensionName: 'antigravity', locale: 'en' } };
    const qRes = await callRpc('RetrieveUserQuotaSummary', metaPayload, 4000);
    let parsed = qRes.ok ? parseUserQuotaSummary(qRes.data, now) : null;

    if (!parsed || !parsed.groups.length) {
      const mRes = await callRpc('GetCascadeModelConfigData', {}, 4000);
      if (mRes.ok && mRes.data && Array.isArray(mRes.data.clientModelConfigs)) {
        const buckets = [];
        for (const cfg of mRes.data.clientModelConfigs) {
          if (!cfg || cfg.disabled || !cfg.quotaInfo) continue;
          const b = normalizeQuotaBucket({
            displayName: cfg.label,
            remainingFraction: cfg.quotaInfo.remainingFraction !== undefined ? cfg.quotaInfo.remainingFraction : 0,
            resetTime: cfg.quotaInfo.resetTime || ''
          }, now);
          if (b) buckets.push(b);
        }
        if (buckets.length) {
          parsed = { source: 'model_config', groups: [{ key: 'gemini', family: 'gemini', families: ['gemini'], label: 'Google Gemini', buckets }] };
        }
      }
    }

    if (parsed && parsed.groups.length) {
      quotaCache = { fetchedAt: now, parsed, modelLabel: quotaCache.modelLabel || 'Gemini', error: '' };
    } else {
      quotaCache = { ...quotaCache, fetchedAt: now, error: qRes.error || '暂无额度数据' };
    }
    return quotaCache;
  }

  async function refreshTrajectories(force = false) {
    const now = Date.now();
    if (!force && now - trajCache.fetchedAt < 2500) {
      return trajCache;
    }
    const res = await callRpc('GetAllCascadeTrajectories', {}, 3000);
    if (!res.ok || !res.data) {
      trajCache.fetchedAt = now;
      return trajCache;
    }
    const rawSummaries = res.data.trajectorySummaries || res.data.summaries || {};
    const entries = Array.isArray(rawSummaries)
      ? rawSummaries.map((v, i) => [v && (v.cascadeId || v.id || String(i)), v])
      : Object.entries(rawSummaries);

    let isThinking = false;
    const waitingItems = [];
    let latestConv = null;
    let latestMtime = 0;

    for (const [cid, summary] of entries) {
      if (!summary || typeof summary !== 'object') continue;
      const status = String(summary.status || '');
      const updatedMs = Date.parse(summary.lastModifiedTime || summary.updatedAt || '') || 0;
      const hasWaiting = Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0;
      const running = status === 'CASCADE_RUN_STATUS_RUNNING';

      if (running && !hasWaiting) isThinking = true;

      if (hasWaiting) {
        const ws0 = classifyWaitingStep(summary.waitingSteps[0]);
        const title = String(summary.summary || summary.title || '').trim() || '当前对话';
        waitingItems.push({
          convId: cid,
          kind: ws0.kind,
          label: ws0.label,
          title,
          projectName: String(summary.workspaceName || summary.projectName || 'Antigravity').trim(),
          stepIndex: ws0.stepIndex || 0,
          updatedAtMs: updatedMs || now
        });
      }

      if (updatedMs >= latestMtime || !latestConv) {
        latestMtime = updatedMs;
        latestConv = {
          convId: cid,
          title: String(summary.summary || summary.title || '').trim(),
          status,
          stepCount: Number(summary.stepCount || 0),
          modelLabel: String(summary.modelLabel || summary.modelName || 'Gemini').trim() || 'Gemini'
        };
      }
    }

    waitingItems.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    const waitSig = waitingItems.map((x) => `${x.convId}:${x.kind}:${x.stepIndex}`).join('|');
    if (waitSig && waitSig !== lastWaitSig) {
      waitSeq += 1;
    }
    lastWaitSig = waitSig;

    // Track turn start / finish transitions
    const primaryNow = selectPrimaryQuota(quotaCache.parsed, latestConv ? latestConv.modelLabel : '', now);
    if (isThinking && !wasThinking) {
      turnBaseline = {
        startedAt: now,
        weeklyPct: primaryNow.weekly ? primaryNow.weekly.remainingPct : null,
        fiveHPct: primaryNow.fiveH ? primaryNow.fiveH.remainingPct : null
      };
    } else if (!isThinking && wasThinking && waitingItems.length === 0) {
      // Turn finished -> force-refresh quota in background / immediately
      await refreshQuota(true);
      const after = selectPrimaryQuota(quotaCache.parsed, latestConv ? latestConv.modelLabel : '', Date.now());
      const wAfter = after.weekly ? after.weekly.remainingPct : null;
      const fAfter = after.fiveH ? after.fiveH.remainingPct : null;
      const wDelta = (turnBaseline && turnBaseline.weeklyPct != null && wAfter != null)
        ? Math.max(0, Number((turnBaseline.weeklyPct - wAfter).toFixed(2)))
        : 0;
      const fDelta = (turnBaseline && turnBaseline.fiveHPct != null && fAfter != null)
        ? Math.max(0, Number((turnBaseline.fiveHPct - fAfter).toFixed(2)))
        : 0;
      turnSeq += 1;
      lastTurn = {
        seq: turnSeq,
        finishedAt: Date.now(),
        modelLabel: (latestConv && latestConv.modelLabel) || after.modelGroup || 'Gemini',
        weeklyDeltaPct: wDelta,
        fiveHDeltaPct: fDelta,
        weeklyRemainingPct: wAfter,
        fiveHRemainingPct: fAfter,
        turnTokens: 0
      };
      turnBaseline = null;
    }
    wasThinking = isThinking;

    trajCache = { fetchedAt: now, isThinking, waitingItems, activeConv: latestConv };
    return trajCache;
  }

  async function getSnapshot(force = false, customLowThreshold) {
    const [q, t] = await Promise.all([refreshQuota(force), refreshTrajectories(force)]);
    const now = Date.now();
    const modelLabel = (t.activeConv && t.activeConv.modelLabel) || q.modelLabel || 'Gemini';
    const primary = selectPrimaryQuota(q.parsed, modelLabel, now);
    const threshold = Number.isFinite(Number(customLowThreshold)) ? Number(customLowThreshold) : lowWeeklyThresholdPct;
    const weeklyPct = primary.weekly && typeof primary.weekly.remainingPct === 'number' ? primary.weekly.remainingPct : null;
    const fiveHPct = primary.fiveH && typeof primary.fiveH.remainingPct === 'number' ? primary.fiveH.remainingPct : null;
    const lowWeeklyAlert = weeklyPct !== null && weeklyPct <= threshold;

    const templateCtx = {
      weeklyPctText: weeklyPct !== null ? weeklyPct.toFixed(1) : '--',
      fiveHPctText: fiveHPct !== null ? fiveHPct.toFixed(1) : '--',
      weeklyReset: primary.weekly && primary.weekly.resetCountdown ? primary.weekly.resetCountdown : '--',
      fiveHReset: primary.fiveH && primary.fiveH.resetCountdown ? primary.fiveH.resetCountdown : '--',
      ctxPctText: '--',
      tokensText: formatTokensCompact(lastTurn.turnTokens || 0),
      modelLabel: primary.modelGroup || modelLabel,
      turnWeeklyDeltaText: lastTurn.weeklyDeltaPct > 0 ? `-${lastTurn.weeklyDeltaPct}%` : '0%',
      turnFiveHDeltaText: lastTurn.fiveHDeltaPct > 0 ? `-${lastTurn.fiveHDeltaPct}%` : '0%'
    };

    return {
      ok: true,
      connected: Boolean(q.parsed && q.parsed.groups && q.parsed.groups.length),
      error: q.error || '',
      fetchedAt: now,
      modelLabel: primary.modelGroup || modelLabel,
      weekly: primary.weekly,
      fiveH: primary.fiveH,
      groups: primary.groups,
      lowWeeklyThresholdPct: threshold,
      lowWeeklyAlert,
      isThinking: t.isThinking,
      waiting: t.waitingItems.length > 0,
      waitSeq,
      waitingItems: t.waitingItems,
      activeConv: t.activeConv,
      lastTurn,
      templateCtx
    };
  }

  return {
    discoverEndpoint,
    callRpc,
    getSnapshot,
    getWaitState: async (force = false) => {
      const s = await getSnapshot(force);
      const first = s.waitingItems[0] || null;
      return {
        ok: true,
        waiting: s.waiting,
        kind: first ? first.kind : '',
        label: first ? first.label : '',
        title: first ? first.title : '',
        projectName: first ? first.projectName : '',
        items: s.waitingItems,
        seq: s.waitSeq,
        isThinking: s.isThinking,
        turnSeq: s.lastTurn.seq
      };
    },
    getLastTurn: () => ({ ok: true, ...lastTurn })
  };
}

module.exports = {
  classifyQuotaFamilies,
  classifyQuotaWindow,
  formatCountdown,
  normalizeQuotaBucket,
  parseUserQuotaSummary,
  selectPrimaryQuota,
  classifyWaitingStep,
  formatTokensCompact,
  renderDynamicTemplate,
  createTelemetryClient
};
