import { CATEGORIES, EXTENSIONS, formatTime, parseTime, validateRange, metadataText } from "./gg-media-state.js";
import { applySurface } from "./gg-ui-design.js";

export function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
}

export function button(text, action, title = text) {
    const el = element("button", "gg-btn", text);
    el.type = "button";
    el.title = title;
    for (const type of ["pointerdown", "mousedown", "dblclick"]) el.addEventListener(type, event => event.stopPropagation());
    el.addEventListener("click", event => { event.stopPropagation(); Promise.resolve().then(() => action(event)).catch(error => console.error("[素材加载]", error)); });
    return el;
}

export function openMediaDetail(record, category, actions) {
    const dialog = element("dialog", "gg-surface gg-media-dialog");
    dialog.setAttribute("aria-label", CATEGORIES[category] + "素材详情");
    applySurface(dialog);
    const header = element("header", "gg-media-detail-heading");
    header.append(element("strong", "", record.name || "素材详情"));
    const close = () => { if (dialog.open) dialog.close(); release(); };
    header.append(button("关闭", close));
    const body = element("div", "gg-media-detail-body");
    const preview = element("div", "gg-media-detail-preview");
    const message = element("p", "gg-media-error");
    message.setAttribute("role", "status");
    let media = null, waveform = null, frame = 0, alive = true, audioContext = null, gain = null;
    if (category === "images") {
        const image = element("img", "gg-media-full-image");
        image.alt = record.name || "图像详情";
        image.src = actions.url(record, category, "image");
        image.onerror = () => { message.textContent = "图像读取失败，请重新定位或替换文件。"; };
        preview.append(image);
    } else {
        media = element(category === "videos" ? "video" : "audio", "gg-media-player");
        media.controls = true;
        media.preload = "metadata";
        if (category === "videos") media.poster = actions.url(record, category, "thumb");
        // 浏览器原生支持的格式直接读取；解码失败时才请求兼容预览。
        media.src = actions.url(record, category, "raw");
        let fallback = false;
        media.addEventListener("error", () => {
            if (!fallback) { fallback = true; message.textContent = "正在生成浏览器兼容预览，首次处理可能需要等待。"; media.src = actions.url(record, category, "play"); media.load(); }
            else message.textContent = "当前文件无法播放，请检查解码器或重新定位文件。";
        });
        media.addEventListener("loadedmetadata", () => { message.textContent = validateRange(record, category); });
        preview.append(media);
        if (category === "audios") {
            const wave = element("div", "gg-media-wave-seek");
            const image = element("img", "gg-media-wave");
            image.alt = "音频波形，点击定位";
            image.src = actions.url(record, category, "thumb");
            waveform = element("i", "gg-media-playhead");
            wave.append(image, waveform);
            wave.tabIndex = 0;
            wave.setAttribute("role", "slider");
            wave.setAttribute("aria-label", "音频波形定位");
            wave.addEventListener("click", event => { const box = wave.getBoundingClientRect(); media.currentTime = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * Number(record.metadata?.duration || 0); });
            wave.addEventListener("keydown", event => { if (["ArrowLeft", "ArrowRight"].includes(event.key)) { event.preventDefault(); media.currentTime = Math.max(0, Math.min(Number(record.metadata?.duration || 0), media.currentTime + (event.key === "ArrowLeft" ? -1 : 1))); } });
            preview.append(wave);
        }
    }
    const clock = element("p", "gg-media-muted");
    if (media) preview.append(clock);
    const facts = element("dl", "gg-media-facts");
    const pairs = [["文件名", record.name], ["文件路径", record.path], ["媒体信息", metadataText(record, category)], ["编码 / 颜色", record.metadata?.codec || record.metadata?.color_mode || "—"], ["排序位置", String(Number(record.order || 0) + 1)]];
    for (const [name, value] of pairs) facts.append(element("dt", "", name), element("dd", "", value || "—"));
    const fields = element("div", "gg-media-fields");
    const commit = () => { message.textContent = validateRange(record, category); actions.changed(category); };
    if (category !== "images") {
        const mode = element("select", "gg-media-select");
        mode.setAttribute("aria-label", "生效范围");
        for (const [value, text] of [["full", "完整素材"], ["custom", "自定义范围"]]) { const option = element("option", "", text); option.value = value; mode.append(option); }
        mode.value = record.range?.mode || "full";
        const custom = element("div", "gg-media-range-fields");
        const inputs = {};
        const syncFields = () => {
            custom.hidden = mode.value !== "custom";
            inputs.start.value = formatTime(record.range?.start || 0);
            inputs.end.value = record.range?.end == null ? "" : formatTime(record.range.end);
        };
        for (const [name, text] of [["start", "开始时间"], ["end", "结束时间"]]) {
            const label = element("label", "", text);
            const input = element("input", "gg-media-input");
            input.type = "text"; input.placeholder = "00:00:00.000"; input.setAttribute("aria-label", text);
            inputs[name] = input;
            input.addEventListener("change", () => {
                try {
                    const value = name === "end" && !input.value.trim() ? null : parseTime(input.value);
                    record.range ??= { mode: "custom", start: 0, end: null };
                    record.range[name] = value == null ? null : Math.min(Number(record.metadata?.duration || 0), Math.max(0, value));
                    syncFields(); commit();
                } catch (error) { message.textContent = error.message; }
            });
            label.append(input);
            custom.append(label, button("当前位置设为" + (name === "start" ? "开始" : "结束"), () => { record.range ??= { mode: "custom", start: 0, end: null }; record.range.mode = "custom"; record.range[name] = Math.round((media.currentTime || 0) * 1000) / 1000; mode.value = "custom"; syncFields(); commit(); }));
        }
        mode.addEventListener("change", () => {
            record.range = mode.value === "full" ? { mode: "full", start: 0, end: null } : { mode: "custom", start: 0, end: Number(record.metadata?.duration) || null };
            syncFields(); commit();
        });
        fields.append(mode, custom, button("恢复完整范围", () => { mode.value = "full"; mode.dispatchEvent(new Event("change")); }));
        syncFields();
        if (category === "audios") {
            for (const [name, text] of [["fade_in", "淡入（秒）"], ["fade_out", "淡出（秒）"]]) {
                const label = element("label", "", text);
                const input = element("input", "gg-media-input");
                input.type = "number"; input.min = "0"; input.step = "0.001"; input.value = Number(record[name]) || 0;
                input.setAttribute("aria-label", text);
                input.addEventListener("change", () => { record[name] = Math.max(0, Number(input.value) || 0); input.value = record[name]; commit(); });
                label.append(input); fields.append(label);
            }
        }
    }
    const controls = element("div", "gg-media-detail-actions");
    const enabled = button(record.enabled === false ? "启用素材" : "停用素材", () => { record.enabled = record.enabled === false; enabled.textContent = record.enabled ? "停用素材" : "启用素材"; commit(); });
    const replacement = element("input"); replacement.type = "file"; replacement.accept = EXTENSIONS[category]; replacement.hidden = true;
    replacement.addEventListener("change", async () => {
        if (!replacement.files?.[0]) return;
        try { await actions.replace(record, category, replacement.files[0]); close(); actions.reopen(record.id, category); }
        catch (error) { message.textContent = error.message; }
    });
    controls.append(enabled, button("重新定位 / 替换", () => replacement.click()), button("删除素材", async () => { if (await actions.remove(record.id, category)) close(); }), replacement);
    body.append(preview, facts, fields, message, controls);
    dialog.append(header, body);
    document.body.append(dialog);
    let closing = false;
    function release() {
        if (closing) return;
        closing = true; alive = false; cancelAnimationFrame(frame);
        if (media) { media.pause(); media.removeAttribute("src"); media.load(); }
        gain?.disconnect(); audioContext?.close().catch(() => {});
        for (const image of dialog.querySelectorAll("img")) image.removeAttribute("src");
        dialog.remove(); actions.closed?.();
    }
    dialog.addEventListener("close", release);
    dialog.addEventListener("click", event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } });
    if (media) {
        const bounds = () => record.range?.mode === "custom" ? [Number(record.range.start) || 0, Number(record.range.end)] : [0, Number(record.metadata?.duration) || 0];
        media.addEventListener("play", () => { const [start, end] = bounds(); if (validateRange(record, category)) { media.pause(); message.textContent = validateRange(record, category); return; } if (media.currentTime < start || media.currentTime >= end) media.currentTime = start; });
        media.addEventListener("timeupdate", () => { const [, end] = bounds(); if (!media.paused && media.currentTime < bounds()[0]) media.currentTime = bounds()[0]; if (Number.isFinite(end) && media.currentTime >= end) { media.pause(); media.currentTime = end; } });
        if (category === "audios") media.addEventListener("play", () => {
            const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
            if (Context && !audioContext) {
                try {
                    audioContext = new Context(); gain = audioContext.createGain();
                    audioContext.createMediaElementSource(media).connect(gain); gain.connect(audioContext.destination);
                } catch (error) { message.textContent = "试听淡入淡出初始化失败：" + error.message; }
            }
            audioContext?.resume().catch(() => {});
        });
        const tick = () => {
            if (!alive) return;
            const t = media.currentTime || 0, [start, end] = bounds();
            clock.textContent = formatTime(t) + " / " + formatTime(record.metadata?.duration);
            if (waveform) waveform.style.left = Math.min(100, t / Math.max(0.001, Number(record.metadata?.duration)) * 100) + "%";
            if (category === "audios") {
                const fadeIn = Number(record.fade_in) || 0, fadeOut = Number(record.fade_out) || 0;
                const level = Math.max(0, Math.min(1, fadeIn ? (t - start) / fadeIn : 1, fadeOut ? (end - t) / fadeOut : 1));
                if (gain) gain.gain.value = level;
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
    }
    message.textContent = record.error || validateRange(record, category);
    dialog.showModal();
    return { close, dialog };
}
