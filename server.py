import asyncio
import json
import os
from pathlib import Path
import subprocess
import sys

os.environ.setdefault("AIOHTTP_NOSENDFILE", "1")
from aiohttp import ClientError, ClientSession, ClientTimeout, FormData, WSMsgType, web

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from models import missing_files

UPSTREAM = "http://127.0.0.1:8188"
PORT = 8010
CONFIG = "/camera-studio/api/config"
POST_ROUTES = ("/prompt", "/queue", "/interrupt", "/upload/image",
               "/camera-studio/api/graph", "/camera-studio/api/zip")
MODEL_OPTIONS = {"diffusion_models": ("models", "model"), "text_encoders": ("clips", "clip"),
                 "vae": ("vaes", "vae")}
REQUIRED_NODES = ("UnetLoaderGGUFAdvanced", "TextEncodeQwenImageEditPlus",
                  "CFGNorm", "FluxKontextMultiReferenceLatentMethod")
COMFY = Path(sys.executable).resolve().parents[1]
STATE = web.AppKey("state", dict)
SHORT = ClientTimeout(total=4)


async def get_json(state, path):
    async with state["http"].get(UPSTREAM + path, timeout=SHORT) as response:
        response.raise_for_status()
        return await response.json()


async def camera_config(state):
    try:
        config = await get_json(state, CONFIG)
    except ClientError as exc:
        if getattr(exc, "status", None) == 404:
            raise RuntimeError("Enable the ComfyUI-Camera-Studio extension in ComfyUI.") from exc
        raise
    if not state["nodes_ready"]:
        found = await asyncio.gather(*(get_json(state, "/object_info/" + node) for node in REQUIRED_NODES))
        missing = [node for node, schema in zip(REQUIRED_NODES, found) if node not in schema]
        if missing:
            raise RuntimeError("Missing ComfyUI nodes: " + ", ".join(missing))
        state["nodes_ready"] = True
    for folder, (choices, default) in MODEL_OPTIONS.items():
        old = config["defaults"][default]
        if config[choices] and old not in config[choices]:
            config["defaults"][default] = config[choices][0]
            config["missing"] = [name for name in config["missing"] if name != f"{folder}/{old}"]
    return config


def error(message, status):
    return web.json_response({"error": message}, status=status)


@web.middleware
async def local_only(request, handler):
    hosts = (f"127.0.0.1:{PORT}", f"localhost:{PORT}")
    if request.host not in hosts:
        return error("Open Xync-camera on its local address.", 403)
    origin = request.headers.get("Origin")
    if (request.method == "POST" or request.path == "/ws") and origin:
        if origin not in {f"http://{host}" for host in hosts}:
            return error("This request must come from Xync-camera.", 403)
    return await handler(request)


