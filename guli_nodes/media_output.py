"""一个端口按下游原生类型输出；不混合不同媒体对象或更改输出下标。"""
from .media_store import TYPES

MEDIA_TYPES = frozenset((*TYPES.values(), "GG_MEDIA"))


def requested_types(prompt=None, unique_id=None, dynprompt=None):
    if unique_id is None:
        return []
    import nodes
    from comfy_execution.graph import get_input_info
    graph = {str(k): dynprompt.get_node(k) for k in dynprompt.all_node_ids()} if dynprompt else (prompt or {})
    pending, visited, requested = [str(unique_id)], set(), []
    while pending:
        source = pending.pop()
        if source in visited:
            continue
        visited.add(source)
        for node_id, node in graph.items():
            cls = nodes.NODE_CLASS_MAPPINGS.get(node.get("class_type"))
            if cls is None:
                continue
            for name, link in node.get("inputs", {}).items():
                if not (isinstance(link, list) and len(link) == 2 and str(link[0]) == source and isinstance(link[1], int)):
                    continue
                if source == str(unique_id) and link[1] != 0:
                    continue
                try:
                    kind = get_input_info(cls, name)[0]
                    # V3 Autogrow 子端口在动态展开前不一定出现在静态 INPUT_TYPES 中。
                    if kind is None and "." in name:
                        group = name.split(".", 1)[0]
                        definition = cls.INPUT_TYPES().get("required", {}).get(group, ())
                        if definition and definition[0] == "COMFY_AUTOGROW_V3":
                            kind = "COMFY_MATCHTYPE_V3"
                except (KeyError, TypeError, AttributeError):
                    continue
                if not isinstance(kind, str):
                    continue
                choices = set(kind.split(",")) & MEDIA_TYPES
                if choices:
                    requested.append(choices)
                elif kind in ("*", "COMFY_MATCHTYPE_V3"):
                    # 只穿过可传递原生值的通配输出；不把任意处理节点误当重路由。
                    if any(isinstance(t, str) and (t in ("*", "COMFY_MATCHTYPE_V3") or set(t.split(",")) & MEDIA_TYPES) for t in getattr(cls, "RETURN_TYPES", ())):
                        pending.append(str(node_id))
    return requested


def output_type(media, prompt=None, unique_id=None, dynprompt=None):
    requested = requested_types(prompt, unique_id, dynprompt)
    choices = set.intersection(*requested) if requested else set(MEDIA_TYPES - {"GG_MEDIA"})
    if not choices:
        raise ValueError("同一个素材端口连接了互不兼容的类型，请让本节点的接收端使用同一种媒体类型；不同类型请分别使用素材加载节点。")
    if len(choices) == 1:
        return next(iter(choices))
    available = {kind for kind in TYPES.values() if media.get_enabled(kind)} & choices
    if len(available) == 1:
        return next(iter(available))
    if not available:
        if "GG_MEDIA" in choices:
            return "GG_MEDIA"
        raise ValueError("没有已启用且可读取的素材，请先导入图像、视频或音频并启用。")
    raise ValueError("素材包含多种媒体，请将唯一的素材输出端口连接到图像、视频或音频输入，节点会自动选择对应分类。")


def native_values(media, kind):
    if kind == "GG_MEDIA":
        return [media]
    records = media.get_enabled(kind)
    if not records:
        label = {"IMAGE": "图像", "VIDEO": "视频", "AUDIO": "音频"}[kind]
        raise ValueError(f"接收端需要{label}，但没有已启用且可读取的{label}素材，请导入或启用对应分类。")
    values = []
    for record in records:
        if kind == "IMAGE":
            values.append(media.load_image(record["id"]))
        elif kind == "AUDIO":
            values.append(media.load_audio_clip(record["id"]))
        else:
            values.append(native_video(media, record))
    return values


def native_video(media, record):
    from comfy_api.latest import InputImpl
    import av
    clip = media.load_video_clip(record["id"])
    video = InputImpl.VideoFromFile(clip.path)
    # 新版 ComfyUI 的方向过滤器要求 PyAV Graph.threads；便携环境旧 PyAV 无此属性。
    # 只在这一兼容分支按需解码当前素材，交回原生 VideoFromComponents，不改全局过滤器。
    if not hasattr(av.filter.Graph(), "threads"):
        from fractions import Fraction
        import numpy as np
        import torch
        from comfy_api.latest import VideoComponents
        frames = [item["image"] for item in clip.iter_frames()]
        if not frames:
            raise ValueError("所选视频范围内没有可解码帧，请调整开始和结束时间。")
        images = torch.from_numpy(np.stack(frames).astype(np.float32) / 255.0)
        audio = None
        with av.open(clip.path) as container:
            has_audio = bool(container.streams.audio)
            stream = container.streams.video[0]
            frame_rate = Fraction(stream.average_rate or 1)
        if has_audio:
            from comfy_extras.nodes_audio import load
            import math
            waveform, rate = load(clip.path)
            waveform = waveform[:, math.ceil(clip.start * rate):math.ceil(clip.end * rate)]
            audio = {"waveform": waveform.unsqueeze(0), "sample_rate": rate}
        return InputImpl.VideoFromComponents(VideoComponents(images=images, audio=audio, frame_rate=frame_rate))
    if record.get("range", {}).get("mode") == "custom":
        if not hasattr(video, "as_trimmed"):
            raise ValueError("当前 ComfyUI 原生视频接口不支持范围裁剪，请更新 ComfyUI，或先将视频范围设为完整素材。")
        video = video.as_trimmed(start_time=clip.start, duration=clip.end - clip.start, strict_duration=False)
        if video is None:
            raise ValueError("视频范围无法读取，请重新设置开始和结束时间。")
    return video
