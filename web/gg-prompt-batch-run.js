import { app } from "../../scripts/app.js";
import { watchNodeState, isUserResizingNode } from "./gg-nodes2.js";
import { lockRowLayoutHeight } from "./gg-widget-rows.js";

// ---------------------------------------------------------------------------
// GG 提示词批量运行
//
// 每个文本框是一条**独立**提示词，不拼接、无分隔符。
// 触发方式用 ComfyUI 官方的「运行」按钮：点一次运行，本扩展挂钩 app.queuePrompt，
// 若当前图里有本节点且有 N 个非空文本框，就把它展开成 N 次运行，第 i 次把
// 「运行序号」设为 i，后端便输出第 i 条提示词，下游每次拿到不同内容。
//
// 为什么不在节点上画按钮：用户要求直接用官方运行按钮；而且自绘 button widget
// 会把 null 值写进 widgets_values 首位，读档时所有文本框值整体错一位。现在
// 「运行序号」控件在前端隐藏（值仍进 prompt，实测隐藏控件照常序列化）。
//
// 文本框显隐沿用「GG 文本拼接」的口径（填一个自动长出下一个、清空某框只清它自己、
// 接线的槽位交还前端），代码各自独立一份，避免和文本拼接的样式耦合。
// ---------------------------------------------------------------------------

const NODE_NAME = "GGPromptBatchRun";
const SLOT_PREFIX = "文本";
const MAX_SLOTS = 20;
const INDEX_NAME = "运行序号";
const HIDDEN_TYPE = "ggHiddenBatchSlot";
const MIN_VISIBLE = 1;
const MIN_WIDTH = 340;
const MIN_HEIGHT = 80;

// 挂钩标记（Symbol.for 跨模块实例稳定，避免重复安装）
const QUEUE_HOOK = Symbol.for("ComfyUI.GuliNodes.PromptBatchRun.queueHook");
let expanding = false;

function slotName(index) {
  return `${SLOT_PREFIX}${index}`;
}

function getWidget(node, name) {
  return node?.widgets?.find((widget) => widget?.name === name) ?? null;
}

function slotEntries(node) {
  if (node._ggBatchEntries) return node._ggBatchEntries;
  const entries = [];
  for (let index = 1; index <= MAX_SLOTS; index += 1) {
    const widget = getWidget(node, slotName(index));
    if (widget) entries.push({ index, widget });
  }
  node._ggBatchEntries = entries;
  return entries;
}

function hasText(widget) {
  return String(widget?.value ?? "").trim().length > 0;
}

// 接线槽位的值来自上游，控件由前端按「已连线」自己藏起来；既不该由我们压成隐藏
// 类型，也不该计入「显示几个」（控件里残留的旧文字是死数据）。
function isSocketSlot(node, widget) {
  return (node?.inputs ?? []).some(
    (input) => input?.widget?.name === widget?.name && input.link != null,
  );
}

// 显示范围 = 最后一个有字的槽位后面留一个空框；末尾已接线的槽位继续往后顺延，
// 保证「接了线还能打字」。只在末尾顺延，避免隔着空位接线时把中间空框全撑出来。
function visibleSlotCount(node, entries) {
  let lastText = 0;
  const wired = new Set();
  for (const { index, widget } of entries) {
    if (isSocketSlot(node, widget)) {
      wired.add(index);
      continue;
    }
    if (hasText(widget)) lastText = index;
  }
  let visible = Math.max(MIN_VISIBLE, lastText + 1);
  while (visible < MAX_SLOTS && wired.has(visible)) visible += 1;
  return Math.min(MAX_SLOTS, visible);
}

// 非空文本框数量 = 要排队的运行次数；和后端 _active_parts 口径一致（trim 后非空）。
function activeSlotCount(node, entries) {
  let count = 0;
  for (const { widget } of entries) {
    if (isSocketSlot(node, widget)) continue;
    if (hasText(widget)) count += 1;
  }
  return count;
}

function hideSlot(widget) {
  if (!widget || widget._ggBatchHidden) return;
  widget._ggBatchHidden = true;
  widget._ggBatchType = widget.type;
  widget._ggBatchComputeSize = widget.computeSize;
  widget.hidden = true;
  widget.type = HIDDEN_TYPE;
  widget.computeSize = () => [0, -4];
  delete widget._ggBatchReleased;
}

function showSlot(widget) {
  if (!widget || !widget._ggBatchHidden) return;
  releaseSlot(widget);
  widget.hidden = false;
}

