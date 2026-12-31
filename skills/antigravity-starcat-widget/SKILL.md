---
name: antigravity-starcat-widget
description: 查看星辉猫娘额度挂件状态、Antigravity 周额度与 5h 额度，或诊断 Sidecar 与 HUD 注入情况。
---

# 星辉猫娘额度挂件（Antigravity StarCat Widget）

当用户询问星辉猫娘挂件状态、当前 Antigravity 周额度 / 5h 额度或挂件连接排查时：

1. 检查 `%USERPROFILE%\.gemini\config\plugins\antigravity-starcat-widget\runtime_server.json` 获取本地 Sidecar 端口；
2. 请求 `http://127.0.0.1:<port>/dsh-whale/quota.json` 读取实时周额度、5h 额度与重置倒计时；
3. 如需检查安装或补丁状态，可运行仓库中的 `node setup.cjs doctor`。
