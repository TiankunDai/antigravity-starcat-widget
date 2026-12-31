#!/usr/bin/env node
'use strict';

/**
 * 构建 Antigravity StarCat 版 assets/whale-widget.js
 * 基于上游 DeepSeek-Balance-Whale-Widget 的 assets/whale-widget.js 做精确、可审计的定点改造：
 *  1. 兼容 Antigravity Electron 渲染容器（forceMount / __starcatPlatform）
 *  2. 将余额模块替换为 Antigravity 周额度为主 + 5h 额度 + 重置倒计时 + 本轮消耗
 *  3. 注入合并后的随机图文/GIF 池（保留「哦鲸鲸...」+ Observer 猫娘台词 + 全部 6 张 GIF + 实时变量占位符）
 *  4. 接入星辉猫娘 5 帧实时表情差分 API（window.__starcatSetLiveExpr）与戳一戳 xd 表情
 *  5. 应用星辉猫娘紫粉星光主题配色（#9395EB / #D38CEC / #232153 / #FCCF93）
 *  6. 默认音效设为软萌喵呜（nya），调整相关 UI 标题文案为 Antigravity 周额度 / 星辉猫娘
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createDefaultBubbleConfig } = require('../src/merged-quotes.cjs');

const UPSTREAM_WIDGET = process.argv[2] ||
  'C:/Users/tkdai/.gemini/antigravity/brain/de21b869-9cb0-4b37-ba68-128aa093901e/scratch/refs/whale/assets/whale-widget.js';
const OUT_WIDGET = path.resolve(__dirname, '..', 'assets', 'whale-widget.js');

let src = fs.readFileSync(UPSTREAM_WIDGET, 'utf8');

function replaceExact(label, target, replacement) {
  const idx = src.indexOf(target);
  if (idx < 0) throw new Error(`[build-widget] Anchor not found: ${label}`);
  if (src.indexOf(target, idx + 1) >= 0) throw new Error(`[build-widget] Anchor matched multiple times: ${label}`);
  src = src.slice(0, idx) + replacement + src.slice(idx + target.length);
  console.log(`[build-widget] OK: ${label}`);
}

function replaceAllChecked(label, target, replacement, minCount = 1) {
  const parts = src.split(target);
  const count = parts.length - 1;
  if (count < minCount) throw new Error(`[build-widget] Anchor not found (${count} < ${minCount}): ${label}`);
  src = parts.join(replacement);
  console.log(`[build-widget] OK (${count}x): ${label}`);
}

// 1. dshwIsChatRoot: always allow Antigravity platform / forceMount
replaceExact(
  'dshwIsChatRoot Antigravity support',
  `function dshwIsChatRoot(r) {
  if (!r || !r.querySelector) return false`,
  `function dshwIsChatRoot(r) {
  if (typeof window !== 'undefined' && window.__starcatPlatform === 'antigravity') return true
  if (dshwActive && dshwActive.options && dshwActive.options.forceMount) return true
  if (!r || !r.querySelector) return false`
);

// 2. Character alt text & default sound group
replaceExact(
  'img.alt StarCat label',
  `img.alt = 'DeepSeek 余额'`,
  `img.alt = '星辉猫娘 · Antigravity 周额度'`
);

replaceExact(
  'DEFAULT_PRESS_GROUP nya',
  `var DEFAULT_PRESS_GROUP = 'duck'`,
  `var DEFAULT_PRESS_GROUP = 'nya'`
);

replaceExact(
  'roleBtnLabel default StarCat',
  `roleBtnLabel.textContent = '小鲸鱼(冬装)'`,
  `roleBtnLabel.textContent = '星辉猫娘'`
);

// 3. fmt() support percentage formatting cleanly for Antigravity quota
replaceExact(
  'fmt() percent support',
  `function fmt(balance, currency) {
  var num = Number(balance)
  var fixed = isFinite(num) ? num.toFixed(2) : '--'
  return currency === 'CNY' ? '¥ ' + fixed : currency === 'USD' ? '$ ' + fixed : fixed + ' ' + currency
}`,
  `function fmt(balance, currency) {
  var num = Number(balance)
  if (currency === '%') return (isFinite(num) ? num.toFixed(1) : '--') + '%'
  var fixed = isFinite(num) ? num.toFixed(2) : '--'
  return currency === 'CNY' ? '¥ ' + fixed : currency === 'USD' ? '$ ' + fixed : fixed + ' ' + currency
}`
);

// 4. Default bubble first modules + BUBBLE_DEFAULT_ITEMS (Weekly Quota + Merged Random Pool)
const defBubble = createDefaultBubbleConfig();
const starcatFirstModulesJson = JSON.stringify(defBubble.items[0].modules, null, 2);
const starcatDefaultItemsJson = JSON.stringify(defBubble.items, null, 2);

const firstModStart = src.indexOf('    {\n      type: "text",\n      text: "DeepSeek 余额",');
const firstModEnd = src.indexOf('  ]\n}\n\n// 普通点击与随机语句池分别保存。', firstModStart);
if (firstModStart < 0 || firstModEnd < 0) throw new Error('[build-widget] Could not locate firstModules block');
src = src.slice(0, firstModStart) + starcatFirstModulesJson.slice(1, -1) + '\n' + src.slice(firstModEnd);
console.log('[build-widget] OK: firstModules -> Antigravity Weekly Quota');

const defItemsStart = src.indexOf('var BUBBLE_DEFAULT_ITEMS = [');
const defItemsEnd = src.indexOf('\nfunction bubbleDefaultSecondModules()', defItemsStart);
if (defItemsStart < 0 || defItemsEnd < 0) throw new Error('[build-widget] Could not locate BUBBLE_DEFAULT_ITEMS block');
src = src.slice(0, defItemsStart) + 'var BUBBLE_DEFAULT_ITEMS = ' + starcatDefaultItemsJson + src.slice(defItemsEnd);
console.log('[build-widget] OK: BUBBLE_DEFAULT_ITEMS -> Weekly Quota + Merged Random Pool');

// 5. Module labels in Bubble Editor (Weekly Quota / 5h & Reset / Quota Status)
replaceAllChecked(
  'bubbleModuleSummary/Title balance label',
  `  if (m.type === 'balance') return bubbleIsModelMod(m) ? ('余额·' + ((apiModelBalanceInfo(m.modelId) || {}).name || m.modelId)) : '总余额(充值金额+赠金)'`,
  `  if (m.type === 'balance') return bubbleIsModelMod(m) ? ('余额·' + ((apiModelBalanceInfo(m.modelId) || {}).name || m.modelId)) : 'Antigravity 周额度'`,
  2
);

replaceAllChecked(
  'bubbleModuleSummary/Title today label',
  `  if (m.type === 'today') return bubbleIsModelMod(m) ? apiTodayLabel(m.modelId) : '今日已用'`,
  `  if (m.type === 'today') return bubbleIsModelMod(m) ? apiTodayLabel(m.modelId) : '5h 额度与重置'`,
  2
);

// 6. bubbleContentTokenMap: inject Antigravity quota placeholders into balance/today/peak modules
replaceExact(
  'bubbleContentTokenMap Antigravity placeholders',
  `  if (m.type === 'balance') {
    v = bubbleAmountText()
    map['balance_ds'] = v
  } else if (m.type === 'bonus') {
    // v782：赠金模块（{bonus_ds}）。取不到数 = '—'，不显示 0。
    map['bonus_ds'] = bubbleBonusText()
  } else if (m.type === 'recharge') {
    // v782：充值余额模块（{recharge_ds}）。
    map['recharge_ds'] = bubbleRechargeText()
  } else if (m.type === 'today') {
    v = (state.todayUsage !== null && state.todayUsage !== undefined ? fmt(state.todayUsage, state.todayUsageCurrency || state.currency) : '--')
    map['expense_ds'] = v
  } else if (m.type === 'session') {
    // v768：对话名模块 —— {session} = 当前对话标题（按模块的「保留长度」截断）
    map['session'] = bubbleSessionText(m)
  } else if (bubbleIsPeakCount(m)) {
    v = bubbleCountdownText()
    map['countdown'] = v
  } else {
    v = bubblePeakText(m)
    map['status'] = v
  }
  return map`,
  `  var ag = (state && state.antigravity) || null
  var tctx = (ag && ag.templateCtx) || {}
  map['weekly_pct'] = tctx.weeklyPctText != null ? tctx.weeklyPctText : (ag && ag.weeklyPct != null ? ag.weeklyPct : '--')
  map['quota_weekly'] = map['weekly_pct']
  map['five_h_pct'] = tctx.fiveHPctText != null ? tctx.fiveHPctText : (ag && ag.fiveHPct != null ? ag.fiveHPct : '--')
  map['quota_5h'] = map['five_h_pct']
  map['weekly_reset'] = tctx.weeklyReset || (ag && ag.weeklyReset) || '--'
  map['five_h_reset'] = tctx.fiveHReset || (ag && ag.fiveHReset) || '--'
  map['ctx_pct'] = tctx.ctxPctText != null ? tctx.ctxPctText : '--'
  map['tokens'] = tctx.tokensText || '0'
  map['model'] = tctx.modelLabel || (ag && ag.modelLabel) || 'Gemini'
  map['turn_weekly'] = tctx.turnWeeklyDeltaText || '0%'
  map['turn_5h'] = tctx.turnFiveHDeltaText || '0%'
  if (m.type === 'balance') {
    v = bubbleAmountText()
    map['balance_ds'] = v
  } else if (m.type === 'bonus') {
    map['bonus_ds'] = bubbleBonusText()
  } else if (m.type === 'recharge') {
    map['recharge_ds'] = bubbleRechargeText()
  } else if (m.type === 'today') {
    v = (ag && ag.today) ? ag.today : (state.todayUsage !== null && state.todayUsage !== undefined ? fmt(state.todayUsage, state.todayUsageCurrency || state.currency) : '--')
    map['expense_ds'] = v
  } else if (m.type === 'session') {
    map['session'] = bubbleSessionText(m)
  } else if (bubbleIsPeakCount(m)) {
    v = bubbleCountdownText()
    map['countdown'] = v
  } else {
    v = bubblePeakText(m)
    map['status'] = v
  }
  return map`
);

// 7. bubblePeakText & bubbleCountdownText: return Antigravity weekly status & weekly reset countdown
replaceExact(
  'bubblePeakText Antigravity status',
  `function bubblePeakText(m) {
  m = m || {}
  var st = bubblePeakStyleOf(m)`,
  `function bubblePeakText(m) {
  m = m || {}
  if (state && state.antigravity && state.antigravity.peakStatus) return String(state.antigravity.peakStatus)
  var st = bubblePeakStyleOf(m)`
);

replaceExact(
  'bubbleCountdownText Antigravity weekly reset',
  `function bubbleCountdownText() {
  var now = Math.floor(businessNow() / 1000)`,
  `function bubbleCountdownText() {
  if (state && state.antigravity && state.antigravity.peakCountdown) return String(state.antigravity.peakCountdown)
  var now = Math.floor(businessNow() / 1000)`
);

// 8. randomSentenceText: support Antigravity live placeholders ({quota_weekly}, {quota_5h}, {weekly_reset}, {five_h_reset}, {ctx_pct}, {tokens}, {model})
replaceExact(
  'randomSentenceText Antigravity placeholders',
  `  return String(text || '').replace(/\\{([a-z_]+)\\}/g,function (token,key) {
    if (!Object.prototype.hasOwnProperty.call(sources,key)) return token`,
  `  var ag = (state && state.antigravity) || null
  var tctx = (ag && ag.templateCtx) || null
  var agDirect = tctx ? {
    quota_weekly: tctx.weeklyPctText,
    weekly_pct: tctx.weeklyPctText,
    quota_5h: tctx.fiveHPctText,
    five_h_pct: tctx.fiveHPctText,
    weekly_reset: tctx.weeklyReset,
    five_h_reset: tctx.fiveHReset,
    ctx_pct: tctx.ctxPctText,
    tokens: tctx.tokensText,
    model: tctx.modelLabel,
    turn_weekly: tctx.turnWeeklyDeltaText,
    turn_5h: tctx.turnFiveHDeltaText
  } : null
  return String(text || '').replace(/\\{([a-z0-9_]+)\\}/gi,function (token,rawKey) {
    var key = String(rawKey).toLowerCase()
    if (agDirect && Object.prototype.hasOwnProperty.call(agDirect, key)) {
      var av = agDirect[key]
      return av == null ? '--' : String(av)
    }
    if (!Object.prototype.hasOwnProperty.call(sources,key)) return token`
);

// 9. refresh(): persist state.antigravity payload from balance.json
replaceExact(
  'refresh() store state.antigravity',
  `        state.balance = nb
        state.currency = nc`,
  `        state.balance = nb
        state.currency = nc
        if (data.provider === 'antigravity') {
          state.antigravity = data
        }`
);

// 10. Expose window.__starcatSetLiveExpr right after comboSetDisplayedImg + inject StarCat purple-starlight theme CSS
replaceExact(
  'comboSetDisplayedImg + StarCat live expression hook + theme CSS',
  `function comboExpressionOrder(active) {`,
  `// ===== Antigravity StarCat Live 5-Frame Expression Controller & Theme =====
var starcatLiveExpr = 'idle'
var starcatTempExprTimer = null
function starcatExprUrl(expr) {
  var rid = 'default'
  try { rid = (typeof currentRoleId !== 'undefined' && currentRoleId) ? currentRoleId : (localStorage.getItem('dshw-role') || 'default') } catch (e) {}
  if (!expr || expr === 'idle') {
    return rid && rid !== 'default' ? dshwUrl('role-image.png?id=' + encodeURIComponent(rid)) : dshwUrl('image.png?v=starcat')
  }
  return dshwUrl('role-expr.png?id=' + encodeURIComponent(rid) + '&expr=' + encodeURIComponent(expr))
}
try {
  window.__starcatSetLiveExpr = function (expr, tempMs) {
    try {
      var next = String(expr || 'idle')
      if (starcatTempExprTimer) { clearTimeout(starcatTempExprTimer); starcatTempExprTimer = null }
      if (tempMs && tempMs > 0) {
        comboSetDisplayedImg(starcatExprUrl(next), false)
        starcatTempExprTimer = setTimeout(function () {
          starcatTempExprTimer = null
          comboSetDisplayedImg(starcatExprUrl(starcatLiveExpr), false)
        }, tempMs)
      } else {
        starcatLiveExpr = next
        comboSetDisplayedImg(starcatExprUrl(next), false)
      }
    } catch (e) {}
  }
} catch (e) {}
try {
  if (typeof document !== 'undefined' && !document.getElementById('starcat-theme-style')) {
    var st = document.createElement('style')
    st.id = 'starcat-theme-style'
    st.textContent = [
      ':root { --starcat-primary:#9395eb; --starcat-accent:#d38cec; --starcat-deep:#232153; --starcat-gold:#fccf93; --starcat-rose:#e4447c; }',
      '.dshwv-bubble { border-color: rgba(147,149,235,0.68) !important; box-shadow: 0 10px 28px rgba(35,33,83,0.28), 0 0 0 1px rgba(211,140,236,0.22) !important; }',
      '.dshwv-menu, .dshwv-panel, .dshwv-modal { border-color: rgba(147,149,235,0.52) !important; }',
      '.dshwv-btn-primary, .dshwv-bubbtn-ok { background: linear-gradient(135deg, #7f82e6, #c27be0) !important; border-color: #9395eb !important; color: #ffffff !important; }',
      '.dshwv-check:checked { accent-color: #9395eb !important; }',
      'input[type="range"].dshwv-range { accent-color: #9395eb !important; }',
      '.dshwv-bubmask, .dshwv-framemask, .dshwv-resmask, .dshwv-usage-mask, .dshwv-qedit, .dshwv-modmask, .dshwv-custmenu { pointer-events: auto !important; }',
      '#dsh-whale-wrap, .dshwv-wrap { transition: margin-right .24s cubic-bezier(.22,1,.36,1); }'
    ].join('\\n')
    ;(document.head || document.documentElement).appendChild(st)
  }
} catch (e) {}

function comboExpressionOrder(active) {`
);

// 11. Trigger brief xd expression on pointerdown poke
replaceExact(
  'poke triggers xd expression',
  `try { window.dispatchEvent(new CustomEvent('dshw:body-pointerdown', { detail: { pointerId: e.pointerId } })) } catch (err) {}`,
  `try { if (typeof window.__starcatSetLiveExpr === 'function') window.__starcatSetLiveExpr('xd', 650) } catch (eXd) {}; try { window.dispatchEvent(new CustomEvent('dshw:body-pointerdown', { detail: { pointerId: e.pointerId } })) } catch (err) {}`
);

fs.writeFileSync(OUT_WIDGET, src, 'utf8');
console.log(`[build-widget] Wrote ${OUT_WIDGET} (${src.length} bytes)`);

// Verify JS syntax strictly
execFileSync(process.execPath, ['--check', OUT_WIDGET], { stdio: 'inherit' });
console.log('[build-widget] Syntax check PASSED!');
