@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Can cai Node.js 22.13 tro len tu https://nodejs.org & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || (echo Node.js qua cu, can ban 22.13 tro len. & pause & exit /b 1)
if not exist node_modules\exceljs (echo Dang cai dat lan dau... & call npm install --no-audit --no-fund || (pause & exit /b 1))
start "" http://localhost:3000
node src\server.js
pause
