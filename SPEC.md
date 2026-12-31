# Antigravity StarCat Widget — 架构规格与实现契约（SPEC）

> 基于 [DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（v0.5.0，MIT）的挂件核心引擎与 MOD 体系，结合 [antigravity-observer](https://github.com/yunjuanyunshu114-byte/antigravity-observer)（v1.5.2，MIT）的 Google Antigravity Sidecar 遥测与 `app.asar` HUD 注入机制，改造为面向 Google Antigravity（实测目标 `2.43.1`）的「星辉猫娘」右下角桌面挂件。

## 1. 插件与仓库标识

- **仓库目录**：`g:\Public Workplace\antigravity-starcat-widget`
- **Antigravity 插件 ID**：`antigravity-starcat-widget`
- **安装目录**：`%USERPROFILE%\.gemini\config\plugins\antigravity-starcat-widget`
- **数据目录**：`%USERPROFILE%\.gemini\config\plugins\antigravity-starcat-widget\data`（配置、角色、自定义音频、气泡图、桌面模式配置全收拢于此，绝不触碰 `~/.dsh`）
- **ASAR 注入标记**：
  - `// ===== STARCAT_WIDGET_HUD_BEGIN =====`
  - `// ===== STARCAT_WIDGET_HUD_END =====`
  - 与 `GEMINI_NEKO_HUD_BEGIN` 独立隔离；安装时如检测到既有干净备份（`app.asar.neko.bak` / `app.asar.bak` / `app.asar.starcat.bak`）安全复用原始备份，卸载时仅剥离 StarCat 标记段或回退干净原版。

## 2. 系统分层架构

```text
Antigravity Electron Main (dist/main.js + hud/main_bridge.js)
  ├── 管理/发现本地 StarCat Sidecar (http://127.0.0.1:<port>)
  ├── IPC: starcat:http-proxy (绕过任何 renderer CSP 限制，全透明代理 GET/POST JSON 与二进制)
  ├── IPC: starcat:get-boot (返回 sidecarUrl / port / sidePaneBounds / prefs)
  ├── IPC: starcat:get-side-pane-bounds (复用 Observer WCV/侧栏检测，避让右侧内置浏览器与侧边栏)
  └── IPC: starcat:set-overlay-active (菜单/弹窗打开时协调原生 WCV Z-Order)

Antigravity Electron Renderer (dist/preload.js + hud/preload_hud.js)
  ├── 通过 IPC 拉取 Sidecar 提供的 whale-mods.js + whale-widget.js 并在安全容器挂载
  ├── 注入 window.__starcatFetch / window.__dshWhaleBase 代理层，无缝驱动 Whale-Widget 原生内核
  ├── 注入右侧边栏/内置浏览器避让偏移器（默认开启，支持在挂件菜单开关）
  ├── 实时接收 Sidecar / DOM 的 Antigravity 状态：
  │     · thinking (AI 思考生成中) -> 切换 eat 表情
  │     · waiting (权限/审查/提问待确认) -> 切换 wait 表情 + 冒泡提醒 + 提示音
  │     · turn-end (回合结束) -> 切换 grin 表情 + 播报本轮周额度/5h额度消耗
  │     · poke / press (戳一戳) -> 切换 xd 表情 + QQ 弹弹形变 + 音效
  │     · bubble open (说话/冒泡) -> 切换 bubble 表情
  └── 完整驱动 3 个官方 MOD：desktop-mode / typing-hands / audio-beat

Antigravity Sidecar Server (sidecars/starcat-widget/server.cjs)
  ├── 语言服务器遥测模块（参考 antigravity-observer）：
  │     · 读取 ~/.gemini/antigravity/daemon 锁与 CSRF，RPC 调用 RetrieveUserQuotaSummary / GetCascadeTrajectoryGeneratorMetadata
  │     · 输出：weeklyRemainingPct, weeklyResetTime, weeklyResetCountdown, fiveHRemainingPct, fiveHResetTime, fiveHResetCountdown,
  │            modelLabel, turnWeeklyDeltaPct, turnFiveHDeltaPct, turnTokens, ctxPct, sessionTokens, isThinking, waitingItems
  ├── 挂件宿主 HTTP API（兼容 Whale-Widget 全部核心路由 /dsh-whale/*）：
  │     · 配置：size.json / bubble.json / about.json
  │     · 额度与事件：quota.json + balance.json(周额度主视图兼容壳) / last-turn.json / wait.json / state.json
  │     · 角色与表情：roles.json / role-image.png / role-expr.png / role-expression.json / role-combo.json / role-pin.json / role-delete.json / roles-folder.json / image.png
  │     · 气泡图与静态资源：bubble-imgs.json / bubble-img.png / bubble-img-upload.json / rua.gif / asset/*
  │     · 音效：audio.json / audio-fragment / audio-fragment.wav / sound/press.mp3 / sound/release.mp3
  │     · MOD 与桌面模式：mods.json / mods-folder.json / desktop.json (调用 desktopSupervisor + electron-runtime)
  └── 轻量状态页 ui.html（仅用于侧栏检查连接状态，不提供冗余热力图/观察窗）
```

## 3. 余额 → Antigravity 周额度改造规范

- **移除**：DeepSeek API Key、多厂商余额模板、余额校准/充值记录、记账账本（`usage-records`）、峰谷时段电价倒计时。
- **第 1 次点击默认泡泡（分栏可编辑）**：
  1. **周额度主项（`weekly_quota`）**：星辉主视觉，显示 `周额度 82.4%` + 迷你星光进度条 + 周重置倒计时（如 `3d14h 后重置`）；低于阈值（默认 `20%`）触发低周额度预警高亮与提醒。
  2. **5h 额度副项（`five_h_quota`）**：显示 `5h 剩余 94.0% · 2h18m 重置`。
  3. **本轮/状态副项（`turn_cost`）**：显示本轮周额度/5h 消耗（如 `本轮 周-0.4% · 5h-1.8%`）与当前模型名。
  - 以上模块全部注册进 Whale-Widget 的分栏泡泡可视化编辑器，用户可自由勾选、排序、改字号、改彩虹渐变色与自定义模板。

## 4. 随机图文池合并规则

- 第 2 次点击默认从合并后的加权随机图文池抽取：
  - **保留**：Whale-Widget 全部 6 张内置 GIF（`bubble-rice.gif`、`bubble-money.gif`、`bubble-money1.gif`、`bubble-petpet.gif`、`bubble-eat.gif`、`bubble-sdqsz.gif`）与 `rua.gif`。
  - **保留经典原梗**：「`哦鲸鲸...`」（权重 10 普通版 + 权重 1 `candy` 糖果彩虹版）。
  - **轻度人设改写**：将 Whale-Widget 中其余明显串台的词替换为星辉猫娘 / Gemini / 反重力设定（如 `蓝色大肥鱼`→`星辉大肥猫`、`DeepSleep...`→`反重力失重中...`、`你目录里的dsh是什么...`→`你目录里的.gemini是什么...`、`压力一只小鱼？`→`压力一只星辉猫娘？`、`鱼鱼我啊`→`猫猫我啊` 等）。
  - **合入 Observer 全部 10 条猫娘台词**（去重 `好模型...↓`），并支持实时动态变量渲染：
    - `{quota_weekly}`（周剩余百分比）
    - `{quota_5h}`（5h 剩余百分比）
    - `{weekly_reset}`（周重置倒计时）
    - `{five_h_reset}`（5h 重置倒计时）
    - `{ctx_pct}`（上下文占用%）
    - `{tokens}`（本对话已用 Token）
    - `{model}`（当前模型名）

## 5. 星辉猫娘美术规范（参考色卡与鲸鱼娘 Q 版风格）

- **参考角色**：用户上传「星辉猫娘 STAR CAT」设定图
  - 主发色 `#9395EB`、发梢挑染 `#D38CEC`、耳内 `#F59BB5`
  - 异瞳：右眼玫红 `#E4447C`（画面左侧）、左眼琥珀 `#F5AC45`（画面右侧）
  - 立领 `#232153`、金色镶边 `#FCCF93`、四芒星发饰与胸饰（`#6CCDF4` / `#8A76E2` / `#FCCF93`）
- **画风与构图**：对齐 `whale-classic.png` 的 Q 版大头贴边半身构图（圆润包子脸、粗深蓝紫描边、平直粗上睫毛、大亮瞳、贴合画布底边、纯透明背景无白边）。
- **资产清单**：
  - `assets/starcat-idle.png`（待机，平静呆萌表情）
  - `assets/starcat-bubble.png`（说话/冒泡，张开小口带小虎牙）
  - `assets/starcat-eat.png`（AI 思考中，嚼大米鼓腮 `з` + 几粒米饭/星屑）
  - `assets/starcat-xd.png`（戳一戳/按压，开心挤眼 `> <` + 脸红）
  - `assets/starcat-grin.png`（回合完成/彩蛋，灿烂呲牙笑 + 星星高光）
  - `assets/starcat-wait.png`（审查/权限待确认，鼓嘴 `> <` 警觉表情 + 小星光感叹号）
  - `assets/logo.png`（256×256 插件图标，居中留 ~10% 边距）
- **主题配色**：将挂件菜单、按钮、气泡描边、进度条与高亮色从鲸鱼蓝切换为星辉猫娘色卡（主色 `#9395EB`、辅色 `#D38CEC`、深底/描边 `#232153`、星金点缀 `#FCCF93`）。

## 6. 官方 MOD 适配方案

- **`typing-hands`**：完整保留 Bongo 双手打字与残影/音效，默认肤色/描边调和星辉角色（`#FEE3DB` / `#232153`）。
- **`desktop-mode`**：完整保留拖至角落独立桌面窗口与系统键盘响应（`windows.ps1`），并增强 `electron-runtime.mjs` 优先探测本机 Electron / 自动下载回退；桌面窗同步读取本地 StarCat Sidecar 的角色与 5 帧状态。
- **`audio-beat`**：完整保留系统音频律动踩点与节奏点头摇摆。

## 7. 验证与交付

- 单元测试与静态检查（`npm test` + `npm run check`）：覆盖 Sidecar 额度解析、配置归一化、随机图文池合并与变量替换、ASAR 补丁往返校验、脚本语法检查。
- 实机自检：启动本地 Sidecar 验证读取本机 Antigravity 真实额度数据；运行 `setup.cjs --dry-run` / `--doctor` 与安装脚本检查。
- GitHub 交付：初始化仓库、完善中文 `README.md` 与 `LICENSE`（MIT，注明双源仓库致谢），推送至 `TiankunDai/antigravity-starcat-widget`。
