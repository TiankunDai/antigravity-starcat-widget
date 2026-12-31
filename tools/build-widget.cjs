#!/usr/bin/env node
'use strict';

/**
 * 构建 Antigravity StarCat 版 assets/whale-widget.js（v1.0.2）
 * 基于上游 DeepSeek-Balance-Whale-Widget 的 assets/whale-widget.js 做精确、可审计的定点改造：
 *  1. 兼容 Antigravity Electron 渲染容器（forceMount / __starcatPlatform）
 *  2. 彻底隐藏「小鲸鱼记账」菜单入口、DeepSeek 峰谷时段提示、联网校时与余额变动自动刷新提示
 *  3. 将余额模块改造为星辉紫粉条形进度条（周额度主条 + 5h 额度副条 + 重置倒计时 + 低周额度玫红预警）
 *  4. 合并随机图文/GIF 池（保留经典「哦鲸鲸...」+ Observer 猫娘台词 + 全部 6 张 GIF + 实时变量），文字统一改用星辉紫色系
 *  5. 极速 6 帧表情差分切换（启动预加载 6 帧 PNG、COMBO_EXPR_XFADE_MS 240→55ms、戳一戳 xd 瞬切）
 *  6. 全面清扫用户可见界面中残留的 DSH / DeepSeek / 小鲸鱼文案（保护内部标识符、路由及「哦鲸鲸...」）
 *  7. 应用星辉猫娘紫粉星光主题色（#9395EB / #D38CEC / #232153 / #FCCF93 / #6247B8）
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

// 2. Character alt text, default sound group & default role label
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

// 3. Remove「小鲸鱼记账」menu entry & hide obsolete DeepSeek peak/clock/autoRefreshTip sections
replaceExact(
  'hide usageNavRow & usagePanel (remove 小鲸鱼记账)',
  `usageNavRow.appendChild(usageRecBtn)
menuBox.appendChild(usageNavRow)`,
  `usageNavRow.appendChild(usageRecBtn)
usageNavRow.style.display = 'none'
usagePanel.style.display = 'none'
menuBox.appendChild(usageNavRow)`
);

replaceExact(
  'hide about panel 小鲸鱼记账 row',
  `row('小鲸鱼记账', info, '小鲸鱼记账 · ' + info)`,
  `/* 已移除小鲸鱼记账行 */`
);

replaceExact(
  'hide DeepSeek peak periodTip & networkClock & autoRefreshTip in sound settings modal',
  `    card.appendChild(waitCharRow)
    var refreshTipRow = document.createElement('div')`,
  `    try {
      if (ptEnt && ptEnt.row) ptEnt.row.style.display = 'none'
      if (ptEnt && ptEnt.body) ptEnt.body.style.display = 'none'
      if (clockEnt && clockEnt.row) clockEnt.row.style.display = 'none'
      if (clockEnt && clockEnt.body) clockEnt.body.style.display = 'none'
    } catch (eHide) {}
    card.appendChild(waitCharRow)
    var refreshTipRow = document.createElement('div')`
);

replaceExact(
  'hide refreshTipRow display',
  `    waitCharRow.appendChild(refreshTipRow)`,
  `    refreshTipRow.style.display = 'none'
    waitCharRow.appendChild(refreshTipRow)`
);

// 4. fmt() support percentage formatting cleanly for Antigravity quota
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

// 5. Default bubble first modules + BUBBLE_DEFAULT_ITEMS (Bar Weekly Quota + Purple Merged Random Pool)
const defBubble = createDefaultBubbleConfig();
const starcatFirstModulesJson = JSON.stringify(defBubble.items[0].modules, null, 2);
const starcatDefaultItemsJson = JSON.stringify(defBubble.items, null, 2);

const firstModStart = src.indexOf('    {\n      type: "text",\n      text: "DeepSeek 余额",');
const firstModEnd = src.indexOf('  ]\n}\n\n// 普通点击与随机语句池分别保存。', firstModStart);
if (firstModStart < 0 || firstModEnd < 0) throw new Error('[build-widget] Could not locate firstModules block');
src = src.slice(0, firstModStart) + starcatFirstModulesJson.slice(1, -1) + '\n' + src.slice(firstModEnd);
console.log('[build-widget] OK: firstModules -> Antigravity Bar Weekly Quota');

const defItemsStart = src.indexOf('var BUBBLE_DEFAULT_ITEMS = [');
const defItemsEnd = src.indexOf('\nfunction bubbleDefaultSecondModules()', defItemsStart);
if (defItemsStart < 0 || defItemsEnd < 0) throw new Error('[build-widget] Could not locate BUBBLE_DEFAULT_ITEMS block');
src = src.slice(0, defItemsStart) + 'var BUBBLE_DEFAULT_ITEMS = ' + starcatDefaultItemsJson + src.slice(defItemsEnd);
console.log('[build-widget] OK: BUBBLE_DEFAULT_ITEMS -> Bar Quota + Purple Merged Random Pool');

// 6. Module labels in Bubble Editor
replaceAllChecked(
  'bubbleModuleSummary/Title balance label',
  `  if (m.type === 'balance') return bubbleIsModelMod(m) ? ('余额·' + ((apiModelBalanceInfo(m.modelId) || {}).name || m.modelId)) : '总余额(充值金额+赠金)'`,
  `  if (m.type === 'balance') return bubbleIsModelMod(m) ? ('额度·' + ((apiModelBalanceInfo(m.modelId) || {}).name || m.modelId)) : 'Antigravity 周额度（条形）'`,
  2
);

replaceAllChecked(
  'bubbleModuleSummary/Title today label',
  `  if (m.type === 'today') return bubbleIsModelMod(m) ? apiTodayLabel(m.modelId) : '今日已用'`,
  `  if (m.type === 'today') return bubbleIsModelMod(m) ? apiTodayLabel(m.modelId) : '5h 额度（条形）'`,
  2
);

// 7. bubbleContentTokenMap: inject Antigravity quota placeholders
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

// 8. bubblePeakText & bubbleCountdownText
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

// 9. randomSentenceText: Antigravity live placeholders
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

// 10. Bar-style Antigravity Quota Meter & Purple Random Text inside blockOf(m, rowContent)
replaceExact(
  'blockOf() bar-style Antigravity quota meter',
  `  function blockOf(m, rowContent) {
    if (m.type === 'subscription' && m.view === 'bar') {`,
  `  function starcatBuildQuotaBar(kind) {
    var ag = (state && state.antigravity) || null
    var isWeekly = kind === 'weekly'
    var pct = null
    var reset = ''
    var isLow = false
    if (ag) {
      if (isWeekly) {
        pct = (ag.weekly && typeof ag.weekly.remainingPct === 'number') ? ag.weekly.remainingPct : (typeof ag.balanceNum === 'number' ? ag.balanceNum : null)
        reset = ag.weeklyReset || (ag.weekly && ag.weekly.resetCountdown) || ''
        isLow = Boolean(ag.lowWeeklyAlert)
      } else {
        pct = (ag.fiveH && typeof ag.fiveH.remainingPct === 'number') ? ag.fiveH.remainingPct : null
        reset = ag.fiveHReset || (ag.fiveH && ag.fiveH.resetCountdown) || ''
        isLow = pct !== null && pct <= 15
      }
    }
    var fillW = pct === null ? 0 : Math.max(0, Math.min(100, pct))
    var pctText = pct === null ? '--%' : (pct.toFixed(1) + '%')
    var box = document.createElement('div')
    box.className = 'dshwv-trow starcat-qbar' + (isWeekly ? ' starcat-qbar-main' : ' starcat-qbar-sub') + (isLow ? ' is-low' : '')
    var head = document.createElement('div')
    head.className = 'starcat-qbar-head'
    var lbl = document.createElement('span')
    lbl.className = 'starcat-qbar-label'
    lbl.textContent = isWeekly ? '✦ 周额度' : '5h 额度'
    var right = document.createElement('span')
    right.className = 'starcat-qbar-right'
    var num = document.createElement('span')
    num.className = 'starcat-qbar-pct'
    num.textContent = pctText
    right.appendChild(num)
    if (reset && reset !== '--' && reset !== '待同步') {
      var rst = document.createElement('span')
      rst.className = 'starcat-qbar-reset'
      rst.textContent = reset
      right.appendChild(rst)
    }
    head.appendChild(lbl)
    head.appendChild(right)
    var track = document.createElement('div')
    track.className = 'starcat-qbar-track'
    var fill = document.createElement('div')
    fill.className = 'starcat-qbar-fill'
    fill.style.width = fillW + '%'
    track.appendChild(fill)
    box.appendChild(head)
    box.appendChild(track)
    return box
  }
  function blockOf(m, rowContent) {
    if ((m.type === 'balance' || m.type === 'today') && !bubbleIsModelMod(m) && m.view !== 'text') {
      var qbar = starcatBuildQuotaBar(m.type === 'balance' ? 'weekly' : 'fiveH')
      return { el: qbar, tx: qbar, mod: m, meter: true }
    }
    if (m.type === 'subscription' && m.view === 'bar') {`
);

replaceExact(
  'blockOf() default purple text for random pool',
  `    } else if (fColor) {
      row.style.color = fColor
    }`,
  `    } else if (fColor) {
      row.style.color = fColor
    } else if (m.type === 'random' || m.type === 'text') {
      row.style.color = '#6247b8'
    }`
);

// 11. refresh(): persist state.antigravity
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

// 12. Fast expression switching (240ms -> 55ms, +80ms -> +20ms)
replaceExact(
  'COMBO_EXPR_XFADE_MS fast 55ms',
  `var COMBO_EXPR_XFADE_MS = 240`,
  `var COMBO_EXPR_XFADE_MS = 55`
);

replaceExact(
  'comboXfade cleanup timer fast +20ms',
  `      }, COMBO_EXPR_XFADE_MS + 80)`,
  `      }, COMBO_EXPR_XFADE_MS + 20)`
);

// 13. Expose window.__starcatSetLiveExpr + preload all 6 frames + StarCat purple theme & quota bar CSS
replaceExact(
  'comboSetDisplayedImg + StarCat fast 6-frame controller + theme & bar CSS',
  `function comboExpressionOrder(active) {`,
  `// ===== Antigravity StarCat Fast 6-Frame Expression Controller, Preloader & Theme =====
var starcatLiveExpr = 'idle'
var starcatTempExprTimer = null
function starcatExprUrl(expr) {
  var rid = 'default'
  try { rid = (typeof currentRoleId !== 'undefined' && currentRoleId) ? currentRoleId : (localStorage.getItem('dshw-role') || 'default') } catch (e) {}
  if (!expr || expr === 'idle') {
    return rid && rid !== 'default' ? dshwUrl('role-image.png?id=' + encodeURIComponent(rid)) : dshwUrl('image.png?v=starcat')
  }
  return dshwUrl('role-expr.png?id=' + encodeURIComponent(rid) + '&key=' + encodeURIComponent(expr))
}
// Preload all 6 StarCat expressions into browser memory for zero-lag switching
try {
  var _scPreload = []
  ;['idle', 'bubble', 'eat', 'xd', 'grin', 'wait'].forEach(function (k) {
    try {
      var im = new Image()
      im.src = starcatExprUrl(k)
      _scPreload.push(im)
    } catch (eP) {}
  })
  window.__starcatPreloadedFrames = _scPreload
} catch (ePre) {}
try {
  window.__starcatSetLiveExpr = function (expr, tempMs, instant) {
    try {
      var next = String(expr || 'idle')
      var useInstant = instant === true
      if (starcatTempExprTimer) { clearTimeout(starcatTempExprTimer); starcatTempExprTimer = null }
      if (tempMs && tempMs > 0) {
        comboSetDisplayedImg(starcatExprUrl(next), useInstant)
        starcatTempExprTimer = setTimeout(function () {
          starcatTempExprTimer = null
          comboSetDisplayedImg(starcatExprUrl(starcatLiveExpr), false)
        }, tempMs)
      } else {
        starcatLiveExpr = next
        comboSetDisplayedImg(starcatExprUrl(next), useInstant)
      }
    } catch (e) {}
  }
} catch (e) {}
try {
  if (typeof document !== 'undefined' && !document.getElementById('starcat-theme-style')) {
    var st = document.createElement('style')
    st.id = 'starcat-theme-style'
    st.textContent = [
      ':root { --starcat-primary:#9395eb; --starcat-accent:#d38cec; --starcat-deep:#232153; --starcat-purple:#6247b8; --starcat-gold:#fccf93; --starcat-rose:#e4447c; }',
      '.dshwv-bubble { border-color: rgba(147,149,235,0.72) !important; box-shadow: 0 10px 28px rgba(35,33,83,0.28), 0 0 0 1px rgba(211,140,236,0.24) !important; color: #6247b8 !important; }',
      '.dshwv-trow { color: #6247b8; }',
      '.starcat-qbar { display:flex; flex-direction:column; gap:calc(var(--dshw-u) * 8); width:calc(var(--dshw-u) * 440); max-width:100%; padding:calc(var(--dshw-u) * 4) calc(var(--dshw-u) * 6); text-align:left; }',
      '.starcat-qbar-head { display:flex; align-items:baseline; justify-content:space-between; gap:calc(var(--dshw-u) * 10); line-height:1.15; }',
      '.starcat-qbar-label { font-weight:800; color:#5b46b2; font-size:calc(var(--dshw-u) * 32); letter-spacing:0.01em; }',
      '.starcat-qbar-sub .starcat-qbar-label { font-weight:700; color:#7c5ce0; font-size:calc(var(--dshw-u) * 25); }',
      '.starcat-qbar-right { display:flex; align-items:baseline; gap:calc(var(--dshw-u) * 8); }',
      '.starcat-qbar-pct { font-weight:900; font-variant-numeric:tabular-nums; color:#5a3ec8; font-size:calc(var(--dshw-u) * 36); }',
      '.starcat-qbar-sub .starcat-qbar-pct { font-weight:800; color:#7c5ce0; font-size:calc(var(--dshw-u) * 27); }',
      '.starcat-qbar.is-low .starcat-qbar-pct { color:#e4447c; }',
      '.starcat-qbar-reset { font-weight:600; color:#9a89cf; font-size:calc(var(--dshw-u) * 21); }',
      '.starcat-qbar-track { width:100%; height:calc(var(--dshw-u) * 18); background:rgba(147,149,235,0.22); border-radius:999px; overflow:hidden; box-shadow:inset 0 1px 2px rgba(35,33,83,0.12); }',
      '.starcat-qbar-sub .starcat-qbar-track { height:calc(var(--dshw-u) * 13); }',
      '.starcat-qbar-fill { height:100%; border-radius:999px; background:linear-gradient(90deg,#7c7fe8 0%,#b87ee8 62%,#f4ba8c 100%); transition:width .25s ease; }',
      '.starcat-qbar-sub .starcat-qbar-fill { background:linear-gradient(90deg,#8b8ef0 0%,#d38cec 100%); }',
      '.starcat-qbar.is-low .starcat-qbar-fill { background:linear-gradient(90deg,#e4447c 0%,#ff7aa8 100%); }',
      '.dshwv-menu, .dshwv-panel, .dshwv-modal, .dshwv-bubcard { border-color: rgba(147,149,235,0.55) !important; }',
      '.dshwv-bubtitle, .dshwv-menu-title { color: #5b46b2 !important; }',
      '.dshwv-btn-primary, .dshwv-bubbtn-ok { background: linear-gradient(135deg, #7f82e6, #c27be0) !important; border-color: #9395eb !important; color: #ffffff !important; }',
      '.dshwv-check:checked { accent-color: #7c5ce0 !important; }',
      'input[type="range"].dshwv-range { accent-color: #7c5ce0 !important; }',
      '.dshwv-bubmask, .dshwv-framemask, .dshwv-resmask, .dshwv-usage-mask, .dshwv-qedit, .dshwv-modmask, .dshwv-custmenu { pointer-events: auto !important; }',
      '#dsh-whale-wrap, .dshwv-wrap { transition: margin-right .2s cubic-bezier(.22,1,.36,1); }'
    ].join('\\n')
    ;(document.head || document.documentElement).appendChild(st)
  }
} catch (e) {}

function comboExpressionOrder(active) {`
);

// 14. Trigger INSTANT xd expression on pointerdown poke
replaceExact(
  'poke triggers instant xd expression',
  `try { window.dispatchEvent(new CustomEvent('dshw:body-pointerdown', { detail: { pointerId: e.pointerId } })) } catch (err) {}`,
  `try { if (typeof window.__starcatSetLiveExpr === 'function') window.__starcatSetLiveExpr('xd', 360, true) } catch (eXd) {}; try { window.dispatchEvent(new CustomEvent('dshw:body-pointerdown', { detail: { pointerId: e.pointerId } })) } catch (err) {}`
);

// 15. Clean remaining user-facing DSH / DeepSeek / 小鲸鱼 copy safely (only inside string literals containing CJK, preserving 哦鲸鲸 & internal IDs)
const copyReplacements = [
  ['请将桌宠拖回 DSH 后，在 DSH 内修改', '请将桌宠拖回 Antigravity 后，在 Antigravity 内修改'],
  ['拖回 DSH', '拖回 Antigravity'],
  ['打开 DSH 后', '打开 Antigravity 后'],
  ['打开dsh后', '打开 Antigravity 后'],
  ['DSH 界面', 'Antigravity 界面'],
  ['DSH 页面', 'Antigravity 页面'],
  ['DSH 对话', 'Antigravity 对话'],
  ['DSH 窗口', 'Antigravity 窗口'],
  ['DSH 侧边栏', 'Antigravity 侧边栏'],
  ['DSH 主菜单', 'Antigravity 挂件菜单'],
  ['DSH 官方', 'Antigravity'],
  ['DSH 内', 'Antigravity 内'],
  ['离开 DSH', '离开 Antigravity'],
  ['重启 DSH', '重启 Antigravity'],
  ['小鲸鱼(冬装)', '星辉猫娘'],
  ['小鲸鱼余额挂件', '星辉猫娘额度挂件'],
  ['小鲸鱼挂件', '星辉猫娘挂件'],
  ['右键/长按小鲸鱼', '右键/长按星辉猫娘'],
  ['长按小鲸鱼', '长按星辉猫娘'],
  ['右键小鲸鱼', '右键星辉猫娘'],
  ['拖动小鲸鱼', '拖动星辉猫娘'],
  ['按住小鲸鱼', '按住星辉猫娘'],
  ['点击小鲸鱼', '点击星辉猫娘'],
  ['小鲸鱼', '星辉猫娘'],
  ['DeepSeek 余额', 'Antigravity 周额度'],
  ['DeepSeek余额', 'Antigravity 周额度'],
  ['DeepSeek 账户', 'Antigravity 账号'],
  ['DeepSeek 官方', 'Antigravity'],
  ['余额预警', '周额度预警'],
  ['点角色（鲸鱼）', '点角色（星辉猫娘）'],
  ['#203170', '#5b46b2']
];

let totalCopyCount = 0;
for (const [from, to] of copyReplacements) {
  const parts = src.split(from);
  if (parts.length > 1) {
    totalCopyCount += parts.length - 1;
    src = parts.join(to);
  }
}
console.log(`[build-widget] OK: cleaned ${totalCopyCount} DSH/DeepSeek/Whale/blue UI occurrences (preserved 哦鲸鲸...)`);

// Guard: verify classic 哦鲸鲸... is still intact!
if (!src.includes('哦鲸鲸...')) {
  throw new Error('[build-widget] Safety guard failed: 哦鲸鲸... was accidentally removed!');
}

fs.writeFileSync(OUT_WIDGET, src, 'utf8');
console.log(`[build-widget] Wrote ${OUT_WIDGET} (${src.length} bytes)`);

// Verify JS syntax strictly
execFileSync(process.execPath, ['--check', OUT_WIDGET], { stdio: 'inherit' });
console.log('[build-widget] Syntax check PASSED!');
