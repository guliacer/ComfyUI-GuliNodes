"""按宿主执行上下文记录实际提示词，并复用仍有效的宿主缓存。"""

from collections import OrderedDict, deque
import weakref

_MAX_CAPTURES = 256
# (prompt_id, 完整执行节点ID, list_index) -> {输入名: 文本}。
_by_node = OrderedDict()
_node_order = deque(maxlen=_MAX_CAPTURES)
# 只保留宿主输出的弱引用与文本；不能延长条件张量的 GPU 生命周期。
_cached_nodes = OrderedDict()


def _execution_context():
    try:
        from comfy_execution.utils import get_executing_context
        return get_executing_context()
    except ImportError:
        return None


def capture_final_prompt(text, node_id=None, input_name=None):
    """记录本次调用的终值；空串也是有效结果，必须覆盖同位置的旧文本。"""
    if not isinstance(text, str):
        return
    context = _execution_context()
    if context is not None:
        node_id = context.node_id
    if node_id is None:
        return
    key = (context.prompt_id if context else None, str(node_id),
           context.list_index if context else None)
    slot = _by_node.setdefault(key, {})
    slot[str(input_name) if input_name is not None else "*"] = text.strip()
    _by_node.move_to_end(key)
    if key not in _node_order:
        _node_order.append(key)
    while len(_by_node) > _MAX_CAPTURES:
        _by_node.popitem(last=False)


def _cache_entry(execution_list, node_id, consumer_id=None):
    if execution_list is None:
        return None
    try:
        # 执行列表还保留正在消费的输入，主缓存可能已经按内存策略移走它。
        if consumer_id is not None:
            entry = execution_list.get_cache(str(node_id), str(consumer_id))
            if entry is not None:
                return entry
        return execution_list.output_cache.get_local(str(node_id))
    except (AttributeError, KeyError):
        return None


def cached_input_value(link, consumer_id, execution_list):
    """读取宿主本次有效的输出槽，沿用执行器对列表输入的末项重复规则。"""
    if not isinstance(link, (list, tuple)) or len(link) != 2:
        return False, None
    entry = _cache_entry(execution_list, link[0], consumer_id)
    if entry is None:
        return False, None
    try:
        values = entry.outputs[link[1]]
        if not values:
            return False, None
        context = _execution_context()
        index = context.list_index if context and context.list_index is not None else 0
        return True, values[min(index, len(values) - 1)]
    except (IndexError, KeyError, TypeError):
        return False, None


def _slot_at_index(slots, index):
    if index in slots:
        return slots[index]
    if None in slots:
        return slots[None]
    # ComfyUI 的 slice_dict 对较短的列表重复末项，不读取后面的其它索引。
    indices = [key for key in slots if isinstance(key, int)]
    if index is not None and indices and index > max(indices):
        return slots[max(indices)]
    return None


def _output_anchor(value):
    if isinstance(value, (list, tuple)):
        for item in value:
            anchor = _output_anchor(item)
            if anchor is not None:
                return anchor
    else:
        try:
            weakref.ref(value)
            return value
        except TypeError:
            pass
    return None


def prompts_for_nodes(node_ids, execution_list=None, require_context=False):
    """仅取当前 prompt/list_index，或经宿主同一 CacheEntry 证明有效的捕获。"""
    context = _execution_context()
    prompt_id = context.prompt_id if context else None
    index = context.list_index if context else None
    result = []
    for node_id in node_ids:
        node_id = str(node_id)
        slots = {key[2]: value for key, value in _by_node.items()
                 if key[:2] == (prompt_id, node_id)}
        if require_context and context is None:
            slots = {}
        entry = _cache_entry(execution_list, node_id)
        anchor = _output_anchor(entry.outputs) if entry is not None else None
        cache_key = (node_id, id(entry.outputs)) if entry is not None else None
        if slots and anchor is not None:
            _cached_nodes[cache_key] = (weakref.ref(anchor), {i: dict(slot) for i, slot in slots.items()})
            _cached_nodes.move_to_end(cache_key)
            while len(_cached_nodes) > 64:
                _cached_nodes.popitem(last=False)
        elif not slots and entry is not None:
            previous = _cached_nodes.get(cache_key)
            if previous is not None and anchor is not None and previous[0]() is anchor:
                slots = previous[1]
        slot = _slot_at_index(slots, index)
        if slot is None:
            continue
        for key in ("正向提示词", "正向", "输出提示词", "text", "prompt", "文本", "*"):
            if key in slot:
                result.append(slot[key])
                break
    return result


def take_final_prompts(count):
    """兼容旧接口，但只返回当前执行上下文的捕获，不借用其它工作流。"""
    if count <= 0:
        return []
    context = _execution_context()
    prompt_id = context.prompt_id if context else None
    ids = list(dict.fromkeys(key[1] for key in _node_order if key[0] == prompt_id))
    return prompts_for_nodes(ids[-min(int(count), _MAX_CAPTURES):])
