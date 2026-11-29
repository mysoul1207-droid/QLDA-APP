@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Can cai Node.js tu https://nodejs.org truoc. & pause & exit /b 1)
if not exist node_modules (echo Dang cai dat lan dau... & call npm install || (pause & exit /b 1))
start "" http://localhost:3000
node src\server.js
pause
