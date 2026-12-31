# 星辉猫娘额度挂件 · Antigravity StarCat Widget

> 专为 **Google Antigravity**（已实测验证 `2.43.1`）改造的右下角「星辉猫娘」桌面挂件：保留 [DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget) 的完整交互内核、分栏泡泡编辑器、角色编辑器、多套音效与 3 个官方 MOD，并接入 [antigravity-observer](https://github.com/yunjuanyunshu114-byte/antigravity-observer) 的 Antigravity Sidecar 遥测与 `app.asar` 注入能力。

![星辉猫娘 6 帧表情差分预览](docs/starcat-expressions.png)

## ✨ 核心特性

1. **全新星辉猫娘 Q 版贴边立绘（6 帧透明差分）**
   - 蓝紫渐变卷发 + 粉紫挑染 + 双发髻 + 猫耳 + 四芒星发饰 + 玫红/琥珀异瞳 + 深蓝金边立领；
   - 自动随 Antigravity 状态平滑交叉过渡切换：`idle`（待机）/ `bubble`（说话冒泡）/ `eat`（AI 思考啃小鱼干）/ `xd`（戳一戳按压）/ `grin`（回合完成庆祝）/ `wait`（权限/审查待确认提醒）。
2. **余额模块全面改造为 Antigravity 周额度遥测**
   - Sidecar 实时对接 Antigravity Language Server（`RetrieveUserQuotaSummary` / `GetAllCascadeTrajectories`）；
   - 第 1 次点击默认展示 **周额度剩余 %（主视觉）+ 周重置倒计时 + 5h 额度剩余与重置倒计时 + 低周额度预警状态**，所有字段均可在分栏泡泡编辑器中自由勾选、排序、配色与自定义模板；
   - 彻底移除与 Antigravity 无关的 DeepSeek API Key、余额账本与峰谷电价逻辑。
3. **双插件随机图文池融合（保留「哦鲸鲸...」）**
   - 第 2 次点击从合并后的加权随机图文/GIF 池抽取：保留经典高权重「`哦鲸鲸...`」（含普通版与糖果彩虹版）、保留全部 6 张内置 GIF 动图，并合入 `antigravity-observer` 的猫娘台词；
   - 支持 `{quota_weekly}`、`{quota_5h}`、`{weekly_reset}`、`{five_h_reset}`、`{ctx_pct}`、`{tokens}`、`{model}` 实时动态变量占位符。
4. **完整保留小鲸鱼核心玩法与 3 个官方 MOD**
   - QQ 弹弹按压手感、拖拽、吸附翻转、滚动条留白、分栏泡泡可视化编辑器、自定义角色编辑器、软萌喵呜/Q 弹叮咚/小黄鸭等多套内置及自定义音效；
   - 完整适配 **`desktop-mode`**（拖至角落独立桌面挂件窗）、**`typing-hands`**（Bongo 双手打字与残影）与 **`audio-beat`**（系统音频律动踩点）；
   - 默认开启 **Antigravity 右侧边栏 / 内置浏览器（WebContentsView）智能避让**，并采用星辉猫娘紫粉星光主题色（`#9395EB` / `#D38CEC` / `#232153` / `#FCCF93`）。

---

## 🚀 快速安装（Windows）

### 方式一：双击一键安装（推荐）
1. 克隆或下载本仓库后，直接双击 **`双击安装星辉猫娘挂件.bat`**；
2. 脚本会自动将插件同步到 `%USERPROFILE%\.gemini\config\plugins\antigravity-starcat-widget\`，安全备份原始 `app.asar` 并写入挂件补丁，随后自动重启 Antigravity 生效。

### 方式二：命令行安装与自检
```bash
# 仅同步插件并生成校验后的暂存补丁（不关闭正在运行的 Antigravity）
node setup.cjs install --stage-only

# 完整安装并重启 Antigravity
node setup.cjs install

# 自检插件、Sidecar 与 app.asar 补丁状态
node setup.cjs doctor

# 卸载补丁（恢复干净 app.asar）
node setup.cjs uninstall
```

---

## 🧪 开发与验证

```bash
# 语法静态检查（覆盖全部脚本、Sidecar、HUD 与挂件引擎）
npm run check

# 运行单元测试与 Sidecar 集成测试
npm test
```

---

## 🙏 致谢

- **星辉猫娘人设**：感谢 **[ZipZipPipe](https://space.bilibili.com/4168597?spm_id_from=333.337.0.0)** 提供星辉猫娘角色设定参考图
- **挂件核心引擎**：挂件交互内核、自定义泡泡/角色编辑器、音效及三大官方 MOD 源自 **[MeteorNOX/DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)**（MIT License）
- **Antigravity 接入参考**：Antigravity Sidecar 遥测协议、WCV 右侧边栏避让及 `app.asar` 补丁机制参考 **[yunjuanyunshu114-byte/antigravity-observer](https://github.com/yunjuanyunshu114-byte/antigravity-observer)**（MIT License）
