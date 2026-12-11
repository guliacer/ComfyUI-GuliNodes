"""沿保存节点的正向链追踪到编码器边界，不把中间文本冒充实际编码值。"""

import re

_LINK = re.compile(r"^\d+(?::\d+)*$")
_POSITIVE_INPUTS = ("positive", "positive_prompt", "prompt_positive", "正向", "正向提示词", "正面提示词", "conditioning", "conditions", "guider", "guide")
_TEXT_INPUTS = ("正向提示词", "正向", "text", "prompt", "文本", "提示词", "text_g", "text_l", "t5xxl")
_BRANCH_PAIRS = (("on_true", "on_false"), ("if_true", "if_false"), ("branch_true", "branch_false"), ("onTrue", "onFalse"))
_FLAG_KEYS = ("boolean", "condition", "switch", "条件", "开关")


def _is_link(value):
    return (isinstance(value, (list, tuple)) and len(value) == 2
            and isinstance(value[1], int) and bool(_LINK.fullmatch(str(value[0]))))


def _selected_branch(inputs, class_type="", resolve=None):
    """None 表示普通节点，空串表示已识别选择器但当前分支未知。"""
    if class_type == "GGSwitchBranch":
        names = [name for name in inputs if re.fullmatch(r"(?:autogrow\.)?输入\d+", str(name))]
        selected = inputs.get("生效输入")
        if resolve is not None and _is_link(selected):
            selected = resolve(selected)
        if not names or not isinstance(selected, str):
            return ""
        if not selected:
            return min(names, key=lambda name: int(re.search(r"\d+$", name).group()))
        for name in names:
            if name == selected or name == "autogrow." + selected:
                return name
        return ""
    for true_key, false_key in _BRANCH_PAIRS:
        if true_key not in inputs and false_key not in inputs:
            continue
        for flag_key in _FLAG_KEYS:
            flag = inputs.get(flag_key)
            if resolve is not None and _is_link(flag):
                flag = resolve(flag)
            if isinstance(flag, bool):
                return true_key if flag else false_key
        # 未知布尔连线不能假选，也不能把未执行的两支合并成提示词。
        return ""
    return None


def _is_encoder(node):
    class_type = str(node.get("class_type") or "")
    inputs = node.get("inputs") or {}
    if class_type.startswith("CLIPTextEncode") or class_type == "GGPromptOptimizer":
        return True
    if not any(key in inputs for key in _TEXT_INPUTS):
        return False
    try:
        import nodes
        types = getattr(nodes.NODE_CLASS_MAPPINGS.get(class_type), "RETURN_TYPES", ())
        return any(str(value).upper().endswith("CONDITIONING") for value in types)
    except ImportError:
        return False


def find_positive_prompt(prompt, captured_lookup, target_node_id=None, runtime_lookup=None):
    """只在编码器消费边界读取文本；runtime_lookup 返回 (已知, 实际输出值)。"""
    if not isinstance(prompt, dict):
        return []
    results = []
    visited = set()

    def runtime(value, consumer_id):
        if runtime_lookup is not None:
            known, actual = runtime_lookup(value, consumer_id)
            if known:
                return True, actual
        return False, None

    def scalar(value, consumer_id, depth=0):
        if not _is_link(value):
            return value
        if depth > 24:
            return None
        known, actual = runtime(value, consumer_id)
        if known:
            return actual
        source = prompt.get(str(value[0])) or {}
        # 原生常量布尔值有明确语义；未知计算节点不能按输入值猜测输出。
        if source.get("class_type") == "PrimitiveBoolean" and value[1] == 0:
            flag = (source.get("inputs") or {}).get("value")
            return flag if isinstance(flag, bool) else None
        return None

    def text_value(value, consumer_id, depth=0):
        if isinstance(value, str):
            return value
        if not _is_link(value) or depth > 24:
            return None
        known, actual = runtime(value, consumer_id)
        if known:
            return actual if isinstance(actual, str) else None
        key = str(value[0])
        source = prompt.get(key)
        if not isinstance(source, dict):
            return None
        inputs = source.get("inputs") or {}
        selected = _selected_branch(inputs, source.get("class_type"), lambda flag: scalar(flag, key))
        if selected is not None:
            return text_value(inputs.get(selected), key, depth + 1) if selected else None
        # 直接接到编码器的已捕获 STRING 输出是消费值；不能继续穿过未知改写。
        if value[1] == 0:
            texts = captured_lookup([key])
            if texts:
                return texts[0]
        if source.get("class_type") in ("PrimitiveString", "PrimitiveStringMultiline") and value[1] == 0:
            literal = inputs.get("value")
            return literal if isinstance(literal, str) else None
        if source.get("class_type") == "Reroute":
            links = [item for item in inputs.values() if _is_link(item)]
            if len(links) == 1:
                return text_value(links[0], key, depth + 1)
        return None

    def walk(node_id, depth=0):
        key = str(node_id)
        node = prompt.get(key)
        if not isinstance(node, dict) or depth > 24 or key in visited:
            return
        visited.add(key)
        inputs = node.get("inputs") or {}
        selected = _selected_branch(inputs, node.get("class_type"), lambda flag: scalar(flag, key))
        if selected is not None:
            value = inputs.get(selected)
            if selected and _is_link(value):
                walk(value[0], depth + 1)
            return
        if _is_encoder(node):
            texts = captured_lookup([key])
            if texts:
                results.extend(texts)
                return
            for name in _TEXT_INPUTS:
                if name in inputs:
                    text = text_value(inputs[name], key)
                    if text is not None:
                        results.append(text)
            return
        positive_keys = {name for name in inputs if str(name).lower() in _POSITIVE_INPUTS}
        for name, value in inputs.items():
            low = str(name).lower()
            if "negative" in low or "负" in low or low in ("clip", "vae", "model", "unet"):
                continue
            if positive_keys and name not in positive_keys:
                continue
            if _is_link(value):
                walk(value[0], depth + 1)

    if target_node_id is not None:
        walk(target_node_id)
        return results

    def order_key(item):
        raw = str(item[0])
        head = raw.split(":", 1)[0]
        return (0, int(head), raw) if head.isdigit() else (1, 0, raw)

    for node_id, node in sorted(prompt.items(), key=order_key):
        if not isinstance(node, dict):
            continue
        if any(str(name).lower() in _POSITIVE_INPUTS and _is_link(value)
               for name, value in (node.get("inputs") or {}).items()):
            walk(node_id)
    return results