// 交还给前端：只还原类型与尺寸，不动 hidden（接线控件的 hidden 归前端管）。
function releaseSlot(widget) {
  if (!widget || !widget._ggBatchHidden) return false;
  if (widget._ggBatchType != null) widget.type = widget._ggBatchType;
  if (widget._ggBatchComputeSize) widget.computeSize = widget._ggBatchComputeSize;
  else delete widget.computeSize;
  delete widget._ggBatchHidden;
  delete widget._ggBatchType;
  delete widget._ggBatchComputeSize;
  widget._ggBatchReleased = true;
  return true;
}

// 隐藏「运行序号」控件：不展示，但保留在 widgets 数组里，值照常进 prompt。
function hideIndexWidget(node) {
  const widget = getWidget(node, INDEX_NAME);
  if (!widget || widget._ggBatchHidden) return;
  widget._ggBatchHidden = true;
  widget._ggBatchType = widget.type;
  widget._ggBatchComputeSize = widget.computeSize;
  widget.hidden = true;
  widget.type = HIDDEN_TYPE;
  widget.computeSize = () => [0, -4];
}

function fitState(node) {
  return (node._ggBatchFit ??= {});
}

function fitNode(node) {
  const state = fitState(node);
  if (!state.ready) return;
  const computed = typeof node?.computeSize === "function" ? node.computeSize() : null;
  if (!computed) return;
  const width = Math.max(MIN_WIDTH, Number(node.size?.[0]) || 0, Number(computed[0]) || 0);
  const naturalHeight = Math.max(MIN_HEIGHT, Number(computed[1]) || 0);
  const floor = state.settling
    ? Math.max(MIN_HEIGHT, Math.round(Number(state.settleFloor) || 0))
    : Math.max(MIN_HEIGHT, Math.round(Number(state.manualHeight) || 0));
  const height = Math.max(naturalHeight, floor);
  const current = [Number(node.size?.[0]) || 0, Number(node.size?.[1]) || 0];
  if (Math.abs(current[0] - width) < 1 && Math.abs(current[1] - height) < 1) {
    if (!state.settling) {
      state.manualHeight = height;
      lockRowLayoutHeight(node, height);
    }
    return;
  }
  state.applyingFit = true;
  try {
    node.setSize?.([width, height]);
    node.size = [width, height];
  } finally {
    state.applyingFit = false;
  }
  if (!state.settling) {
    state.manualHeight = height;
    lockRowLayoutHeight(node, height);
  }
  node.setDirtyCanvas?.(true, true);
  node.graph?.setDirtyCanvas?.(true, true);
}

function syncSlots(node, force = false) {
  const entries = slotEntries(node);
  if (!entries.length) return 0;
  const visible = visibleSlotCount(node, entries);
  if (!force && node._ggBatchVisible === visible) return visible;
  node._ggBatchVisible = visible;

  let changed = false;
  for (const { index, widget } of entries) {
    if (isSocketSlot(node, widget)) {
      if (releaseSlot(widget)) changed = true;
      if (!widget._ggBatchReleased) {
        widget._ggBatchReleased = true;
        changed = true;
      }
      continue;
    }
    if (index <= visible) {
      if (widget._ggBatchHidden) {
        showSlot(widget);
        changed = true;
      } else if (widget._ggBatchReleased && widget.hidden) {
        widget.hidden = false;
        delete widget._ggBatchReleased;
        changed = true;
      }
    } else if (!widget._ggBatchHidden) {
      hideSlot(widget);
      changed = true;
    }
  }
  if (changed || force) fitNode(node);
  return visible;
}

function isBatchNode(node) {
  return Boolean(node) && (node.comfyClass === NODE_NAME || node.type === NODE_NAME);
}

function findActiveBatchNode() {
  const graph = app.canvas?.getCurrentGraph?.() ?? app.graph;
  for (const node of graph?._nodes ?? []) {
    if (!isBatchNode(node)) continue;
    if (activeSlotCount(node, slotEntries(node)) > 0) return node;
  }
  return null;
}

// 挂钩官方运行入口：一次「运行」→ 按本节点非空文本框数量展开成 N 次。
// 展开出的 N 次调用直接透传（expanding 标志），不会再次被展开。
function installQueueHook() {
  if (app[QUEUE_HOOK]) return;
  const original = app.queuePrompt;
  if (typeof original !== "function") return;

  const wrapped = async function (...args) {
    if (expanding) return original.apply(this, args);
    const node = findActiveBatchNode();
    const count = node ? activeSlotCount(node, slotEntries(node)) : 0;
    if (count <= 1) return original.apply(this, args);

    const indexWidget = getWidget(node, INDEX_NAME);
    if (!indexWidget) return original.apply(this, args);

    expanding = true;
    const previous = indexWidget.value;
    try {
      for (let i = 1; i <= count; i += 1) {
        indexWidget.value = i;
        // original 内部重新 graphToPrompt，此刻的「运行序号」写进本次 prompt。
        await original.apply(this, args);
      }
      app.extensionManager?.toast?.add?.(`已按 ${count} 条提示词依次运行`, "info");
    } catch (error) {
      console.error("[GGPromptBatchRun] 批量运行失败：", error);
      app.extensionManager?.toast?.add?.(`批量运行失败：${error?.message || error}`, "error");
      throw error;
    } finally {
      indexWidget.value = previous;
      expanding = false;
    }
  };

  app[QUEUE_HOOK] = { original, wrapped };
  app.queuePrompt = wrapped;
}

