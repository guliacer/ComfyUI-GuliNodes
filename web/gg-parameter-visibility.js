import { isNodes2, isUserResizingNode } from "./gg-nodes2.js";

// 独立于端口显隐；只改变展示，不改控件值、类型、条件显隐或连线。
const PROPERTY = "_gg_parameters_hidden";
const states = new WeakMap();
let enabled = true;
const DOM_CLASS = "gg-parameters-concealed";

export function parameterToggleEnabled() { return enabled; }
export function readParametersHidden(node) { return node?.properties?.[PROPERTY] === true; }
export function parametersHidden(node) { return enabled && readParametersHidden(node); }

export function isParameterWidget(widget) {
    if (!widget || widget._ggRowLayoutOutside === true || widget._ggParameterPreview === true) return false;
    const name = String(widget.name ?? "");
    // ComfyUI 的图像 / 视频 / 音频展示控件必须保留；按钮和配置面板仍是参数。
    return !/^\$\$.*(?:preview|image|video|audio)/i.test(name)
        && !/^(?:image|video|audio|preview|gg_image_comparer|gg_video_preview|gg_subgraph_media_preview)$/i.test(String(widget.type ?? ""));
}

export function hasParameters(node) { return node?.widgets?.some(isParameterWidget) === true; }

function sizeOf(node) {
    const size = node?.size;
    if (!size || size.length < 2) return null;
    const result = [Number(size[0]), Number(size[1])];
    return result.every(value => Number.isFinite(value) && value > 0) ? result : null;
}

function frozen(node, state) {
    return !!state?.size && !isUserResizingNode(node)
        && (parametersHidden(node) || performance.now() < state.settleUntil);
}

function restoreSize(node, state) {
    if (!frozen(node, state) || !node.size) return;
    // 部分布局直接写 Float64Array，不经过 setSize，绘制前后也要守住原尺寸。
    if (Number(node.size[0]) !== state.size[0]) node.size[0] = state.size[0];
    if (Number(node.size[1]) !== state.size[1]) node.size[1] = state.size[1];
}

function descriptor(object, key) {
    for (let current = object; current; current = Object.getPrototypeOf(current)) {
        const found = Object.getOwnPropertyDescriptor(current, key);
        if (found) return found;
    }
    return null;
}

function installWidget(node, widget, state) {
    if (!widget || state.widgets.has(widget)) return;
    state.widgets.add(widget);
    const original = descriptor(widget, "visibility");
    const own = Object.getOwnPropertyDescriptor(widget, "visibility");
    if (original && own?.configurable !== false) {
        let value = original.value;
        try {
            Object.defineProperty(widget, "visibility", {
                configurable: true,
                enumerable: own?.enumerable ?? false,
                get() {
                    const base = original.get ? original.get.call(this) : value;
                    if (!parametersHidden(node) || !isParameterWidget(this) || !base) return base;
                    // 覆盖读视图，原始 _visibility 继续由宿主与各节点管理。
                    return { ...base, suppression: { ...base.suppression, byExtension: true } };
                },
                set(next) {
                    if (original.set) original.set.call(this, next);
                    else if (!original.get) value = next;
                },
            });
        } catch (error) {
            console.warn("[GuliNodes] 参数可见性使用兼容回退：", error);
        }
    }
}

function syncDOM(widget, hidden) {
    const element = widget.element ?? widget.inputEl;
    if (!element?.classList) return;
    element.classList.toggle(DOM_CLASS, hidden);
    // 仅标记该控件的宿主，不能隐藏包含预览的节点公共父容器。
    const wrapper = element.closest?.(".dom-widget");
    if (wrapper && wrapper !== element) wrapper.classList.toggle(DOM_CLASS, hidden);
}

export function syncParameterVisibility(node) {
    const state = states.get(node);
    if (!state) return;
    const hidden = parametersHidden(node);
    if (hidden && !state.size) state.size = sizeOf(node);
    if (isUserResizingNode(node)) state.size = sizeOf(node);
    for (const widget of node.widgets ?? []) {
        installWidget(node, widget, state);
        syncDOM(widget, hidden && isParameterWidget(widget));
    }
    if (isNodes2() && node.graph?.getNodeById?.(node.id) === node) {
        // Vue 将可见性复制进自己的控件模型，实例 getter 不会触发已有视图更新。
        // 按控件名标记原生行；只隐藏显示，保留行高和原生端口锚点。
        const element = document.querySelector('.lg-node[data-node-id="' + CSS.escape(String(node.id)) + '"]');
        if (element) {
            const widgets = new Map((node.widgets ?? []).map(widget => [widget.name, widget]));
            for (const row of element.querySelectorAll('.lg-node-widget[data-widget-name]')) {
                const widget = widgets.get(row.dataset.widgetName);
                row.classList.toggle("gg-vue-parameter-concealed", hidden && !!widget && isParameterWidget(widget));
            }
        }
    }
    restoreSize(node, state);
}

