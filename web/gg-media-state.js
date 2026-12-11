// 素材协议与界面配置分离；所有列表操作保持稳定 ID，永不接触节点尺寸。
export const CATEGORIES = { images: "图像", videos: "视频", audios: "音频" };
export const DENSITIES = { normal: ["3列", 3], relaxed: ["2列", 2], compact: ["5列", 5], large: ["大图", 1] };
export const EXTENSIONS = { images: ".png,.jpg,.jpeg,.webp,.bmp,.gif", videos: ".mp4,.mov,.webm,.avi,.mkv", audios: ".wav,.mp3,.flac,.ogg,.m4a,.aac" };
export const DEFAULT_SIZE = [660, 820];
export const MIN_SIZE = [320, 350];
export const clone = value => JSON.parse(JSON.stringify(value));

export function parseManifest(value) {
    const data = typeof value === "string" ? JSON.parse(value || "{}") : value || {};
    if (!data || typeof data !== "object" || Array.isArray(data) || (data.version ?? 1) !== 1) throw new Error("素材配置版本不受支持，请检查工作流。");
    const result = { version: 1 };
    for (const key of Object.keys(CATEGORIES)) {
        if (data[key] != null && !Array.isArray(data[key])) throw new Error(CATEGORIES[key] + "素材配置应为数组。");
        result[key] = clone(data[key] || []);
    }
    return result;
}

export function parseUI(value = {}) {
    const result = {};
    for (const key of Object.keys(CATEGORIES)) {
        const item = value[key] || {};
        result[key] = { view_mode: item.view_mode === "list" ? "list" : "grid", grid_density: item.grid_density in DENSITIES ? item.grid_density : "normal",
            scroll_position: Math.max(0, Number(item.scroll_position) || 0), collapsed: item.collapsed === true, recursive: item.recursive === true,
            reimport: item.reimport === true, folder: typeof item.folder === "string" ? item.folder : "", sort: item.sort || "manual" };
    }
    return result;
}

export function columnsFor(width, density, count) {
    const maximum = DENSITIES[density]?.[1] || 3;
    const available = Math.max(1, Math.min(maximum, Math.floor(Math.max(1, width) / (density === "compact" ? 100 : 145))));
    if (count <= 1) return 1;
    return Math.max(1, Math.ceil(count / Math.ceil(count / available)));
}

export function visibleWindow(count, columns, rowHeight, scrollTop, viewportHeight) {
    const rows = Math.ceil(count / columns);
    const top = Math.max(0, Math.min(scrollTop, rows * rowHeight - viewportHeight));
    const first = Math.max(0, Math.floor(top / rowHeight) - 2);
    const last = Math.min(rows, Math.ceil((top + viewportHeight) / rowHeight) + 2);
    return { top, start: Math.min(count, first * columns), end: Math.min(count, last * columns), before: first * rowHeight, after: Math.max(0, (rows - last) * rowHeight) };
}

export function normalizeOrder(records) {
    records.forEach((record, index) => { record.order = index; });
}

export function appendRecords(manifest, category, records, allowDuplicate = false) {
    const list = manifest[category];
    const known = new Set(list.map(r => r.signature || r.path));
    const identifiers = new Set(Object.keys(CATEGORIES).flatMap(k => manifest[k].map(r => r.id)));
    let added = 0, skipped = 0;
    for (const source of records) {
        const key = source.signature || source.path;
        if (!allowDuplicate && known.has(key)) { skipped++; continue; }
        // 新追加的素材一律默认启用；已有工作流和重复跳过项的启停状态不改。
        const record = { ...clone(source), enabled: true };
        if (!record.id || identifiers.has(record.id)) record.id = globalThis.crypto.randomUUID();
        identifiers.add(record.id);
        record.order = list.length;
        list.push(record);
        known.add(key);
        added++;
    }
    return { added, skipped };
}

export function moveRecord(records, identifier, targetId) {
    const from = records.findIndex(r => r.id === identifier), to = records.findIndex(r => r.id === targetId);
    if (from < 0 || to < 0 || from === to) return false;
    const [record] = records.splice(from, 1);
    records.splice(to, 0, record);
    normalizeOrder(records);
    return true;
}

export function formatTime(value) {
    const ms = Math.max(0, Math.round((Number(value) || 0) * 1000));
    return String(Math.floor(ms / 3600000)).padStart(2, "0") + ":" + String(Math.floor(ms / 60000) % 60).padStart(2, "0") + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0") + "." + String(ms % 1000).padStart(3, "0");
}

export function parseTime(value) {
    const text = String(value).trim();
    if (/^\d+(\.\d{1,3})?$/.test(text)) return Number(text);
    const match = /^(\d+):([0-5]\d):([0-5]\d)(\.\d{1,3})?$/.exec(text);
    if (!match) throw new Error("时间格式应为 HH:MM:SS.mmm 或秒数（最多三位小数）。");
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4] || 0);
}

export function validateRange(record, category) {
    if (category === "images") return "";
    const duration = Number(record.metadata?.duration);
    const range = record.range || { mode: "full" };
    let start = 0, end = duration;
    if (range.mode === "custom") {
        start = Math.max(0, Number(range.start));
        end = Math.min(duration, range.end === null || range.end === "" ? NaN : Number(range.end));
    }
    if (!Number.isFinite(duration) || !Number.isFinite(start) || !Number.isFinite(end) || start >= end) return "请填写有效范围：开始时间应小于结束时间，且结束时间不能留空。";
    if (category === "audios") {
        const fadeIn = Number(record.fade_in || 0), fadeOut = Number(record.fade_out || 0);
        if (![fadeIn, fadeOut].every(v => Number.isFinite(v) && v >= 0) || fadeIn + fadeOut > end - start + 1e-9) return "淡入与淡出时间之和不能超过当前片段长度。";
    }
    return "";
}

export function metadataText(record, category) {
    const m = record.metadata || {};
    const size = Number(m.size) || 0;
    const bytes = size >= 1048576 ? (size / 1048576).toFixed(1) + " MB" : (size / 1024).toFixed(1) + " KB";
    if (category === "images") return (m.format || "图像") + " · " + (m.width || "?") + "×" + (m.height || "?") + " · " + bytes;
    const range = record.range?.mode === "custom" ? formatTime(record.range.start) + "–" + (record.range.end == null ? "未设置" : formatTime(record.range.end)) : "完整素材";
    const detail = category === "videos" ? (m.width || "?") + "×" + (m.height || "?") + " · " + (Number(m.fps) || 0).toFixed(2) + " fps" : (m.sample_rate || "?") + " Hz · " + (m.channels || "?") + " 声道";
    return formatTime(m.duration) + " · " + detail + " · " + range;
}