async def start_comfy(state):
    async with state["engine_lock"]:
        try:
            if "system" in await get_json(state, "/system_stats"):
                return
        except (ClientError, TimeoutError, ValueError):
            pass
        try:
            _, writer = await asyncio.wait_for(asyncio.open_connection("127.0.0.1", 8188), 1)
            writer.close()
            await writer.wait_closed()
            state["engine_message"] = "Waiting for the existing service on port 8188."
            return
        except (OSError, TimeoutError):
            pass
        engine = state.get("engine")
        if engine and engine.poll() is None:
            return
        check = await asyncio.create_subprocess_exec(
            "powershell.exe", "-NoProfile", "-Command",
            "$items = Get-CimInstance Win32_Process -Filter \"Name = 'python.exe'\"; "
            "if ($items | Where-Object { $_.ExecutablePath -eq $env:CAMERA_PYTHON "
            "-and $_.CommandLine -match 'main\\.py' }) { exit 0 }; exit 1",
            env={**os.environ, "CAMERA_PYTHON": sys.executable},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW)
        if await check.wait() == 0:
            state["engine_message"] = "Waiting for the existing ComfyUI process on port 8188."
            return
        with (ROOT / "comfy.log").open("ab") as log:
            state["engine"] = subprocess.Popen(
                [sys.executable, "-s", "ComfyUI/main.py", "--windows-standalone-build",
                 "--disable-auto-launch", "--listen", "127.0.0.1"],
                cwd=COMFY, env={**os.environ, "AIOHTTP_NOSENDFILE": "1"},
                stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        state["engine_message"] = "ComfyUI is starting. Xync-camera will connect automatically."


async def start_engine(request):
    try:
        await start_comfy(request.app[STATE])
    except OSError as exc:
        return error(str(exc), 500)
    return web.json_response({"ok": True}, status=202)


async def config_route(request):
    state = request.app[STATE]
    try:
        return web.json_response(await camera_config(state))
    except (ClientError, TimeoutError, ValueError):
        state["nodes_ready"] = False
        return error("ComfyUI is unreachable. Check the runtime status.", 503)
    except RuntimeError as exc:
        return error(str(exc), 503)


async def status(request):
    state = request.app[STATE]
    config = None
    message = state["engine_message"]
    try:
        config = await camera_config(state)
        message = "ComfyUI connected"
    except (ClientError, TimeoutError, ValueError):
        state["nodes_ready"] = False
        engine = state.get("engine")
        if engine and engine.poll() is not None:
            message = "ComfyUI exited. See comfy.log or use Start ComfyUI to retry."
    except RuntimeError as exc:
        message = str(exc)
    needed = missing_files(COMFY, config)
    download = state.get("download")
    download_code = download.poll() if download else 0
    log_path = ROOT / "models.log"
    progress = ""
    if download and log_path.is_file():
        with log_path.open("rb") as log:
            log.seek(max(0, log_path.stat().st_size - 4096))
            lines = log.read().decode("utf-8", errors="replace").splitlines()
        progress = next((line for line in reversed(lines) if line.startswith(("Downloading ", "Verified "))), "")
    return web.json_response(dict(
        ready=config is not None, message=message, model_names=[Path(item["filename"]).name for item in needed],
        download_bytes=sum(item["size"] for item in needed), downloading=download_code is None,
        download_message=progress, download_error=bool(download_code)))


async def install_models(request):
    state = request.app[STATE]
    async with state["model_lock"]:
        download = state.get("download")
        if download and download.poll() is None:
            return web.json_response({"ok": True}, status=202)
        try:
            config = await camera_config(state)
        except (ClientError, TimeoutError, ValueError, RuntimeError):
            config = None
        specs = missing_files(COMFY, config)
        if specs:
            with (ROOT / "models.log").open("wb") as log:
                state["download"] = subprocess.Popen(
                    [sys.executable, str(ROOT / "models.py"), *(item["filename"] for item in specs)],
                    stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
    return web.json_response({"ok": True}, status=202)


async def proxy(request):
    headers = {key: request.headers[key] for key in ("Content-Type", "Range") if key in request.headers}
    response = None
    try:
        async with request.app[STATE]["http"].request(
            request.method, UPSTREAM + request.rel_url.raw_path_qs, headers=headers,
            data=await request.read() if request.method == "POST" else None, allow_redirects=False,
        ) as upstream:
            response = web.StreamResponse(status=upstream.status, headers={
                key: upstream.headers[key] for key in
                ("Content-Type", "Content-Disposition", "Content-Range", "Accept-Ranges", "Cache-Control")
                if key in upstream.headers})
            await response.prepare(request)
            async for chunk in upstream.content.iter_chunked(65536):
                await response.write(chunk)
            return response
    except (ClientError, TimeoutError):
        if response is not None and response.prepared:
            response.force_close()
            raise
        return error("ComfyUI is unreachable. Check the runtime status.", 503)


async def websocket(request):
    try:
        upstream = await request.app[STATE]["http"].ws_connect(UPSTREAM + request.rel_url.raw_path_qs)
    except (ClientError, TimeoutError):
        return error("ComfyUI websocket is unreachable.", 503)

    async def relay(source, target):
        async for message in source:
            if message.type == WSMsgType.TEXT:
                await target.send_str(message.data)
            elif message.type == WSMsgType.BINARY:
                await target.send_bytes(message.data)

    downstream = web.WebSocketResponse()
    async with upstream:
        await downstream.prepare(request)
        tasks = [asyncio.create_task(relay(source, target)) for source, target in
                 ((upstream, downstream), (downstream, upstream))]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await downstream.close()
    return downstream


async def index(request):
    return web.FileResponse(ROOT / "web/index.html")


async def health(request):
    return web.json_response({"app": "xync-camera"})


async def sample(request):
    state = request.app[STATE]
    try:
        with (ROOT / "web/example.png").open("rb") as picture:
            form = FormData()
            form.add_field("image", picture, filename="sample_mug.png", content_type="image/png")
            form.add_field("subfolder", "camera_studio")
            form.add_field("type", "input")
            async with state["http"].post(UPSTREAM + "/upload/image", data=form) as response:
                response.raise_for_status()
                return web.json_response(await response.json())
    except (ClientError, TimeoutError, ValueError):
        return error("Could not load the sample into ComfyUI.", 503)


async def lifecycle(app):
    state = app[STATE]
    async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=3, sock_read=120)) as session:
        state["http"] = session
        startup = asyncio.create_task(start_comfy(state))
        try:
            yield
        finally:
            startup.cancel()
            await asyncio.gather(startup, return_exceptions=True)


def make_app():
    app = web.Application(middlewares=[local_only], client_max_size=64 * 1024**2)
    app[STATE] = dict(engine_lock=asyncio.Lock(), model_lock=asyncio.Lock(), nodes_ready=False,
                      engine_message="Looking for ComfyUI.")
    app.cleanup_ctx.append(lifecycle)
    app.router.add_get("/", index)
    app.router.add_static("/camera-studio/static", ROOT / "web")
    app.router.add_get("/camera/health", health)
    app.router.add_get("/camera/runtime", status)
    app.router.add_post("/camera/runtime/start", start_engine)
    app.router.add_post("/camera/runtime/models", install_models)
    app.router.add_get(CONFIG, config_route)
    app.router.add_post("/camera-studio/api/example", sample)
    app.router.add_get("/ws", websocket)
    for path in POST_ROUTES:
        app.router.add_post(path, proxy)
    for path in ("/view", "/queue", r"/history/{id:[a-fA-F0-9-]{36}}"):
        app.router.add_get(path, proxy)
    return app


if __name__ == "__main__":
    web.run_app(make_app(), host="127.0.0.1", port=PORT, access_log=None)
