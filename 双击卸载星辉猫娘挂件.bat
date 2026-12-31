@echo off
chcp 65001 >nul
echo ====================================================
echo   Antigravity StarCat Widget - Uninstall
echo   星辉猫娘额度挂件 · 一键卸载
echo ====================================================
echo.
echo 将从 Antigravity app.asar 中安全移除星辉猫娘补丁。
echo.
cd /d "%~dp0"
node setup.cjs uninstall
echo.
pause
