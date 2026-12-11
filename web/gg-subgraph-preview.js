import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { applySurface, ensureGGDesign } from "./gg-ui-design.js";
import { measurePanelHeight, nextWidgetHeight, lockPanelChildren } from "./gg-panel-fit.js";
import { executionPath, visitExecutionNodes, outputMedia, previewMedia, outputSignature, retainMedia, releaseMedia, previewRequestOptions } from "./gg-subgraph-preview-state.js";

// 功能形态参考 MK Theme 的子图采样预览；独立实现事件路由与双画布媒体控件。
// 不冒充普通节点、不访问 Vue/Pinia 私有 store、不改原生 previewExposures。
const SETTING = "GuliNodes.SubgraphPreview.Enabled";
const WIDGET = "gg_subgraph_media_preview";
let panelSerial = 0;
const panels = new Map();
const jobs = new Map();
let enabled = false;
let interval = null;
let refreshTimer = null;
let scope = null;
let lastExecution = null;
let terminalStatus = null;
let blobs = new WeakSet();
let latestOutputs = new Map();
let expanded = null;

function rootGraph() { return app.rootGraph ?? app.graph?.rootGraph ?? app.graph; }
function owner() { return app.extensionManager?.workflow?.activeWorkflow ?? rootGraph(); }
function currentScope() { const root = rootGraph(); return { root, id: root?.id, owner: owner() }; }
function sameScope(a, b) { return a?.root === b?.root && a?.id === b?.id && a?.owner === b?.owner; }

function ensureStyle() {
    ensureGGDesign();
    if (document.getElementById("gg-subgraph-preview-style")) return;
    const style = document.createElement("style");
    style.id = "gg-subgraph-preview-style";
    style.textContent =         '.gg-subgraph-preview{width:100%;min-width:0;box-sizing:border-box;padding:6px;display:flex;flex-direction:column;gap:5px;color:var(--gg-ink);background:var(--gg-panel);border:1px solid var(--gg-divider);border-radius:8px;font:12px sans-serif}' +
        '.gg-subgraph-preview .gg-preview-caption{display:flex;align-items:center;gap:5px;min-width:0;height:22px}' +
        '.gg-subgraph-preview .gg-preview-source{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '.gg-subgraph-preview .gg-preview-status{color:var(--gg-muted);white-space:nowrap;font-size:11px}' +
        '.gg-subgraph-preview .gg-preview-stage{position:relative;height:180px;min-width:0;background:var(--gg-field);border-radius:4px;overflow:hidden}' +
        '.gg-subgraph-preview .gg-preview-stage img,.gg-subgraph-preview .gg-preview-stage video{display:block;width:100%;height:100%;object-fit:contain}' +
        '.gg-subgraph-preview .gg-preview-controls{display:flex;align-items:center;gap:5px;height:24px}' +
        '.gg-subgraph-preview .gg-preview-count{flex:1;text-align:center;color:var(--gg-muted)}' +
        '.gg-subgraph-preview button,.gg-subgraph-preview a{font:inherit;box-sizing:border-box;min-width:26px;min-height:24px;padding:2px 6px;color:var(--gg-ink);background:var(--gg-btn);border:1px solid var(--gg-divider);border-radius:4px;text-decoration:none;cursor:pointer}' +
        '.gg-subgraph-preview button:hover,.gg-subgraph-preview a:hover{background:var(--gg-btn-hover)}' +
        '.gg-subgraph-preview button:focus-visible,.gg-subgraph-preview a:focus-visible{outline:2px solid var(--gg-accent);outline-offset:1px}' +
        '.gg-subgraph-preview button:disabled{opacity:.4;cursor:default}' +
        '.gg-subgraph-preview .gg-preview-error{position:absolute;inset:0;display:grid;place-items:center;padding:12px;color:var(--gg-muted);background:var(--gg-field)}' +
        '.gg-subgraph-preview-dialog{max-width:92vw;max-height:92vh;padding:10px;border:1px solid var(--gg-divider);border-radius:10px;color:var(--gg-ink);background:var(--gg-panel)}' +
        '.gg-subgraph-preview-dialog::backdrop{background:rgb(0 0 0 / .65)}' +
        '.gg-subgraph-preview-dialog img,.gg-subgraph-preview-dialog video{display:block;max-width:86vw;max-height:80vh;object-fit:contain}' +
        '.gg-subgraph-preview-dialog button{float:right;margin-bottom:6px;color:var(--gg-ink);background:var(--gg-btn);border:1px solid var(--gg-divider);border-radius:4px;padding:4px 10px;cursor:pointer}';
    document.head.append(style);
}

