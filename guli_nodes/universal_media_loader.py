"""GG 素材加载入口：一个自适应原生素材输出，界面状态不进入执行协议。"""
import hashlib
import json
from .media_data import GGMedia
from .media_store import resolve_media_path
from .media_routes import register_media_routes
from .media_output import requested_types, output_type, native_values


class GG_UniversalMediaLoader:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"素材配置": ("STRING", {"default": '{"version":1,"images":[],"videos":[],"audios":[]}', "multiline": True})},
                "hidden": {"prompt": "PROMPT", "unique_id": "UNIQUE_ID", "dynprompt": "DYNPROMPT"}}

    RETURN_TYPES = ("*",)
    OUTPUT_IS_LIST = (True,)
    RETURN_NAMES = ("素材",)
    FUNCTION = "load_media"
    CATEGORY = "GuliNodes/图像"
    DESCRIPTION = "管理图像、视频和音频素材，仅用一个端口，按接收端自动输出原生 IMAGE / VIDEO / AUDIO；多项已启用素材按顺序逐项输出，保留 GG_MEDIA 接收端兼容。"

    def load_media(self, 素材配置="{}", prompt=None, unique_id=None, dynprompt=None):
        media = GGMedia(素材配置)
        kind = output_type(media, prompt, unique_id, dynprompt)
        return {"ui": {"guli_media_errors": media.errors, "guli_media_output": [kind]}, "result": (native_values(media, kind),)}

    @classmethod
    def IS_CHANGED(cls, 素材配置="{}", prompt=None, unique_id=None, dynprompt=None):
        # ComfyUI 指纹阶段不注入 PROMPT / DYNPROMPT，无法看到下游改线。
        # 缺少图上下文时主动重算，禁止把上次的 IMAGE 缓存交给新的 AUDIO / VIDEO 接收端。
        if not prompt and dynprompt is None:
            return float("nan")
        digest = hashlib.sha256(素材配置.encode("utf-8"))
        # 下游类型变化也要失效缓存，避免图片接线改成音频后复用旧张量。
        requested = requested_types(prompt, unique_id, dynprompt)
        digest.update(json.dumps([sorted(kinds) for kinds in requested], sort_keys=True).encode())
        try:
            value = json.loads(素材配置)
            for category in ("images", "videos", "audios"):
                for record in value.get(category, []):
                    try:
                        stat = resolve_media_path(record.get("path")).stat()
                        digest.update(f"{stat.st_mtime_ns}:{stat.st_size}".encode())
                    except (ValueError, OSError):
                        digest.update(b"missing")
        except (ValueError, TypeError, AttributeError):
            return float("nan")
        return digest.hexdigest()


# ComfyUI 每个注册 ID 只支持一个分类；分类入口继承同一实现，避免前端菜单补丁。
# 原 ID 保留在图像分类，已有工作流无需迁移；各入口均管理全部三种素材。
class GG_UniversalMediaLoaderVideo(GG_UniversalMediaLoader):
    CATEGORY = "GuliNodes/视频"


class GG_UniversalMediaLoaderAudio(GG_UniversalMediaLoader):
    CATEGORY = "GuliNodes/音频"


register_media_routes()
NODE_CLASS_MAPPINGS = {
    "GG_UniversalMediaLoader": GG_UniversalMediaLoader,
    "GG_UniversalMediaLoaderVideo": GG_UniversalMediaLoaderVideo,
    "GG_UniversalMediaLoaderAudio": GG_UniversalMediaLoaderAudio,
}
NODE_DISPLAY_NAME_MAPPINGS = {node_id: "GG 素材加载" for node_id in NODE_CLASS_MAPPINGS}
