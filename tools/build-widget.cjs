#!/usr/bin/env node
'use strict';

/**
 * 构建 Antigravity StarCat 版 assets/whale-widget.js（v1.1.3）
 * 已全面吸收 Kimi K3.1 Pro 独立代码复核意见：
 *  - P1-6: 统一表情仲裁（comboExprApply 与 __starcatSetLiveExpr 不再互相覆写闪回 idle）
 *  - P1-11: refresh() 严格判空 totalBalance，断线/缓存陈旧绝不转成 0 触发误报
 *  - P1-12: 替换 usageRemindDefaultLines 中的 DeepSeek 充值链接与旧文案
 *  - P1-14: 进度条支持 --sc-fw 字重、box-sizing:border-box、窄栏截断省略与全文字跑马灯
 *  - P1-15: 清扫桌面返回按钮、关于页（DSH/记账/DeepSeek 仓库链接）与泡泡模块调色板（去除赠金/充值/峰谷/订阅）
 *  - P2-8: 角色切换时重预加载 6 帧，dispose 时清理临时帧计时器
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createDefaultBubbleConfig } = require('../src/merged-quotes.cjs');

const UPSTREAM_WIDGET = process.argv[2] || process.env.STARCAT_UPSTREAM_WIDGET ||
  'C:/Users/tkdai/.gemini/antigravity/brain/de21b869-9cb0-4b37-ba68-128aa093901e/scratch/refs/whale/assets/whale-widget.js';
const OUT_WIDGET = path.resolve(__dirname, '..', 'assets', 'whale-widget.js');

if (!fs.existsSync(UPSTREAM_WIDGET)) {
  console.error(`[build-widget] Upstream whale-widget.js not found: ${UPSTREAM_WIDGET}`);
  console.error('Usage: node tools/build-widget.cjs <path/to/upstream/assets/whale-widget.js>');
  process.exit(1);
}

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

// 2. Character alt text, default sound group, default role label & desktop back button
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

replaceExact(
  'desktopHomeBtn Antigravity copy (P1-15)',
  `  desktopHomeBtn.textContent = '↩ 回到 DSH'
  desktopHomeBtn.title = '将挂件移回 DSH 输入框上方'`,
  `  desktopHomeBtn.textContent = '↩ 回到 Antigravity'
  desktopHomeBtn.title = '将挂件移回 Antigravity 窗口内'`
);

// 3. Remove「小鲸鱼记账」menu entry & clean about panel / sound settings modal (P1-15)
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
  'about panel Antigravity runtime & diagnostics & repo links (P1-15)',
  `  row('DSH 版本', dshVer || '未知', 'DSH: ' + (dshVer || 'unknown') + (r.profile ? ' · profile ' + r.profile : '') + ' · 数据目录 ' + (r.dataHome || '?') +
    ' · 来源: ' + (aboutBootVersion() ? '页面 __DSH_BOOT__' : '宿主读取'))`,
  `  row('宿主平台', 'Google Antigravity', '平台: Google Antigravity · 数据目录 ' + (d.dataDir || r.dataHome || '?'))`
);

replaceExact(
  'about panel remove ledger section & replace repo URLs (P1-15)',
  `  secStart('记账与诊断')
  if (d.ledger && d.ledger.error) row('记账', '读取失败', '记账: 读取失败 ' + d.ledger.error, 'dshwv-about-bad')
  else if (d.ledger) {
    var lg = []
    lg.push(d.ledger.days + ' 天')
    if (d.ledger.lastObservedAt) lg.push('观测 ' + aboutShortTime(d.ledger.lastObservedAt))
    if (d.ledger.todayPartial) lg.push('今日部分数据')
    if (d.ledger.needsReview) lg.push('有待核对')
    row('记账', lg.join(' · '), '记账: 已记录 ' + d.ledger.days + ' 天 · 最近观测 ' + aboutFmtTime(d.ledger.lastObservedAt) +
      (d.ledger.todayPartial ? ' · 今日为部分数据' : ' · 今日完整') + (d.ledger.needsReview ? ' · 有待核对调整' : ' · 无待核对'),
      d.ledger.todayPartial || d.ledger.needsReview ? 'dshwv-about-bad' : '')
  } else row('记账', '不可用', '记账: 不可用')
  if (d.balance) {
    row('余额取数', (d.balance.ok ? '成功' : '失败') + (d.balance.ms != null ? ' · ' + d.balance.ms + ' ms' : '') + (d.balance.at ? ' · ' + aboutShortTime(d.balance.at) : ''),
      '余额取数: ' + (d.balance.ok ? '成功' : '失败') + ' · ' + (d.balance.ms != null ? d.balance.ms + ' ms' : '耗时未知') + ' · ' + aboutFmtTime(d.balance.at) + (d.balance.error ? (' · ' + d.balance.error) : ''),
      d.balance.ok ? 'dshwv-about-ok' : 'dshwv-about-bad')
    if (d.balance.error) row('余额失败原因', String(d.balance.error).slice(0, 22) + (String(d.balance.error).length > 22 ? '…' : ''), '余额失败原因: ' + d.balance.error, 'dshwv-about-bad')
  } else row('余额取数', '本次会话尚未取过', '余额取数: 本次会话尚未取过（点一次鲸鱼会触发）')`,
  `  secStart('诊断与遥测')
  row('额度遥测', (state && state.antigravity && state.antigravity.connected) ? '已连接' : '等待同步',
    'Antigravity Language Server 遥测状态',
    (state && state.antigravity && state.antigravity.connected) ? 'dshwv-about-ok' : '')`
);

replaceExact(
  'about panel MOD row safe name fallback (P1-5)',
  `      row(m.name.replace('（Bongo 双手）',''),status,m.name + ' · ' + status,`,
  `      var modLabel = String(m.name || m.id || '')
      row(modLabel.replace('（Bongo 双手）',''),status,modLabel + ' · ' + status,`
);

replaceExact(
  'usageAlertBudgetEditor Antigravity percent-only trigger row (P2-2)',
  `      gNum.appendChild(qLabel(isAlert ? '余额 ≤ ' : '今日已用 ≥ '))
      gNum.appendChild(numInp)
      var wallet = apiModelById(modelId || 'deepseek')
      var currency = thresholdCurrency(cfg, wallet)
      var choices = [['CNY','¥ 人民币'],['USD','$ 美元']]
      if (currency !== 'CNY' && currency !== 'USD') choices.push([currency,currency])
      var unitSelect = apiSelectEl(choices,currency)
      unitSelect.style.flex = '0 0 92px'
      unitSelect.setAttribute('aria-label','提醒阈值币种')
      gNum.appendChild(unitSelect)
      var fx = segCond()
      fx.appendChild(qLabel('美元汇率'))`,
  `      gNum.appendChild(qLabel(isAlert ? '周额度剩余 ≤ ' : '今日已用 ≥ '))
      gNum.appendChild(numInp)
      var wallet = apiModelById(modelId || 'deepseek')
      var currency = '%'
      var choices = [['%','%']]
      var unitSelect = apiSelectEl(choices,currency)
      unitSelect.style.display = 'none'
      unitSelect.setAttribute('aria-label','提醒阈值单位')
      gNum.appendChild(unitSelect)
      gNum.appendChild(qLabel('%'))
      var fx = segCond()
      fx.style.display = 'none'
      fx.appendChild(qLabel('美元汇率'))`
);

replaceExact(
  'about panel client kind clean Antigravity copy',
  `  if (kind === 'web') return short ? '网页端' : '网页端（dsh web / 浏览器）'`,
  `  if (kind === 'web') return short ? 'Antigravity 内嵌' : 'Antigravity 内嵌 / 浏览器'`
);

replaceExact(
  'aboutDiagText clean Antigravity diagnostic text',
  `    L.push('环境: ' + (r.platform || '?') + '/' + (r.arch || '?') + ' node ' + (r.node || '?') + ' · dsh ' + (r.dsh || '?') + ' · 已运行 ' + aboutFmtUptime(r.uptimeSec))
    L.push('数据目录: ' + (r.dataHome || '?'))
    ;(d && d.data || []).forEach(function (f) {
      L.push('数据·' + f.label + ': ' + (f.found ? (f.path + ' · ' + aboutFmtBytes(f.bytes) + ' · ' + aboutFmtTime(f.mtime)) : '未找到'))
    })
    if (d && d.ledger) L.push('记账: ' + (d.ledger.error ? ('读取失败 ' + d.ledger.error) : ('已记 ' + d.ledger.days + ' 天 · 最近观测 ' + aboutFmtTime(d.ledger.lastObservedAt) + (d.ledger.todayPartial ? ' · 今日为部分数据' : '') + (d.ledger.needsReview ? ' · 有待核对调整' : ''))))
    if (d && d.balance) L.push('余额取数: ' + (d.balance.ok ? '成功' : '失败') + ' · ' + (d.balance.ms != null ? d.balance.ms + ' ms' : '') + ' · ' + aboutFmtTime(d.balance.at) + (d.balance.error ? (' · ' + d.balance.error) : ''))
    else L.push('余额取数: 本次会话尚未取过')`,
  `    L.push('环境: ' + (r.platform || '?') + '/' + (r.arch || '?') + ' node ' + (r.node || '?') + ' · Antigravity · 已运行 ' + aboutFmtUptime(r.uptimeSec))
    L.push('数据目录: ' + (r.dataHome || '?'))
    ;(d && d.data || []).forEach(function (f) {
      L.push('数据·' + f.label + ': ' + (f.found ? (f.path + ' · ' + aboutFmtBytes(f.bytes) + ' · ' + aboutFmtTime(f.mtime)) : '未找到'))
    })
    L.push('额度遥测: ' + ((state && state.antigravity && state.antigravity.connected) ? '已连接' : '等待同步'))`
);

replaceExact(
  'about panel check update tooltip clean Antigravity copy',
  `  actRow('检查更新', aboutLastUpdate || '检查中…',
    '点击重新检查 npm 上的最新版本（五个源并行：npmmirror / jsdelivr / unpkg / npmjs / npm-cli）',`,
  `  actRow('检查更新', aboutLastUpdate || '检查中…',
    '点击重新核对当前插件版本信息',`
);

replaceExact(
  'about panel repository links -> TiankunDai/antigravity-starcat-widget',
  `  btn('仓库', function () { aboutOpenLink('https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget') })
  btn('更新日志', function () { aboutOpenLink('https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/releases') })`,
  `  btn('仓库', function () { aboutOpenLink('https://github.com/TiankunDai/antigravity-starcat-widget') })
  btn('更新日志', function () { aboutOpenLink('https://github.com/TiankunDai/antigravity-starcat-widget/commits/main') })`
);

replaceExact(
  'sound settings modal header close button',
  `    var title = document.createElement('div')
    title.className = 'dshwv-bubtitle'
    title.textContent = '提示与音效设置'
    card.appendChild(title)`,
  `    var sndHead = document.createElement('div')
    sndHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px'
    var title = document.createElement('div')
    title.className = 'dshwv-bubtitle'
    title.style.margin = '0'
    title.textContent = '提示与音效设置'
    var sndCloseX = document.createElement('button')
    sndCloseX.type = 'button'
    sndCloseX.className = 'dshwv-resclose'
    sndCloseX.textContent = '✕'
    sndCloseX.title = '关闭'
    sndCloseX.addEventListener('click', function () { cleanup(true) })
    sndHead.appendChild(title)
    sndHead.appendChild(sndCloseX)
    card.appendChild(sndHead)`
);

replaceExact(
  'openAudioGroupEditor auto-closes open audio dropdowns',
  `function openAudioGroupEditor(group) {
  editingAudioGroupId = group && group.id ? group.id : null`,
  `function openAudioGroupEditor(group) {
  try { closeAudioGroupPanel() } catch (eDrop0) {}
  try { dshwCustSelClose() } catch (eDrop1) {}
  editingAudioGroupId = group && group.id ? group.id : null`
);

replaceExact(
  'usageEditorIntroText & usageEditorPlaceholders clean Antigravity copy',
  `function usageEditorIntroText(key) {
  var intro = {
    alert: '余额 ≤ 设定阈值时显示余额预警泡泡。触发条件在下方设置。',
    budget: '今日已用 ≥ 预算阈值时显示今日预算泡泡。触发条件在下方设置。',
    cost: '每轮对话结束后，泡泡会显示这一轮的消耗。',
    question: 'DSH 等待你回答提问时显示此泡泡。',
    approval: 'DSH 等待你批准授权时显示此泡泡。',
    periodSwitch: '峰谷时段切换时显示此泡泡。',
    periodAdvance: '距离下一次时段切换还剩设定的分钟数时显示此泡泡。',
    periodOpen: '每次打开 DSH 后，时段提示泡泡只显示一次。'
  }
  return (intro[key] || '编辑此提示的泡泡内容。') + '从可选模块中添加内容，拖动模块即可排序或并排显示。'
}
function usageEditorPlaceholders(key, local) {
  if (key === 'alert') return [{ token: '{below}', desc: '余额阈值' }, { token: '{currency}', desc: '金额的币种符号' }]
  if (key === 'budget') return [{ token: '{amount}', desc: '预算阈值' }, { token: '{currency}', desc: '金额的币种符号' }]
  if (key === 'cost') return [{ token: '{cost}', desc: local ? '本轮估算节省金额（不含币种）' : '本轮消耗金额（不含币种）' }, { token: '{currency}', desc: '金额的币种符号' }]
  if (key === 'question' || key === 'approval') {
    return [{ token: '{session}', desc: '当前对话名（保留前 12 字符，读取失败时显示「当前对话」）' }]
  }
  if (key === 'periodSwitch') return [{ token: '{period}', desc: '当前时段（高峰 / 空闲）' }]
  if (key === 'periodAdvance') {
    return [
      { token: '{period}', desc: '下一时段（高峰 / 空闲）' },
      { token: '{minutes}', desc: '提前分钟数' },
    ]
  }
  if (key === 'periodOpen') return [{ token: '{period}', desc: '当前时段（高峰 / 空闲）' }]
  return []
}`,
  `function usageEditorIntroText(key) {
  var intro = {
    alert: 'Antigravity 周额度 ≤ 设定阈值时显示预警泡泡。',
    cost: '每轮对话结束后，泡泡会显示当前周额度、5h 额度与本轮消耗。',
    question: 'Antigravity 等待你回答提问时显示此泡泡。',
    approval: 'Antigravity 等待你批准操作或命令时显示此泡泡。'
  }
  return (intro[key] || '编辑此提示的泡泡内容。') + '从可选模块中添加内容，拖动模块即可排序或并排显示。'
}
function usageEditorPlaceholders(key, local) {
  if (key === 'alert') return [
    { token: '{below}', desc: '周额度预警阈值（%）' },
    { token: '{weekly_pct}', desc: '当前周额度剩余百分比' },
    { token: '{weekly_reset}', desc: '周额度重置倒计时' }
  ]
  if (key === 'cost') return [
    { token: '{weekly_pct}', desc: '周额度剩余百分比' },
    { token: '{five_h_pct}', desc: '5h 额度剩余百分比' },
    { token: '{turn_weekly}', desc: '本轮周额度变化（如 -0.2%）' },
    { token: '{turn_5h}', desc: '本轮 5h 额度变化' },
    { token: '{model}', desc: '当前模型名称' },
    { token: '{ctx_pct}', desc: '当前上下文占比（%）' }
  ]
  if (key === 'question' || key === 'approval') {
    return [{ token: '{session}', desc: '当前对话名（保留前 12 字符，读取失败时显示「当前对话」）' }]
  }
  return []
}`
);

replaceExact(
  'usageEditorHelp remove 记账 & 钱包币种 note',
  `  if (key === 'cost') {
    var note = document.createElement('div')
    note.style.cssText = 'margin-top:6px;color:#465f91'
    note.textContent = local
      ? '用 {currency} {cost} 显示节省金额。「token以及用量」里的 {turn_amount} 显示本轮记账金额，含币种。'
      : '{cost} 在可换算时跟随钱包币种。「token以及用量」里的 {turn_amount} 保留原记账币种，自带币种符号。'
    help.appendChild(note)
  }`,
  `  if (key === 'cost') {
    var note = document.createElement('div')
    note.style.cssText = 'margin-top:6px;color:#5b46b2'
    note.textContent = '周额度与 5h 额度均来自 Antigravity 本地遥测；留空模块文案将使用默认条形进度展示。'
    help.appendChild(note)
  }`
);

replaceExact(
  'COMBO_AUDIO_ROWS remove dead DeepSeek periodSwitch/periodAdvance',
  `var COMBO_AUDIO_ROWS = [
  { key: 'press', label: '按压 / 松开' },
  { key: 'turnCost', label: '每轮消耗 / 任务结束' },
  { key: 'question', label: '提问提示' },
  { key: 'approval', label: '授权提示' },
  // v0.25（用户要求补全「时段切换提示」）：角色独立音效与全局「提示与音效设置」对齐，切换/提前各自一行
  { key: 'periodSwitch', label: '时段切换提示' },
  { key: 'periodAdvance', label: '提前提示' }
]`,
  `var COMBO_AUDIO_ROWS = [
  { key: 'press', label: '按压 / 松开' },
  { key: 'turnCost', label: '每轮消耗 / 任务结束' },
  { key: 'question', label: '提问提示' },
  { key: 'approval', label: '授权提示' }
]`
);

replaceExact(
  'COMBO_STATE_ROWS rename 余额提醒 -> 周额度预警 & remove 时段切换提示',
  `  { key: 'alert', label: '余额提醒' },
  { key: 'period', label: '时段切换提示' },`,
  `  { key: 'alert', label: '周额度预警' },`
);

replaceExact(
  'moduleTypeName clean Antigravity labels',
  `function moduleTypeName(t, m) {
  if (t === 'balance') return '总余额(充值金额+赠金)'
  // v782：赠金 / 充值余额两个数值模块的类型名（v787 改显示文案）
  if (t === 'bonus') return '赠金'
  if (t === 'recharge') return '充值余额'
  if (t === 'today') return '今日已用'`,
  `function moduleTypeName(t, m) {
  if (t === 'balance') return 'Antigravity 周额度（条形）'
  if (t === 'bonus') return '周额度'
  if (t === 'recharge') return '周额度'
  if (t === 'today') return '5h 额度（条形）'`
);

replaceExact(
  'tplRow placeholder & title Antigravity quota placeholders',
  `    inp.placeholder = isModelPlan ? '例: {plan} 额度 · {plan_reset} 刷新时间' : (isModelQuota ? '例: 额度 {quota} · 剩 {quota_left}' : (isModelBal ? '例: {balance} 或 今日 {today}' : (m.type === 'balance' ? '例: {balance_ds}' : (m.type === 'bonus' ? '例: {bonus_ds} 或 赠金 {bonus_ds}' : (m.type === 'recharge' ? '例: {recharge_ds} 或 余额 {recharge_ds}' : (m.type === 'today' ? '例: 今日已用 {expense_ds}' : (m.type === 'session' ? '例: {session} 或 当前对话 {session}' : (bubblePeakIsNext(m) ? '例: 下一时段 {status}' : (bubbleIsPeakCount(m) ? '例: 距空闲 {countdown}' : '例: 当前 {status}')))))))))
    inp.title = '可用占位符(英文): ' + (isModelPlan ? '{plan} 额度 / {plan_left} 剩余 / {plan_reset} 刷新时间（多窗口时随「显示样式」所选窗口变化）' : (isModelQuota ? '{quota} / {quota_used} / {quota_left} / {quota_total} / {quota_reset}' : (isModelBal ? '{balance} / {today}' : (m.type === 'peak' || m.type === 'nextpeak' ? (bubblePeakIsNext(m) ? '{status}' : '{status} / {countdown}') : (m.type === 'balance' ? '{balance_ds}' : (m.type === 'bonus' ? '{bonus_ds}' : (m.type === 'recharge' ? '{recharge_ds}' : (m.type === 'today' ? '{expense_ds}' : (m.type === 'session' ? '{session} 当前对话名（按「保留长度」截断）' : '{expense_ds}')))))))))`,
  `    inp.placeholder = m.type === 'balance' ? '例: ✦ 周额度（可写 {weekly_pct}%）' : (m.type === 'today' ? '例: 5h 额度（可写 {five_h_pct}%）' : (m.type === 'session' ? '例: {session} 或 当前对话 {session}' : '例: {model} · {weekly_pct}%'))
    inp.title = '可用占位符: ' + (m.type === 'balance' ? '{weekly_pct} / {weekly_reset} / {model} / {turn_weekly}' : (m.type === 'today' ? '{five_h_pct} / {five_h_reset} / {turn_5h} / {model}' : (m.type === 'session' ? '{session} 当前对话名' : '{weekly_pct} / {five_h_pct} / {model}')))`
);

replaceExact(
  'module editor hintOf Antigravity placeholders',
  `      if (m.type === 'balance') return '例: {balance_ds}'
      if (m.type === 'bonus') return '例: {bonus_ds} 或 赠金 {bonus_ds}'
      if (m.type === 'recharge') return '例: {recharge_ds} 或 余额 {recharge_ds}'
      if (m.type === 'today') return '例: 今日已用 {expense_ds}'`,
  `      if (m.type === 'balance') return '例: ✦ 周额度（可写 {weekly_pct}%）'
      if (m.type === 'bonus') return '例: ✦ 周额度'
      if (m.type === 'recharge') return '例: ✦ 周额度'
      if (m.type === 'today') return '例: 5h 额度（可写 {five_h_pct}%）'`
);

replaceExact(
  'bubbleTplHelpItems Antigravity placeholders',
  `  if (m.type === 'balance') add('balance_ds', '总余额(充值金额+赠金)')
  if (m.type === 'bonus') add('bonus_ds', '赠金余额（未过期的赠送余额；取不到显示 —）')
  if (m.type === 'recharge') add('recharge_ds', '充值余额（不含赠金；取不到显示 —）')
  else if (m.type === 'today') add('expense_ds', '今日已用金额')`,
  `  if (m.type === 'balance') {
    add('weekly_pct', 'Antigravity 周额度剩余百分比（不含 %）')
    add('weekly_reset', '周额度重置倒计时（如 6d11h）')
    add('turn_weekly', '本轮周额度变化（如 -0.2%）')
    add('model', '当前模型名称')
  } else if (m.type === 'today') {
    add('five_h_pct', 'Antigravity 5h 额度剩余百分比（不含 %）')
    add('five_h_reset', '5h 额度重置倒计时（如 3h30m）')
    add('turn_5h', '本轮 5h 额度变化')
    add('ctx_pct', '当前上下文占用百分比')
    add('model', '当前模型名称')
  }`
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

// 4. Clean usageRemindDefaultLines (remove DeepSeek top_up link: P1-12)
replaceExact(
  'usageRemindDefaultLines remove DeepSeek top_up link (P1-12)',
  `      { type: 'text', text: '老大~你的DS余额', size: 5, bold: true },
      { type: 'text', text: '已经不足', size: 5, bold: true, row: 2 },
      { type: 'text', text: '{currency}{below}', size: 5, bold: true, rgb: 'rouge', color: '', bgRgb: '', bg: '', row: 2 },
      { type: 'text', text: '啦~', size: 5, bold: true, row: 2 },
      { type: 'image', imgId: 'bimg_money1', size: 6, imgScale: 0.4 },
      { type: 'link', text: '>> 喂 点 米 <<', url: 'https://platform.deepseek.com/top_up', size: 1, color: '#ffffff', rgb: '', bgRgb: 'indigo', bg: '', bold: true, ul: false },`,
  `      { type: 'text', text: '老大~ 你的 Antigravity 周额度', size: 5, bold: true },
      { type: 'text', text: '已低于 {below}% 啦~', size: 5, bold: true, rgb: 'rouge', color: '', bgRgb: '', bg: '', row: 2 },
      { type: 'image', imgId: 'bimg_money1', size: 6, imgScale: 0.4 },`
);

// 5. Clean bubble module palette whitelist (remove bonus/recharge/peak/nextpeak/subscription: P1-15)
replaceExact(
  'renderBubblePal Antigravity clean module whitelist (P1-15)',
  `  var defs = [
    { key: 'text', label: '文本', cb: function () { bubbleModuleAdd({ type: 'text', text: '新内容', size: 6, bold: true }) } },
    { key: 'balance', label: '总余额(充值金额+赠金)', pin: true, cb: function () { bubbleModuleAdd({ type: 'balance', size: 11, tpl: '{balance_ds}' }) } },
    // v782：把「总余额」拆出的两个分量各自做成模块 —— 赠金（未过期赠送余额）与充值余额。
    //   ⚠️ 上面那条 \`balance\` / \`{balance_ds}\` 的**代码名字与行为一律不动**（历史泡泡与已保存的模块里
    //   存的是 type/tpl 字面量，改代码名会让老内容显示不出来）；v787 只按用户要求改了**显示文案**。
    { key: 'bonus', label: '赠金', pin: true, cb: function () { bubbleModuleAdd({ type: 'bonus', size: 11, tpl: '{bonus_ds}' }) } },
    { key: 'recharge', label: '充值余额', pin: true, cb: function () { bubbleModuleAdd({ type: 'recharge', size: 11, tpl: '{recharge_ds}' }) } },
    { key: 'today', label: '今日已用', pin: true, cb: function () { bubbleModuleAdd({ type: 'today', size: 1, tpl: '今日已用 {expense_ds}' }) } },
    { key: 'peak', label: '峰谷时段', pin: true, cb: function () { bubbleModuleAdd({ type: 'peak', size: 4, peakColor: '#e0433f', offColor: '#2fa24c', tpl: '{status}' }) } },
    { key: 'nextname', label: '下一时段名称', pin: true, cb: function () { bubbleModuleAdd({ type: 'peak', peakNext: true, size: 4, peakColor: '#e0433f', offColor: '#2fa24c', tpl: '{status}' }) } },
    { key: 'nextpeak', label: '时段倒计时', pin: true, cb: function () { bubbleModuleAdd({ type: 'peak', size: 6, bold: true, peakStyle: 'count', peakColor: '#e0433f', offColor: '#2fa24c', tpl: '{countdown}' }) } },
    // v768：对话名模块（内容 = 当前对话标题；「保留长度」可在模块编辑器里改）
    { key: 'session', label: '对话名', pin: true, cb: function () { bubbleModuleAdd({ type: 'session', size: 4, bold: true, tpl: '{session}', len: WAIT_SESSION_MAX }) } },
    { key: 'random', label: '随机语句/图片', cb: function () { bubbleModuleAdd(bubbleCloneModule(bubbleDefaultSecondModules()[0])) } },
    {key:'subscription',label:'额度订阅',cb:function () { bubbleModuleAdd(newSubscriptionModule()) }},
    {key:'token',label:'token以及用量',cb:function () { bubbleModuleAdd(newTokenModule()) }},
    { key: 'link', label: '超链接', cb: function () { bubbleModuleAdd(bubblePaletteModule('link')) } },
    { key: 'image', label: '图片/动图', cb: function () { bubblePickImageToAdd() } },
    { key: 'randimg', label: '随机图片', cb: function () { bubbleModuleNew({ type: 'randimg', imgs: [], imgScale: 1 }) } },
  ]`,
  `  var defs = [
    { key: 'text', label: '文本', cb: function () { bubbleModuleAdd({ type: 'text', text: '新内容', size: 6, bold: true, color: '#6247b8' }) } },
    { key: 'balance', label: 'Antigravity 周额度（条形）', pin: true, cb: function () { bubbleModuleAdd({ type: 'balance', view: 'bar', size: 8, bold: true, color: '#6247b8', tpl: '周额度' }) } },
    { key: 'today', label: '5h 额度（条形）', pin: true, cb: function () { bubbleModuleAdd({ type: 'today', view: 'bar', size: 7, color: '#7c5ce0', tpl: '5h 额度' }) } },
    { key: 'session', label: '对话名', pin: true, cb: function () { bubbleModuleAdd({ type: 'session', size: 4, bold: true, tpl: '{session}', len: WAIT_SESSION_MAX }) } },
    { key: 'random', label: '随机语句/图片', cb: function () { bubbleModuleAdd(bubbleCloneModule(bubbleDefaultSecondModules()[0])) } },
    { key: 'link', label: '超链接', cb: function () { bubbleModuleAdd(bubblePaletteModule('link')) } },
    { key: 'image', label: '图片/动图', cb: function () { bubblePickImageToAdd() } },
    { key: 'randimg', label: '随机图片', cb: function () { bubbleModuleNew({ type: 'randimg', imgs: [], imgScale: 1 }) } },
  ]`
);

// 6. fmt() support percentage formatting
replaceExact(
  'fmt() percent support',
  `function fmt(balance, currency) {
  var num = Number(balance)
  var fixed = isFinite(num) ? num.toFixed(2) : '--'
  return currency === 'CNY' ? '¥ ' + fixed : currency === 'USD' ? '$ ' + fixed : fixed + ' ' + currency
}`,
  `function fmt(balance, currency) {
  if (balance == null || balance === '') return currency === '%' ? '--%' : '--'
  var num = Number(balance)
  if (currency === '%') return (isFinite(num) ? num.toFixed(1) : '--') + '%'
  var fixed = isFinite(num) ? num.toFixed(2) : '--'
  return currency === 'CNY' ? '¥ ' + fixed : currency === 'USD' ? '$ ' + fixed : fixed + ' ' + currency
}`
);

// 7. Default bubble first modules + BUBBLE_DEFAULT_ITEMS
const defBubble = createDefaultBubbleConfig();
const starcatFirstModulesJson = JSON.stringify(defBubble.items[0].modules, null, 2);
const starcatDefaultItemsJson = JSON.stringify(defBubble.items, null, 2);

const firstModStart = src.indexOf('    {\n      type: "text",\n      text: "DeepSeek 余额",');
const firstModEnd = src.indexOf('  ]\n}\n\n// 普通点击与随机语句池分别保存。', firstModStart);
if (firstModStart < 0 || firstModEnd < 0) throw new Error('[build-widget] Could not locate firstModules block');
src = src.slice(0, firstModStart) + starcatFirstModulesJson.slice(1, -1) + '\n' + src.slice(firstModEnd);
console.log('[build-widget] OK: firstModules -> Antigravity Bar Weekly Quota + 5h + Turn Status');

const defItemsStart = src.indexOf('var BUBBLE_DEFAULT_ITEMS = [');
const defItemsEnd = src.indexOf('\nfunction bubbleDefaultSecondModules()', defItemsStart);
if (defItemsStart < 0 || defItemsEnd < 0) throw new Error('[build-widget] Could not locate BUBBLE_DEFAULT_ITEMS block');
src = src.slice(0, defItemsStart) + 'var BUBBLE_DEFAULT_ITEMS = ' + starcatDefaultItemsJson + src.slice(defItemsEnd);
console.log('[build-widget] OK: BUBBLE_DEFAULT_ITEMS -> Bar Quota + Purple Merged Random Pool');

// 8. Module labels in Bubble Editor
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

// 9. bubbleContentTokenMap: Antigravity quota placeholders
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

// 10. bubblePeakText, bubbleCountdownText, randomSentenceText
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

// 11. Fix thresholdCurrency & compareReminder (never show CNY/USD toast)
replaceExact(
  'thresholdCurrency Antigravity percent mode',
  `function thresholdCurrency(cfg, m) {
  // 旧内置阈值以元填写。自定义渠道沿用配置币种，不能随接口临时返回的钱包改变。`,
  `function thresholdCurrency(cfg, m) {
  if (state && (state.antigravity || state.currency === '%')) return '%'
  // 旧内置阈值以元填写。自定义渠道沿用配置币种，不能随接口临时返回的钱包改变。`
);

replaceExact(
  'compareReminder Antigravity direct percent compare',
  `function compareReminder(value, source, cfg, m, kind) {
  if (value == null || !isFinite(Number(value))) return null
  var target = thresholdCurrency(cfg,m)`,
  `function compareReminder(value, source, cfg, m, kind) {
  if (value == null || !isFinite(Number(value))) return null
  if (source === '%' || (state && (state.antigravity || state.currency === '%'))) return Number(value)
  var target = thresholdCurrency(cfg,m)`
);

// 12. Bar-style Antigravity Quota Meter (P1-14: --sc-fw bold support, box-sizing, ellipsis, full rainbow)
replaceExact(
  'blockOf() bar-style Antigravity quota meter (P1-14)',
  `  function blockOf(m, rowContent) {
    if (m.type === 'subscription' && m.view === 'bar') {`,
  `  function starcatBuildQuotaBar(m, kind, rowContent) {
    var ag = (state && state.antigravity) || null
    var isWeekly = kind === 'weekly'
    var pct = null
    var reset = ''
    var isLow = false
    if (ag && ag.connected !== false) {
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
    var effSize = Number(m && m.size)
    if (!isFinite(effSize) || effSize < 1) effSize = isWeekly ? 8 : 7
    box.style.fontSize = 'calc(var(--dshw-u) * ' + bubbleModuleFontU(effSize) + ')'
    if (m && m.bold === false) {
      box.style.setProperty('--sc-fw', '500')
      box.style.setProperty('--sc-fw-pct', '600')
    } else if (m && m.bold) {
      box.style.setProperty('--sc-fw', '800')
      box.style.setProperty('--sc-fw-pct', '900')
    }
    if (m && m.italic) box.style.fontStyle = 'italic'
    if (m && m.ul) box.style.textDecoration = 'underline'
    if (m && m.fontFamily) box.style.fontFamily = m.fontFamily

    var head = document.createElement('div')
    head.className = 'starcat-qbar-head'
    var lbl = document.createElement('span')
    lbl.className = 'starcat-qbar-label'
    var customTpl = (m && typeof m.tpl === 'string' && m.tpl.trim()) ? m.tpl.trim() : ''
    var isLegacyExact = customTpl === '{balance_ds}' || customTpl === '今日已用 {expense_ds}'
    var tplHasPct = !isLegacyExact && /\{(weekly_pct|quota_weekly|five_h_pct|quota_5h|balance_ds)\}/i.test(customTpl)
    var tplHasReset = !isLegacyExact && /\{(weekly_reset|five_h_reset)\}/i.test(customTpl)
    if (customTpl && !isLegacyExact && customTpl.indexOf('{') < 0) {
      lbl.textContent = customTpl
    } else if (customTpl && !isLegacyExact && rowContent && rowContent.txt) {
      lbl.textContent = String(rowContent.txt)
    } else {
      lbl.textContent = isWeekly ? '周额度' : '5h 额度'
    }
    var right = document.createElement('span')
    right.className = 'starcat-qbar-right'
    var num = null
    if (!tplHasPct) {
      num = document.createElement('span')
      num.className = 'starcat-qbar-pct'
      num.textContent = pctText
      right.appendChild(num)
    }
    if (!tplHasReset && reset && reset !== '--' && reset !== '待同步') {
      var rst = document.createElement('span')
      rst.className = 'starcat-qbar-reset'
      rst.textContent = reset
      right.appendChild(rst)
    }
    head.appendChild(lbl)
    if (right.childNodes.length) head.appendChild(right)

    var track = document.createElement('div')
    track.className = 'starcat-qbar-track'
    var fill = document.createElement('div')
    fill.className = 'starcat-qbar-fill'
    fill.style.width = fillW + '%'

    var rgbScheme = m && m.rgb ? (m.rgb === true ? 'macaron' : String(m.rgb)) : ''
    if (rgbScheme && bubbleRgbSchemeOk(rgbScheme)) {
      lbl.classList.add('dshwv-rgb', 'dshwv-rgb-' + rgbScheme)
      if (num) num.classList.add('dshwv-rgb', 'dshwv-rgb-' + rgbScheme)
      fill.classList.add('dshwv-bgrgb', 'dshwv-bgrgb-' + rgbScheme)
      fill.style.animationDuration = '2.6s'
    } else if (m && m.color && !isLow) {
      lbl.style.color = m.color
      if (num) num.style.color = m.color
      if (m.color.toLowerCase() !== '#6247b8' && m.color.toLowerCase() !== '#7c5ce0') {
        fill.style.background = m.color
      }
    }
    if (m && m.bgRgb && bubbleRgbSchemeOk(String(m.bgRgb))) {
      track.classList.add('dshwv-bgrgb', 'dshwv-bgrgb-' + String(m.bgRgb))
    } else if (m && m.bg) {
      track.style.background = m.bg
    }

    track.appendChild(fill)
    box.appendChild(head)
    box.appendChild(track)
    return box
  }
  function blockOf(m, rowContent) {
    if ((m.type === 'balance' || m.type === 'today') && !bubbleIsModelMod(m) && m.view !== 'text') {
      var qbar = starcatBuildQuotaBar(m, m.type === 'balance' ? 'weekly' : 'fiveH', rowContent)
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

// 13. refresh(): strictly check totalBalance != null (never Number(null) -> 0) & gate checkUsageAlerts on connected && !stale (P1-11)
replaceExact(
  'refresh() null-safe totalBalance & connected/stale alert guard (P1-11)',
  `        var nb = Number(data.totalBalance)
        var nc = String(data.currency || 'CNY')
        var changed = state.balance !== null && (nb !== state.balance || nc !== state.currency)
        var currencyChanged = state.currency !== null && nc !== state.currency
        state.balance = nb
        state.currency = nc`,
  `        var nb = (data.totalBalance !== null && data.totalBalance !== undefined && data.totalBalance !== '' && isFinite(Number(data.totalBalance))) ? Number(data.totalBalance) : null
        var nc = String(data.currency || 'CNY')
        var changed = state.balance !== null && nb !== null && (nb !== state.balance || nc !== state.currency)
        var currencyChanged = state.currency !== null && nc !== state.currency
        state.balance = nb
        state.currency = nc
        if (data.provider === 'antigravity') {
          state.antigravity = data
        }`
);

replaceExact(
  'refresh() gate checkUsageAlerts on live non-stale numeric balance (P1-11)',
  `        checkUsageAlerts(nb, state.todayUsage)`,
  `        if (nb !== null && data.connected !== false && !data.stale) checkUsageAlerts(nb, state.todayUsage)`
);

// 14. Fast expression switching (55ms) + Unified Expression Arbiter (P1-6 & P2-8)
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

replaceExact(
  'comboExprApply unified arbitration with StarCat live expression (P1-6)',
  `function comboExprApply(instant) {
  try {
    if (typeof currentRole === 'undefined' || !currentRole || typeof img === 'undefined' || !img) return
    // 切入期间只更新状态，等主图和切入动画都就绪后再选一次表情。
    if (comboBasePending) return`,
  `function comboExprApply(instant) {
  try {
    if (typeof currentRole === 'undefined' || !currentRole || typeof img === 'undefined' || !img) return
    if (comboBasePending) return
    // P1-6: Do not stomp active temporary StarCat poke/grin frame
    if (typeof starcatTempExprTimer !== 'undefined' && starcatTempExprTimer) return`
);

replaceExact(
  'comboExprApply fallback preserves active StarCat eat/wait state (P1-6)',
  `        // v0.28：回本体也走交叉过渡（旧表情叠层淡出、本体在下层透出）
        if (base) { try { comboSetDisplayedImg(base, instant === true) } catch (err1) {} }`,
  `        var fallbackSrc = (typeof starcatLiveExpr !== 'undefined' && starcatLiveExpr && starcatLiveExpr !== 'idle') ? starcatExprUrl(starcatLiveExpr) : base
        if (fallbackSrc) { try { comboSetDisplayedImg(fallbackSrc, instant === true) } catch (err1) {} }`
);

// 15. StarCat fast 6-frame controller, dynamic preloader & StarCat purple/bar CSS
replaceExact(
  'comboSetDisplayedImg + StarCat unified 6-frame controller + theme & bar CSS',
  `function comboExpressionOrder(active) {`,
  `// ===== Antigravity StarCat Fast 6-Frame Expression Controller, Preloader & Theme =====
var starcatLiveExpr = 'idle'
var starcatTempExprTimer = null
function starcatActiveRoleId() {
  try {
    if (typeof currentRole !== 'undefined' && currentRole && currentRole.id) return String(currentRole.id)
    return localStorage.getItem('dshw-role') || 'default'
  } catch (e) { return 'default' }
}
function starcatExprUrl(expr) {
  var rid = starcatActiveRoleId()
  if (!expr || expr === 'idle') {
    return rid && rid !== 'default' ? dshwUrl('role-image.png?id=' + encodeURIComponent(rid)) : dshwUrl('image.png?v=starcat')
  }
  return dshwUrl('role-expr.png?id=' + encodeURIComponent(rid) + '&key=' + encodeURIComponent(expr))
}
function starcatPreloadFrames() {
  try {
    var list = []
    ;['idle', 'bubble', 'eat', 'xd', 'grin', 'wait'].forEach(function (k) {
      try {
        var im = new Image()
        im.src = starcatExprUrl(k)
        list.push(im)
      } catch (eP) {}
    })
    window.__starcatPreloadedFrames = list
  } catch (ePre) {}
}
starcatPreloadFrames()
try {
  window.__starcatPreloadFrames = starcatPreloadFrames
  window.__starcatSetLiveExpr = function (expr, tempMs, instant) {
    try {
      var next = String(expr || 'idle')
      var useInstant = instant === true
      if (starcatTempExprTimer) { clearTimeout(starcatTempExprTimer); starcatTempExprTimer = null }
      if (tempMs && tempMs > 0) {
        var tUrl = starcatExprUrl(next)
        if (typeof comboExprImg !== 'undefined') comboExprImg = tUrl
        if (typeof comboExprKey !== 'undefined') comboExprKey = 'starcat:' + next
        comboSetDisplayedImg(tUrl, useInstant)
        starcatTempExprTimer = setTimeout(function () {
          starcatTempExprTimer = null
          var back = starcatExprUrl(starcatLiveExpr)
          if (typeof comboExprImg !== 'undefined') comboExprImg = starcatLiveExpr === 'idle' ? '' : back
          if (typeof comboExprKey !== 'undefined') comboExprKey = starcatLiveExpr === 'idle' ? '' : ('starcat:' + starcatLiveExpr)
          comboSetDisplayedImg(back, false)
        }, tempMs)
      } else {
        starcatLiveExpr = next
        var url = starcatExprUrl(next)
        if (typeof comboExprImg !== 'undefined') comboExprImg = next === 'idle' ? '' : url
        if (typeof comboExprKey !== 'undefined') comboExprKey = next === 'idle' ? '' : ('starcat:' + next)
        comboSetDisplayedImg(url, useInstant)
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
      '.starcat-qbar { box-sizing:border-box; display:flex; flex-direction:column; gap:0.2em; width:calc(var(--dshw-u) * 540); max-width:100%; min-width:0; margin:0 auto; padding:0.08em 0.1em; text-align:left; line-height:1.15; --sc-fw:800; --sc-fw-pct:900; }',
      '.starcat-qbar-sub { --sc-fw:700; --sc-fw-pct:800; }',
      '.starcat-qbar-head { display:flex; align-items:baseline; justify-content:space-between; gap:0.24em; min-width:0; line-height:1.15; }',
      '.starcat-qbar-label { font-weight:var(--sc-fw,800); color:#5b46b2; font-size:0.68em; letter-spacing:0.01em; flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }',
      '.starcat-qbar-sub .starcat-qbar-label { color:#7c5ce0; font-size:0.68em; }',
      '.starcat-qbar-right { display:flex; align-items:baseline; gap:0.2em; flex:0 0 auto; white-space:nowrap; }',
      '.starcat-qbar-pct { font-weight:var(--sc-fw-pct,900); font-variant-numeric:tabular-nums; color:#5a3ec8; font-size:0.86em; }',
      '.starcat-qbar-sub .starcat-qbar-pct { color:#7c5ce0; font-size:0.84em; }',
      '.starcat-qbar.is-low .starcat-qbar-pct { color:#e4447c !important; }',
      '.starcat-qbar-reset { font-weight:600; color:#8f7cc8; font-size:0.54em; }',
      '.starcat-qbar-track { width:100%; height:0.52em; min-height:6px; background:rgba(147,149,235,0.24); border-radius:999px; overflow:hidden; box-shadow:inset 0 1px 2px rgba(35,33,83,0.14); }',
      '.starcat-qbar-sub .starcat-qbar-track { height:0.46em; min-height:5px; }',
      '.starcat-qbar-fill { height:100%; border-radius:999px; background:linear-gradient(90deg,#7c7fe8 0%,#b87ee8 62%,#f4ba8c 100%); transition:width .22s ease; }',
      '.starcat-qbar-sub .starcat-qbar-fill { background:linear-gradient(90deg,#8b8ef0 0%,#d38cec 100%); }',
      '.starcat-qbar.is-low .starcat-qbar-fill { background:linear-gradient(90deg,#e4447c 0%,#ff7aa8 100%) !important; }',
      '.dshwv-menu, .dshwv-panel, .dshwv-modal, .dshwv-bubcard { border-color: rgba(147,149,235,0.55) !important; }',
      '.dshwv-bubtitle, .dshwv-menu-title { color: #5b46b2 !important; }',
      '.dshwv-btn-primary, .dshwv-bubbtn-ok { background: linear-gradient(135deg, #7f82e6, #c27be0) !important; border-color: #9395eb !important; color: #ffffff !important; }',
      '.dshwv-check:checked { accent-color: #7c5ce0 !important; }',
      'input[type="range"].dshwv-range { accent-color: #7c5ce0 !important; }',
      '.dshwv-bubmask, .dshwv-framemask, .dshwv-resmask, .dshwv-usage-mask, .dshwv-qedit, .dshwv-modmask, .dshwv-custmenu { pointer-events: auto !important; }',
      '.dshwv-root { transition: margin-right .2s cubic-bezier(.22,1,.36,1); }'
    ].join('\\n')
    ;(document.head || document.documentElement).appendChild(st)
  }
} catch (e) {}

function comboExpressionOrder(active) {`
);

replaceExact(
  'legacy RANDOM_GROUPS StarCat + 小鱼干 fallback',
  `var RANDOM_GROUPS = [
  { w: 7, lines: function () { return singleCenter('B', pickOne(['好模型... ↓', '好女孩...↓'])) } },
  { w: 7, lines: function () { return singleCenter('A', pickOne(['不知道用户有什么用，先赶走吧~', '我...我...我也要挣钱吗？', '我去吃饭啦，测完叫我', '压力一只蓝色大肥鱼？！', 'DeepSleep...', '坏了...用户彻底怒了！']), '', true) } },
  { w: 10, lines: function () { return { gif: true } } },
  { w: 3, lines: function () { return singleCenter('A', pickOne(['你目录里的dsh是什么...大烧货吗...?', '恭喜你实现token自由！token全跑了！', '真当我是便宜货啊...']), '', true) } },
  { w: 1, lines: function () { return singleCenter('B', '哦鲸鲸... ') } },
]`,
  `var RANDOM_GROUPS = [
  { w: 7, lines: function () { return singleCenter('B', pickOne(['好模型... ↓', '好猫猫... ♥', '好女孩...↓'])) } },
  { w: 7, lines: function () { return singleCenter('A', pickOne(['不知道用户有什么用，先养着吧~', '我...我...我也要挣小鱼干吗？', '我去啃小鱼干啦！测完叫我', '压力一只星辉大肥猫？！', '反重力失重中...', '坏了...用户彻底怒了！']), '', true) } },
  { w: 10, lines: function () { return { gif: true } } },
  { w: 3, lines: function () { return singleCenter('A', pickOne(['你目录里的 .gemini 是什么...小秘密吗...?', '恭喜你实现 token 自由！周额度全跑了！', '真当本喵是免费劳动力啊...']), '', true) } },
  { w: 1, lines: function () { return singleCenter('B', '哦鲸鲸... ') } },
]`
);

// 16. Trigger INSTANT xd expression on pointerdown poke
replaceExact(
  'poke triggers instant xd expression',
  `try { window.dispatchEvent(new CustomEvent('dshw:body-pointerdown', { detail: { pointerId: e.pointerId } })) } catch (err) {}`,
  `try { if (typeof window.__starcatSetLiveExpr === 'function') window.__starcatSetLiveExpr('xd', 360, true) } catch (eXd) {}; try { window.dispatchEvent(new CustomEvent('dshw:body-pointerdown', { detail: { pointerId: e.pointerId } })) } catch (err) {}`
);

// 17. Clean remaining user-facing DSH / DeepSeek / 小鲸鱼 copy (preserving 哦鲸鲸 & internal IDs)
const copyReplacements = [
  ['请将桌宠拖回 DSH 后，在 DSH 内修改', '请将桌宠拖回 Antigravity 后，在 Antigravity 内修改'],
  ['拖回 DSH', '拖回 Antigravity'],
  ['回到 DSH', '回到 Antigravity'],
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

if (!src.includes('哦鲸鲸...')) {
  throw new Error('[build-widget] Safety guard failed: 哦鲸鲸... was accidentally removed!');
}

fs.writeFileSync(OUT_WIDGET, src, 'utf8');
console.log(`[build-widget] Wrote ${OUT_WIDGET} (${src.length} bytes)`);

execFileSync(process.execPath, ['--check', OUT_WIDGET], { stdio: 'inherit' });
console.log('[build-widget] Syntax check PASSED!');