function stopMedia(element) {
    if (!element) return;
    if (element.tagName === "VIDEO") { element.pause(); element.removeAttribute("src"); element.load(); }
    else element.removeAttribute("src");
    element.remove();
}
function closeExpanded() {
    if (!expanded) return;
    const record = expanded;
    expanded = null;
    stopMedia(record.media);
    record.dialog.remove();
    releaseMedia([record.item]);
}
function expandItem(item) {
    closeExpanded();
    const dialog = document.createElement("dialog");
    dialog.className = "gg-subgraph-preview-dialog";
    dialog.setAttribute("aria-label", "子图生成结果预览");
    applySurface(dialog);
    const close = document.createElement("button");
    close.textContent = "关闭预览";
    close.onclick = closeExpanded;
    const media = document.createElement(item.kind === "video" ? "video" : "img");
    if (item.kind === "video") { media.controls = true; media.playsInline = true; }
    else media.alt = item.label || "子图生成图像";
    media.src = item.url;
    dialog.append(close, media);
    document.body.append(dialog);
    retainMedia([item]);
    expanded = { dialog, media, item };
    dialog.addEventListener("cancel", event => { event.preventDefault(); closeExpanded(); });
    dialog.addEventListener("close", closeExpanded, { once: true });
    dialog.showModal();
}
function button(label, title, action) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.title = title;
    element.setAttribute("aria-label", title);
    element.onclick = action;
    return element;
}

function createPanel(node) {
    if (typeof node.addDOMWidget !== "function") return null;
    ensureStyle();
    const host = document.createElement("div");
    host.className = "gg-subgraph-preview gg-surface";
    host.dataset.ggSubgraphPreview = String(node.id);
    applySurface(host);
    const caption = document.createElement("div");
    caption.className = "gg-preview-caption";
    const source = document.createElement("span");
    source.className = "gg-preview-source";
    const status = document.createElement("span");
    status.className = "gg-preview-status";
    status.setAttribute("aria-live", "polite");
    caption.append(source, status);
    const stage = document.createElement("div");
    stage.className = "gg-preview-stage";
    const controls = document.createElement("div");
    controls.className = "gg-preview-controls";
    const panel = { node, host, source, status, stage, items: [], index: 0, element: null, widgetPad: 0, requestedHeight: 0 };
    const previous = button("‹", "上一个生成结果", () => showIndex(panel, panel.index - 1));
    const next = button("›", "下一个生成结果", () => showIndex(panel, panel.index + 1));
    const count = document.createElement("span");
    count.className = "gg-preview-count";
    const open = button("放大", "放大查看当前结果", () => expandItem(panel.items[panel.index]));
    const file = document.createElement("a");
    file.textContent = "原文件";
    file.title = "在新标签页打开原文件";
    file.target = "_blank";
    file.rel = "noopener";
    controls.append(previous, count, next, open, file);
    Object.assign(panel, { previous, next, count, file });
    host.append(caption, stage, controls);
    lockPanelChildren(host);
    // 媒体视口可利用用户拉高后剩余的空间；有明确最小高度，不会挤掉内容。
    stage.style.flex = "1 0 180px";
    stage.style.minHeight = "180px";
    // 使用原生 DOM 控件，经典画布与 Nodes 2.0 走同一份内容；不参与工作流参数序列化。
    // Vue 按控件名保留渲染实例；重开时使用新名字，避免沿用已卸载的 DOM。
    // 控件不序列化，类型保持稳定，不影响节点参数或工作流。
    const widget = node.addDOMWidget(WIDGET + "_" + ++panelSerial, WIDGET, host, {
        serialize: false, hideOnZoom: false, getValue: () => "", setValue: () => {},
        getMinHeight: () => nextWidgetHeight(panel, measurePanelHeight(host) || 256),
        getMaxHeight: () => Infinity,
        surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
    });
    panel.widget = widget;
    widget.serialize = false;
    widget.serializeValue = () => undefined;
    // computeSize 会被经典画布当作固定高度，使用原生可增长布局分配剩余空间。
    widget.computeSize = undefined;
    widget.computeLayoutSize = () => ({
        minHeight: nextWidgetHeight(panel, measurePanelHeight(host) || 256), minWidth: 0, maxHeight: Infinity,
    });
    const originalRemove = widget.onRemove;
    widget.onRemove = function () {
        if (!panel.disposed) {
            panel.disposed = true;
            if (panels.get(node) === panel) panels.delete(node);
            disposePanel(panel);
            // 宿主 onRemoved 只调用 onRemove，不一定从子图扩展控件集合删除；
            // 等当前删除完成后再核对，兼容撤销重加，也避免 removeWidget 递归删除。
            queueMicrotask(() => { if (node.widgets?.includes(widget)) node.removeWidget?.(widget); });
        }
        return originalRemove?.apply(this, arguments);
    };
    // 预览区域只有内容最小高度；节点宽高由用户和宿主负责，只增不减，不锁手动缩小。
    node.expandToFitContent?.();
    node.setDirtyCanvas?.(true, true);
    panels.set(node, panel);
    return panel;
}