export function setParametersHidden(node, hidden) {
    if (!node) return;
    installParameterToggle(node);
    const state = states.get(node);
    state.size = sizeOf(node);
    state.settleUntil = performance.now() + 600;
    node.properties ??= {};
    if (hidden) node.properties[PROPERTY] = true;
    else delete node.properties[PROPERTY];
    syncParameterVisibility(node);
    node.graph?.change?.();
    node.setDirtyCanvas?.(true, true);
    // 异步预览 / Vue 布局在后续帧才排版，仍使用切换前尺寸。
    for (const delay of [0, 80, 250, 550]) setTimeout(() => {
        if (!node.graph) return;
        syncParameterVisibility(node);
        node.setDirtyCanvas?.(true, true);
    }, delay);
}

export function setParameterToggleEnabled(value, nodes = []) {
    const next = value !== false;
    if (enabled === next) return;
    // 关闭总开关时恢复显示，保留各节点偏好；重新开启继续隐藏。
    for (const node of nodes) {
        const state = states.get(node);
        if (!state || !readParametersHidden(node)) continue;
        state.size = sizeOf(node);
        state.settleUntil = performance.now() + 600;
    }
    enabled = next;
    for (const node of nodes) syncParameterVisibility(node);
}

export function installParameterToggle(node) {
    if (!node || states.has(node)) return;
    const state = { size: null, settleUntil: 0, widgets: new WeakSet() };
    states.set(node, state);
    if (!document.getElementById("gg-parameter-visibility-style")) {
        const style = document.createElement("style");
        style.id = "gg-parameter-visibility-style";
        // display 不动，保留 DOM 控件原始自然高度与宿主的尺寸计算。
        style.textContent = "." + DOM_CLASS + ",.gg-vue-parameter-concealed{visibility:hidden!important;pointer-events:none!important}" +
            ".gg-vue-parameter-concealed .lg-slot{visibility:visible!important;pointer-events:auto!important}" +
            ".gg-vue-ports-hidden .gg-vue-parameter-concealed .lg-slot{visibility:hidden!important;pointer-events:none!important}";
        document.head.append(style);
    }
    for (const key of ["isWidgetVisible", "isWidgetRowVisible"]) {
        const original = node[key];
        node[key] = function (widget, ...args) {
            if (parametersHidden(this) && isParameterWidget(widget)) return false;
            return original ? original.call(this, widget, ...args) : !widget?.hidden;
        };
    }
    const compute = node.computeSize;
    if (typeof compute === "function") node.computeSize = function (...args) {
        if (frozen(this, state)) return state.size.slice();
        if (parametersHidden(this) && isUserResizingNode(this)) return [80, 44];
        return compute.apply(this, args);
    };
    const setSize = node.setSize;
    if (typeof setSize === "function") node.setSize = function (size, ...args) {
        const user = isUserResizingNode(this);
        if (user) state.size = size?.length >= 2 ? Array.from(size, Number) : sizeOf(this);
        const result = setSize.call(this, frozen(this, state) ? state.size.slice() : size, ...args);
        if (user) state.size = sizeOf(this);
        restoreSize(this, state);
        return result;
    };
    const resize = node.onResize;
    node.onResize = function (...args) {
        if (isUserResizingNode(this)) state.size = sizeOf(this);
        const result = resize?.apply(this, args);
        restoreSize(this, state);
        return result;
    };
    const serialize = node.serialize;
    if (typeof serialize === "function") node.serialize = function (...args) {
        syncParameterVisibility(this);
        return serialize.apply(this, args);
    };
    const configure = node.onConfigure;
    node.onConfigure = function (info, ...args) {
        // onConfigure 的存档尺寸可信，首帧隐藏控件尚未收起时的尺寸不可信。
        state.size = info?.size?.length >= 2 ? Array.from(info.size, Number) : null;
        state.settleUntil = info?.properties?.[PROPERTY] ? performance.now() + 600 : 0;
        const result = configure?.call(this, info, ...args);
        syncParameterVisibility(this);
        return result;
    };
    for (const key of ["addWidget", "addCustomWidget", "addDOMWidget"]) {
        const original = node[key];
        if (typeof original !== "function") continue;
        node[key] = function (...args) {
            const result = original.apply(this, args);
            syncParameterVisibility(this);
            return result;
        };
    }
    syncParameterVisibility(node);
}
