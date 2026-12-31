@echo off
chcp 65001 >nul
echo ====================================================
echo   Antigravity StarCat Widget - Install / Update
echo   星辉猫娘额度挂件 · 一键安装与更新
echo ====================================================
echo.
echo 将同步插件文件并为 Antigravity app.asar 写入挂件补丁（自动保留干净备份）。
echo 若 Antigravity 正在运行，将自动重启以使挂件生效。
echo.
cd /d "%~dp0"
node setup.cjs install
echo.
pause
