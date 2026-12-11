// 剪贴板解析独立于节点：不监听全局粘贴，不读取服务器系统剪贴板。
import { EXTENSIONS } from "./gg-media-state.js";

const MIME_EXTENSIONS = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/bmp": ".bmp", "image/x-ms-bmp": ".bmp", "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/x-msvideo": ".avi", "video/x-matroska": ".mkv", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav", "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/flac": ".flac", "audio/x-flac": ".flac", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/aac": ".aac" };
export function fileCategory(name = "", mime = "") {
    const extension = /\.[^.\/\\]+$/.exec(name.toLowerCase())?.[0];
    return Object.keys(EXTENSIONS).find(key => EXTENSIONS[key].split(",").includes(extension)) || Object.keys(EXTENSIONS).find(key => EXTENSIONS[key].split(",").includes(MIME_EXTENSIONS[mime.split(";")[0].toLowerCase()]));
}
export function clipboardFile(blob, name = "") {
    const mime = blob.type.split(";")[0].toLowerCase(), suffix = MIME_EXTENSIONS[mime];
    let filename = name || blob.name || "剪贴板素材";
    if (!Object.values(EXTENSIONS).some(value => value.split(",").some(ext => filename.toLowerCase().endsWith(ext))) && suffix) filename += suffix;
    return new File([blob], filename, { type: blob.type, lastModified: blob.lastModified || Date.now() });
}

function parseReference(raw) {
    const value = raw.trim().replace(/^["']|["']$/g, "");
    if (!value || value.startsWith("#") || /^(?:copy|cut)$/i.test(value)) return null;
    if (/^file:\/\//i.test(value)) {
        try {
            const url = new URL(value);
            let path = decodeURIComponent(url.pathname);
            if (url.hostname && url.hostname !== "localhost") path = "//" + url.hostname + path;
            else if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
            return { kind: "path", value: path };
        } catch { return null; }
    }
    if (/^(?:https?:\/\/|data:(?:image|video|audio)\/)/i.test(value)) return { kind: "url", value };
    if (/^(?:[a-z]:[\\/]|\\\\|\/|\.\.?[\\/])/i.test(value) || fileCategory(value)) return { kind: "path", value };
    return null;
}

export function clipboardTextSources(text = "", html = "", uri = "") {
    const sources = [], known = new Set();
    const add = raw => {
        const item = parseReference(raw);
        if (item && !known.has(item.kind + ":" + item.value)) { known.add(item.kind + ":" + item.value); sources.push(item); }
    };
    // 富文本是惯常的同一素材的多种表示，优先具体媒体，忽略包围它的网页链接。
    if (html) {
        const doc = new DOMParser().parseFromString(html, "text/html");
        for (const node of doc.querySelectorAll("img[src],video[src],audio[src],source[src]")) add(node.getAttribute("src"));
        if (!sources.length) for (const node of doc.querySelectorAll("a[href]")) {
            const href = node.getAttribute("href");
            if (fileCategory(href.split(/[?#]/)[0]) || /^file:|^data:/i.test(href)) add(href);
        }
    }
    if (!sources.length) for (const raw of (uri || text).split(/\r?\n/)) add(raw);
    return sources;
}

export async function readClipboardSources(clipboard = navigator.clipboard) {
    if (!clipboard?.read) {
        if (clipboard?.readText) return clipboardTextSources(await clipboard.readText());
        throw new Error("浏览器未开放直接读取，请在下方粘贴框内按 Ctrl+V（macOS 为 Command+V）。");
    }
    const sources = [];
    for (const item of await clipboard.read()) {
        const media = item.types.filter(type => MIME_EXTENSIONS[type]);
        // 只取同一 ClipboardItem 的一个二进制表示，避免图片的 PNG / HTML 重复入库。
        if (media.length) {
            const file = clipboardFile(await item.getType(media[0]));
            sources.push({ kind: "file", file });
            continue;
        }
        const read = async type => item.types.includes(type) ? (await item.getType(type)).text() : "";
        sources.push(...clipboardTextSources(await read("text/plain"), await read("text/html"), await read("text/uri-list")));
    }
    return sources;
}

export function pasteSources(data) {
    if (!data) return [];
    const files = Array.from(data.files || []);
    if (!files.length) for (const item of Array.from(data.items || [])) if (item.kind === "file") {
        const file = item.getAsFile(); if (file) files.push(file);
    }
    if (files.length) return files.map(file => ({ kind: "file", file: clipboardFile(file) }));
    return clipboardTextSources(data.getData("text/plain"), data.getData("text/html"), data.getData("text/uri-list"));
}

export async function referenceFile(value, signal) {
    const url = new URL(value, location.href);
    if (!["http:", "https:", "data:"].includes(url.protocol)) throw new Error("该链接不是可读取的媒体，请复制媒体文件后粘贴。");
    let response;
    try { response = await fetch(url.href, { signal, credentials: url.origin === location.origin ? "same-origin" : "omit" }); }
    catch (error) {
        if (error.name === "AbortError") throw error;
        throw new Error("媒体链接读取失败：请确认链接可直接访问且允许跨域；也可以复制图片或下载文件后粘贴。");
    }
    if (!response.ok) throw new Error("媒体链接读取失败（HTTP " + response.status + "），请检查链接或复制媒体文件后粘贴。");
    const blob = await response.blob();
    let name = "";
    try { name = url.protocol === "data:" ? "" : decodeURIComponent(url.pathname.split("/").pop()); } catch { /* 使用 MIME 生成文件名 */ }
    return clipboardFile(blob, name);
}
