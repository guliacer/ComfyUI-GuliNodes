<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/banner-light.svg">
    <img src="assets/banner-dark.svg" alt="ComfyUI-GuliNodes" width="100%">
  </picture>
</p>

<p align="center">
  <b>面向中文工作流的轻量 ComfyUI 效率节点与前端增强工具</b><br>
  <sub>画布整理 · 图像处理 · Latent 尺寸 · 文本输入 · 模型与 LoRA · 采样 · 视频 · 显存清理</sub>
</p>

<p align="center">
  <a href="https://github.com/guliacer/ComfyUI-GuliNodes"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/guliacer/ComfyUI-GuliNodes?style=flat-square&color=ffcb47"></a>
  <a href="https://github.com/guliacer/ComfyUI-GuliNodes/releases"><img alt="Latest Release" src="https://img.shields.io/github/v/release/guliacer/ComfyUI-GuliNodes?style=flat-square&color=0078ff"></a>
  <a href="https://github.com/guliacer/ComfyUI-GuliNodes/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/guliacer/ComfyUI-GuliNodes?style=flat-square&color=97ca00"></a>
  <img alt="Python" src="https://img.shields.io/badge/python-3.10%2B-3776ab?style=flat-square">
  <img alt="No Extra Dependencies" src="https://img.shields.io/badge/%E9%A2%9D%E5%A4%96%E4%BE%9D%E8%B5%96-%E6%97%A0-2ea44f?style=flat-square">
</p>

<p align="center">
  <a href="#特性亮点">特性亮点</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#主要能力">主要能力</a> ·
  <a href="#节点清单">节点清单</a> ·
  <a href="#依赖与兼容">依赖与兼容</a> ·
  <a href="#界面与设置">界面与设置</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="#更新记录">更新记录</a> ·
  <a href="#致谢与借鉴说明">致谢与借鉴说明</a> ·
  <a href="#贡献">贡献</a> ·
  <a href="#许可证">许可证</a>
</p>

---

## 特性亮点

面向中文工作流的 ComfyUI 节点与前端工具，覆盖画布整理、图像与 Latent、文本与 AI、LoRA、采样、视频和显存管理，主插件无需额外 Python 依赖，可选功能按需安装后端。

- **中文与按需参数**：节点、选项和错误提示中文化，失效输入按模式隐藏，固定输出保持稳定。
- **画布效率**：上色、对齐、吸附、分组折叠、标题按钮、三档控件皮肤、17 种连线样式和 6 种节点光效统一管理。
- **图像与 AI**：加载、裁剪、缩放、遮罩合并、压缩、对比、超分及 Qwen Image 2.1 提示词增强与条件编码串联使用。
- **工作流与资源**：支持画布耗时统计、示例模板、视频处理、显存清理、TapRelay 完成通知与素言素材库联动。

## 快速开始

1. **安装**：在 ComfyUI Manager 搜索 `ComfyUI-GuliNodes`，或在 `ComfyUI/custom_nodes` 执行：

   ```bash
   git clone https://github.com/guliacer/ComfyUI-GuliNodes.git
   ```

2. **重启**：重启 ComfyUI，旧界面可用 `Ctrl + F5` 强制刷新，`requirements.txt` 仅作兼容声明。
3. **使用**：右键添加 GG / GuliNodes 节点，通过顶部「GuliNodes 工具」或设置页调整功能，示例可从「浏览模板」加载或拖入画布。

| 示例 | 用途 |
| --- | --- |
| [人像精修](<example_workflows/人像精修工作流.json>) | 四个内嵌子图按区域逐步精修人像。 |
| 图像解码与混淆、超分 | 在 `example_workflows/` 选择可逆像素混淆或 Real-CUGAN 超分对照模板。 |
| [人像 / 背景分区编辑](<examples/workflows/GG-人像背景分区编辑_Qwen2.1_Turbo.json>) | SAM3 或手绘蒙版串行编辑人像与背景，空需求跳过对应分支，按原遮罩回贴保持原坐标与画幅。 |

参数边界、推荐工作流设置与完整操作说明见[详细使用指南](<docs/使用指南.md>)和[分区编辑说明](<examples/workflows/GG-人像背景分区编辑_使用说明.md>)。

