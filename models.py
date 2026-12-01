import hashlib
import json
from pathlib import Path
import sys

MANIFEST = json.loads(Path(__file__).with_name("models.json").read_text(encoding="utf-8"))


def target_path(comfy, item):
    return comfy / "ComfyUI" / "models" / item["folder"] / Path(item["filename"]).name


def missing_files(comfy, config):
    optional_defaults = {"diffusion_models": "models", "text_encoders": "clips", "vae": "vaes"}
    needed = []
    for item in MANIFEST:
        options = optional_defaults.get(item["folder"])
        if options and config and config[options]:
            continue
        target = target_path(comfy, item)
        if config and not options and f"{item['folder']}/{target.name}" not in config["missing"]:
            continue
        if not target.is_file() or target.stat().st_size != item["size"]:
            needed.append(item)
    return needed


def download(comfy, filenames):
    sys.path.insert(0, str(Path(__file__).with_name(".runtime")))
    from huggingface_hub import hf_hub_download

    for item in MANIFEST:
        if item["filename"] not in filenames:
            continue
        target = target_path(comfy, item)
        print(f"Downloading {target.name} ({item['size'] / 1e9:.2f} GB)", flush=True)
        staged = Path(hf_hub_download(item["repo"], item["filename"], revision=item["revision"],
                                      local_dir=target.parent / ".camera-download"))
        with staged.open("rb") as source:
            actual = hashlib.file_digest(source, "sha256").hexdigest()
        if actual != item["sha256"]:
            staged.unlink()
            raise ValueError(f"Checksum mismatch for {target.name}. Retry the download.")
        staged.replace(target)
        print(f"Verified {target.name}", flush=True)


if __name__ == "__main__":
    download(Path(sys.executable).resolve().parents[1], sys.argv[1:])
