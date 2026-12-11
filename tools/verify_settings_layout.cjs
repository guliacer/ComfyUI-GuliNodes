/* 真实设置页回归：先运行记录布局缺陷，修复后同一命令应通过。
 * 用法：node tools/verify_settings_layout.cjs [ComfyUI URL]
 * GG_PLAYWRIGHT / GG_CHROME 可覆盖本机验证环境。所有设置写入仅落在隔离夹具内。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.GG_PLAYWRIGHT
  || 'C:/Users/Admin/.workbuddy-ai/binaries/node/workspace/node_modules/playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:8188/';
const output = process.env.GG_SETTINGS_OUTPUT || path.join(os.tmpdir(), 'guli-settings-layout');

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.GG_CHROME
    || 'C:/Users/Admin/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe' });
  const results = [];
  try {
    const original = await (await fetch(new URL('settings', url))).json();
    const settings = {
      ...original,
      'Comfy.Locale': 'zh',
      'GuliNodes.widgetSkin.scope': 'own',
      'GuliNodes.enableNodeGlowPack': true,
      'GuliNodes.nodeGlow.effectPool': ['stardust', 'rainbow', 'musicNote', 'cosmicDust', 'heart', 'heartbeat'],
    };
    const context = await browser.newContext({ viewport: { width: 1471, height: 862 } });
    await context.route(/\/settings(?:\/[^?]*)?(?:\?.*)?$/, async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      const key = decodeURIComponent(pathname.slice(pathname.lastIndexOf('/settings') + 9).replace(/^\/+/, ''));
      if (request.method() === 'GET') return route.fulfill({ json: key ? settings[key] ?? null : settings });
      const value = request.postDataJSON();
      if (key) settings[key] = value;
      else Object.assign(settings, value);
      return route.fulfill({ json: { status: 'ok' } });
    });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.app?.extensionManager?.setting && window.app.graph, null, { timeout: 60000 });
    const openSettings = async () => {
      await page.getByRole('button', { name: /^设置 \(|^Settings \(/ }).click();
      const reveal = page.getByRole('button', { name: '显示左侧面板' });
      if (await reveal.isVisible()) await reveal.click();
      await page.getByRole('button', { name: 'GuliNodes', exact: true }).click();
      await page.locator('[data-setting-id="GuliNodes.widgetSkin.scope"]').waitFor();
    };
    await openSettings();
    const measure = () => page.evaluate(() => {
      const rect = el => { const r = el.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right }; };
      const rows = [...document.querySelectorAll('[data-setting-id^="GuliNodes."]')];
      const skin = document.querySelector('[data-setting-id="GuliNodes.widgetSkin.scope"]');
      const group = skin.querySelector('[role="radiogroup"]');
      const labels = [...group.querySelectorAll('label')].map(el => ({ text:el.textContent, ...rect(el), lineHeight:parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.5 }));
      const items = rows.filter(el => !el.querySelector('.gg-settings-about')).map(el => {
        const layout = el.firstElementChild;
        const label = layout.firstElementChild;
        const control = layout.lastElementChild;
        return { id:el.dataset.settingId, ...rect(el), gap:rect(control).x - rect(label.querySelector('span[id$="-label"]') || label).right,
          controlWidth:rect(control).width, controlOverflow:control.scrollWidth > control.clientWidth + 2,
          stacked:Math.abs(rect(control).x - rect(label).x) < 2 };
      });
      const groups = [...new Set(rows.map(el => el.closest('.setting-group')))];
      const dividerMargins = groups.flatMap(el => [...el.children].filter(child => child.classList.contains('border-t')).map(el => parseFloat(getComputedStyle(el).marginTop) + parseFloat(getComputedStyle(el).marginBottom)));
      const glow = document.querySelector('[data-setting-id="GuliNodes.nodeGlow.effectPool"]');
      const duplicate = glow?.querySelector('tr > td:first-child');
      const effectLabels = [...(glow?.querySelectorAll('.gg-node-glow-effect-pool-row label') || [])];
      const effectPool = effectLabels[0]?.parentElement;
      const effects = effectLabels.map(el => ({ text:el.textContent.trim(), title:el.title, value:el.querySelector('input')?.value, ...rect(el) }));
      const description = glow?.querySelector('.gg-node-glow-effect-pool-row > td:last-child > div:first-child')?.textContent;
      const sections = groups.filter(el => !el.querySelector('[data-setting-id="GuliNodes.about"]')).map(el => ({ title:el.querySelector('h3')?.textContent.trim(), ...rect(el) }));
      const container = groups[0].parentElement;
      const columns = new Set(sections.map(el => Math.round(el.x))).size;
      const overlapping = sections.some((a,i) => sections.slice(i+1).some(b => a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.y + b.height - 1 && a.y + a.height > b.y + 1));
      return { rowCount:rows.length, labels, items, dividerMargins, sections, columns, overlapping,
        effects, description, effectLines:new Set(effects.map(el => Math.round(el.y))).size,
        effectPoolWidth:effectPool?.clientWidth || 0,
        effectPoolOverflow:Boolean(effectPool && effectPool.scrollWidth > effectPool.clientWidth + 2),
        containerWidth:container.clientWidth, containerOverflow:container.scrollWidth > container.clientWidth + 2,
        duplicateVisible:Boolean(duplicate && duplicate.getBoundingClientRect().width),
        maxGroupWidth:Math.max(...sections.map(el => el.width)),
        checkboxCount:glow?.querySelectorAll('input[type="checkbox"]').length || 0 };
    });
    // 反向验证：关闭真实样式时，必须能抓到原来的远距离排布与竖排标签。
    await page.evaluate(() => { const style = document.getElementById('gg-settings-layout'); if (style) style.sheet.disabled = true; });
    const negative = await measure();
    if (!negative.duplicateVisible || !negative.items.some(el => el.gap > 240)) throw new Error('反向验证未能识别原始布局缺陷');
    await page.evaluate(() => { const style = document.getElementById('gg-settings-layout'); if (style) style.sheet.disabled = false; });
    console.log('PASS 反向验证可识别原始布局缺陷');
    const longLabelLines = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.gg-node-glow-effect-pool-row label')];
      const pool = labels[0].parentElement;
      const texts = labels.map(el => el.lastChild.textContent);
      const maxWidth = pool.style.maxWidth;
      pool.style.maxWidth = '360px';
      labels.forEach(el => { el.lastChild.textContent = el.title; });
      const lines = new Set(labels.map(el => Math.round(el.getBoundingClientRect().y))).size;
      labels.forEach((el, index) => { el.lastChild.textContent = texts[index]; });
      pool.style.maxWidth = maxWidth;
      return lines;
    });
    if (longLabelLines < 2) throw new Error('反向验证未能识别长名称在窄栏折行');
    console.log('PASS 反向验证可识别长名称折行');
    for (const theme of ['light', 'dark']) {
      await page.evaluate(async value => { await window.app.extensionManager.setting.set('Comfy.ColorPalette', value); }, theme);
      for (const width of [1471, 1024, 764, 520]) {
        await page.setViewportSize({ width, height:862 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const data = await measure();
        const failures = [];
        if (data.rowCount < 20) failures.push('设置项覆盖数量异常');
        if (data.labels.length !== 3 || data.labels.some(el => el.height > el.lineHeight * 1.5)) failures.push('单选项逐字折行');
        if (data.items.some(el => !el.stacked && el.gap > 240)) failures.push('标签与控件间距过大');
        if (data.items.some(el => el.controlOverflow)) failures.push('控件横向溢出');
        if (data.dividerMargins.some(value => value > 32)) failures.push('组间空白过大');
        if (data.maxGroupWidth > 900) failures.push('设置区域过度铺开');
        if (data.columns !== (data.containerWidth >= 744 ? 2 : 1)) failures.push('分组未按可用宽度左右分栏');
        if (data.overlapping || data.containerOverflow) failures.push('设置分组重叠或横向溢出');
        if (data.duplicateVisible) failures.push('光效标签重复');
        if (data.checkboxCount !== 6) failures.push('光效复选项缺失');
        if (data.effects.map(el => el.text).join('/') !== '星尘/彩虹/音符/宇宙/爱心/心跳') failures.push('光效未使用短名称');
        if (data.effects.find(el => el.value === 'cosmicDust')?.title !== '宇宙尘埃' || data.effects.find(el => el.value === 'heartbeat')?.title !== '心跳双环') failures.push('光效完整名称提示缺失');
        if (data.description !== '可多选，至少选一项。') failures.push('光效说明未精简');
        if (data.effectPoolWidth >= 360 && data.effectLines !== 1) failures.push(`光效在 ${data.effectPoolWidth}px 栏宽仍分为 ${data.effectLines} 行`);
        if (data.effectPoolOverflow) failures.push('光效选项横向溢出');
        const result = { theme, width, failures, ...data };
        results.push(result);
        console.log(`${failures.length ? 'FAIL' : 'PASS'} ${theme}/${width}: ${failures.join('、') || `${data.rowCount} 项布局正常`}`);
        const name = `${theme}-${width}`;
        await page.screenshot({ path:path.join(output, `${name}.png`) });
        await page.locator('[data-setting-id="GuliNodes.widgetSkin.scope"]').evaluate(el => el.scrollIntoView({ block:'center' }));
        await page.screenshot({ path:path.join(output, `${name}-options.png`) });
        await page.locator('.setting-group').filter({ has:page.locator('[data-setting-id="GuliNodes.nodeGlow.effectPool"]') }).screenshot({ path:path.join(output, `${name}-glow.png`) });
        await page.locator('[data-setting-id="GuliNodes.about"]').evaluate(el => el.scrollIntoView({ block:'start' }));
      }
    }
    // 实际点击与键盘验证，三档皮肤均保持设置布局；隔离路由避免更改用户设置。
    await page.setViewportSize({ width:1471, height:862 });
    for (const [label, value] of [['适配第三方','all'], ['所有都关闭','off'], ['只我们插件','own']]) {
      await page.getByRole('radio', { name:label, exact:true }).click();
      await page.waitForFunction(value => document.documentElement.dataset.ggSkinScope === value, value);
      const data = await measure();
      if (data.labels.some(el => el.height > el.lineHeight * 1.5) || data.duplicateVisible) throw new Error(`皮肤档位 ${value} 布局回归`);
    }
    const firstRadio = page.getByRole('radio', { name:'适配第三方', exact:true });
    await firstRadio.focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.documentElement.dataset.ggSkinScope === 'all');
    const checks = page.locator('[data-setting-id="GuliNodes.nodeGlow.effectPool"] input');
    await checks.first().uncheck();
    await page.waitForFunction(() => !document.querySelector('.gg-node-glow-effect-pool-row input').checked);
    await checks.first().check();
    await page.waitForFunction(() => document.querySelector('.gg-node-glow-effect-pool-row input').checked);
    for (let index = 0; index < 5; index += 1) await checks.nth(index).uncheck();
    await checks.last().click();
    if (!await checks.last().isChecked()) throw new Error('最后一项光效被清空');
    await page.evaluate(async () => { await window.app.extensionManager.setting.set('GuliNodes.nodeGlow.mode', '智能'); });
    await checks.nth(3).check();
    await page.waitForFunction(() => window.app.extensionManager.setting.get('GuliNodes.nodeGlow.mode') === '自定义');
    const expectedPool = ['heartbeat', 'cosmicDust'];
    if (JSON.stringify(settings['GuliNodes.nodeGlow.effectPool']) !== JSON.stringify(expectedPool)) throw new Error('光效保存值与原键名不一致');
    // 搜索只呈现命中的设置时，作用域与紧凑布局依然成立。
    const search = page.getByRole('combobox', { name:'搜索设置...' });
    await search.fill('皮肤范围');
    await page.getByRole('radio', { name:'只我们插件', exact:true }).waitFor();
    const searchState = await measure();
    if (searchState.labels.some(el => el.height > el.lineHeight * 1.5)) throw new Error('搜索结果单选项折行');
    await search.fill('');
    await page.getByRole('button', { name:'Comfy', exact:true }).click();
    const isolated = await page.evaluate(() => [...document.querySelectorAll('[data-setting-id]')].filter(el => !el.dataset.settingId.startsWith('GuliNodes.')).every(el => getComputedStyle(el.firstElementChild).display !== 'grid'));
    if (!isolated) throw new Error('宿主设置行受到布局污染');
    console.log('PASS 三档皮肤切换、键盘选取、光效勾选、搜索与宿主作用域隔离');
    await page.reload({ waitUntil:'domcontentloaded' });
    await page.waitForFunction(() => window.app?.extensionManager?.setting && window.app.graph);
    await openSettings();
    const restoredPool = await page.locator('.gg-node-glow-effect-pool-row input:checked').evaluateAll(inputs => inputs.map(el => el.value).sort());
    if (JSON.stringify(restoredPool) !== JSON.stringify([...expectedPool].sort())) throw new Error('刷新后光效选择丢失');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('#gg-node-glow-buttons button[aria-label="节点光效设置"]').click());
    const topPanel = page.locator('#gg-node-glow-settings-panel');
    await topPanel.waitFor({ state:'visible' });
    const topEffects = await topPanel.locator('.gg-node-glow-effects label').evaluateAll(labels => labels.map(el => ({ text:el.textContent.trim(), title:el.title, value:el.querySelector('input').dataset.glowEffect, checked:el.querySelector('input').checked })));
    if (topEffects.map(el => el.text).join('/') !== '星尘/彩虹/音符/宇宙/爱心/心跳') throw new Error('顶栏入口未使用短名称');
    if (topEffects.find(el => el.value === 'cosmicDust')?.title !== '宇宙尘埃' || topEffects.find(el => el.value === 'heartbeat')?.title !== '心跳双环') throw new Error('顶栏完整名称提示缺失');
    if (JSON.stringify(topEffects.filter(el => el.checked).map(el => el.value).sort()) !== JSON.stringify([...expectedPool].sort())) throw new Error('两个入口光效状态不一致');
    await topPanel.screenshot({ path:path.join(output, 'top-glow.png') });
    console.log('PASS 至少保留一项、自动切自定义、刷新保存与顶栏短名称同步');
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ results, interactions:true, topEffects, restoredPool }, null, 2));
    console.log(`验证输出：${output}`);
    if (results.some(result => result.failures.length)) process.exitCode = 1;
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
