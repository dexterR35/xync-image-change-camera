@echo off
setlocal
if not defined CAMERA_COMFY_DIR set "CAMERA_COMFY_DIR=%~dp0..\ComfyUI_windows_portable_nvidia\ComfyUI_windows_portable"
if not exist "%CAMERA_COMFY_DIR%\python_embeded\python.exe" (
  echo ComfyUI Portable was not found. Set CAMERA_COMFY_DIR to its installation folder.
  pause
  exit /b 1
)
"%CAMERA_COMFY_DIR%\python_embeded\python.exe" "%~dp0launch.py" %*
if errorlevel 1 (
  pause
  exit /b 1
)
