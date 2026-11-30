"""GG 素材加载入口：一个 GG_MEDIA 输出，界面状态不进入执行协议。"""
import hashlib
import json
from .media_data import GGMedia
from .media_store import resolve_media_path
from .media_routes import register_media_routes


class GG_UniversalMediaLoader:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"素材配置": ("STRING", {"default": '{"version":1,"images":[],"videos":[],"audios":[]}', "multiline": True})}}

    RETURN_TYPES = ("GG_MEDIA",)
    RETURN_NAMES = ("media",)
    FUNCTION = "load_media"
    CATEGORY = "GuliNodes/图像"
    DESCRIPTION = "管理图像、视频和音频素材，只输出一个 GG_MEDIA；按需读取媒体，不自动解码全部素材。"

    def load_media(self, 素材配置="{}"):
        media = GGMedia(素材配置)
        return {"ui": {"guli_media_errors": media.errors}, "result": (media,)}

    @classmethod
    def IS_CHANGED(cls, 素材配置="{}"):
        digest = hashlib.sha256(素材配置.encode("utf-8"))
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
