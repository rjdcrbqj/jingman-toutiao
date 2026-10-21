@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0.."
set "jingman_node=node"
if exist "D:\app\nodejs\node.exe" set "jingman_node=D:\app\nodejs\node.exe"
"%jingman_node%" scripts\release\local.mjs rollback
set "jingman_result=%errorlevel%"
echo.
if not "%jingman_result%"=="0" echo 操作未完成，请查看上方说明。正式发布前的任何失败都会停止上线。
popd
pause
exit /b %jingman_result%

