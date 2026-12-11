#!/usr/bin/env node
// Run: node tools/verify_sampler_preview.cjs
// Uses the actual extension and adapter; no browser or model dependencies.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "web/gg-subgraph-preview.js"), "utf8");
const adapterSource = fs.readFileSync(path.join(root, "web/gg-subgraph-preview-state.js"), "utf8");
let checks = 0;
function check(name, run) { run(); checks++; console.log("PASS " + name); }

(async () => {
    const state = await import("data:text/javascript;base64," + Buffer.from(adapterSource).toString("base64"));
    const { previewRequestOptions } = state;
    for (const value of [undefined, null, {}, { previewMethod: "default" }, { previewMethod: "" }]) {
        check("默认方式请求原生 auto: " + JSON.stringify(value), () => {
            assert.equal(previewRequestOptions(value).previewMethod, "auto");
        });
    }
    for (const method of ["none", "auto", "latent2rgb", "taesd", "future-native-method"]) {
        const options = Object.freeze({ previewMethod: method, partialExecutionTargets: ["10:6"] });
        check("尊重明确方式: " + method, () => assert.equal(previewRequestOptions(options), options));
    }
    check("默认方式不修改调用方选项", () => {
        const targets = Object.freeze(["10:6"]);
        const original = Object.freeze({ previewMethod: "default", partialExecutionTargets: targets, extra: 7 });
        const result = previewRequestOptions(original);
        assert.equal(original.previewMethod, "default");
        assert.equal(result.previewMethod, "auto");
        assert.equal(result.partialExecutionTargets, targets);
        assert.equal(result.extra, 7);
    });

    function environment(ownMethod = false, text = source) {
        const calls = [], events = new Map(), timers = new Map();
        const result = Promise.resolve({ prompt_id: "preview-probe" });
        function original(...args) {
            calls.push({ self: this, args });
            if (this.fail) throw this.fail;
            return result;
        }
        class Api {}
        Api.prototype.queuePrompt = original;
        const api = new Api();
        if (ownMethod) api.queuePrompt = original;
        api.addEventListener = (name, fn) => events.set(name, fn);
        api.removeEventListener = (name, fn) => { if (events.get(name) === fn) events.delete(name); };
        const graph = { id: "workflow-probe", nodes: [] };
        let extension;
        const app = {
            rootGraph: graph, graph, runningNodeId: null,
            ui: { settings: { getSettingValue: () => false } },
            registerExtension(value) { extension = value; },
        };
        const context = vm.createContext({
            ...state, app, api, console, Symbol, Blob, URL,
            applySurface() {}, ensureGGDesign() {}, measurePanelHeight() {}, nextWidgetHeight() {}, lockPanelChildren() {},
            setInterval(fn) { timers.set(fn, fn); return fn; },
            clearInterval(fn) { timers.delete(fn); },
            setTimeout(fn) { timers.set(fn, fn); return fn; },
            clearTimeout(fn) { timers.delete(fn); }, queueMicrotask() {},
        });
        vm.runInContext(text.replace(/^import .*;\r?\n/gm, ""), context);
        extension.setup();
        return { api, Api, app, calls, result, extension, events, timers, original, context };
    }
    for (const ownMethod of [false, true]) {
        const env = environment(ownMethod);
        const label = ownMethod ? "已有实例包装" : "原型入口";
        check(label + "关闭时保持参数和 Promise", () => {
            const prompt = { output: {} };
            assert.equal(env.api.queuePrompt(0, prompt), env.result);
            assert.deepEqual(env.calls.at(-1).args, [0, prompt]);
            assert.equal(env.calls.at(-1).self, env.api);
        });
        check(label + "幂等安装", () => {
            const wrapped = env.api.queuePrompt;
            env.extension.setup();
            assert.equal(env.api.queuePrompt, wrapped);
            assert.equal(Object.hasOwn(env.api, "queuePrompt"), ownMethod);
        });
        env.extension.settings[0].onChange(true);
        check(label + "开启后提交官方预览选项", () => {
            const prompt = Object.freeze({ output: Object.freeze({}) });
            const options = Object.freeze({ previewMethod: "default", partialExecutionTargets: ["10:6"] });
            assert.equal(env.api.queuePrompt(0, prompt, options), env.result);
            assert.equal(env.calls.at(-1).args[1], prompt);
            assert.equal(env.calls.at(-1).args[2].previewMethod, "auto");
            assert.equal(env.calls.at(-1).args[2].partialExecutionTargets, options.partialExecutionTargets);
            assert.equal(options.previewMethod, "default");
        });
        check(label + "明确关闭仍然关闭", () => {
            const options = { previewMethod: "none" };
            env.api.queuePrompt(0, {}, options);
            assert.equal(env.calls.at(-1).args[2], options);
        });
        check(label + "失败不重复排队", () => {
            const error = new Error("queue failed");
            env.api.fail = error;
            const count = env.calls.length;
            assert.throws(() => env.api.queuePrompt(0, {}), e => e === error);
            assert.equal(env.calls.length, count + 1);
            delete env.api.fail;
        });
        env.extension.settings[0].onChange(false);
        check(label + "关闭立即恢复原生请求并清理监听", () => {
            env.api.queuePrompt(0, {});
            assert.equal(env.calls.at(-1).args.length, 2);
            assert.equal(env.events.size, 0);
            assert.equal(env.timers.size, 0);
        });
        env.extension.settings[0].onChange(true);
        check(label + "重新开启仍只有一个请求", () => {
            const count = env.calls.length;
            env.api.queuePrompt(0, {});
            assert.equal(env.calls.length, count + 1);
            assert.equal(env.calls.at(-1).args[2].previewMethod, "auto");
        });
    }
    check("反向验证能发现丢失预览默认值", () => {
        const broken = environment(false, source.replace("if (enabled) {\n            try", "if (false) {\n            try"));
        broken.extension.settings[0].onChange(true);
        broken.api.queuePrompt(0, {});
        assert.notEqual(broken.calls.at(-1).args[2]?.previewMethod, "auto");
    });
    const terminal = environment();
    terminal.extension.settings[0].onChange(true);
    const panel = vm.runInContext('const probePanel = {status: {textContent: "采样中"}, element: {src: "last-sampling-frame"}}; panels.set({}, probePanel); probePanel', terminal.context);
    const dispatch = (name, detail) => terminal.events.get(name)({ detail });
    const start = id => dispatch("execution_start", { workflow_id: terminal.app.rootGraph.id, prompt_id: id });
    start("interrupted-run");
    dispatch("execution_interrupted", { prompt_id: "interrupted-run" });
    dispatch("executing", null);
    check("中断后 executing(null) 保留中断状态和最后一帧", () => {
        assert.equal(panel.status.textContent, "已中断，保留最后预览");
        assert.equal(panel.element.src, "last-sampling-frame");
    });
    start("failed-run");
    dispatch("execution_error", { prompt_id: "failed-run" });
    dispatch("executing", null);
    check("失败后 executing(null) 保留失败状态和最后一帧", () => {
        assert.equal(panel.status.textContent, "执行失败，保留最后预览");
        assert.equal(panel.element.src, "last-sampling-frame");
    });
    start("successful-run");
    check("重新运行清除上一轮中断或失败状态", () => assert.equal(panel.status.textContent, "等待生成预览"));
    dispatch("execution_success", { prompt_id: "successful-run" });
    dispatch("executing", null);
    check("正常结束仍然显示已完成", () => assert.equal(panel.status.textContent, "已完成"));
    start("completed-media-run");
    panel.status.textContent = "生成完成";
    dispatch("execution_success", { prompt_id: "completed-media-run" });
    dispatch("executing", null);
    check("已收到完成媒体的面板保留生成完成状态", () => assert.equal(panel.status.textContent, "生成完成"));
    const reopened = environment();
    reopened.extension.settings[0].onChange(true);
    reopened.events.get("execution_start")({ detail: { workflow_id: reopened.app.rootGraph.id, prompt_id: "old-interruption" } });
    reopened.events.get("execution_interrupted")({ detail: { prompt_id: "old-interruption" } });
    reopened.extension.settings[0].onChange(false);
    reopened.extension.settings[0].onChange(true);
    const reopenedPanel = vm.runInContext('const reopenedPanel = {status: {textContent: "采样中"}}; panels.set({}, reopenedPanel); reopenedPanel', reopened.context);
    reopened.events.get("executing")({ detail: null });
    check("关闭重开后清除旧终态，中途开启的新任务正常结束", () => assert.equal(reopenedPanel.status.textContent, "已完成"));
    console.log(`Sampler preview: ${checks} checks passed.`);
})().catch(error => { console.error(error); process.exitCode = 1; });