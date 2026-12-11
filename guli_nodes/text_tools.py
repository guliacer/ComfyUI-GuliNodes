import json

from .final_prompt import capture_final_prompt


TEXT_CATEGORY = "GuliNodes/文本"
CONCAT_NODE_ID = "GGTextConcat"
CONCAT_DISPLAY_NAME = "GG 文本拼接"
MAX_SLOTS = 20
SLOT_PREFIX = "文本"
SEPARATOR_NAME = "分隔符"
# 默认分隔：换行 + 空白行（两段之间空一行）。
DEFAULT_SEPARATOR = "\n\n"


def _concat_slot_name(index: int) -> str:
    return f"{SLOT_PREFIX}{index}"


def _clean_part(value) -> str:
    """去掉每段首尾空白，避免和分隔符叠出多余空行；段内换行原样保留。"""
    return str(value or "").strip()


def _separator_text(separator) -> str:
    """默认「换行 + 空白行」；填了自定义分隔符时，让分隔符单独占一行、上下各留一个空白行。"""
    custom = str(separator or "").strip()
    if not custom:
        return DEFAULT_SEPARATOR
    return f"{DEFAULT_SEPARATOR}{custom}{DEFAULT_SEPARATOR}"


def _join_texts(parts, separator="") -> str:
    cleaned = [text for text in (_clean_part(part) for part in parts) if text]
    if not cleaned:
        return ""
    if len(cleaned) == 1:
        return cleaned[0]
    return _separator_text(separator).join(cleaned)


class GGTextConcat:
    """把多段文本按分隔符合并成一段。

    槽位 `文本1` … `文本20` 全部声明成可选：前端只展示「用到最后一个 + 2」个，
    填字或接上线都会自动多出下一个空槽（见 web/gg-text-concat.js）。
    拼接规则只写在这里，前端不重复实现一份。
    """

    @classmethod
    def INPUT_TYPES(cls):
        # 顺序即控件顺序：20 个文本槽在前，分隔符在最后（与 Concatenate Text 一致）。
        optional = {
            _concat_slot_name(index): (
                "STRING",
                {
                    "default": "",
                    "multiline": True,
                    "dynamicPrompts": False,
                    "tooltip": f"第 {index} 段文本；留空会被跳过。",
                },
            )
            for index in range(1, MAX_SLOTS + 1)
        }
        optional[SEPARATOR_NAME] = (
            "STRING",
            {
                "default": "",
                "multiline": False,
                "tooltip": "留空时用「换行 + 空白行」分隔；填写后分隔符单独占一行，上下各留一个空白行。",
            },
        )
        return {"required": {}, "optional": optional, "hidden": {"unique_id": "UNIQUE_ID"}}

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("文本",)
    FUNCTION = "concat"
    CATEGORY = TEXT_CATEGORY
    DESCRIPTION = (
        f"把最多 {MAX_SLOTS} 段文本按顺序拼成一段：默认用换行 + 空白行分隔，"
        "填了自定义分隔符时让它单独占一行、上下各空一行；空段自动跳过。"
    )

    def concat(self, 分隔符="", unique_id=None, **kwargs):
        parts = [kwargs.get(_concat_slot_name(index), "") for index in range(1, MAX_SLOTS + 1)]
        text = _join_texts(parts, 分隔符)
        # 拼接结果是运行时产物（槽位值散在多个输入里），上报给「保存提示词 TXT」。
        capture_final_prompt(text, unique_id, "文本")
        return (text,)


BATCH_NODE_ID = "GGPromptBatchRun"
BATCH_DISPLAY_NAME = "GG 提示词批量运行"
# 前端逐个排队时写入「本次取第几个非空文本框」，1 起算；后端据此输出当前提示词。
BATCH_INDEX_NAME = "运行序号"


class GGPromptBatchRun:
    """把多个独立文本框逐条输出，配合前端「启动」按钮排队运行。

    与 `GGTextConcat` 相反：这里**不拼接**，每个文本框都是一条独立提示词。
    前端按「有内容的文本框数量」自动排队 N 次，每次把「运行序号」设为 1..N，
    本节点便输出第 N 个非空文本框的内容给下游（如 CLIP 文本编码）。

    槽位 `文本1` … `文本20` 与文本拼接一致：前端只展示「用到最后一个 + 2」个，
    填字或接线自动多出下一个空槽，清空某个框只清它自己、不搬动其它框。
    """

    @classmethod
    def INPUT_TYPES(cls):
        optional = {
            _concat_slot_name(index): (
                "STRING",
                {
                    "default": "",
                    "multiline": True,
                    "dynamicPrompts": False,
                    "tooltip": f"第 {index} 条提示词；留空会被跳过，不占用运行次数。",
                },
            )
            for index in range(1, MAX_SLOTS + 1)
        }
        # 前端排队时逐个改写；隐藏控件只传值不展示（见 web/gg-prompt-batch-run.js）。
        optional[BATCH_INDEX_NAME] = (
            "INT",
            {
                "default": 1,
                "min": 1,
                "max": MAX_SLOTS,
                "step": 1,
                "tooltip": "本次输出第几条非空提示词；由「启动」按钮自动设置，通常无需手动改。",
            },
        )
        return {"required": {}, "optional": optional, "hidden": {"unique_id": "UNIQUE_ID"}}

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("当前提示词",)
    FUNCTION = "pick"
    CATEGORY = TEXT_CATEGORY
    DESCRIPTION = (
        f"最多 {MAX_SLOTS} 条独立提示词，按「启动」后逐条输出：第 N 次运行取第 N 个非空文本框的内容，"
        "空框自动跳过、不占用运行次数。不拼接、无分隔符。"
    )

    @staticmethod
    def _active_parts(kwargs):
        """非空文本框的原始列表（保留文本1..文本20 的顺序，空框跳过）。"""
        return [
            _clean_part(kwargs.get(_concat_slot_name(index), ""))
            for index in range(1, MAX_SLOTS + 1)
            if _clean_part(kwargs.get(_concat_slot_name(index), ""))
        ]

    def pick(self, **kwargs):
        try:
            index = int(kwargs.get(BATCH_INDEX_NAME, 1) or 1)
        except (TypeError, ValueError):
            index = 1
        parts = self._active_parts(kwargs)
        # 序号越界（用户手动运行、或刚清空了靠前的框）时回退：
        # 有内容就取最后一条，全空就返回空串，绝不让下游拿到过期的旧文本。
        if not parts:
            text = ""
        elif 1 <= index <= len(parts):
            text = parts[index - 1]
        else:
            text = parts[-1]
        capture_final_prompt(text, kwargs.get("unique_id"), "当前提示词")
        return (text,)


NODE_CLASS_MAPPINGS = {
    CONCAT_NODE_ID: GGTextConcat,
    BATCH_NODE_ID: GGPromptBatchRun,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    CONCAT_NODE_ID: CONCAT_DISPLAY_NAME,
    BATCH_NODE_ID: BATCH_DISPLAY_NAME,
}
