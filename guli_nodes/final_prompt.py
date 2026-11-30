"""从工作图追踪「真正用于采样的正向提示词」文本。

官方做法（ComfyUI execution.py 的 PROMPT hidden 输入）：保存节点拿到的
prompt 是完整工作图，节点输入里的连线形如 ["上游节点ID", 输出槽]；正向/负向
由采样器的 positive / negative 槽位区分，而不是节点名字。

本模块据此从采样器反向追踪到产出 CONDITIONING 的节点，读取其文本输入。
优化后的文本是运行时产物、静态图里看不到，因此编码节点在执行时把实际收到的
终值记录到 _captured（按节点 ID），追踪到节点后按 ID 精确取回。
"""

from collections import deque

_MAX_CAPTURES = 64
# {节点ID: {输入名: 文本}}，由编码节点执行时写入（运行时终值）
_by_node = {}
_node_order = deque(maxlen=_MAX_CAPTURES)


def capture_final_prompt(text, node_id=None, input_name=None):
    """编码节点在真正使用文本前调用，记下运行时终值；空串忽略。"""
    if not isinstance(text, str) or not text.strip():
        return
    text = text.strip()
    if node_id is not None:
        slot = _by_node.setdefault(str(node_id), {})
        if input_name is not None:
            slot[str(input_name)] = text
        else:
            slot["*"] = text
        if str(node_id) not in _node_order:
            _node_order.append(str(node_id))


def prompts_for_nodes(node_ids):
    """按给定节点 ID 顺序取回记录的文本；缺失的不返回。"""
    result = []
    for node_id in node_ids:
        slot = _by_node.get(str(node_id))
        if not slot:
            continue
        for key in ("正向提示词", "正向", "text", "prompt", "文本", "*"):
            text = slot.get(key)
            if text:
                result.append(text)
                break
    return result


def take_final_prompts(count):
    """按记录顺序取最近 count 个节点的文本（hook/ID 不可用时的兜底）。"""
    if count <= 0:
        return []
    result = []
    for node_id in list(_node_order)[-min(int(count), _MAX_CAPTURES):]:
        texts = prompts_for_nodes([node_id])
        if texts:
            result.append(texts[0])
    return result
