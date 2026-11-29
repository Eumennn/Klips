@echo off
set "CURRENT_DIR=%~dp0"
call "%CURRENT_DIR%KLIPS.bat"
exit /b %errorlevel%