## 主要能力

| 类别 | 能力概括 |
| --- | --- |
| 画布与前端 | 整理节点与编组、复制颜色和尺寸、移动吸附、折叠与端口列表显示、主题与特效、文本快捷操作、可选的子图图像与视频生成预览，并修复 DOM 控件遮挡画布。 |
| 图像与 Latent | 图像加载与遮罩读取、变换与色彩调整、比例缩放与尺寸适配、裁剪回贴、分区编辑、混淆解码、压缩保存、对比预览及超分。 |
| 文本与 AI | 文本加载与拼接、预设库、密钥与模型获取、数学与种子输入、CLIP 编码、Qwen 提示词增强与优化、镜头打光及网页 / 文本反推。 |
| 模型与视频 | 20 槽 LoRA 与分组管理、Z-Image 采样、模型与显存清理，以及本机视频加载、IMAGE + AUDIO 合成、压缩和保存。 |

## 节点清单

当前共 **62 个注册入口**（后端 61 个 + 前端 `GG 选项确认`，其中「GG 素材加载」在图像、视频、音频分类各有一个共用实现的入口），最新变化见[更新记录](<#更新记录>)，详细参数见[使用指南](<docs/使用指南.md>)。

### 图像、尺寸与 Latent

| 节点 | 用途 |
| --- | --- |
| `GG 图像宽高` | 按边长、K 分辨率、Latent 或图像计算对齐到 8 的宽高。 |
| `GG Latent` | 默认 9:16 竖屏 576 × 1024，支持按边长、K 分辨率、像素宽高、Latent 或图像生成 Latent，并支持尺寸倍率调整。 |
| `GG 图像缩放` | 按倍数、长短边、单边或宽高缩放，支持插值和整除数对齐，参数按模式显示。 |
| `GG 图像缩放 V2` | 支持拉伸、裁剪、自定义色 / 边框色 / 边缘像素填充和总像素等比，遮罩同步缩放并输出实际宽高。 |
| `GG 尺寸适配` | 按比例与面积选取 32 倍数的 Qwen 稳定尺寸，支持自动或 512–2048 档位及裁剪、补边、拉伸。 |
| `GG 纯色图像` | 按宽高与颜色生成 IMAGE，支持取色及十六进制 / RGB 输入，单边上限 8192。 |

### 图像处理与输出

| 节点 | 用途 |
| --- | --- |
| `GG 图像加载` | 选择、粘贴或上传图像，操作区与等比预览随节点宽度伸缩，支持裁剪与官方蒙版编辑器，遮罩按手选文件、同名 sidecar、Alpha、全零依次回退。 |
| `GG 图像裁剪` | 按中心、坐标、比例或 K 分辨率裁剪图像。 |
| `GG 蒙版诊断` | 可视化人物与背景区域，输出遮罩占比及中文诊断。 |
| `GG 分区编辑准备` | 校验人物遮罩与输入，输出区域请求、固定姿态约束及编辑开关，空需求跳过分支。 |
| `GG 遮罩裁剪` | 按白色区域与四边扩展裁剪，支持多种目标尺寸并输出接缝、图像和遮罩。 |
| `GG 局部重绘裁剪` | 处理遮罩低值、补洞、扩展与反相，支持上下文、画布外扩和强制采样尺寸。 |
| `GG 裁剪恢复` | 按接缝羽化回贴裁剪结果，支持遮罩扩展、颜色还原、背景对照与外扩画布恢复。 |
| `GG 图像合并（遮罩）` | 按遮罩与透明度合并图像，支持膨胀 / 腐蚀、羽化、尺寸匹配、居中和单张广播。 |
| `GG 蒙版修边` | 对遮罩做扩展 / 收缩与高斯羽化，去掉自动分割硬边与贴回残影。 |
| `GG 图像变换` | 水平 / 垂直翻转及 90 / 180 / 270 度旋转。 |
| `GG 图像调整` | 调整亮度、对比度、饱和度、锐化和虚化。 |
| `GG 色彩校正` | 批量调整温度、色调、明度、对比度、饱和度和伽马。 |
| `GG 颜色校准` | 以未变化区域校准双图色偏，支持自动或手动遮罩，输出校准图、变化遮罩与比例。 |
| `GG 风格参考` | 参考图像的色彩统计与纹理混合迁移。 |
| `GG 图片超分（Real-CUGAN）` | 提供 2x / 3x / 4x 共 11 档、自动下载、GPU / CPU 推理、分块羽化、批量与 Alpha 缩放。 |
| `GG 图像预览` | 在节点中预览图像。 |
| `GG 图像保存` | 保存图像。 |
| `GG 图像压缩保存` | 按质量或目标大小压缩保存 JPEG / PNG / WEBP，保存后默认清理模型与缓存，自动为素言联动回传正向提示词，TXT 开关独立控制落盘。 |
| `GG 图像压缩` | 输出压缩后的图像。 |
| `GG 图像对比 2张` | 双图对比预览。 |
| `GG 图像对比 N张` | 接线自动增减图像槽位与标签，最多对比 20 张；手动高度读档保持，不再自动伸长。 |
| `GG 图像混淆` | 按 4 位密码进行 Hilbert 像素置换，V3 可从缩放图识别尺寸，V2 保持逐像素无损。 |

### 文本、输入与工作流

| 节点 | 用途 |
| --- | --- |
| `GG 文本` | 显示并复制文本。 |
| `GG 文本拼接` | 最多 20 段按顺序拼接，支持自定义分隔符、空段跳过与内容 / 接线驱动的自动增长。 |
| `GG 提示词批量运行` | 把最多 20 个文本框当作独立提示词（不拼接、无分隔符）；点一次官方「运行」即按非空文本框数量自动排队 N 次，第 i 次输出第 i 条提示词，适合一条提示词出一张图。 |
| `GG 提示词库` | 按分类添加、编辑或删除预设，点击追加 / 取消，用户区存储并跨工作流共享。 |
| `GG CLIP文本` | 接收上游 CLIP 并编码文本；模型由 `CLIPLoader` 管理。 |
| `GG 密钥输入` | 导入、测试端点与密钥并获取模型列表，输出 API 配置 JSON 及三个独立字段。 |
| `GG 提示词增强qwen2.1` | 旧融合节点，兼容 API、外接 Qwen Image CLIP（本地PE）和 GGUF LLM 工作流；旧的本地PE连线继续有效。新工作流请使用下面两个专用节点。 |
| `GG 提示词增强（LLM）` | 独立本地 LLM 节点，GGUF、图生图/反推所需 `mmproj`、上下文长度和生成长度均在节点内选择；不需要外接模型，默认上下文 16384、生成上限 1536。 |
| `GG 提示词增强（PE）` | 独立 Qwen Image 官方 PE 节点，文生图 / 图生图 PE safetensors 在节点内选择并由节点按 `QWEN_IMAGE` 类型加载；不需要外接 CLIP。 |
| `GG 提示词优化qwen2.1` | 接收外接 CLIP、可选 VAE、提示词和最多 20 张参考图，输出带参考 Latent 的正负条件；CLIP / VAE 分别由上游 Loader 管理。 |
| `GG 镜头打光提示词` | 组合 20 种机位、72 种光效、方向与主体约束，支持基础 / 高级显示和上游文本，中文面板输出英文提示词。 |
| `GG 整数` | 输入并输出整数。 |
| `GG 选项确认` | 同步普通节点与嵌套子图的控件选项，支持自定义标签与最多 20 个输出源，由前端生成。 |
| `GG 简单数学表达式` | 输入、表达式与结果随接线增长，每条结果兼容 INT / FLOAT 下游。 |
| `GG 种子生成器` | 生成或固定随机种子。 |
| `GG 标题` | 添加画布标题和分区标注。 |
| `GG 耗时` | 无需接线的耗时 Dashboard：左侧大号总用时，右侧最慢三个节点与真实比例条；直接展示统计结果，无需编辑文本或调整参数。 |
| `GG 多组控制` | 选择多个编组并批量或单独启停，显示状态、支持组跳转和布尔连线控制。 |
| `GG 单组控制` | 选择单个编组并通过开关或布尔输入启停。 |
| `GG 选择` | 输入按连线自动新增（默认 1 路，最多 20 路），`生效输入` 只列出已连线的分支；类型跟随上游自动适配（同官方 If/Else），只执行选中的那一路，其余分支不参与求值。 |
| `GG 网页AI图像反推` | 在节点内打开豆包、腾讯元宝、文心一言、百度翻译或自定义网页。 |
| `GG 文本反推` | 按规则调用大模型提取与总结小说文本，支持文本或 TXT 输入。 |

### 模型、LoRA、采样与视频

| 节点 | 用途 |
| --- | --- |
| `GG LoRA自定义加载` | 最多叠加 20 个 LoRA，逐槽启用、调整强度并拖拽排序。 |
| `GG LoRA组加载` | 管理多组 LoRA，可通过组标签或连接「GG 选项确认」选择生效组；双击组标签可改名，组数据随工作流保存。 |
| `GG 内存清理` | 卸载模型、清理设备缓存并输出报告；保留旧工作流的 VAE 缓存兼容字段。 |
| `GG Z-Image采样器` | Z-Image 专用采样。 |
| `GG 素材加载` | 可从图像、视频、音频分类进入，统一管理三种素材，独立网格/列表、双击详情和时间范围，支持剪贴板混合导入、自动分类与默认启用，一个端口自适应输出原生图像/视频/音频，素材增减不改变节点尺寸；见[完整说明](<docs/素材加载.md>)。 |
| `GG 视频加载` | 从 input / temp / output 或文件路径加载并预览视频。 |
| `GG 视频路径加载` | 从本机路径读取大视频，避免浏览器上传限制。 |
| `GG 视频合成` | 将 IMAGE 批次与 AUDIO 合成 VIDEO，支持格式、帧率、CRF 和音频修剪。 |
| `GG 视频压缩` | 使用 ffmpeg 压缩视频并显示进度。 |
| `GG 视频保存` | 保存或封装视频输出。 |

## 依赖与兼容

| 功能 | 按需准备 |
| --- | --- |
| 基础节点 | 使用 ComfyUI 自带的 `torch` / `PIL` / `numpy`，无需额外 Python 包。 |
| Real-CUGAN 超分 | 安装 `onnxruntime` 或匹配的 `onnxruntime-gpu`，模型放 `models/Real-ESRGAN/`，内置档位可自动下载。 |
| 本地LLM 提示词增强 | 安装匹配平台 / CUDA 的 `llama-cpp-python`，GGUF 放 `models/LLM/` 或 `models/text_encoders/`，看图另需匹配 mmproj。 |
| 本地PE / API 提示词增强 | 官方 PE safetensors 放 `models/text_encoders/`，API 方式准备 OpenAI 兼容端点、密钥与模型。 |
| 视频处理 | `ffmpeg` 可从 PATH 调用，`ffprobe` 按需用于探测。 |
| TapRelay 通知 | 本机 TapRelay 监听 `1122` 端口，通知失败不阻断工作流。 |
| 素言联动 | 开启设置并运行监听 `http://127.0.0.1:9477/guli/suyan/import` 的本地收件服务，推送图像、本次执行的正向终值及首次采样链 CLIP 类型，支持嵌套子图；PNG 的外置元数据优先需接收端支持 `preferRequestMetadata`。 |
| 前端与配套包 | 支持 Canvas / Nodes 2.0，配套依赖包提供的人脸美化等节点不计入本仓库节点数。 |
| 内置 SAM3 自动蒙版 | 安装配套依赖包 `ComfyUI-GuliNodes-Dependencies`（模型代码随包分发），权重放 `models/sam3/sam3.pt`；不再需要 `ComfyUI-Easy-Sam3` 或 `ComfyUI_LayerStyle`。 |

VAE、CLIP、LoRA 分别放 `models/vae/`、`models/text_encoders/`、`models/loras/`，缺少可选后端时只影响对应功能。

## 界面与设置

顶部 **GuliNodes 工具** 管理皮肤、翻译、连线、节点光效与分组，**设置 → 其他 → GuliNodes** 提供完整配置，GuliNodes 固定排在「其他」分组第一位，节点标题栏管理置顶、折叠及端口列表。

- **皮肤范围**：三档为「适配第三方 / 只我们插件 / 所有都关闭」，首次默认只我们插件，切换立即生效并保留用户选择。
- **布局与状态**：设置页的功能分组在宽窗口左右并排、窄窗口自动回到单列，组内标签与控件紧凑相邻，皮肤选项按整项排列，光效使用「星尘 / 彩虹 / 音符 / 宇宙 / 爱心 / 心跳」短名并在悬停时显示完整名称；外观开关不改参数或连线，节点手动尺寸随工作流保存，用户配置落在 ComfyUI 用户区并兼容旧数据迁移。
- **联动默认值**：移动吸附与 TapRelay 通知默认开启，素言联动默认关闭，常用设置无需重启。
- **GG 耗时**：放到画布后直接运行原工作流；跟随宿主明暗主题的卡片左侧显示大号总用时和装饰圆环，右侧显示最慢三个节点及以最长项为 100% 的比例条，窄节点自动上下排。选中后从标题式浮动工具栏选择「全部 / 总用时 / 耗时最长的三个节点」并调整样式，长名称可悬浮查看。总用时不含排队，缓存节点不列入排名；完成后保留统计，切换显示及保存重载保持手动尺寸。设置 → GuliNodes → 工作流可关闭耗时统计。

## 常见问题

| 问题 | 处理 |
| --- | --- |
| 界面未更新或节点缺失 | 重启 ComfyUI、强制刷新浏览器并检查控制台，基础安装无需额外依赖。 |
| 视频失败或文件过大 | 检查 ffmpeg 的 PATH，使用视频路径加载或放入 input 目录。 |
| 网页嵌入失败 | 平台可能限制 iframe，可尝试自定义移动端网址或外部浏览器。 |
| TapRelay 未通知 | 检查功能开关与本机 `1122` 端口，失败仅记录警告。 |
| 打光效果与预期不同 | 文字提示不是精确控光，先用 2–3 个光效并关注词数与模型上下文，精确控制需参考图或专用打光模型。 |
| API 网络中断 | 节点对瞬时故障重试最多 3 次，按错误提示检查代理 / VPN 与网络，直连兜底只在系统代理生效时尝试。 |
| 本地LLM 很慢或输出触顶 | 检查控制台后端与 GPU 运行库，连续调试选「保持加载」、后续生图保留卸载，token 触顶需检查正文完整性。 |

RTX 4060 Ti 16GB / Qwen PE Q5_K_S 的同参 64-token 生成实测为 17.44 → 2.15 秒（生成阶段约 8.1 倍），完整节点样本约 15–36 秒且不含排队，硬件、加载与输出长度仍会影响耗时。

## 子图生成预览

开关默认关闭；刷新 ComfyUI 页面后，在「设置 → GuliNodes → 子图预览 → 图像与视频生成预览」开启，无需手动曝光子图预览；宿主实时预览方式为「默认」时，本次运行自动启用官方采样预览，主画布 K 采样器和外层子图都能直接看到实时画面。明确选择的预览方式（包括关闭）保持原样。

- 生成过程中，在外层及嵌套子图显示后端发出的采样预览帧；图像完成后支持多图翻页、双击放大和打开原文件。
- 视频采样时同步显示逐步变化的帧预览（原生方式当前显示首帧随采样的变化），编码完成后可直接播放完整视频；中途点击 ComfyUI 的中断按钮停止运行并保留最后一帧。
- 支持经典画布、Nodes 2.0 和深浅主题，开启或重新开启时恢复宿主已有采样画面与结果，隐藏参数仍保留预览，并保留用户手动调整的节点尺寸；关闭开关立即移除本功能预览、停止播放并释放自建临时资源。

详见[子图生成预览使用说明](<docs/子图生成预览.md>)。

## 更新记录

### 未发布

- **GG 提示词批量运行新增**：最多 20 个独立文本框（不拼接、无分隔符），点一次官方「运行」即按非空框数量自动排队 N 次、每次输出一条提示词，空框跳过且节点高度只增不减。
- **设置页布局优化**：GuliNodes 固定排在「其他」分组第一位，功能分组在宽窗口左右并排、窄窗口自动单列，组内控件紧凑相邻，修正皮肤选项竖排及光效标签重复，六项光效以短名同排并精简说明，保留完整名称悬停提示和原生搜索。
- **素言联动优化**：推送自动携带实际正向提示词终值与首次采样链的 CLIP 模型类型，兼容嵌套及共享子图、多采样和独立 TXT 开关，隔离执行与选中分支，保留明确空提示词，并支持接收端优先采用本次元数据。
- **GG Latent 默认优化**：新建节点按 9:16 竖屏生成 576 × 1024，按宽高模式默认一致，并保留旧工作流显式参数。
- **节点标题快捷操作优化**：固定后保留取消入口，并避开 Nodes 2.0 右上角缩放热区。
- **子图生成预览优化**：默认预览方式下自动启用官方图像与视频实时采样预览，主画布 K 采样器与各层外部子图持续显示采样变化，中断后保留最后一帧及中断状态，兼容历史预览、隐藏参数、双画布与关闭重开，并保留用户尺寸。

- **GG 图像加载优化**：首次添加完整容纳操作区与预览，内部内容随节点宽度伸缩，并在换图、缩放和工作流读档后保留用户尺寸。
- **GG 素材加载优化**：新增多格式剪贴板导入、混合素材自动分类与默认启用，并让同一输出端口按接收端类型输出原生图像、视频或音频。

### v1.5.1（2026-11-30 更新）

- **GG 素材加载新增**：可从图像、视频、音频三个分类进入并统一管理素材，提供独立视图、批量导入、详情编辑与延迟读取，并保持用户节点尺寸及工作流配置。
- **节点菜单优化**：添加节点窗口默认将 GuliNodes 分类置顶，保留搜索相关性、分类名称与其他分类顺序，可在设置中关闭。
- **GG 耗时优化**：简化计时展示与编辑入口。
- **节点显隐交互优化**：支持隐藏参数与端口，并保持切换工作流前后的节点宽高及文本框高度。
- **Latent 尺寸链路优化**：修正 Latent、图像宽高及 Z-Image 采样器的压缩倍率与边长换算。
- **图像保存节点优化**：支持将实际用于采样的正向提示词另存为同名 TXT。
- **GG 网页AI图像反推优化**：默认节点高度调整为 1100，保留旧工作流尺寸。
- **文本节点与文档精简**：移除 `GG TXT加载` 及其前端入口，保留 `GG 文本拼接`，并清理小说处理相关失效说明。

历史版本的完整原文见[历史更新记录](<CHANGELOG.md>)。

## 致谢与借鉴说明

下表概括实际借鉴关系，[完整来源与实现说明](<docs/使用指南.md#致谢与借鉴说明>)保留各节点对应关系及本地参考，退役功能的来源记录继续保留。

| 来源 | 涉及功能与关系 |
| --- | --- |
| [ComfyUI](https://github.com/Comfy-Org/ComfyUI)、[前端](https://github.com/Comfy-Org/ComfyUI_frontend)、[LiteGraph](https://github.com/jagenjo/litegraph.js) | 原生 API 适配：节点、画布、徽章、分组、设置导航顺序、Nodes 2.0 原生 DOM 控件与折叠布局、官方蒙版编辑器、原生采样预览回调与单次运行预览方式、图像预览标志、选项确认的子图输入解析、空 Latent 压缩倍率与采样尺寸适配、Qwen 条件编码与视频工作流。 |
| [ComfyUI 执行事件](https://github.com/Comfy-Org/ComfyUI)、[前端 API](https://github.com/Comfy-Org/ComfyUI_frontend) | 原生 API 适配：GG 耗时通过执行开始 / 结束与 progress_state 的节点状态观测计时，按提交快照和工作流实例隔离，展示复用本项目 GG 标题；不修改原生执行器。 |
| [Comfyui-MK-Theme](https://github.com/Zizzp0318/Comfyui-MK-Theme) | 思路参考：子图外层显示内部采样预览；GuliNodes 独立实现默认关闭的图像与视频预览、嵌套路由和双画布显示，不复制主题或预览源码。 |
| [KJNodes](https://github.com/kijai/ComfyUI-KJNodes)、[JosiaNodes](https://github.com/Josia-doit/ComfyUI_JosiaNodes)、[rgthree](https://github.com/rgthree/rgthree-comfy) | 思路参考：双图对比、画布标注、分组样式与单组 / 多组启停。 |
| [ComfyUI_essentials](https://github.com/cubiq/ComfyUI_essentials)、[QQ / Wysl](https://github.com/wysl/QQ_ComfyUI_Tools) | 思路参考：数学表达式与多选控件，提示词增强 API / 本地PE 逻辑及官方模板移植自 TE MAN / QQ 同类节点。 |
| [llama-cpp-python](https://github.com/abetlen/llama-cpp-python) | 桥接：GGUF 推理与按架构选择视觉 handler，不内置其推理或投影实现。 |
| ~~[llama.cpp](https://github.com/ggml-org/llama.cpp)、[服务接口文档](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)~~ | ~~桥接：小说本地推理调用 llama-server 的健康检查、聊天模板、Token 计数及 OpenAI 兼容接口，进程管理由本项目实现。~~ |
| ~~[ComfyUI LLM Text Processor](https://github.com/KingManiya/ComfyUI-LLM-text-processor)~~ | ~~需求对照，核对已有本地 GGUF 文本处理能力。~~ |
| [Goohaitools](https://github.com/goohai/Goohaitools-comfyui) | 适配 / 思路参考：提示词增强与性能对照（文生图复用 Qwen 聊天模板关闭思考）、遮罩裁剪恢复、区域编辑、图像合并及缩放，按本项目结构与自带库重写。 |
| [ComfyUI-BlueBox](https://github.com/zhoutingxi/ComfyUI-BlueBox) | 思路参考：图像加载、颜色校准和 Qwen 稳定尺寸候选与落框方式。 |
| [ComfyUI_LayerStyle](https://github.com/chflame163/ComfyUI_LayerStyle) | 适配：宽高与颜色生成纯色图像的功能形态。 |
| [Inpaint-CropAndStitch](https://github.com/lquesada/ComfyUI-Inpaint-CropAndStitch) | 思路参考：重绘遮罩处理、上下文扩展、画面外扩和裁剪回贴。 |
| [mazanoke](https://github.com/civilblur/mazanoke)、[Caesium](https://github.com/Lymphatus/caesium-image-compressor)、[Imagine](https://github.com/meowtec/Imagine) | 思路参考：三档压缩命名、质量与目标大小交互，实际使用 Pillow 实现。 |
| [大番茄混淆工具](https://dfqtphx.netlify.app) | 算法思路：Hilbert 像素置换、4 位密码、尺寸条码与像素备份自愈。 |
| [Prompt Assistant](https://github.com/yawiii/ComfyUI-Prompt-Assistant) | 思路参考：文本框复制、粘贴与清空悬浮按钮。 |
| [李心宝爱玩Ai](https://www.runninghub.cn/post/2108448477058527233/)、[B 站](https://space.bilibili.com/470042957/dynamic) | 思路参考：光效多选、主体开关和光照方向面板，扩展机位与 72 种光效由本项目重写。 |
| [PyAV](https://github.com/PyAV-Org/PyAV)、[Pillow](https://github.com/python-pillow/Pillow) | 原生环境复用：素材加载的 VFR 原始时间戳读取、无 ffprobe 时的内容探测、静态图像与缩略图，不新增依赖。 |
| [ffmpeg](https://ffmpeg.org/)、[小丸工具箱](https://github.com/wzxjohn/marukotoolbox) | 运行时调用 ffmpeg / ffprobe，用于视频处理及素材加载的内容校验、封面、波形、精确音频裁剪和兼容预览，视频编码器选项形态参考小丸，不打包其二进制。 |
| 本地「视觉生命」、ColorCorrect、ComfyUI-Group-Styler 与 TapRelay | 本地交互、色彩调节、前端分组路线及通知协议参考，来源细节见完整说明。 |

## 贡献

通过 [Issue](https://github.com/guliacer/ComfyUI-GuliNodes/issues) 或 Pull Request 反馈问题、改进功能与补充来源，开发约定见 [AGENTS.md](<AGENTS.md>)。

## 许可证

[MIT](<LICENSE>) · Copyright © 2026 Guli
