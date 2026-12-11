import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { applySurface, ensureGGDesign } from "./gg-ui-design.js";
import { nextWidgetHeight, lockPanelChildren } from "./gg-panel-fit.js";
import { isUserResizingNode, watchNodeState } from "./gg-nodes2.js";
import { CATEGORIES, DENSITIES, EXTENSIONS, DEFAULT_SIZE, MIN_SIZE, parseManifest, parseUI, columnsFor, visibleWindow, appendRecords, moveRecord, normalizeOrder, validateRange, metadataText, clone } from "./gg-media-state.js";
import { element, button, openMediaDetail } from "./gg-media-detail.js";
import { ensureMediaStyle } from "./gg-media-style.js";
import { fileCategory, clipboardFile, clipboardTextSources, readClipboardSources, pasteSources, referenceFile } from "./gg-media-clipboard.js";

const NODE_IDS = new Set([
    "GG_UniversalMediaLoader",
    "GG_UniversalMediaLoaderVideo",
    "GG_UniversalMediaLoaderAudio",
]);

export class MediaLibrary {
    constructor(node, widget) {
        this.node = node; this.config = widget; this.disposed = false; this.busy = false;
        this.abort = new AbortController(); this.sections = new Map(); this.errors = new Map();
        this.media = parseManifest(widget.value); this.ui = parseUI(node.properties?.ggMediaUI);
        ensureGGDesign(); ensureMediaStyle();
        this.host = element("div", "gg-surface gg-media-library");
        this.host.dataset.ggPanel = "universal-media";
        applySurface(this.host);
        this.summary = element("div", "gg-media-summary");
        this.status = element("div", "gg-media-status"); this.status.setAttribute("role", "status");
        this.host.append(this.summary);
        for (const category of Object.keys(CATEGORIES)) this.createCategory(category);
        this.host.append(this.status);
        // 固定视口是自然内容贴合的特例：标题固定，三片内部列表平分剩余空间。
        lockPanelChildren(this.host);
        for (const section of this.sections.values()) section.root.style.flex = this.ui[section.category].collapsed ? "0 0 auto" : "1 1 0";
        for (const type of ["pointerdown", "mousedown", "click", "dblclick", "wheel", "keydown"]) this.host.addEventListener(type, event => event.stopPropagation(), type === "wheel" ? { passive: true } : undefined);
        this.observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.renderAll()) : null;
        for (const section of this.sections.values()) this.observer?.observe(section.viewport);
        this.renderAll();
    }

    url(record, category, kind = "thumb") {
        const route = "/guli/media/preview?" + new URLSearchParams({ path: record.path, category, kind, stamp: String(record.metadata?.mtime_ns || 0) });
        return api.apiURL?.(route) || route;
    }

    async request(route, body, options = {}) {
        const response = await api.fetchApi("/guli/media/" + route, { method: "POST", signal: this.abort.signal,
            ...(body instanceof FormData ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }), ...options });
        const data = await response.json();
        if (!response.ok || data.error) throw new Error(data.error || "素材操作失败，请检查服务器日志。");
        return data;
    }

    changed(category) {
        if (this.disposed) return;
        if (category) this.renderCategory(category);
        this.config.value = JSON.stringify(this.media);
        this.node.properties ??= {}; this.node.properties.ggMediaUI = this.ui;
        this.node.graph?.change?.();
        this.renderSummary();
    }

    uiChanged(category) {
        this.node.properties ??= {}; this.node.properties.ggMediaUI = this.ui;
        this.node.graph?.change?.(); this.renderCategory(category);
    }

    renderSummary() {
        const all = Object.keys(CATEGORIES).flatMap(category => this.media[category]);
        const text = Object.entries(CATEGORIES).map(([key, name]) => name + " " + this.media[key].length + "/" + this.media[key].filter(r => r.enabled !== false).length).join("　");
        this.summary.replaceChildren(element("strong", "", "素材库"), element("span", "", text), element("span", "", "总计 " + all.length + " · 启用 " + all.filter(r => r.enabled !== false).length));
    }

    createCategory(category) {
        const root = element("section", "gg-media-category"); root.dataset.category = category;
        const heading = element("header", "gg-media-heading");
        const name = element("div", "gg-media-heading-name"), count = element("span", "gg-media-count");
        name.append(button("▾", () => { const ui = this.ui[category]; ui.collapsed = !ui.collapsed; this.uiChanged(category); }, "展开或折叠"), element("strong", "", CATEGORIES[category]), count);
        const actions = element("div", "gg-media-heading-actions");
        actions.append(button("剪贴板", () => this.importClipboard(category), "从剪贴板导入（自动识别图像、视频、音频）"), button("管理", () => { const section = this.sections.get(category); section.managing = !section.managing; this.renderCategory(category); }), button("＋", () => this.showImport(category), "添加" + CATEGORIES[category] + "素材"));
        heading.append(name, actions);
        const tools = element("div", "gg-media-tools");
        const controls = [];
        for (const [value, text] of [["grid", "网格"], ["list", "列表"]]) {
            const item = button(text, () => { this.ui[category].view_mode = value; this.uiChanged(category); });
            controls.push([item, "view_mode", value]); tools.append(item);
        }
        tools.append(element("span", "gg-media-divider"));
        for (const [value, [text]] of Object.entries(DENSITIES)) {
            const item = button(text, () => { this.ui[category].grid_density = value; this.uiChanged(category); });
            controls.push([item, "grid_density", value]); tools.append(item);
        }
        const sort = element("select", "gg-media-select"); sort.setAttribute("aria-label", CATEGORIES[category] + "排序");
        for (const [value, text] of [["manual", "添加 / 手动顺序"], ["name", "文件名"], ["size", "文件大小"]]) { const option = element("option", "", text); option.value = value; sort.append(option); }
        sort.addEventListener("change", () => {
            const value = sort.value;
            if (value !== "manual") this.media[category].sort(value === "name" ? (a,b) => (a.name || "").localeCompare(b.name || "", "zh-CN", { numeric: true }) : (a,b) => Number(a.metadata?.size || 0) - Number(b.metadata?.size || 0));
            normalizeOrder(this.media[category]); this.changed(category); this.ui[category].sort = value; sort.value = value;
        });
        tools.append(sort);
        const batch = element("div", "gg-media-batch"); batch.hidden = true;
        const selected = new Set();
        const choose = mode => { const records = this.media[category]; if (mode === "all") records.forEach(r => selected.add(r.id)); else if (mode === "invert") records.forEach(r => selected.has(r.id) ? selected.delete(r.id) : selected.add(r.id)); else selected.clear(); this.renderCategory(category); };
        for (const [text, mode] of [["全选", "all"], ["反选", "invert"], ["取消", "none"]]) batch.append(button(text, () => choose(mode)));
        for (const [text, enabled] of [["启用", true], ["停用", false]]) batch.append(button(text, () => { for (const record of this.media[category]) if (selected.has(record.id)) record.enabled = enabled; this.changed(category); }));
        batch.append(button("删除", () => this.remove(Array.from(selected), category)));
        const selectionCount = element("span", "gg-media-count"); batch.append(selectionCount);
        const viewport = element("div", "gg-media-viewport"); viewport.setAttribute("aria-label", CATEGORIES[category] + "素材列表");
        const before = element("div"), grid = element("div", "gg-media-grid"), after = element("div");
        viewport.append(before, grid, after);
        viewport.addEventListener("scroll", () => { this.ui[category].scroll_position = viewport.scrollTop; this.queueRender(category); }, { passive: true });
        root.addEventListener("dragover", event => { event.preventDefault(); event.stopPropagation(); });
        root.addEventListener("drop", event => { event.preventDefault(); event.stopPropagation(); if (event.dataTransfer?.files?.length) this.importFiles(category, Array.from(event.dataTransfer.files)); });
        root.append(heading, tools, batch, viewport);
        this.sections.set(category, { category, root, heading, count, controls, batch, viewport, grid, before, after, selected, managing: false, selectionCount, sort });
        this.host.append(root);
    }

    queueRender(category) {
        const section = this.sections.get(category);
        if (section.frame) return;
        section.frame = requestAnimationFrame(() => { section.frame = 0; if (!this.disposed) this.renderCategory(category, false); });
    }

    renderAll() { if (this.disposed) return; this.renderSummary(); for (const category of Object.keys(CATEGORIES)) this.renderCategory(category); }

    renderCategory(category, restore = true) {
        const section = this.sections.get(category), ui = this.ui[category], records = this.media[category];
        section.root.dataset.collapsed = String(ui.collapsed);
        section.root.style.flex = ui.collapsed ? "0 0 auto" : "1 1 0";
        section.heading.querySelector("button").textContent = ui.collapsed ? "▸" : "▾";
        section.count.textContent = records.length + "项 / 启用" + records.filter(r => r.enabled !== false).length;
        for (const [control, key, value] of section.controls) { control.setAttribute("aria-pressed", String(ui[key] === value)); control.hidden = key === "grid_density" && ui.view_mode !== "grid"; }
        section.sort.value = ui.sort;
        section.batch.hidden = !section.managing;
        section.selectionCount.textContent = "已选 " + section.selected.size;
        if (ui.collapsed) return;
        const width = section.viewport.clientWidth || this.node.size?.[0] - 32 || 600;
        const columns = ui.view_mode === "list" ? 1 : columnsFor(width, ui.grid_density, records.length);
        const height = ui.view_mode === "list" ? 76 : ui.grid_density === "compact" ? 144 : ui.grid_density === "large" || records.length === 1 ? Math.min(340, Math.max(180, width * 0.56)) : ui.grid_density === "relaxed" ? 206 : 174;
        section.grid.dataset.mode = ui.view_mode;
        section.grid.style.gridTemplateColumns = "repeat(" + columns + ",minmax(0,1fr))";
        section.grid.style.setProperty("--card-height", height + "px");
        const visible = visibleWindow(records.length, columns, height + 6, ui.scroll_position, section.viewport.clientHeight || 180);
        ui.scroll_position = visible.top;
        section.before.style.height = visible.before + "px"; section.after.style.height = visible.after + "px";
        section.grid.replaceChildren();
        if (!records.length) {
            const empty = element("div", "gg-media-empty");
            empty.append(element("strong", "", "暂时没有素材"), element("span", "", "点击 ＋ 添加素材"), element("small", "", "支持多文件和文件夹批量导入"));
            section.grid.append(empty); section.grid.style.gridTemplateColumns = "1fr";
        } else for (const record of records.slice(visible.start, visible.end)) section.grid.append(this.card(record, category, section));
        if (restore && Math.abs(section.viewport.scrollTop - ui.scroll_position) > 1) section.viewport.scrollTop = ui.scroll_position;
    }

    card(record, category, section) {
        const card = element("article", "gg-media-card"); card.dataset.id = record.id; card.tabIndex = 0; card.draggable = true;
        card.dataset.selected = String(section.selected.has(record.id)); card.dataset.enabled = String(record.enabled !== false);
        const image = element("img", "gg-media-thumb"); image.alt = record.name || CATEGORIES[category]; image.loading = "lazy"; image.decoding = "async"; image.src = this.url(record, category);
        const body = element("div", "gg-media-card-body"), name = element("div", "gg-media-name", record.name || record.path);
        name.title = record.name || record.path;
        const meta = element("div", "gg-media-meta", metadataText(record, category) + (record.enabled === false ? " · 已停用" : " · 已启用")); meta.title = meta.textContent;
        const error = element("div", "gg-media-error", this.errors.get(record.id) || record.error || validateRange(record, category));
        image.onerror = () => { image.removeAttribute("src"); error.textContent = "预览不可用：请双击重新定位或替换文件。"; };
        body.append(name, meta, error);
        const controls = element("div", "gg-media-card-actions");
        if (section.managing) {
            const checkbox = element("input"); checkbox.type = "checkbox"; checkbox.checked = section.selected.has(record.id); checkbox.setAttribute("aria-label", "选择 " + (record.name || "素材")); checkbox.title = "仅选择批量管理对象，不影响素材启用状态";
            for (const type of ["click", "dblclick", "pointerdown"]) checkbox.addEventListener(type, event => event.stopPropagation());
            checkbox.addEventListener("change", () => { checkbox.checked ? section.selected.add(record.id) : section.selected.delete(record.id); this.renderCategory(category); });
            controls.append(checkbox);
        }
        controls.append(button(record.enabled === false ? "启用" : "停用", () => { record.enabled = record.enabled === false; this.changed(category); }), button("删除", () => this.remove(record.id, category)));
        card.append(image, body, controls);
        card.addEventListener("click", event => {
            if (event.target.closest("button,input,select")) return;
            if (!event.ctrlKey && !event.metaKey && !section.managing) section.selected.clear();
            if ((event.ctrlKey || event.metaKey || section.managing) && section.selected.has(record.id)) section.selected.delete(record.id); else section.selected.add(record.id);
            // 保留卡片 DOM，让浏览器能够正确识别第二次 click 为 dblclick。
            for (const sibling of section.grid.children) sibling.dataset.selected = String(section.selected.has(sibling.dataset.id));
            section.selectionCount.textContent = "已选 " + section.selected.size;
        });
        card.addEventListener("dblclick", event => { if (event.target.closest("button,input,select")) return; event.preventDefault(); event.stopPropagation(); this.detail(record.id, category); });
        card.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); this.detail(record.id, category); } });
        card.addEventListener("dragstart", event => { event.stopPropagation(); event.dataTransfer.setData("application/x-guli-media", JSON.stringify({ category, id: record.id })); event.dataTransfer.effectAllowed = "move"; });
        card.addEventListener("drop", event => {
            const raw = event.dataTransfer?.getData("application/x-guli-media"); if (!raw) return;
            event.preventDefault(); event.stopPropagation();
            try { const source = JSON.parse(raw); if (source.category === category && moveRecord(this.media[category], source.id, record.id)) { this.ui[category].sort = "manual"; this.changed(category); } } catch (error) { this.status.textContent = error.message; }
        });
        return card;
    }

    detail(identifier, category) {
        const record = this.media[category].find(r => r.id === identifier); if (!record) return;
        this.modal?.close();
        this.modal = openMediaDetail(record, category, { url: this.url.bind(this), changed: this.changed.bind(this), replace: this.replace.bind(this), remove: this.remove.bind(this), reopen: this.detail.bind(this), closed: () => { this.modal = null; } });
    }

    async remove(identifiers, category) {
        const ids = new Set(Array.isArray(identifiers) ? identifiers : [identifiers]);
        const removed = this.media[category].filter(r => ids.has(r.id)); if (!removed.length) return false;
        if (!confirm("确认从" + CATEGORIES[category] + "分类移除 " + removed.length + " 项素材？源文件会保留。")) return false;
        this.media[category] = this.media[category].filter(r => !ids.has(r.id)); normalizeOrder(this.media[category]);
        for (const id of ids) { this.sections.get(category).selected.delete(id); this.errors.delete(id); }
        this.changed(category);
        this.request("evict", { paths: removed.map(r => r.path) }).catch(error => { this.status.textContent = "素材已移除，预览缓存清理失败：" + error.message; });
        return true;
    }

    async uploadFile(file, category) {
        const data = new FormData(); data.append("file", file, file.name);
        return (await this.request("upload?category=" + category, data)).record;
    }

    async replace(record, category, file) {
        const fresh = await this.uploadFile(file, category);
        const retained = { id: record.id, order: record.order, enabled: record.enabled, range: record.range, fade_in: record.fade_in, fade_out: record.fade_out };
        const old = record.path;
        Object.assign(record, fresh, Object.fromEntries(Object.entries(retained).filter(([,v]) => v !== undefined)));
        delete record.error; this.errors.delete(record.id);
        this.changed(category); this.request("evict", { paths: [old] }).catch(() => {});
    }

    async importFiles(category, files, folder = false) {
        return this.importSources(category, files.map(file => ({ kind: "file", file })), folder);
    }

    async importPath(category, value) {
        this.ui[category].folder = value;
        return this.importSources(category, [{ kind: "path", value }]);
    }

    async importSources(category, sources, folder = false) {
        if (this.busy) { this.status.textContent = "当前正在导入，请等待本次导入结束。"; return; }
        this.busy = true;
        const totals = { added: 0, skipped: 0, failed: 0 }, errors = [], byCategory = {};
        const append = records => {
            for (const record of records) {
                const target = ({ IMAGE: "images", VIDEO: "videos", AUDIO: "audios" })[record.type];
                if (!target) { totals.failed++; errors.push("服务器返回了无法识别的素材类型。"); continue; }
                const count = appendRecords(this.media, target, [record], this.ui[target].reimport);
                totals.added += count.added; totals.skipped += count.skipped;
                byCategory[target] = (byCategory[target] || 0) + count.added;
                if (count.added) this.changed(target);
            }
        };
        try {
            for (const [index, source] of sources.entries()) {
                if (this.disposed) return;
                const label = source.file?.name || (source.value?.startsWith("data:") ? "内嵌媒体" : source.value) || "剪贴板素材";
                this.status.textContent = "正在导入 " + (index + 1) + "/" + sources.length + "：" + label;
                try {
                    if (source.kind === "path") {
                        let offset = 0;
                        do {
                            const data = await this.request("scan", { category: "auto", path: source.value, recursive: this.ui[category].recursive, offset });
                            if (this.disposed) return;
                            append(data.records); totals.skipped += data.skipped; totals.failed += data.errors.length;
                            errors.push(...data.errors.map(e => e.name + "：" + e.error)); offset = data.next_offset;
                        } while (offset != null);
                    } else {
                        const file = source.kind === "url" ? await referenceFile(source.value, this.abort.signal) : clipboardFile(source.file);
                        const target = fileCategory(file.name, file.type);
                        if (!target || (folder && !this.ui[category].recursive && (source.file.webkitRelativePath || "").split("/").length > 2)) { totals.skipped++; continue; }
                        const record = await this.uploadFile(file, target);
                        if (this.disposed) return;
                        append([record]);
                    }
                } catch (error) {
                    if (error.name === "AbortError") return;
                    totals.failed++; errors.push(label + "：" + error.message);
                }
            }
            const summary = Object.entries(byCategory).filter(([, count]) => count).map(([key, count]) => CATEGORIES[key] + " " + count).join("、");
            this.status.textContent = "导入完成：成功 " + totals.added + (summary ? "（" + summary + "，默认启用）" : "") + "，跳过 " + totals.skipped + "，失败 " + totals.failed + (errors.length ? "。" + errors.join("；") : "");
            if (!totals.added && totals.skipped && !totals.failed) this.status.textContent += "。重复素材默认跳过；支持的格式请查看添加素材窗口。";
            this.status.title = errors.join("\n");
            return totals;
        } finally { this.busy = false; }
    }

    async importClipboard(category) {
        if (this.busy || this.readingClipboard) { this.status.textContent = "当前正在读取或导入，请稍候。"; return; }
        this.readingClipboard = true;
        try {
            const sources = await readClipboardSources();
            if (this.disposed) return;
            if (sources.length) await this.importSources(category, sources);
            else this.showClipboard(category, "剪贴板为空或浏览器未提供媒体内容，请在下方按 Ctrl+V 粘贴文件、图片或路径。");
        } catch (error) {
            if (!this.disposed && error.name !== "AbortError") this.showClipboard(category, "直接读取未完成：请允许浏览器剪贴板权限，或在下方按 Ctrl+V（macOS 为 Command+V）粘贴。");
        } finally { this.readingClipboard = false; }
    }

    showClipboard(category, message) {
        this.importDialog?.close();
        const dialog = element("dialog", "gg-surface gg-media-dialog"); applySurface(dialog);
        const header = element("header", "gg-media-detail-heading");
        header.append(element("strong", "", "从剪贴板导入 · 自动分类"), button("关闭", () => dialog.close()));
        const body = element("div", "gg-media-detail-body gg-media-import-options");
        const hint = element("p", "gg-media-muted", message);
        const input = element("textarea", "gg-media-input gg-media-paste-input"); input.rows = 5;
        input.placeholder = "点击这里后粘贴：图片、媒体文件、每行一个路径、file://、媒体直链或 data URL";
        input.setAttribute("aria-label", "剪贴板粘贴区");
        const error = element("p", "gg-media-error"); error.setAttribute("role", "status");
        const run = sources => {
            if (this.busy) { error.textContent = "当前正在导入，请等待结束后重试。"; return; }
            if (!sources.length) { error.textContent = "未识别到媒体文件或路径，请复制图片、图像/视频/音频文件，或填写每行一个的完整文件路径。"; return; }
            dialog.close(); this.importSources(category, sources);
        };
        input.addEventListener("paste", event => {
            // 只在专用粘贴区接管，避免 ComfyUI 把图片或工作流 JSON 另建节点。
            event.stopPropagation();
            const sources = pasteSources(event.clipboardData);
            if (sources.length) { event.preventDefault(); run(sources); }
        });
        for (const type of ["keydown", "pointerdown", "mousedown", "click", "paste"]) dialog.addEventListener(type, event => event.stopPropagation());
        body.append(hint, input, element("p", "gg-media-muted", "导入后按格式分入图像、视频、音频并默认启用；服务器路径沿用已授权目录，远端浏览器的本机文件请复制文件后粘贴或使用上传。"), button("导入文本内容", () => run(clipboardTextSources(input.value))), error);
        dialog.append(header, body); document.body.append(dialog);
        dialog.addEventListener("close", () => { dialog.remove(); if (this.importDialog === dialog) this.importDialog = null; });
        this.importDialog = dialog; dialog.showModal(); input.focus();
    }

    showImport(category) {
        this.importDialog?.close();
        const dialog = element("dialog", "gg-surface gg-media-dialog"); applySurface(dialog);
        const header = element("header", "gg-media-detail-heading"); header.append(element("strong", "", "添加素材 · 自动分类"), button("关闭", () => dialog.close()));
        const body = element("div", "gg-media-detail-body gg-media-import-options"), options = this.ui[category];
        for (const [key, text] of [["recursive", "递归扫描子文件夹（默认关闭）"], ["reimport", "允许重新导入重复文件（默认跳过）"]]) {
            const label = element("label", "", text), input = element("input"); input.type = "checkbox"; input.checked = options[key]; input.addEventListener("change", () => { options[key] = input.checked; this.uiChanged(category); }); label.prepend(input); body.append(label);
        }
        const actions = element("div", "gg-media-import-actions");
        for (const folder of [false, true]) {
            const input = element("input"); input.type = "file"; input.multiple = true; input.accept = Object.values(EXTENSIONS).join(","); input.hidden = true;
            if (folder) { input.webkitdirectory = true; input.setAttribute("webkitdirectory", ""); }
            input.addEventListener("change", () => { const files = Array.from(input.files || []); dialog.close(); this.importFiles(category, files, folder); });
            actions.append(button(folder ? "上传本地文件夹" : "选择文件（可多选）", () => input.click()), input);
        }
        body.append(actions, button("从剪贴板导入", () => { dialog.close(); this.importClipboard(category); }), element("p", "gg-media-muted", "支持混合导入图像、视频、音频，自动分类并默认启用。格式：" + Object.values(EXTENSIONS).join(", ") + "。上传会复制到 ComfyUI input 素材区。"));
        const pathInput = element("input", "gg-media-input"); pathInput.type = "text"; pathInput.value = options.folder; pathInput.placeholder = "服务器 input 内的文件夹或已授权绝对路径"; pathInput.setAttribute("aria-label", "素材文件夹路径");
        const error = element("p", "gg-media-error");
        const pathActions = element("div", "gg-media-import-actions");
        pathActions.append(button("选择服务器目录", async () => { try { const data = await this.request("select-directory"); if (data.path) { pathInput.value = data.path; options.folder = data.path; this.uiChanged(category); } } catch (e) { error.textContent = e.message; } }), button("扫描并追加", () => { if (!pathInput.value.trim()) { error.textContent = "请先填写或选择素材文件夹。"; return; } dialog.close(); this.importPath(category, pathInput.value.trim()); }));
        body.append(pathInput, pathActions, error);
        dialog.append(header, body); document.body.append(dialog); dialog.addEventListener("close", () => { dialog.remove(); if (this.importDialog === dialog) this.importDialog = null; });
        this.importDialog = dialog; dialog.showModal();
    }

    configure(info) {
        try {
            this.media = parseManifest(info.widgets_values?.[0] ?? this.config.value);
            this.ui = parseUI(info.properties?.ggMediaUI); this.errors.clear();
            for (const section of this.sections.values()) section.selected.clear();
            this.renderAll();
            requestAnimationFrame(() => { if (!this.disposed) this.renderAll(); });
        } catch (error) { this.status.textContent = "配置读取失败，原始配置已保留：" + error.message; }
    }

    dispose() {
        this.disposed = true; this.abort.abort(); this.observer?.disconnect(); this.modal?.close(); this.importDialog?.close();
        for (const section of this.sections.values()) cancelAnimationFrame(section.frame);
        this.host.remove();
    }
}