function playback(panel) {
    const video = panel.element;
    if (video?.tagName !== "VIDEO") return;
    const visible = document.visibilityState !== "hidden" && !panel.node.flags?.collapsed &&
        panel.node.graph === (app.canvas?.getCurrentGraph?.() ?? app.graph) && panel.host.isConnected;
    if (!visible) { video.pause(); panel.autoPaused = true; }
    else if (panel.autoPaused) { panel.autoPaused = false; video.play()?.catch(() => {}); }
}
function showIndex(panel, index) {
    if (!panel.items.length) return;
    panel.index = (index + panel.items.length) % panel.items.length;
    const item = panel.items[panel.index];
    stopMedia(panel.element);
    panel.stage.replaceChildren();
    const element = document.createElement(item.kind === "video" ? "video" : "img");
    if (item.kind === "video") {
        element.controls = true; element.muted = true; element.loop = true;
        element.playsInline = true; element.preload = "metadata";
        panel.autoPaused = true;
        element.addEventListener("loadeddata", () => { if (panel.element === element) playback(panel); });
    } else element.alt = item.label || "子图采样预览";
    element.addEventListener("dblclick", event => { event.stopPropagation(); expandItem(item); });
    element.addEventListener("error", () => {
        if (panel.element !== element || !enabled) return;
        const error = document.createElement("span");
        error.className = "gg-preview-error";
        error.textContent = "预览加载失败，请点原文件查看；视频需使用浏览器支持的编码。";
        panel.stage.replaceChildren(error);
    }, { once: true });
    panel.element = element;
    element.src = item.url;
    panel.stage.append(element);
    panel.count.textContent = (panel.index + 1) + " / " + panel.items.length;
    panel.previous.disabled = panel.next.disabled = panel.items.length < 2;
    panel.file.href = item.url;
    panel.file.hidden = !!item.owned;
    playback(panel);
}
function display(hosts, leaf, items, text, executionId) {
    if (!items.length) return;
    for (const [depth, host] of hosts.entries()) {
        const panel = panels.get(host) ?? createPanel(host);
        if (!panel) continue;
        panel.executionId = String(executionId).split(":").slice(0, depth + 1).join(":");
        const previousItems = panel.items;
        panel.items = retainMedia(items);
        panel.index = 0;
        panel.source.textContent = leaf.title || leaf.type || "生成预览";
        panel.source.title = panel.source.textContent;
        panel.status.textContent = text;
        showIndex(panel, 0);
        releaseMedia(previousItems);
        host.setDirtyCanvas?.(true, true);
    }
}
function disposePanel(panel) {
    if (expanded && panel.items.includes(expanded.item)) closeExpanded();
    stopMedia(panel.element);
    panel.element = null;
    releaseMedia(panel.items);
    panel.items = [];
    panel.host.remove();
}
function clearPanels() {
    closeExpanded();
    for (const [node, panel] of [...panels]) {
        // 新版子图 widgets 是投影数组，必须走 removeWidget，不能 splice 其 getter 返回值。
        if (typeof node.removeWidget === "function") node.removeWidget(panel.widget);
        else {
            const i = node.widgets?.indexOf(panel.widget) ?? -1;
            if (i >= 0) node.widgets.splice(i, 1);
            panel.widget.onRemove?.();
        }
        node.setDirtyCanvas?.(true, true);
    }
    panels.clear();
    latestOutputs = new Map();
    blobs = new WeakSet();
    lastExecution = null;
    terminalStatus = null;
}
function syncScope() {
    const next = currentScope();
    if (!sameScope(scope, next)) { clearPanels(); scope = next; }
    return next;
}
function accepts(detail, starting = false) {
    if (!enabled) return false;
    const current = syncScope();
    if (!current.root) return false;
    const stamp = detail?.workflowId ?? detail?.workflow_id;
    const id = detail?.jobId ?? detail?.prompt_id;
    if (stamp && !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(stamp) && stamp !== current.id) return false;
    const previous = id && jobs.get(id);
    if (previous && !sameScope(previous, current)) return false;
    if (id && !previous) {
        if (!starting && !stamp) return false;
        jobs.set(id, current);
        while (jobs.size > 64) jobs.delete(jobs.keys().next().value);
    }
    return true;
}
function receivedOutput(event) {
    const detail = event.detail;
    if (!accepts(detail)) return;
    const path = executionPath(rootGraph(), detail.display_node ?? detail.node);
    if (!path?.ancestors.length) return;
    const items = outputMedia(detail.output, url => api.apiURL(url), detail.prompt_id || String(Date.now()));
    if (!items.length) return;
    latestOutputs.set(String(detail.display_node ?? detail.node), outputSignature(detail.output));
    display(path.ancestors, path.node, items, "生成完成", detail.display_node ?? detail.node);
}
function receivedPreview(event) {
    const detail = event.detail;
    const legacy = detail instanceof Blob;
    const blob = legacy ? detail : detail?.blob;
    if (!(blob instanceof Blob) || !enabled) return;
    syncScope();
    if (blobs.has(blob)) return;
    // 新版 API 会对同一 Blob 同时发元数据与旧式事件；被拒绝的外部工作流帧
    // 也要记住，不能让随后无元数据的兼容事件绕过工作流隔离。
    if (!legacy) blobs.add(blob);
    if (!accepts(legacy ? {} : detail)) return;
    const path = executionPath(rootGraph(), legacy ? lastExecution : detail.displayNodeId ?? detail.nodeId);
    if (!path?.ancestors.length) return;
    blobs.add(blob);
    const item = { kind: blob.type.startsWith("video/") ? "video" : "image", url: URL.createObjectURL(blob), owned: true, refs: 0 };
    display(path.ancestors, path.node, [item], "采样中", legacy ? lastExecution : detail.displayNodeId ?? detail.nodeId);
    // 所有祖先都已删除或宿主不支持 DOM 控件时也要释放新建的 URL。
    if (!item.refs) releaseMedia([item]);
}
function startRun(event) {
    if (!accepts(event.detail, true)) return;
    lastExecution = null;
    terminalStatus = null;
    for (const panel of panels.values()) panel.status.textContent = "等待生成预览";
}
function executing(event) {
    if (!accepts(event.detail)) return;
    const detail = event.detail;
    // 公开 API 的 executing.detail 是执行 ID 或 null，旧扩展也可能转发对象。
    lastExecution = detail && typeof detail === "object" ? detail.display_node ?? detail.node : detail;
    if (lastExecution == null) finishRun({ detail: event.detail }, "已完成");
}
function finishRun(event, status) {
    if (!accepts(event.detail)) return;
    // 后端在中断 / 失败后仍会发送 executing(null)，不能把终态改成已完成。
    if (terminalStatus && status === "已完成") return;
    terminalStatus = status;
    for (const panel of panels.values()) if (panel.status.textContent !== "生成完成") panel.status.textContent = status;
    lastExecution = null;
}
function hydrate() {
    refreshTimer = null;
    if (!enabled) return;
    syncScope();
    const nodes = [], locatorUses = new Map();
    visitExecutionNodes(rootGraph(), (node, id, ancestors) => {
        if (!ancestors.length && !node.subgraph) return;
        const locator = node.graph === rootGraph() ? String(node.id) : node.graph.id + ":" + node.id;
        nodes.push({ node, id, ancestors, locator });
        locatorUses.set(locator, (locatorUses.get(locator) || 0) + 1);
    });
    for (const { node, id, ancestors, locator } of nodes) {
        // 同一定义的 locator 缓存没有实例路径；只读取完整路径或可唯一定位的缓存。
        const cached = cache => cache?.[id] ?? (locatorUses.get(locator) === 1 ? cache?.[locator] : null);
        const output = cached(app.nodeOutputs);
        let items = outputMedia(output, url => api.apiURL(url));
        const hasOutput = items.length > 0;
        if (!hasOutput) items = previewMedia(cached(app.nodePreviewImages));
        if (!items.length) continue;
        const signature = hasOutput ? outputSignature(output) : "preview:" + JSON.stringify(items.map(item => item.url));
        if (latestOutputs.get(id) === signature) continue;
        latestOutputs.set(id, signature);
        // 原生缓存也可能只挂在子图本身；该层及其祖先都能直接显示。
        const hosts = node.subgraph ? [...ancestors, node] : ancestors;
        display(hosts, node, items, hasOutput ? "已有结果" : "已有采样预览", id);
    }
}
function scheduleHydrate() {
    if (enabled && refreshTimer == null) refreshTimer = setTimeout(hydrate, 60);
}
function tick() {
    if (!enabled) return;
    const previous = scope;
    syncScope();
    if (previous !== scope) scheduleHydrate();
    for (const [node, panel] of panels) {
        if (!node.graph || executionPath(rootGraph(), panel.executionId)?.node !== node) {
            node.removeWidget?.(panel.widget);
            continue;
        }
        applySurface(panel.host);
        playback(panel);
    }
}
const listeners = {
    b_preview_with_metadata: receivedPreview, b_preview: receivedPreview,
    executed: receivedOutput, executing, execution_start: startRun,
    execution_cached: scheduleHydrate,
    execution_success: event => finishRun(event, "已完成"),
    execution_error: event => finishRun(event, "执行失败，保留最后预览"),
    execution_interrupted: event => finishRun(event, "已中断，保留最后预览"),
};