function setupNode(node) {
  if (!isBatchNode(node)) return;
  node._ggBatchEntries = null;
  node._ggBatchVisible = -1;
  const entries = slotEntries(node);
  if (!entries.length) return;

  hideIndexWidget(node);

  const state = fitState(node);
  if (!state.hooked) {
    state.hooked = true;
    const originalOnResize = node.onResize;
    node.onResize = function (size) {
      const result = originalOnResize?.apply(this, arguments);
      if (!state.applyingFit && isUserResizingNode(this)) {
        const height = Math.round(Number(size?.[1] ?? this.size?.[1]) || 0);
        if (height > 0) {
          state.settling = false;
          state.manualHeight = height;
          lockRowLayoutHeight(this, height);
        }
      }
      return result;
    };
  }

  const stored = Math.round(Number(node._ggBatchStoredHeight) || 0);
  state.settling = true;
  state.settleFloor = stored;
  if (stored > 0) {
    state.manualHeight = Math.max(Number(state.manualHeight) || 0, stored);
  } else if (!state.initialHeightApplied) {
    state.initialHeightApplied = true;
    state.manualHeight = MIN_HEIGHT;
  }
  state.manualHeight = Math.max(MIN_HEIGHT, Math.round(Number(state.manualHeight) || 0));
  lockRowLayoutHeight(node, Math.max(MIN_HEIGHT, stored));

  if (!node._ggBatchWrapped) {
    node._ggBatchWrapped = true;
    for (const { widget } of entries) {
      const originalCallback = widget.callback;
      widget.callback = function (...args) {
        const result = originalCallback?.apply(this, args);
        syncSlots(node);
        return result;
      };
    }
  }

  for (const timer of state.fitTimers ?? []) clearTimeout(timer);
  state.ready = false;
  syncSlots(node);
  state.fitTimers = [
    setTimeout(() => { state.ready = true; syncSlots(node, true); }, 120),
    setTimeout(() => { state.ready = true; syncSlots(node, true); }, 320),
    setTimeout(() => {
      state.ready = true;
      syncSlots(node, true);
      state.settling = false;
      state.manualHeight = Math.max(state.manualHeight, Math.round(Number(node.size?.[1]) || 0));
      lockRowLayoutHeight(node, state.manualHeight);
    }, 800),
  ];
  watchNodeState(node, "prompt-batch-run", (enabled) => { if (enabled) syncSlots(node); });
}

app.registerExtension({
  name: "ComfyUI.GuliNodes.PromptBatchRun",

  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_NAME || nodeType.prototype._ggBatchProtoPatched) return;
    nodeType.prototype._ggBatchProtoPatched = true;

    const originalOnNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function (...args) {
      const result = originalOnNodeCreated?.apply(this, args);
      setTimeout(() => setupNode(this), 0);
      return result;
    };

    const originalOnConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (...args) {
      const result = originalOnConfigure?.apply(this, args);
      this._ggBatchStoredHeight = Math.round(Number(args?.[0]?.size?.[1]) || 0);
      setTimeout(() => setupNode(this), 0);
      return result;
    };

    const originalOnConnectionsChange = nodeType.prototype.onConnectionsChange;
    nodeType.prototype.onConnectionsChange = function (...args) {
      const result = originalOnConnectionsChange?.apply(this, args);
      if (isBatchNode(this)) setTimeout(() => syncSlots(this, true), 0);
      return result;
    };

    const originalOnDrawForeground = nodeType.prototype.onDrawForeground;
    nodeType.prototype.onDrawForeground = function (...args) {
      const result = originalOnDrawForeground?.apply(this, args);
      if (isBatchNode(this)) syncSlots(this);
      return result;
    };
  },

  setup() {
    installQueueHook();
  },

  nodeCreated(node) {
    if (isBatchNode(node)) setTimeout(() => setupNode(node), 0);
  },

  loadedGraphNode(node) {
    if (isBatchNode(node)) setTimeout(() => setupNode(node), 0);
  },
});
