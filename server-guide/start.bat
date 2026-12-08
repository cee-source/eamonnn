@echo off
rem Start the Paper server. Double-click, or run from inside the server folder.
rem Needs Java 17 or newer (EaglerXServer README). Check with: java -version
cd /d "%~dp0"
for %%f in (paper-1.20.4-*.jar) do set JARFILE=%%f
if not defined JARFILE (
  echo No paper-1.20.4-*.jar found in this folder. See SETUP.md step 3.
  pause
  exit /b 1
)
java -Xmx2G -jar "%JARFILE%" nogui
pause
