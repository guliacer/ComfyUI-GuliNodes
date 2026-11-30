import comfy.sample
import comfy.utils
import comfy.model_management
import latent_preview
import torch

from .aspect_ratio import ASPECT_PRESETS, LATENT_ASPECT_RATIOS, ORIENTATION_TYPES, SIDE_TYPES, _empty_latent


ZIMAGE_SAMPLERS = ["euler", "euler_a", "dpmpp_2m", "dpmpp_2m_sde", "dpmpp_3m_sde"]
ZIMAGE_SCHEDULERS = ["simple", "normal", "sgm_uniform", "beta"]


def _对齐到八(value: int) -> int:
    return max(8, (int(value) // 8) * 8)


def _应用画面方向(width: int, height: int, 画面方向: str) -> tuple[int, int]:
    if 画面方向 == "横屏" and width < height:
        return height, width
    if 画面方向 == "竖屏" and width > height:
        return height, width
    return width, height


def _计算Latent尺寸(宽高比例: str, 边长: int, 边长类型: str, 画面方向: str) -> tuple[int, int]:
    wr, hr = ASPECT_PRESETS[宽高比例]
    wr, hr = _应用画面方向(wr, hr, 画面方向)
    if 边长类型 == "最长边":
        width = 边长 if wr > hr else int(边长 * wr / hr)
        height = int(边长 * hr / wr) if wr > hr else 边长
    else:
        height = 边长 if wr > hr else int(边长 * hr / wr)
        width = int(边长 * wr / hr) if wr > hr else 边长
    return _对齐到八(width), _对齐到八(height)


def _读取图像宽高(图像: torch.Tensor, 输入名称: str) -> tuple[int, int]:
    if 图像 is None:
        raise ValueError(f"{输入名称}输入为空，无法读取图像尺寸。")
    if len(图像.shape) == 4:
        高度, 宽度 = 图像.shape[1], 图像.shape[2]
    elif len(图像.shape) == 3:
        高度, 宽度 = 图像.shape[0], 图像.shape[1]
    else:
        raise ValueError(f"{输入名称}输入的图像维度无效: {tuple(图像.shape)}")

    宽度 = int(宽度)
    高度 = int(高度)
    if 宽度 <= 0 or 高度 <= 0:
        raise ValueError(f"{输入名称}输入的图像尺寸无效: {宽度}x{高度}")
    return 宽度, 高度


def _从图像比例计算Latent尺寸(图像: torch.Tensor, 边长: int, 边长类型: str) -> tuple[int, int]:
    宽度, 高度 = _读取图像宽高(图像, "原比例")
    if 边长类型 == "最长边":
        if 宽度 >= 高度:
            目标宽度 = 边长
            目标高度 = int(边长 * 高度 / 宽度)
        else:
            目标宽度 = int(边长 * 宽度 / 高度)
            目标高度 = 边长
    else:
        if 宽度 >= 高度:
            目标宽度 = int(边长 * 宽度 / 高度)
            目标高度 = 边长
        else:
            目标宽度 = 边长
            目标高度 = int(边长 * 高度 / 宽度)
    return _对齐到八(目标宽度), _对齐到八(目标高度)


def _从图像尺寸计算Latent尺寸(图像: torch.Tensor) -> tuple[int, int]:
    宽度, 高度 = _读取图像宽高(图像, "原尺寸")
    return _对齐到八(宽度), _对齐到八(高度)


def _创建空Latent(宽度: int, 高度: int, 批量大小: int) -> dict:
    latent_kwargs = {"device": comfy.model_management.intermediate_device()}
    if hasattr(comfy.model_management, "intermediate_dtype"):
        latent_kwargs["dtype"] = comfy.model_management.intermediate_dtype()
    return _empty_latent(批量大小, 宽度, 高度, **latent_kwargs)


def _执行ZImage采样(
    模型,
    种子,
    步数,
    引导强度,
    采样器,
    调度器,
    正向提示词,
    负向提示词,
    Latent图像,
    降噪强度,
) -> dict:
    latent = Latent图像
    latent_samples = latent["samples"]
    latent_samples = comfy.sample.fix_empty_latent_channels(
        模型, latent_samples, latent.get("downscale_ratio_spacial", None)
    )

    batch_inds = latent.get("batch_index", None)
    noise = comfy.sample.prepare_noise(latent_samples, 种子, batch_inds)

    noise_mask = latent.get("noise_mask", None)

    callback = latent_preview.prepare_callback(模型, 步数)
    disable_pbar = not comfy.utils.PROGRESS_BAR_ENABLED
    try:
        samples = comfy.sample.sample(
            模型,
            noise,
            步数,
            引导强度,
            采样器,
            调度器,
            正向提示词,
            负向提示词,
            latent_samples,
            denoise=降噪强度,
            noise_mask=noise_mask,
            callback=callback,
            disable_pbar=disable_pbar,
            seed=种子,
        )
    except Exception as e:
        raise RuntimeError(f"Z-Image采样失败: {e}") from e
    out = latent.copy()
    # 适配后记录模型的实际倍率，避免下游丢失尺寸信息或沿用入参的 8 倍标记。
    out["downscale_ratio_spacial"] = 模型.get_model_object("latent_format").spacial_downscale_ratio
    out["samples"] = samples
    return out


class GGZImageSampler:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "模型": ("MODEL",),
                "种子": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 0xFFFFFFFFFFFFFFFF,
                        "control_after_generate": True,
                    },
                ),
                "步数": (
                    "INT",
                    {"default": 10, "min": 4, "max": 20, "step": 1},
                ),
                "引导强度": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.0, "max": 14.0, "step": 0.1, "round": 0.01},
                ),
                "采样器": (ZIMAGE_SAMPLERS,),
                "调度器": (ZIMAGE_SCHEDULERS,),
                "正向提示词": ("CONDITIONING",),
                "负向提示词": ("CONDITIONING",),
                "Latent图像": ("LATENT",),
                "降噪强度": (
                    "FLOAT",
                    {"default": 0.9, "min": 0.0, "max": 1.0, "step": 0.01},
                ),
            }
        }

    RETURN_TYPES = ("LATENT",)
    FUNCTION = "sample"
    CATEGORY = "GuliNodes/采样"

    def sample(
        self,
        模型,
        种子,
        步数,
        引导强度,
        采样器,
        调度器,
        正向提示词,
        负向提示词,
        Latent图像,
        降噪强度=1.0,
    ):
        out = _执行ZImage采样(
            模型,
            种子,
            步数,
            引导强度,
            采样器,
            调度器,
            正向提示词,
            负向提示词,
            Latent图像,
            降噪强度,
        )
        return (out,)


NODE_CLASS_MAPPINGS = {
    "GGZImageSampler": GGZImageSampler,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "GGZImageSampler": "GG Z-Image采样器",
}
