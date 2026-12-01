<div align="center">

<img src="web/favicon.svg" width="72" alt="Xync logo">

# Xync-image-change-camera

**See any image from a new camera angle, on your own PC.**

![Qwen Image Edit](https://img.shields.io/badge/image%20model-Qwen--Image--Edit%202511-8b5cf6?style=flat-square)
![Multiple Angles LoRA](https://img.shields.io/badge/LoRA-Multiple%20Angles-6d4bd1?style=flat-square)
![Lightning](https://img.shields.io/badge/speed-Lightning%204--step-1f6feb?style=flat-square)
![ComfyUI](https://img.shields.io/badge/engine-ComfyUI-1f1f2e?style=flat-square)
![Three.js](https://img.shields.io/badge/camera%20rig-Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?style=flat-square&logo=windows&logoColor=white)
![NVIDIA](https://img.shields.io/badge/NVIDIA-16%20GB-76b900?style=flat-square&logo=nvidia&logoColor=white)
![Private](https://img.shields.io/badge/runs-100%25%20on%20your%20PC-2ea043?style=flat-square)

![Xync camera rig choosing a new angle around the subject](docs/screenshots/app-camera.png)

</div>

---

## 👋 About

Move a virtual camera around your subject and get the same image from that new angle: front, side, back, above or close-up. Make one view, a full turnaround, or up to 96 views at once.

---

## 🚀 Quick start

1. Double-click **`Install Camera.bat`** (first time only).
2. Double-click **`Start Camera.bat`**. The app opens at http://127.0.0.1:8010.
3. Drop an image (or click **Try a sample**), move the camera, and click **Generate angle**.

---

## 💻 What you need

| | |
|---|---|
| **Computer** | Windows 10 or 11 |
| **Graphics card** | NVIDIA (tested on RTX 5060 Ti 16 GB) |
| **ComfyUI** | ComfyUI Portable with the **ComfyUI-GGUF** and **ComfyUI-Camera-Studio** extensions |
| **Free disk space** | about 24 GB for the models |

---

## 📦 Install

Keep the `xync-camera` folder next to your ComfyUI Portable folder (for example `D:\llm\xync-camera`), then double-click **`Install Camera.bat`**. It sets up the model downloader.

The app checks that these models are present. Its built-in downloader fetches any missing ones and verifies each against its official SHA-256 fingerprint:

| What | Size |
|---|---|
| **Qwen-Image-Edit 2511** (GGUF Q4_K_M) | 12.8 GB |
| **Qwen2.5-VL 7B** text encoder (FP8) | 9.4 GB |
| **Qwen Image VAE** | 0.3 GB |
| **Multiple Angles** LoRA | 0.3 GB |
| **Lightning 4-step** LoRA | 0.8 GB |

If ComfyUI lives somewhere else, set `CAMERA_COMFY_DIR` to its folder.

---

## ⏯️ Starting

Double-click **`Start Camera.bat`**. It starts the app in the background (and ComfyUI on port **8188** if it isn't already running), then opens http://127.0.0.1:8010.

---

## 🎥 How to use it

### 1. Add an image
Drop a PNG, JPEG, WebP or BMP image, or click **Try a sample**.

### 2. Choose the angle
Drag the camera around the subject in the 3D view, or use the arrow keys. **Single angle** makes one view. **Multiple angles** makes a shot list:

| Preset | What you get |
|---|---|
| **4-view turnaround** | Front, back and both sides |
| **8-view orbit** | A full circle around the subject |
| **Elevation study** | The same side from low to high |
| **All 96 views** | Every angle |

You can also add your own shots with **Add current shot**.

### 3. Choose the quality

| Preset | Use it for |
|---|---|
| **Lightning** · 4 steps | Fast previews |
| **Quality** · 40 steps | Detailed final images |

Pick the output size (**512**, **768** or **1024**) or match the source aspect ratio. Add extra direction if you like, such as "keep the lighting and background consistent".

### 4. Generate
Click **Generate angle**. Follow progress on the canvas, and watch or cancel jobs in **Queue**.

### 5. Compare and download
Open a result in **History** to compare **Before** and **After**. **Use as input** continues from that result, **Reuse settings** repeats it, and **Download** saves it. Download every render as a ZIP from History.

---

## 🧠 What's behind it

| Part | Role |
|---|---|
| **Qwen-Image-Edit 2511** | Redraws the image from the new camera angle |
| **Multiple Angles** LoRA | Teaches the model to follow camera directions (front, side, above, close-up) |
| **Lightning 4-step** LoRA | Makes fast previews in 4 steps |
| **Qwen2.5-VL 7B** | Understands the image and the camera prompt |
| **Qwen Image VAE** | Turns the result back into pixels |
| **Three.js** | The interactive 3D camera rig in your browser |
| **ComfyUI + Camera Studio** | Runs the generation in the background |

**The process:** your camera position becomes a short camera prompt (for example "front-left quarter view, elevated, close-up") → Qwen-Image-Edit redraws the image from that angle → the result appears in History next to the original.

---

## 🔒 Privacy

Your images and results stay on your PC. Nothing is uploaded.

---

## 📜 Credits

- **Qwen-Image-Edit 2511** and **Qwen2.5-VL** by [Qwen](https://huggingface.co/Qwen), GGUF by [Unsloth](https://huggingface.co/unsloth/Qwen-Image-Edit-2511-GGUF), packaged by [Comfy-Org](https://huggingface.co/Comfy-Org/Qwen-Image_ComfyUI)
- **Multiple Angles** LoRA by [fal](https://huggingface.co/fal/Qwen-Image-Edit-2511-Multiple-Angles-LoRA)
- **Lightning** LoRA by [lightx2v](https://huggingface.co/lightx2v/Qwen-Image-Edit-2511-Lightning)
- **Three.js** ([license](web/THREE-LICENSE.txt))
- **ComfyUI** by [Comfy Org](https://github.com/comfyanonymous/ComfyUI) and **ComfyUI-GGUF** by [city96](https://github.com/city96/ComfyUI-GGUF)