// 在公开排队入口补齐上游预览；根画布的 K 采样器仍由官方控件绘制，
// 外层子图只复用同一份后端帧，不另建采样、解码或模型缓存。
function installPreviewRequest() {
    const marker = Symbol.for("ComfyUI.GGNodes.SubgraphPreview.queuePrompt");
    const target = Object.hasOwn(api, "queuePrompt") ? api : Object.getPrototypeOf(api);
    const original = target?.queuePrompt;
    if (typeof original !== "function" || original[marker]) return;
    function queueWithPreview(...args) {
        if (enabled) {
            try {
                const options = previewRequestOptions(args[2]);
                if (options !== args[2]) args[2] = options;
            } catch (error) {
                console.warn("[GuliNodes] 自动启用采样预览失败，沿用 ComfyUI 原生预览设置。", error);
            }
        }
        // 不捕获或重试排队错误，避免网络失败时重复提交工作流。
        return original.apply(this, args);
    }
    Object.defineProperty(queueWithPreview, marker, { value: true });
    try { target.queuePrompt = queueWithPreview; }
    catch (error) {
        console.warn("[GuliNodes] 采样预览适配未能安装，请在 ComfyUI 的实时预览方式中选择自动。", error);
    }
}

function setEnabled(value) {
    const next = value === true;
    if (next === enabled) return;
    enabled = next;
    for (const [event, listener] of Object.entries(listeners)) {
        api[enabled ? "addEventListener" : "removeEventListener"](event, listener);
    }
    if (enabled) {
        scope = currentScope();
        // 中途开启时，旧式无元数据预览仍需知道当前执行路径。
        lastExecution = app.runningNodeId ?? null;
        interval = setInterval(tick, 350);
        scheduleHydrate();
    } else {
        clearInterval(interval); interval = null;
        clearTimeout(refreshTimer); refreshTimer = null;
        clearPanels(); scope = null; jobs.clear();
    }
}
app.registerExtension({
    name: "ComfyUI.GGNodes.SubgraphPreview",
    settings: [{
        id: SETTING, category: ["GuliNodes", "子图预览"], name: "图像与视频生成预览",
        type: "boolean", defaultValue: false,
        tooltip: "默认关闭；开启后，默认预览方式的本次运行自动启用原生采样预览，K 采样器和各层外部子图可直接显示画面；保留明确选择的预览方式（包括关闭），支持图像、视频和两种画布。关闭移除子图预览，后续运行沿用原生设置。",
        onChange: setEnabled,
    }],
    setup() { installPreviewRequest(); setEnabled(app.ui.settings.getSettingValue(SETTING, false)); },
    beforeConfigureGraph() { if (enabled) clearPanels(); },
    afterConfigureGraph: scheduleHydrate,
    onNodeOutputsUpdated: scheduleHydrate,
});
