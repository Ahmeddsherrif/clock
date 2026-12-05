@echo off
setlocal
cd /d "%~dp0"
set "CLASP=npx --yes @google/clasp@2"

rem ===== clock.bat: the only command you need.   clock setup | push | preview | test   (no argument = menu) =====
if /i "%~1"=="setup" goto setup
if /i "%~1"=="push" goto publish
if /i "%~1"=="preview" goto preview
if /i "%~1"=="test" goto test

:menu
echo.
echo   Analog Clock
echo   1  First-time setup  (GitHub link, Google sign-in, Apps Script project)
echo   2  Push              (git push + clasp push, the server goes live at the same address)
echo   3  Preview the page  (http://localhost:8000)
echo   4  Run tests
echo   Q  Quit
choice /c 1234Q /n /m "Choose: "
if errorlevel 5 exit /b 0
if errorlevel 4 goto test
if errorlevel 3 goto preview
if errorlevel 2 goto publish
goto setup

:neednode
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed for the server upload only ^(Google's clasp tool^). Install it from https://nodejs.org and run this again.
  pause & exit /b 1
)
exit /b 0

:setup
call :neednode || exit /b 1
call :git_link || goto fail
findstr /c:"PASTE-YOUR-SCRIPT-ID" .clasp.json >nul 2>nul
if not errorlevel 1 (
  echo Signing in to Google...
  call %CLASP% login || goto fail
  call %CLASP% create --type standalone --title "Analog Clock" --rootDir server || goto fail
)
call :deploy_core || goto fail
git add -A >nul 2>nul
echo.
echo ===========================================================================
echo  Last step, in the editor that opens next:
echo    1. choose the function  setup  and press Run, accept the permissions
echo    2. copy the line it prints under "API line"
echo    3. paste it into the API field of Desk Wallpaper. Nothing else to enter.
echo  Then run clock.bat and choose 2 to push to GitHub. On GitHub: Settings, Pages, Deploy from a branch, main, root ^(once^).
echo  (To see the line again later, run the function  apiLine .)
echo ===========================================================================
pause
call %CLASP% open
exit /b 0

:git_link
where git >nul 2>nul || (echo Git is needed: https://git-scm.com & exit /b 1)
if not exist .git git init -b main >nul
git remote get-url origin >nul 2>nul
if errorlevel 1 (
  set "REPO="
  set /p REPO=Paste your GitHub repository address ^(https://github.com/you/clock.git^): 
  if not defined REPO exit /b 1
  git remote add origin %REPO% || exit /b 1
)
exit /b 0

:publish
call :neednode || exit /b 1
call :git_link || goto fail
set "SERVER_CHANGED="
for /f %%i in ('git status --porcelain server .clasp.json') do set "SERVER_CHANGED=1"
set "MSG=update"
set /p MSG=Commit message ^(Enter = update^): 
if not defined MSG set "MSG=update"
git add -A
git diff --cached --quiet || git commit -m "%MSG%" || goto fail
git push -u origin HEAD || goto fail
if defined SERVER_CHANGED (
  call :deploy_core || goto fail
  echo Server updated, same address.
) else (
  echo Server unchanged, nothing to upload.
)
echo.
echo Done: GitHub is updated ^(Pages republishes in about a minute^).
pause
exit /b 0

:deploy_core || goto fail
echo.
echo ===========================================================================
echo  Last step, in the editor that opens next:
echo    1. choose the function  setup  and press Run, accept the permissions
echo    2. copy the line it prints under "API line"
echo    3. paste it into the API field of Desk Wallpaper. Nothing else to enter.
echo  Then run clock.bat and choose 2 to push to GitHub. On GitHub: Settings, Pages, Deploy from a branch, main, root ^(once^).
echo  (To see the line again later, run the function  apiLine .)
echo ===========================================================================
pause
call %CLASP% open
exit /b 0

:deploy
call :neednode || exit /b 1
call :deploy_core || goto fail
echo Done. The address did not change.
pause
exit /b 0

:deploy_core
call %CLASP% push -f || exit /b 1
set "ID="
if exist .deployment set /p ID=<.deployment
if defined ID (
  call %CLASP% deploy -i %ID% || exit /b 1
) else (
  call %CLASP% deploy > "%TEMP%\clock-deploy.txt" || exit /b 1
  type "%TEMP%\clock-deploy.txt"
  powershell -NoProfile -Command "if ((Get-Content '%TEMP%\clock-deploy.txt' -Raw) -match '(AKfy[\w-]+)') { $matches[1] | Set-Content -NoNewline .deployment }"
)
exit /b 0

:test
where node >nul 2>nul || (echo Node.js 20+ is needed for the tests: https://nodejs.org & pause & exit /b 1)
node --test
pause
exit /b 0

:preview
echo Close this window to stop.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = Get-Content -Raw '%~f0'; Invoke-Expression $s.Substring($s.IndexOf('#'+'PS'+'#') + 4)"
exit /b 0

:fail
echo.
echo Something failed, see the message above.
pause
exit /b 1

#PS#
$root = (Get-Location).Path; $port = 8000
$l = New-Object Net.HttpListener; $l.Prefixes.Add("http://localhost:$port/"); $l.Start()
Write-Host "Clock preview: http://localhost:$port/"
$types = @{ '.html' = 'text/html'; '.js' = 'text/javascript'; '.css' = 'text/css'; '.json' = 'application/json'; '.svg' = 'image/svg+xml'; '.png' = 'image/png' }
while ($l.IsListening) {
  $c = $l.GetContext()
  $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/'); if (-not $p) { $p = 'index.html' }
  $f = [IO.Path]::GetFullPath((Join-Path $root $p))
  if ($f.StartsWith($root) -and (Test-Path $f -PathType Leaf)) {
    $b = [IO.File]::ReadAllBytes($f); $t = $types[[IO.Path]::GetExtension($f)]; if (-not $t) { $t = 'application/octet-stream' }
    $c.Response.ContentType = "$t; charset=utf-8"; $c.Response.Headers.Add('Cache-Control', 'no-store')
    $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
