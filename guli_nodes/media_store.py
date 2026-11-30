"""素材加载的路径边界、内容探测与有界预览缓存；不持有模型或媒体张量。"""
from __future__ import annotations

import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import threading
import uuid
from collections import OrderedDict
from PIL import Image, ImageOps
import folder_paths

EXTENSIONS = {
    "images": {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"},
    "videos": {".mp4", ".mov", ".webm", ".avi", ".mkv"},
    "audios": {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"},
}
TYPES = {"images": "IMAGE", "videos": "VIDEO", "audios": "AUDIO"}
_probe_cache = OrderedDict()
_cache_lock = threading.RLock()
_dialog_lock = threading.Lock()
CACHE_BYTES = 256 * 1024 * 1024
CACHE_FILES = 512


def media_user_dir():
    result = Path(folder_paths.get_user_directory()) / "gulinodes" / "media"
    result.mkdir(parents=True, exist_ok=True)
    return result


def allowed_roots():
    roots = [Path(folder_paths.get_input_directory()).resolve()]
    roots.extend(Path(p).expanduser().resolve() for p in os.environ.get("GULINODES_MEDIA_ROOTS", "").split(os.pathsep) if p)
    try:
        roots.extend(Path(p).resolve() for p in json.loads((media_user_dir() / "allowed_roots.json").read_text("utf-8")))
    except (OSError, ValueError, TypeError):
        pass
    return roots


def resolve_media_path(value, *, directory=False, missing_ok=False):
    raw = str(value or "").strip().strip('"')
    if not raw or "\x00" in raw:
        raise ValueError("素材路径为空，请重新选择文件或文件夹。")
    p = Path(raw).expanduser()
    if not p.is_absolute():
        p = Path(folder_paths.get_input_directory()) / p
    p = p.resolve()
    if not any(p == r or r in p.parents for r in allowed_roots()):
        raise ValueError("目录未获准访问：请用「选择服务器目录」授权，或由服务器设置 GULINODES_MEDIA_ROOTS。")
    if directory and not p.is_dir():
        raise ValueError("文件夹不存在，请重新选择服务器上的文件夹。")
    if not directory and not missing_ok and not p.is_file():
        raise ValueError("素材文件已丢失或不可读取，请重新定位或替换文件。")
    return p


def stored_path(p):
    try:
        return p.relative_to(Path(folder_paths.get_input_directory()).resolve()).as_posix()
    except ValueError:
        return str(p)


def select_directory():
    """与现有视频选择器一样使用系统对话框；只有真实选择才能授予目录访问权。"""
    with _dialog_lock:
        if os.name != "nt":
            raise ValueError("当前服务器没有 Windows 目录选择器，请上传文件夹或配置 GULINODES_MEDIA_ROOTS。")
        # Shell.Application 的目录选择由系统承载，便携 Python 无需 tkinter。
        script = "$s=New-Object -ComObject Shell.Application;$f=$s.BrowseForFolder(0,'选择允许素材加载读取的目录',0,0);if($f){[Console]::OutputEncoding=[Text.Encoding]::UTF8;$f.Self.Path}"
        proc = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", script], capture_output=True, timeout=180, creationflags=0x08000000)
        value = proc.stdout.decode("utf-8-sig", "replace").strip()
        if proc.returncode:
            raise ValueError("服务器目录选择器启动失败，请改用文件夹上传。")
        if not value:
            return ""
        p = Path(value).resolve()
        if not p.is_dir() or p == Path(p.anchor):
            raise ValueError("请选择具体素材文件夹，不允许授权整个磁盘。")
        restricted = [Path(os.environ[k]).resolve() for k in ("WINDIR", "ProgramFiles", "ProgramFiles(x86)") if os.environ.get(k)]
        if any(p == q or q in p.parents or p in q.parents for q in restricted):
            raise ValueError("系统目录不能作为素材目录，请选择存放媒体的普通文件夹。")
        with _cache_lock:
            roots = list(dict.fromkeys([str(r) for r in allowed_roots()] + [str(p)]))
            target = media_user_dir() / "allowed_roots.json"
            temp = target.with_suffix(".tmp")
            temp.write_text(json.dumps(roots, ensure_ascii=False), "utf-8")
            os.replace(temp, target)
        return str(p)


def binary(name):
    # 复用现有便携版 FFmpeg 查找口径。
    from .video_tools import _resolve_ffmpeg_binary
    value = _resolve_ffmpeg_binary(name)
    if not value:
        raise ValueError(f"未找到 {name}，请将其加入 PATH 或设置 {name.upper()}_PATH 后重启 ComfyUI。")
    return value


def run_media(args, timeout=60):
    flags = 0x08000000 if os.name == "nt" else 0
    result = subprocess.run(args, capture_output=True, timeout=timeout, creationflags=flags)
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").strip()[-1200:]
        raise ValueError(f"媒体解码失败，请检查文件是否损坏或缺少对应解码器。{detail}")
    return result.stdout


def _probe_av(p):
    """ComfyUI 自带 PyAV 是 ffprobe 未随便携包分发时的等价探测后端。"""
    try:
        import av
    except ImportError:
        raise ValueError("未找到 ffprobe 或 ComfyUI 原生 av，请修复媒体解码环境。") from None
    streams = []
    with av.open(str(p)) as container:
        duration = float(container.duration / av.time_base) if container.duration is not None else 0.0
        for stream in container.streams:
            codec = stream.codec_context
            item = {"index": stream.index, "codec_type": stream.type, "codec_name": codec.name, "time_base": str(stream.time_base), "duration": float(stream.duration * stream.time_base) if stream.duration is not None else duration, "disposition": {"attached_pic": bool(getattr(getattr(stream, "disposition", 0), "value", 0) & 1024)}}
            if stream.type == "video":
                item.update(width=codec.width, height=codec.height, avg_frame_rate=str(stream.average_rate or "0/1"))
            elif stream.type == "audio":
                item.update(sample_rate=codec.sample_rate, channels=codec.channels, channel_layout=codec.layout.name)
            streams.append(item)
        return {"streams": streams, "format": {"duration": duration, "format_name": container.format.name}}


def inspect_media(p, category):
    if category not in EXTENSIONS or p.suffix.lower() not in EXTENSIONS[category]:
        raise ValueError("文件格式与当前分类不符，请选择该分类支持的文件。")
    stat = p.stat()
    key = (str(p), stat.st_size, stat.st_mtime_ns, category)
    with _cache_lock:
        if key in _probe_cache:
            _probe_cache.move_to_end(key)
            return dict(_probe_cache[key])
    if category == "images":
        with Image.open(p) as image:
            fmt = image.format
            w, h = image.size
            mode = image.mode
            orientation = image.getexif().get(274, 1)
        with Image.open(p) as validation:
            validation.verify()
        if orientation in (5, 6, 7, 8):
            w, h = h, w
        info = {"width": w, "height": h, "format": fmt, "color_mode": mode}
    else:
        try:
            probe = binary("ffprobe")
        except ValueError:
            probe = None
        data = json.loads(run_media([probe, "-v", "error", "-show_streams", "-show_format", "-of", "json", str(p)])) if probe else _probe_av(p)
        stream_type = "video" if category == "videos" else "audio"
        streams = [s for s in data.get("streams", []) if s.get("codec_type") == stream_type and not s.get("disposition", {}).get("attached_pic")]
        if not streams:
            raise ValueError(f"文件内容不含有效的{'视频' if category == 'videos' else '音频'}流。")
        stream = streams[0]
        duration = float(stream.get("duration") or data.get("format", {}).get("duration") or 0)
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError("无法读取有效媒体时长，请修复文件后重新导入。")
        # 仅验证一个短片段的解码器，不提前解码完整文件。
        run_media([binary("ffmpeg"), "-v", "error", "-i", str(p), "-map", f"0:{stream['index']}", "-t", "0.04", "-f", "null", "-"], 30)
        info = {"duration": duration, "format": data.get("format", {}).get("format_name", p.suffix[1:]), "codec": stream.get("codec_name", ""), "stream_index": stream["index"]}
        if category == "videos":
            num, _, den = str(stream.get("avg_frame_rate") or "0/1").partition("/")
            info.update(width=int(stream["width"]), height=int(stream["height"]), fps=float(num) / float(den or 1) if float(den or 1) else 0, time_base=stream.get("time_base"))
        else:
            info.update(sample_rate=int(stream["sample_rate"]), channels=int(stream["channels"]), channel_layout=stream.get("channel_layout", ""))
    info.update(size=stat.st_size, mtime_ns=stat.st_mtime_ns)
    with _cache_lock:
        _probe_cache[key] = dict(info)
        while len(_probe_cache) > 512:
            _probe_cache.popitem(last=False)
    return info


def make_record(p, category, *, signature=None):
    info = inspect_media(p, category)
    if signature is None:
        digest = hashlib.sha256()
        with p.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
        signature = digest.hexdigest()
    record = {"id": uuid.uuid4().hex, "type": TYPES[category], "path": stored_path(p), "name": p.name, "enabled": True, "order": 0, "signature": signature, "metadata": info}
    if category != "images":
        record["range"] = {"mode": "full", "start": 0.0, "end": None}
    if category == "audios":
        record.update(fade_in=0.0, fade_out=0.0)
    return record


def cache_directory():
    p = Path(folder_paths.get_temp_directory()) / "guli_media_previews"
    p.mkdir(parents=True, exist_ok=True)
    return p


def cache_key(p):
    st = p.stat()
    return hashlib.sha256(str(p).encode()).hexdigest()[:32] + "." + hashlib.sha256(f"{st.st_size}|{st.st_mtime_ns}".encode()).hexdigest()[:32]


def prune_cache(protect=None):
    with _cache_lock:
        files = sorted((p for p in cache_directory().iterdir() if p.is_file()), key=lambda p: p.stat().st_mtime)
        total = sum(p.stat().st_size for p in files)
        files = [p for p in files if p != protect]
        while files and (len(files) + (1 if protect else 0) > CACHE_FILES or total > CACHE_BYTES):
            p = files.pop(0)
            try:
                size = p.stat().st_size
                p.unlink()
                total -= size
            except OSError:
                pass


def evict_preview(value):
    with _cache_lock:
        try:
            p = resolve_media_path(value, missing_ok=True)
            prefix = hashlib.sha256(str(p).encode()).hexdigest()[:32]
            for target in cache_directory().glob(prefix + ".*"):
                target.unlink(missing_ok=True)
        except (OSError, ValueError):
            pass


def preview(p, category, *, playable=False, full_image=False):
    key = cache_key(p)
    suffix = ".mp4" if playable and category == "videos" else ".wav" if playable else ".png"
    target = cache_directory() / (key + (".play" if playable else ".full" if full_image else ".thumb") + suffix)
    with _cache_lock:
        if target.exists():
            os.utime(target, None)
            return target
        temporary = target.with_name(target.stem + "." + uuid.uuid4().hex + target.suffix)
        try:
            if category == "images":
                with Image.open(p) as source:
                    source.seek(0)  # GIF 第一帧。
                    image = ImageOps.exif_transpose(source).convert("RGB")
                    if not full_image:
                        image.thumbnail((480, 320))
                    image.save(temporary, "PNG")
            else:
                ff = [binary("ffmpeg"), "-v", "error", "-y", "-i", str(p)]
                if playable and category == "videos":
                    ff += ["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-fps_mode", "vfr", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"]
                elif playable:
                    ff += ["-vn", "-c:a", "pcm_s16le"]
                elif category == "videos":
                    ff += ["-map", "0:v:0", "-frames:v", "1", "-vf", "scale=480:320:force_original_aspect_ratio=decrease"]
                else:
                    # 分块峰值而非整段波形；ffmpeg 流式处理，输出固定分辨率。
                    ff += ["-filter_complex", "showwavespic=s=480x120:colors=0x609cdb", "-frames:v", "1"]
                run_media(ff + [str(temporary)], 600 if playable else 120)
            os.replace(temporary, target)
            prune_cache(protect=target)
        finally:
            temporary.unlink(missing_ok=True)
    return target
