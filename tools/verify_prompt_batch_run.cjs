// GG 提示词批量运行 · 真机验收。
//
// 运行：NODE_PATH=C:/Users/Admin/.workbuddy/binaries/node/workspace/node_modules \
//       GG_COMFY_URL=http://127.0.0.1:8188/ node tools/verify_prompt_batch_run.cjs
//
// 覆盖：
//   1. 节点注册：20 个文本框 + 隐藏的「运行序号」，无「分隔符」，输出「当前提示词」；
//   2. 文本框分离显隐：初始 1 个，填一个长出一个，清空只清自己不搬内容；
//   3. 「运行序号」控件前端隐藏（值仍进 prompt）；
//   4. 点一次官方运行 → 本扩展挂钩 app.queuePrompt 展开成 N 次，第 i 次「运行序号」= i；
//   5. 展开出的 N 次不再被二次展开；排队结束序号还原；
//   6. 读档不错位；全程无本模块脚本异常（外部噪音按统一口径归类）。
const { chromium } = require("playwright-core");

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const URL = process.env.GG_COMFY_URL || "http://127.0.0.1:8188/";
const NODE = "GGPromptBatchRun";

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const pageErrors = [];
  const consoleErrors = [];
  const externalNoise = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/gulips\.bridge|report-only|vite:preloadError|Failed to load resource|404/i.test(t)) {
      externalNoise.push(t);
      return;
    }
    consoleErrors.push(t);
  });

  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS " : "FAIL "} ${name}${detail ? ` — ${detail}` : ""}`);
  };

  try {
    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForFunction(() => !!window.app?.graph, null, { timeout: 90000 });
    await page.waitForTimeout(3500);

    const state = await page.evaluate(async ({ nodeName }) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const savedBackup = app.graph.serialize();

      // 在 app.api.queuePrompt 上装 spy：hook 展开的 N 次都会走到这里。
      // 替换底层 API 而非 app.queuePrompt，避免覆盖掉本扩展装在 app 层的展开 hook。
      const submitted = [];
      const origApiQ = app.api.queuePrompt;
      app.api.queuePrompt = async function (...args) {
        const promptObj = args.find((a) => a && typeof a === "object" && a.output);
        let batchInput = null;
        for (const id of Object.keys(promptObj?.output || {})) {
          if (promptObj.output[id]?.class_type === nodeName) {
            batchInput = promptObj.output[id]?.inputs;
            break;
          }
        }
        submitted.push({
          batchIndex: batchInput ? batchInput["运行序号"] : null,
          hasSeparator: batchInput
            ? Object.prototype.hasOwnProperty.call(batchInput, "分隔符")
            : false,
        });
        return { prompt_id: `probe-${submitted.length}`, node_errors: {} };
      };

      const n = LiteGraph.createNode(nodeName);
      app.graph.add(n);
      n.pos = [200, 200];
      await sleep(1600); // setupNode 三轮 settle

      const widgetNames = n.widgets.map((w) => w.name);
      const slotWidget = (i) => n.widgets.find((w) => w.name === `文本${i}`) ?? null;
      const indexWidget = () => n.widgets.find((w) => w.name === "运行序号") ?? null;
      const isHidden = (w) => !!w && (w.hidden || w.type === "ggHiddenBatchSlot");
      const visibleCount = () => n.widgets.filter((w) => /^文本\d+$/.test(w.name) && !isHidden(w)).length;

      const initialVisible = visibleCount();
      const indexHidden = isHidden(indexWidget());

      const fill = async (i, text) => {
        const w = slotWidget(i);
        if (!w) return false;
        w.value = text;
        try { w.callback?.(text); } catch {}
        n.setDirtyCanvas?.(true, true);
        app.graph.setDirtyCanvas?.(true, true);
        await sleep(100);
        return true;
      };
      await fill(1, "提示词一");
      await fill(2, "提示词二");
      await fill(4, "提示词四"); // 文本3 留空，验证计数跳过空框
      await sleep(1400);

      const afterFillVisible = visibleCount();
      const values = {
        t1: slotWidget(1)?.value,
        t2: slotWidget(2)?.value,
        t3: slotWidget(3)?.value,
        t4: slotWidget(4)?.value,
      };

      // 关键：调用一次官方运行入口。本扩展的 hook 会展开成 3 次。
      await app.queuePrompt(0, 1);
      await sleep(300);

      const indexAfter = indexWidget()?.value;

      // 清空文本1：只清它自己
      await fill(1, "");
      await sleep(500);
      const afterClear = {
        t1: slotWidget(1)?.value,
        t2: slotWidget(2)?.value,
        t4: slotWidget(4)?.value,
      };

      // 读档：widgets_values 顺序不能被隐藏控件打乱
      const ser = app.graph.serialize();
      app.loadGraphData(ser);
      await sleep(700);
      const n2 = app.graph._nodes.find((x) => String(x.id) === String(n.id));
      const reloadVals = {
        t1: n2?.widgets?.find((w) => w.name === "文本1")?.value,
        t2: n2?.widgets?.find((w) => w.name === "文本2")?.value,
        t4: n2?.widgets?.find((w) => w.name === "文本4")?.value,
      };

      app.api.queuePrompt = origApiQ;
      app.loadGraphData(savedBackup);

      return {
        widgetNames, hasIndex: widgetNames.includes("运行序号"),
        hasSeparator: widgetNames.includes("分隔符"),
        textSlots: widgetNames.filter((x) => /^文本\d+$/.test(x)).length,
        indexHidden, initialVisible, afterFillVisible, values,
        submitted, indexAfter, afterClear, reloadVals,
      };
    }, { nodeName: NODE });

    console.log("  state:", JSON.stringify(state, null, 2));

    check("节点含隐藏的「运行序号」控件", state.hasIndex && state.indexHidden);
    check("无「分隔符」控件", !state.hasSeparator);
    check("20 个独立文本框", state.textSlots === 20, `实际 ${state.textSlots}`);
    check("初始只显示 1 个文本框", state.initialVisible === 1, `实际 ${state.initialVisible}`);
    check("填字后自动增长（文本4 有字→显示至少 5）", state.afterFillVisible >= 5, `实际 ${state.afterFillVisible}`);
    check("中间空框不搬内容：文本3 仍为空", state.values.t3 === "");
    check("各文本框保留各自内容", state.values.t1 === "提示词一" && state.values.t2 === "提示词二" && state.values.t4 === "提示词四");

    check("点一次官方运行 → 自动展开成 3 次", state.submitted.length === 3, `实际 ${state.submitted.length} 次`);
    const indices = state.submitted.map((s) => s.batchIndex);
    check("三次运行序号依次为 1,2,3", JSON.stringify(indices) === "[1,2,3]", `实际 ${JSON.stringify(indices)}`);
    check("提交的 prompt 里无「分隔符」输入", state.submitted.every((s) => s.hasSeparator === false));
    check("排队结束后运行序号还原为 1", state.indexAfter === 1, `实际 ${JSON.stringify(state.indexAfter)}`);

    check("清空文本1 只清它自己", state.afterClear.t1 === "" && state.afterClear.t2 === "提示词二" && state.afterClear.t4 === "提示词四");
    check("读档后文本框值不错位", state.reloadVals.t1 === "" && state.reloadVals.t2 === "提示词二" && state.reloadVals.t4 === "提示词四",
      `实际 ${JSON.stringify(state.reloadVals)}`);

    const moduleErrors = [...pageErrors, ...consoleErrors].filter((t) => /prompt-batch|gg-prompt-batch/i.test(t));
    check("全程无本模块脚本异常", moduleErrors.length === 0, moduleErrors.join(" | "));
  } catch (error) {
    check("脚本执行完成", false, String(error));
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 通过`);
  if (failed.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
