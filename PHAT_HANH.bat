@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Phat hanh ban moi cua skill: kiem toan bo, dong goi, mo san cho de tai len.
rem Hong mot muc la dung lai - khong co file .zip nao ra de lo tay tai len.

where node >nul 2>nul
if errorlevel 1 (
  echo May nay chua co Node. Cai ban LTS tai https://nodejs.org roi chay lai.
  pause
  exit /b 1
)

rem Keo ban main moi nhat truoc: dong goi ban cu la tai len ban cu ma khong ai biet.
set "NHANH="
for /f %%b in ('git rev-parse --abbrev-ref HEAD 2^>nul') do set "NHANH=%%b"
if "%NHANH%"=="main" (
  echo Dang keo ban main moi nhat tu GitHub...
  git pull --ff-only origin main
  if errorlevel 1 (
    echo.
    echo KHONG KEO DUOC MAIN - co thay doi chua commit, lech nhanh hoac mat mang. Khong dong goi.
    pause
    exit /b 1
  )
) else (
  if defined NHANH echo Canh bao: dang o nhanh %NHANH%, khong phai main - dong goi dung ban dang co tren may.
)

rem Xoa goi cu de trong dist chi con goi vua dong, khoi chon nham.
if exist dist\*.zip del /q dist\*.zip

node skills\soan-van-ban\scripts\dong_goi.js
if errorlevel 1 (
  echo.
  echo CHUA DONG GOI DUOC - xem loi o tren. Khong tai gi len.
  pause
  exit /b 1
)

start "" "%~dp0dist"
start "" "https://claude.ai/customize/plugins"
echo.
echo Da mo thu muc dist va trang Customize.
echo Tai dist\vpdk-adat.zip len muc Plugins - plugin gom 4 skill kiem-tra-phap-ly, soan-van-ban, soan-tra-lai va soan-mat-gcn.
echo Tai khoan chua co muc Plugins thi tai dist\skill-le\soan-van-ban.zip len muc Skills.
pause
