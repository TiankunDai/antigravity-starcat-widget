@echo off
chcp 65001 >nul
echo ====================================================
echo   星辉猫娘额度挂件 · Antigravity StarCat Widget 卸载
echo ====================================================
echo.
echo 卸载将从 Antigravity app.asar 中安全移除星辉猫娘补丁。
echo.
cd /d "%~dp0"
node setup.cjs uninstall
echo.
pause
