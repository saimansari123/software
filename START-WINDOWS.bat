@echo off
REM GiftWALA Local — double-click se install + import + start
cd /d %~dp0local-app
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nahi mila. Pehle nodejs.org se Node.js LTS install karein, phir dobara chalain.
  pause
  exit /b 1
)
if not exist node_modules call npm install
if not exist db.json call npm run import
echo.
echo GiftWALA Local start ho raha hai — browser mein kholein: http://localhost:3000
echo Band karne ke liye is window mein Ctrl+C dabayein.
echo.
call npm start
pause
