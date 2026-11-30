"""按官方做法从工作图追踪正向提示词。

ComfyUI 的 PROMPT hidden 输入（execution.py）把完整工作图交给保存节点，
节点输入里的连线是 ["上游节点ID", 输出槽]；正向/负向由采样器的
positive / negative 槽位区分，与节点名字、标题无关。

本模块只做一件事：从带 positive/conditioning 输入的节点（采样器、引导器等）
沿连线反向走，遇到产出 CONDITIONING 的节点就取回它记录的运行时终值。
不 hook 执行器，不改变 ComfyUI 任何行为。
"""

import re

# ComfyUI 子图里节点 ID 形如 "160:154"（外层节点:内层节点），多层还会继续跟冒号。
# 只认纯数字会把整条正向链断在入口，导致保存提示词写出空文件。
_LINK = re.compile(r"^\d+(?::\d+)*$")
# 采样器/引导器上代表「正向」的输入名（官方字段是 positive）
_POSITIVE_INPUTS = ("positive", "正向", "正向提示词", "conditioning", "conditions")

# 条件选择节点成对的分支键（easy ifElse 等），以及判定走哪一支的布尔开关键。
_BRANCH_PAIRS = (
    ("on_true", "on_false"),
    ("if_true", "if_false"),
    ("branch_true", "branch_false"),
    ("onTrue", "onFalse"),
)
_FLAG_KEYS = ("boolean", "condition", "switch", "条件", "开关")


def _selected_branch(inputs):
    """条件节点只沿实际选中的分支往回追踪。

    静态图里 on_true / on_false 两条都连着，布尔值是字面量。不区分就会把
    未走到的那条分支文本也抓进来，写出的 TXT 与真正采样的提示词不符。
    开关不是字面量时返回 None（两条都走，保守处理）。
    """
    for true_key, false_key in _BRANCH_PAIRS:
        if true_key not in inputs and false_key not in inputs:
            continue
        for flag_key in _FLAG_KEYS:
            flag = inputs.get(flag_key)
            if isinstance(flag, bool):
                return true_key if flag else false_key
        return None
    return None


def find_positive_prompt(prompt, captured_lookup):
    """从采样器正向输入反向追踪，返回正向编码节点的终值列表。

    prompt：官方 PROMPT hidden 输入给出的工作图
        {"节点ID": {"class_type": ..., "inputs": {输入名: 值或 ["节点ID", 槽]}}}
    captured_lookup：给定节点 ID 列表，返回其运行时记录的文本列表
    """
    if not isinstance(prompt, dict):
        return []
    results = []
    visited = set()

    def walk(node_id, depth=0):
        node = prompt.get(str(node_id))
        if not isinstance(node, dict) or depth > 24:
            return
        key = str(node_id)
        if key in visited:
            return
        visited.add(key)

        texts = captured_lookup([key])
        if texts:
            results.extend(texts)
            return

        inputs = node.get("inputs") or {}
        selected = _selected_branch(inputs)
        for name, value in inputs.items():
            low = str(name).lower()
            if "negative" in low or "负向" in low:
                continue
            if selected is not None and name != selected:
                continue
            if isinstance(value, (list, tuple)) and len(value) >= 2 and _LINK.match(str(value[0])):
                walk(str(value[0]), depth + 1)

    def order_key(item):
        raw = str(item[0])
        # 子图 ID 形如 "160:154"，按首段数字排序，保证和普通节点混排时顺序稳定。
        head = raw.split(":", 1)[0]
        return (0, int(head), raw) if head.isdigit() else (1, 0, raw)

    for node_id, node in sorted(prompt.items(), key=order_key):
        if not isinstance(node, dict):
            continue
        inputs = node.get("inputs") or {}
        is_entry = any(
            str(name).lower() in _POSITIVE_INPUTS
            and isinstance(value, (list, tuple)) and len(value) >= 2
            and _LINK.match(str(value[0]))
            for name, value in inputs.items()
        )
        if is_entry:
            walk(str(node_id))
    return results
