"""GG_MEDIA 版本一：轻量素材配置与按需解码，不在 getter 中读取完整媒体。"""
from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import json
import math
from pathlib import Path
from .media_store import EXTENSIONS, TYPES, resolve_media_path, inspect_media, binary, run_media


def finite(value, label):
    try:
        result = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label}必须是有效数字。") from None
    if not math.isfinite(result):
        raise ValueError(f"{label}必须是有限数字。")
    return result


def effective_range(record):
    duration = finite(record.get("metadata", {}).get("duration"), "媒体时长")
    config = record.get("range") or {"mode": "full"}
    if config.get("mode", "full") == "full":
        return 0.0, duration
    if config.get("mode") != "custom":
        raise ValueError("生效范围模式无效，请选择完整素材或自定义范围。")
    if config.get("end") is None or config.get("end") == "":
        raise ValueError("自定义范围缺少结束时间，请填写有效结束时间。")
    start = max(0.0, finite(config.get("start", 0), "开始时间"))
    end = min(duration, finite(config["end"], "结束时间"))
    if start >= end:
        raise ValueError("开始时间必须小于结束时间，且范围应位于素材时长以内。")
    return start, end


@dataclass(frozen=True)
class GGVideoClip:
    """流式视频片段；pts 保留源媒体时间戳，relative_time 从裁剪起点计时。"""
    path: str
    start: float
    end: float
    metadata: dict

    def iter_frames(self):
        try:
            import av
        except ImportError:
            raise ValueError("当前 ComfyUI 缺少原生 av 解码组件，请修复 ComfyUI 环境后重试。") from None
        with av.open(self.path) as container:
            stream = next(s for s in container.streams.video if s.index == self.metadata["stream_index"])
            # seek 只定位到前一个关键帧，逐帧按原始 PTS 过滤，兼容 VFR。
            origin = float(stream.start_time * stream.time_base) if stream.start_time is not None else 0.0
            container.seek(int((origin + self.start) / float(stream.time_base)), stream=stream, backward=True, any_frame=False)
            for frame in container.decode(stream):
                if frame.pts is None:
                    raise ValueError("视频帧缺少原始时间戳，无法保证精确裁剪，请先修复视频时间戳。")
                timestamp = float(frame.pts * frame.time_base)
                source_time = timestamp - origin
                if source_time < self.start - 1e-9:
                    continue
                if source_time >= self.end - 1e-9:
                    break
                yield {"image": frame.to_ndarray(format="rgb24"), "pts": frame.pts, "time_base": frame.time_base,
                       "time": source_time, "relative_time": source_time - self.start}

    def __iter__(self):
        return self.iter_frames()


