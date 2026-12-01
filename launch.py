import json
from importlib.util import find_spec
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parent
COMFY = Path(sys.executable).resolve().parents[1]
URL = "http://127.0.0.1:8010/"


def running():
    try:
        with urlopen(URL + "camera/health", timeout=2) as response:
            return json.load(response).get("app") == "xync-camera"
    except (OSError, URLError, ValueError):
        return False


def main():
    if not (COMFY / "ComfyUI/custom_nodes/ComfyUI-Camera-Studio/app.py").is_file():
        raise RuntimeError("This ComfyUI installation needs the ComfyUI-Camera-Studio extension.")
    installing = "--install" in sys.argv
    if not find_spec("aiohttp") or not find_spec("gguf"):
        raise RuntimeError("Repair the dependencies of ComfyUI Portable and ComfyUI-GGUF first.")
    runtime_dir = ROOT / ".runtime"
    sys.path.insert(0, str(runtime_dir))
    if not find_spec("huggingface_hub"):
        if not installing:
            raise RuntimeError("Run Install Camera.bat to set up the model downloader.")
        try:
            subprocess.run([sys.executable, "-m", "pip", "install", "--target",
                            str(runtime_dir), "huggingface_hub"], check=True)
        except subprocess.CalledProcessError as error:
            raise RuntimeError("The Xync-camera model downloader could not be installed.") from error
    if installing:
        print("Xync-camera runtime verified. Use Start Camera.bat to open Xync-camera.")
        return
    if not running():
        with (ROOT / "camera.log").open("ab") as log:
            service = subprocess.Popen(
                [sys.executable, str(ROOT / "server.py")], cwd=ROOT,
                creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
                stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
        deadline = time.monotonic() + 20
        while not running():
            if service.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError("Xync-camera did not start. Check camera.log.")
            time.sleep(0.35)
    print(f"Xync-camera is running at {URL}")
    if os.environ.get("CAMERA_SKIP_BROWSER") != "1":
        webbrowser.open_new(URL)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ImportError, RuntimeError) as error:
        sys.exit(str(error))
