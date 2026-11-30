// 子图预览的数据适配层：只读执行路径和媒体回包，不改节点、连线或工作流。
export function executionPath(root, executionId) {
    if (executionId == null || !root) return null;
    const parts = String(executionId).split(":");
    let graph = root;
    const ancestors = [];
    for (let i = 0; i < parts.length; i++) {
        const id = parts[i];
        const node = graph.getNodeById?.(id) ??
            (graph.nodes ?? graph._nodes ?? []).find(item => String(item.id) === id);
        if (!node) return null;
        if (i === parts.length - 1) return { node, ancestors };
        if (!node.subgraph || node.isSubgraphNode?.() === false) return null;
        ancestors.push(node);
        graph = node.subgraph;
    }
    return null;
}

export function visitExecutionNodes(root, visit, prefix = "", parents = [], seen = new Set()) {
    if (!root || seen.has(root)) return;
    const branch = new Set(seen).add(root);
    for (const node of root.nodes ?? root._nodes ?? []) {
        const id = prefix + node.id;
        visit(node, id, parents);
        if (node.subgraph) visitExecutionNodes(node.subgraph, visit, id + ":", [...parents, node], branch);
    }
}

export const MEDIA_OUTPUT_KEYS = Object.freeze(["images", "videos", "gifs", "a_images", "b_images", "guli_video_preview"]);

export function outputSignature(output) {
    return JSON.stringify(MEDIA_OUTPUT_KEYS.map(key => output?.[key] ?? null));
}

const VIDEO_FILE = /\.(mp4|webm|mov|m4v|mkv|avi|ogv)(?:$|[?#])/i;
const IMAGE_FILE = /\.(png|jpe?g|webp|gif|avif|bmp|tiff?)(?:$|[?#])/i;

export function outputMedia(output, apiURL, stamp = "") {
    const media = [];
    const seen = new Set();
    const add = (item, group) => {
        if (!item || typeof item !== "object" || item.type === "input") return;
        let url, kind;
        const name = String(item.filename ?? item.path ?? "");
        if (group === "guli_video_preview" && item.path) {
            url = apiURL("/guli/video/preview?" + new URLSearchParams({ path: item.path, t: stamp }));
            kind = "video";
        } else if (item.filename) {
            const format = String(item.format ?? "");
            kind = IMAGE_FILE.test(name) ? "image" :
                VIDEO_FILE.test(name) || format.startsWith("video/") || group === "videos" ? "video" : "image";
            // 不把强制缩略图/格式转换参数加到视频 URL 上，保留原生 Range 播放。
            url = apiURL("/view?" + new URLSearchParams({
                filename: item.filename, subfolder: item.subfolder ?? "",
                type: item.type ?? "output", t: stamp,
            }));
        }
        if (!url || seen.has(url)) return;
        seen.add(url);
        media.push({ kind, url, label: name, refs: 0 });
    };
    for (const key of MEDIA_OUTPUT_KEYS) {
        if (Array.isArray(output?.[key])) output[key].forEach(item => add(item, key));
    }
    return media;
}

// 每个祖先可共用一帧；最后一个使用者释放时才回收自己的 Blob URL。
export function retainMedia(items) {
    for (const item of items) item.refs++;
    return items;
}
export function releaseMedia(items, revoke = url => URL.revokeObjectURL(url)) {
    for (const item of items) {
        item.refs = Math.max(0, item.refs - 1);
        if (!item.refs && item.owned && !item.released) {
            revoke(item.url);
            item.released = true;
        }
    }
}
