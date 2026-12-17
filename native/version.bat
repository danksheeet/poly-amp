@echo off
rem Compiles the version resource of a native library: version.bat <obj dir> <file name> "<description>"
rem Writes <obj dir>\version.res to pass to cl. The version comes from <Version> in Lad.csproj, so the libraries
rem always match PolyAmp.exe (code signing requires the same product name and version on every signed file).
rem Run it after vcvars64.bat, which puts rc.exe on the PATH.
setlocal
set "OUT=%~1"
set "VER="
for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Select-Xml -Path '%~dp0Lad.csproj' -XPath '//Version').Node.InnerText"`) do set "VER=%%v"
if not defined VER (echo Version not found in Lad.csproj & exit /b 1)
set "MA=0" & set "MI=0" & set "PA=0"
for /f "tokens=1-3 delims=.-+" %%a in ("%VER%") do (
  if not "%%a"=="" set "MA=%%a"
  if not "%%b"=="" set "MI=%%b"
  if not "%%c"=="" set "PA=%%c"
)
if not exist "%OUT%" mkdir "%OUT%"
> "%OUT%\version.h" echo #define VER_NUM %MA%,%MI%,%PA%,0
>> "%OUT%\version.h" echo #define VER_STR "%VER%"
>> "%OUT%\version.h" echo #define VER_FILE "%~2"
>> "%OUT%\version.h" echo #define VER_DESC "%~3"
rc /nologo /I "%OUT%" /fo "%OUT%\version.res" "%~dp0version.rc"
if errorlevel 1 (echo Compiling the version resource failed & exit /b 1)
exit /b 0