class GGMedia:
    version = 1

    def __init__(self, manifest=None):
        if isinstance(manifest, str):
            try:
                manifest = json.loads(manifest or "{}")
            except (ValueError, TypeError):
                raise ValueError("素材库配置不是有效 JSON，请重新导入工作流或在节点中重新添加素材。") from None
        manifest = manifest or {}
        if not isinstance(manifest, dict) or manifest.get("version", 1) != 1:
            raise ValueError("素材库配置版本不受支持，请使用版本一素材配置。")
        self._data = {"version": 1}
        self.errors = []
        identifiers = set()
        for category in EXTENSIONS:
            source = manifest.get(category, [])
            if not isinstance(source, list):
                raise ValueError(f"{category} 素材配置应为数组。")
            output = []
            for index, item in enumerate(source):
                record = deepcopy(item) if isinstance(item, dict) else {"path": "", "name": "无效素材"}
                record.pop("ui_state", None)
                record.pop("error", None)
                record.update(type=TYPES[category], order=index, available=True)
                record["enabled"] = record.get("enabled", True) is True
                try:
                    identifier = str(record.get("id", ""))
                    if not identifier or identifier in identifiers:
                        raise ValueError("素材 ID 缺失或重复，请重新导入该项。")
                    identifiers.add(identifier)
                    p = resolve_media_path(record.get("path"))
                    # 已导入且未改变的文件直接复用头信息；不读完整视频/音频。
                    record["metadata"] = inspect_media(p, category)
                    if category != "images":
                        start, end = effective_range(record)
                        full = (record.get("range") or {}).get("mode", "full") == "full"
                        record["range"] = {"mode": "full" if full else "custom", "start": 0.0 if full else start, "end": None if full else end}
                    if category == "audios":
                        fade_in = max(0.0, finite(record.get("fade_in", 0), "淡入时间"))
                        fade_out = max(0.0, finite(record.get("fade_out", 0), "淡出时间"))
                        if fade_in + fade_out > end - start + 1e-9:
                            raise ValueError("淡入与淡出时间之和超过当前片段长度，请缩短淡入淡出。")
                        record.update(fade_in=fade_in, fade_out=fade_out)
                except Exception as exc:
                    record.update(available=False, error=f"{record.get('name') or Path(str(record.get('path', ''))).name}：{exc}")
                    self.errors.append({"id": record.get("id"), "error": record["error"]})
                output.append(record)
            self._data[category] = output

    def to_dict(self):
        return deepcopy(self._data)

    def get_images(self):
        return deepcopy(self._data["images"])

    def get_videos(self):
        return deepcopy(self._data["videos"])

    def get_audios(self):
        return deepcopy(self._data["audios"])

    def _categories(self, media_type):
        if media_type is None:
            return list(EXTENSIONS)
        key = str(media_type).lower()
        names = {"image": "images", "video": "videos", "audio": "audios"}
        key = names.get(key, key)
        if key not in EXTENSIONS:
            raise ValueError("媒体类型无效，请使用 IMAGE、VIDEO 或 AUDIO。")
        return [key]

    def get_enabled(self, media_type=None):
        return deepcopy([r for c in self._categories(media_type) for r in self._data[c] if r["enabled"] and r["available"]])

    def get_count(self, media_type=None):
        return sum(len(self._data[c]) for c in self._categories(media_type))

    def _find(self, category, identifier):
        for record in self._data[category]:
            if record.get("id") == identifier:
                if not record["available"]:
                    raise ValueError(record["error"])
                return record, resolve_media_path(record["path"])
        raise ValueError("找不到该素材 ID，请重新选择素材。")

    def load_image(self, image_id):
        import numpy as np
        import torch
        from PIL import Image, ImageOps
        record, p = self._find("images", image_id)
        with Image.open(p) as image:
            image.seek(0)
            rgb = ImageOps.exif_transpose(image).convert("RGB")
            return torch.from_numpy(np.array(rgb, dtype=np.float32) / 255.0).unsqueeze(0)

    def load_video_clip(self, video_id):
        record, p = self._find("videos", video_id)
        start, end = effective_range(record)
        return GGVideoClip(str(p), start, end, deepcopy(record["metadata"]))

    def load_audio_clip(self, audio_id):
        import numpy as np
        import torch
        record, p = self._find("audios", audio_id)
        meta = record["metadata"]
        sample_rate, channels = int(meta["sample_rate"]), int(meta["channels"])
        start, end = effective_range(record)
        first, last = math.ceil(start * sample_rate - 1e-8), math.ceil(end * sample_rate - 1e-8)
        raw = run_media([binary("ffmpeg"), "-v", "error", "-i", str(p), "-map", f"0:{meta['stream_index']}", "-af",
                         f"atrim=start_sample={first}:end_sample={last},asetpts=PTS-STARTPTS", "-f", "f32le", "-c:a", "pcm_f32le", "-"], 600)
        samples = np.frombuffer(raw, dtype="<f4").reshape(-1, channels).copy()
        count = len(samples)
        for key, reverse in (("fade_in", False), ("fade_out", True)):
            length = min(count, round(record.get(key, 0) * sample_rate))
            if length:
                envelope = np.linspace(0.0, 1.0, length, dtype=np.float32)
                if reverse:
                    samples[count - length:] *= envelope[::-1, None]
                else:
                    samples[:length] *= envelope[:, None]
        return {"waveform": torch.from_numpy(samples.T.copy()).unsqueeze(0), "sample_rate": sample_rate, "channel_layout": meta.get("channel_layout", "")}