app.registerExtension({
    name: "ComfyUI.GGNodes.UniversalMediaLoader",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (!NODE_IDS.has(nodeData.name) || nodeType.prototype._ggMediaProtoPatched) return;
        nodeType.prototype._ggMediaProtoPatched = true;
        const syncOutput = node => {
            const slot = node.outputs?.[0];
            if (slot) { slot.type = nodeData.output[0]; slot.name = "素材"; slot.label = "素材"; }
        };
        const connectOutput = nodeType.prototype.onConnectOutput;
        nodeType.prototype.onConnectOutput = function (slot, type, ...args) {
            if (slot === 0 && typeof type === "string" && type !== "*" && type !== "COMFY_MATCHTYPE_V3" && !type.split(",").some(kind => ["IMAGE", "VIDEO", "AUDIO", "GG_MEDIA"].includes(kind))) return false;
            return connectOutput?.call(this, slot, type, ...args) !== false;
        };
        const created = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = created?.apply(this, args);
            syncOutput(this);
            if (this._ggMediaLibrary || typeof this.addDOMWidget !== "function") return result;
            const config = this.widgets?.find(widget => widget.name === "素材配置");
            if (!config) return result;
            // 先记 hidden 再替换 legacy 隐藏类型，保留原 STRING 的序列化位置。
            config.hidden = true; config.type = "ggHiddenMediaManifest"; config.computeSize = () => [0, -4];
            try {
                const panel = new MediaLibrary(this, config); this._ggMediaLibrary = panel;
                const widget = this.addDOMWidget("gg_media_library", "gg_media_library", panel.host, { serialize: false, hideOnZoom: false,
                    getMinHeight: () => nextWidgetHeight(panel, MIN_SIZE[1] - 50), getMaxHeight: () => Infinity });
                widget.serialize = false; if (widget.options) widget.options.serialize = false;
                widget.serializeValue = () => undefined;
                panel.widget = widget;
                this.setSize(DEFAULT_SIZE.slice());
                watchNodeState(this, "media-theme", () => applySurface(panel.host));
            } catch (error) { config.type = "text"; config.hidden = false; console.error("[素材加载] 界面创建失败：", error); }
            return result;
        };
        const compute = nodeType.prototype.computeSize;
        nodeType.prototype.computeSize = function (...args) {
            if (this.flags?.collapsed || !this._ggMediaLibrary) return compute?.apply(this, args) || MIN_SIZE.slice();
            // 拖动时只报告真实最低可用尺寸，允许用户向下拖小；其余路径尊重当前视口。
            if (isUserResizingNode(this)) return MIN_SIZE.slice();
            return [Math.max(MIN_SIZE[0], Number(this.size?.[0]) || DEFAULT_SIZE[0]), Math.max(MIN_SIZE[1], Number(this.size?.[1]) || DEFAULT_SIZE[1])];
        };
        const configure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info, ...args) {
            const saved = info.size?.length >= 2 ? Array.from(info.size) : null;
            const result = configure?.call(this, info, ...args);
            // 仅迁移旧默认标题，保留用户自定义标题与稳定节点 ID。
            if (this.title === "GG 全能素材库") this.title = "GG 素材加载";
            syncOutput(this);
            this._ggMediaLibrary?.configure(info);
            if (saved) {
                const restore = () => { if (!this._ggMediaLibrary?.disposed && !isUserResizingNode(this)) this.setSize([Math.max(MIN_SIZE[0], saved[0]), Math.max(MIN_SIZE[1], saved[1])]); };
                restore(); requestAnimationFrame(restore);
            }
            return result;
        };
        const serialize = nodeType.prototype.onSerialize;
        nodeType.prototype.onSerialize = function (info, ...args) {
            const result = serialize?.call(this, info, ...args);
            const panel = this._ggMediaLibrary;
            if (panel) { info.properties ??= {}; info.properties.ggMediaUI = clone(panel.ui); }
            return result;
        };
        const executed = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message, ...args) {
            const result = executed?.call(this, message, ...args), panel = this._ggMediaLibrary;
            if (panel) { panel.errors = new Map((message.guli_media_errors || []).map(error => [error.id, error.error])); panel.renderAll(); }
            return result;
        };
        const removed = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function (...args) { this._ggMediaLibrary?.dispose(); return removed?.apply(this, args); };
    },
});
