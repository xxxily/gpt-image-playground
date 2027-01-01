---
title: GPT Image Playground v3.0 模型生态调研与统一注册中心规范
summary: 盘点 v2.15.13 模型接入分散触点与 4 项协议缺陷，汇总结算截至 2026-12-27 的主流图像、图生文、润色与视频模型 API 规范，定义 v3.0 TS+Rust 共享单一数据源（shared/model-specs.json）契约、默认模型切换清单、旧模型淘汰清单、端到端适配方案与真 Key 烟测清单。
createdAt: 2026-12-27
updatedAt: 2026-12-27
status: v3-specification
---

# GPT Image Playground v3.0 模型生态调研与统一注册中心规范

| 字段 | 内容 |
| --- | --- |
| 基线版本 | `v2.15.13`（commit `0f57c94`） |
| 调研基准日 | `2026-12-27` |
| 适用范围 | Web（Next.js API Routes + 客户端直连）、Tauri 2 Desktop / Android（Rust Proxy）、独立任务服务 `gpt-image-task-service` |
| 核心前提 | v3.0 大版本采用 **Clean-Break** 原则：不背负旧模型预设与历史配置向后兼容枷锁，默认模型全面以 2026 年底最新主流模型为基准 |
| 关联文档 | [v3.0 升级总纲](./V3_UPGRADE_MASTER_PLAN.md) · [v3.0 安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [v3.0 架构与工程规范重构方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) · [2026-09-13 GPT Image 2.5 适配报告](../agent-reports/2026-09-13-add-gpt-image-2.5-models.md) |

> [!IMPORTANT]
> **事实核查分级约定**：本文档中所有外部模型 ID、参数名、限制与定价均标注核实级别，严禁臆造未核实 API 字段：
> - **`【官方源核实】`**：已通过厂商官方域名（`openai.com`、`ai.google.dev`、`google.com`、`google.dev`、`deepmind.google`、`bytedance.com`、`byteplus.com`、`volcengine.com`、`anthropic.com`、`claude.com`、`aliyun.com`、`alibabacloud.com`、`sensenova.cn`、`sensetime.com`、`qwen.ai`、`grok.com`）交叉检索核实。
> - **`【生态佐证·需实测确认】`**：来自第三方多模型路由、New API / One API 聚合生态或预览资料，**进入编码实现前必须完成第 6 章的真 Key 5 分钟烟测**，再固化到协议序列化代码中。

---

## 1. v2.15.13 现有模型与 Provider 架构代码侧盘点

### 1.1 四大任务域现状总览

| 任务域 | 现有核心注册/配置位置 | 现有内置模型与默认项 | 已实现协议（Web / Direct / Tauri Rust） | 核心架构与产品痛点 |
| --- | --- | --- | --- | --- |
| **文生图 / 图生图 / 蒙版编辑** | `src/lib/model-registry.ts:84-328` | **全局默认**：`gpt-image-2`<br>• OpenAI(6): `gpt-image-2.5-flare`, `gpt-image-2.5-sunburst`, `gpt-image-2`, `gpt-image-1.5`, `gpt-image-1`, `gpt-image-1-mini`<br>• Google(1): `gemini-3.1-flash-image-preview`（Nano Banana 2）<br>• Seedream(5): `doubao-seedream-5.0-lite`, `doubao-seedream-5-0-260128`, `doubao-seedream-4.5`, `doubao-seedream-4.0-250828`, `doubao-seedream-3.0-t2i`<br>• SenseNova(1): `sensenova-u1-fast` | • OpenAI Images（`/images/generations`、`/images/edits`、SSE 流式预览）<br>• Google Gemini（`:generateContent`）<br>• Volcengine Ark / Seedream（`/images/generations` JSON 图生图）<br>• SenseNova（`/images/generations`）<br>• Web / Direct / Tauri Rust 三端均已接入 | 模型能力、尺寸、参考图上限、费率、Tooltip、Rust 校验散落在 **22 处文件**；Web 与 Rust 重复硬编码；存在 3 处协议/能力配置缺陷（见 §1.3）。 |
| **图生文（Vision-to-Text）** | `src/lib/vision-text-model-registry.ts:23-51` | `DEFAULT_VISION_TEXT_MODEL = 'gpt-5.5'`；内置 `['gpt-5.5', 'gpt-5.4']`（`src/lib/config.ts` 中默认空串，要求从端点显式绑定） | • OpenAI Responses / Chat Completions<br>• Anthropic Messages<br>• Web / Direct / Tauri Rust 三端已接入 | 独立于主模型注册表；不支持复用已有 Google Gemini 端点做多模态理解；预置落后于 GPT-5.6 / Claude 5.6 / Gemini 4。 |
| **提示词润色 & 批量规划** | `src/lib/provider-model-catalog.ts:1834-1845`、`src/lib/prompt-polish-core.ts`、`.env.example:43` | 无内置默认 ID（须显式绑定 `modelTaskDefaultCatalogEntryIds['prompt.polish']` / `['prompt.batchPlan']`）；`.env.example:43` 仍残留已废弃的 `POLISHING_MODEL_ID=gpt-4o-mini` | • OpenAI Chat Completions<br>• Anthropic Messages<br>• Web / Direct / Tauri Rust 三端已接入 | 仅支持 Chat Completions 与 Anthropic（未接入 OpenAI Responses 或 Gemini）；`.env.example` 与 `src/app/api/prompt-polish/route.ts` 脱节（后者已不读 `POLISHING_MODEL_ID`）。 |
| **视频生成（T2V / I2V）** | `src/lib/video-providers/bootstrap.ts`、`placeholder-adapters.ts`、`provider-model-catalog.ts:1491-1505` | 仅硬编码预置了 1 个占位项 `grok-imagine-video`（`adapterStatus: 'pending'`）；无可用默认视频模型 | 仅 Web 实现 2 个：`openai-videos`（Sora）、`dashscope-video-generation`（Wan）；另有 **11 个空壳占位适配器**；**Tauri Rust `src-tauri/src/proxy/video.rs:133-178` 全部返回未实现**（且 `L111-127` 存在 `Handle::block_on` 运行时 panic 缺陷） | **生态剧变**：OpenAI Sora API 已于 `2026-09-24` 永久停服（410 Gone）；DashScope 路径仍为旧版分拆路由且不识别 `wan3.0`；UI 高级选项/历史面板尚未闭环。 |
| **服务端托管任务服务** | `gpt-image-task-service/src/runtime.ts`、`hatchet/live.ts:110`、`test-fixtures.ts:23` | 测试/PoC 硬编码 `gpt-image-1` | Mock Runtime + Hatchet PoC（仅支持 `image.generate` / `image.edit`） | 尚无真实上游 Provider 执行器；v3.0 阶段以 `MANAGED_TASKS_ENABLED=false` 默认隔离（见总纲裁决）。 |

### 1.2 “新增/替换模型 & 变更默认模型”全仓库 22 处触点盘点

参考最近一次同族增量适配 `git show 63ecdd5 --stat` 与 [2026-09-13 适配报告](../agent-reports/2026-09-13-add-gpt-image-2.5-models.md)：**仅添加 2 个与 `gpt-image-2` 能力几乎一致的同族预设**（`gpt-image-2.5-flare` / `gpt-image-2.5-sunburst`），即牵动 **12 个文件（7 处生产代码 + 3 份单测 + CHANGELOG + 报告）**。若涉及跨 Provider 升级或切换默认模型，全仓触点多达 **22 处**：

| 层级 | 文件与行号 | 当前硬编码内容 / 分散职责 |
| --- | --- | --- |
| **1. 模型注册与目录（4 处）** | `src/lib/model-registry.ts:6-328, 351-356` | Type union、`DEFAULT_IMAGE_MODEL`、`GEMINI_NANO_BANANA_2_MODEL`、`SEEDREAM_5_*`、`IMAGE_MODELS`、`inferProviderFromModelId` 前缀强绑定 |
| | `src/lib/vision-text-model-registry.ts:23-51` | 独立图生文注册表（`DEFAULT_VISION_TEXT_MODEL = 'gpt-5.5'`） |
| | `src/lib/provider-model-catalog.ts:953-1299, 1491-1505, 1650-1750` | 2,304 行巨石文件；远程发现模型启发式判断（`gpt-image-2` / `wan2.` / `seedream` / `gemini-`）、`grok-imagine-video` 硬编码、三代配置互推 |
| | `src/lib/account-workbench.ts:75-89` | New API 账号托管模型启发式能力判断（与 `provider-model-catalog.ts` **重复维护**） |
| **2. 参考图与尺寸/参数规则（6 处）** | `src/lib/image-reference-limits.ts:189-265` | 硬编码 `modelId === 'gpt-image-2' \|\| 'gpt-image-2.5-flare' \|\| 'gpt-image-2.5-sunburst'`（16 张）、Seedream 5.0 Lite 15 张联合上限 |
| | `src/lib/provider-advanced-options.ts:86-242` | 硬编码 `GEMINI_SIZE_OPTIONS`（56 项）、`SENSENOVA_SIZE_OPTIONS`、`SEEDREAM_3_MODEL` / `SEEDREAM_4_PLUS_MODELS` / `SEEDREAM_5_MODELS`、`getSeedreamCapabilityFlags`、`buildSeedreamProviderOptions` |
| | `src/lib/size-utils.ts:15-92, 349-409` | `GPT_IMAGE_2_*` 像素/边长/比例校验与 1K–4K 尺寸矩阵 |
| | `src/lib/scenario-image-sizes.ts:666-707, 856-875` | 按 `model.id === 'gpt-image-2'` / `GEMINI_NANO_BANANA_2_MODEL` 路由场景尺寸适配器 |
| | `src/lib/providers/openai-compatible-presets.ts:6-42` | Seedream / SenseNova 默认参数与 `maxImages` |
| | `src/lib/providers/google-gemini.ts:68-86, 146-158` | 默认模型 fallback 与像素 → `{ aspectRatio, imageSize }` 映射表 |
| **3. 费率计算与 UI 展示（2 处）** | `src/lib/cost-utils.ts:19-160` | `getModelRates` 与 `calculateApiCost` **各自重复写了一遍**完全相同的 `if (model === ...)` 费率分支 |
| | `src/components/history-panel.tsx:1588-1620` | JSX 直接写死 `gpt-image-2 / 2.5 / 1.5 / 1 / 1-mini / Gemini Nano Banana 2` 价格明细列表 |
| **4. 表单 UI / 模板 / 偏好（6 处）** | `src/components/editing-form.tsx:589-625, 3735-3749, 4000, 4261, 4391-4436` | `L3735-3737` 硬编码模型 ID 展示 Tooltip；按 `selectedProvider` 渲染独立厂商参数面板 |
| | `src/components/generation-form.tsx:209` | 遗留冗余表单组件中的 `isGptImage2` 判断（v3 随死代码清理删除） |
| | `src/lib/form-preferences.ts:10-48, 184` | `QUALITY_VALUES` 仅含 `low/medium/high/auto`；`OUTPUT_FORMAT_VALUES` 仅含 `png/jpeg/webp`；默认 `model: DEFAULT_IMAGE_MODEL` |
| | `src/components/settings/provider-endpoint-templates.ts:24-268` | 文本/图像/视频端点模板清单（含 11 个 `pending` 视频占位模板） |
| | `src/components/admin/showcase-admin-client.tsx:1478` & `src/lib/example-history.ts:149,165,181,201` | 示例 placeholder 与 4 条演示历史硬编码 `gpt-image-2` / `gpt-image-1` |
| | `src/lib/i18n/messages.ts:195,2216-2218,3139,5328-5330` & `legacy-text.ts:380-383,794-795` | 硬编码 `gpt-image-2`、`gpt-image-1.5`、`sensenova-u1-fast` 中英文文案 |
| **5. 运行时硬编码与 Rust 重复（4 处）** | `src/app/api/images/route.ts:455, 469` & `src/lib/taskExecutor.ts:1130` | 硬编码 `'Gemini Nano Banana 2 暂不支持...'` 错误提示与对 `provider === 'google'` 一刀切拒绝 `mask` |
| | `src-tauri/src/proxy/openai.rs:88, 126, 135` & `openai_streaming.rs:247` | 两处 Rust 文件各自重复硬编码 `gpt-image-2 \| 2.5-*`（16 张）与 `doubao-seedream-5.0-lite` 限制 |
| | `src-tauri/src/proxy/gemini.rs:13, 87, 139, 336-384` | 硬编码 `GEMINI_NANO_BANANA_2_MODEL`、`request.model == "gpt-image-2"` fallback，并整份复制 56 项 `GEMINI_IMAGE_SIZE_ROWS` |
| | `src-tauri/src/proxy/types.rs:107-113` & `video.rs:133-178` & `gpt-image-task-service/src/hatchet/live.ts:110` | Rust `ProxyProvider` 枚举写死 4 个图片 Provider；视频全桩；task-service 硬编码 `gpt-image-1` |

### 1.3 已核实的 4 项代码侧协议与能力配置缺陷（v3 必修）

经过源码核对与独立联网交叉验证，现网代码存在 4 处与上游真实 API 规范不符的缺陷：

1. **缺陷 #1：Gemini `generateContent` 请求体误用 `responseFormat.image`（Web + Rust 双端均受影响）**
   - **代码位置**：`src/lib/providers/google-gemini.ts:146-150` 与 `src-tauri/src/proxy/gemini.rs:315-318`。
   - **现状**：向 `:generateContent` 发送 `generationConfig.responseFormat.image = { aspectRatio, imageSize }`。
   - **事实**：Google Gemini `:generateContent` REST 官方规范字段为 **`generationConfig.imageConfig`**（`responseFormat` 属于无状态 Interactions API 的字段形态）。v3 接入 `gemini-nano-banana-3` 必须全端修正为 `generationConfig.imageConfig`。
2. **缺陷 #2：OpenAI `gpt-image-2.5-*` 误标 `supportsBackground: false`（需区分 `gpt-image-2` 与 `2.5/2.6`）**
   - **代码位置**：`src/lib/model-registry.ts:100`（`gpt-image-2.5-flare`）、`L115`（`gpt-image-2.5-sunburst`）、`L130`（`gpt-image-2`）。
   - **事实（已按官方源精准纠偏）**：基础版 `gpt-image-2` **已停止透明背景支持**（传 `background="transparent"` 会报 `image_generation_user_error: "Transparent background is not supported for this model."`，故 `L130` 原标 `false` 正确）；而 **`gpt-image-2.5-*` 与 `gpt-image-2.6-*` 原生支持 `background: "transparent"`**（搭配 `png`/`webp`），`L100`/`L115` 为拷贝 `gpt-image-2` 定义导致的误标。v3 对 `2.6`（及若保留的 `2.5`）应开启 `backgroundOptions: ['auto', 'opaque', 'transparent']`。
3. **缺陷 #3：Seedream 5.x 无条件注入 `sequential_image_generation` 触发 HTTP 400**
   - **代码位置**：`src/lib/provider-advanced-options.ts:115-120, 166, 215-221`。
   - **现状**：所有 `SEEDREAM_4_PLUS_MODELS`（含 `doubao-seedream-5-0-260128`）在构建请求体时均默认注入 `sequential_image_generation: 'disabled'`。
   - **事实**：Seedream 5.5（`doubao-seedream-5-5-261028`）不再支持原生 `sequential_image_generation` 组图字段，传入该参数会触发火山方舟 `400 Bad Request`；且参考图上限由 14 张收敛为 **10 张**。v3 必须按模型级能力标记精确控制，对不支持的模型**完全省略**该字段。
4. **缺陷 #4：视频生态过期 + DashScope 端点路径与域名陈旧 + Rust 代理空桩**
   - **代码位置**：`src/lib/video-providers/openai-videos.ts`、`src/lib/video-providers/dashscope-video-generation.ts:14, 144-152`、`src/lib/provider-model-catalog.ts:1178`、`src-tauri/src/proxy/video.rs:111-178`。
   - **事实**：① OpenAI Sora API 已于 `2026-09-24` 正式停服（返回 `410 Gone`）；② 阿里云 Wan 2.6 / 2.7 / 3.0 统一走 `/api/v1/services/aigc/video-generation/video-synthesis` 与 `parameters.resolution`，且新文档采用地域工作空间域名 `https://{WorkspaceId}.{region}.maas.aliyuncs.com/...`，现有代码仍走旧三路径拆分子路由且启发式不识别 `wan3.0-video`；③ Tauri Rust `video.rs` 全部方法返回未实现，且在异步命令中调用 `Handle::block_on` 必发 panic。

---

## 2. 截至 2026 年 12 月最新主流模型与 API 规范调研

### 2.1 OpenAI 图像模型（GPT Image 2.6 系列）

| 维度 | 规格详情 | 核实级别与来源 |
| --- | --- | --- |
| **最新型号与官方 ID** | **GPT Image 2.6**（2026 年 11 月发布），双变体架构：<br>• **`gpt-image-2.6-sunburst`**：旗舰高精度，面向复杂构图、密集小字排版与多轮编辑一致性。<br>• **`gpt-image-2.6-flare`**：高速低延迟（较 2.5 提速约 50%），面向快速草图迭代与高并发吞吐。<br>• 前代参考：`gpt-image-2.5-sunburst` / `gpt-image-2.5-flare`（2026-09）、`gpt-image-2`、`gpt-image-1.5`。 | `【官方源核实】` `openai.com`（Image Generation Guide / API Reference）、`huggingface.co` |
| **中转站 / New API ID** | 与官方一致：`gpt-image-2.6-sunburst`、`gpt-image-2.6-flare`（未见官方无后缀 `gpt-image-2.6` 别名；若个别中转站提供别名，通过端点模型发现/别名映射兼容）。 | `【生态佐证·需实测确认】` `kie.ai`、`pixtv.ai`、`ofox.ai` |
| **接入端点** | Image API：`POST /v1/images/generations` 与 `POST /v1/images/edits`；2.5 支持 Responses API 内置生图工具，2.6 初期部分资料注明 Responses / Batch API 支持受限，v3 应以 Image API 为主路径。 | `【官方源核实】` `openai.com`；`【生态佐证·需实测确认】` 2.6 Responses/Batch 支持状态 |
| **尺寸 (`size`)** | `"auto"`、标准预设及自定义 `WxH`：宽高为 `16` 的倍数，最长边 `≤ 3840`，总像素 `655,360 ~ 8,294,400`，长短边比例 `1:3 ~ 3:1`（与现有 `size-utils.ts` 一致）。 | `【官方源核实】` `openai.com` |
| **质量 (`quality`)** | 6 档：`auto`、`low`、`medium`（默认）、`high`、`xhigh`、`max`。 | `【官方源核实】` `openai.com`、`trezalabs.com` |
| **复杂度 (`complexity`)** | 2.6 新增 3 档：`low`、`medium`、`high`（默认 `high`），控制渲染前构图规划深度，无独立平台加价。 | `【官方源核实】` `openai.com`、`teamorouter.com` |
| **背景 (`background`)** | `auto` / `opaque` / `transparent`；`transparent` **强制要求** `output_format` 为 `png` 或 `webp`（`jpeg` 不支持透明通道）。*注：基础版 `gpt-image-2` 不支持透明背景，仅 `2.5-*` 与 `2.6-*` 支持。* | `【官方源核实】` `openai.com` |
| **输出格式 (`output_format`)** | 光栅：`png`（默认）、`jpeg`、`webp`；**2.6 新增**（仅文生图）：`svg`（可缩放矢量图）、`gif`（循环动图；部分资料提及帧数/帧时长参数，JSON 精确字段名需实测确认）。`svg`/`gif` 不支持流式预览。 | `【官方源核实】` `openai.com`（5 种格式）；`【生态佐证·需实测确认】` GIF 帧扩展字段名 |
| **参考图、蒙版与 Markup** | • 最多 **16 张**参考图；`input_fidelity` 在 2.x+ 省略（默认原生高保真）。<br>• 除传统二值 `mask` 外，2.6 在 `/v1/images/edits` 新增 **`markup` 标注引导编辑**（接受透明 PNG 涂鸦/圈选/箭头/手写标注层实现空间精准修改）。 | `【官方源核实】` `openai.com`、`kie.ai`；`【生态佐证·需实测确认】` `/edits` multipart 中 `markup` 精确字段名 |
| **流式预览 (`stream`)** | 支持 `stream: true` + `partial_images: 0..3`（SSE 事件 `image_generation.partial_image` / `completed`、`image_edit.partial_image` / `completed`；`svg`/`gif` 禁用）。 | `【官方源核实】` `openai.com` |
| **定价与成本注意** | 官方标称 Token 单价与 2.0/2.5 持平：文本输入 `$5/1M`（缓存 `$1.25`）、图像输入 `$8/1M`（缓存 `$2`）、图像输出 `$30/1M`。**实测警示**：2.6 在低/默认档输出 token 消耗约为 2.5 的 `3.3x ~ 4.2x`，UI 费用说明须提示“按实际返回 usage 计费”。 | `【官方源核实】` `openai.com`；`【生态佐证·需实测确认】` `kie.ai`、`unifically.com` 实测倍数 |

### 2.2 Google / Gemini 图像模型（Nano Banana 3 系列 & Imagen 4）

| 维度 | 规格详情 | 核实级别与来源 |
| --- | --- | --- |
| **最新型号与官方 ID** | • **Nano Banana 3（旗舰）**：**`gemini-nano-banana-3`**（全能生图、交互编辑、原生透明、图层拆分、SVG 分层、直出放大）。<br>• **Nano Banana 2 / 2.1（高速轻量）**：`gemini-3.1-flash-image-preview`（生态别名 `gemini-3.1-flash-image` / `gemini-nano-banana-2.1`）。<br>• **Nano Banana Pro（上代专业）**：`gemini-3-pro-image`。<br>• **Imagen 4（纯文生图专用）**：`imagen-4.0-generate-001`、`imagen-4.0-ultra-generate-001`、`imagen-4.0-fast-generate-001`（独立 `:predict` 接口，非 `:generateContent`）。 | `【官方源核实】` `ai.google.dev`、`google.com`、`deepmind.google`；`【生态佐证·需实测确认】` `gemini-nano-banana-2.1` 别名 |
| **中转站 / New API 别名** | `gemini-nano-banana-3` 为通用 ID；部分聚合站将专项能力拆分为独立路由别名 `gemini-nano-banana-3-upscale`、`gemini-nano-banana-3-svg`（非 Google 原生必填，走 OpenAI 兼容透传或自定义模型兼容即可）。 | `【生态佐证·需实测确认】` `evolink.ai`、`bettertoken.ai` |
| **Gemini 原生 REST 协议** | `POST {baseUrl}/models/{model}:generateContent`（Header：`x-goog-api-key`；**Vertex AI 必须走 `locations/global`**，区域端点会报 404/400）：<br>• `generationConfig.responseModalities`: `["IMAGE"]`（或 `["TEXT", "IMAGE"]`）<br>• **`generationConfig.imageConfig`**：<br>  - `aspectRatio`：`1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9, 1:4, 4:1, 1:8, 8:1`（覆盖 `1:8 ~ 8:1`）<br>  - `imageSize`：**`"1K"`, `"2K"`, `"4K"`, `"8K"`**（必须大写 `K`！Nano Banana 2 另支持 `"512"`；8K 约 67MP）<br>  - `background`：`"auto" \| "opaque" \| "transparent"`（`transparent` 要求 PNG，配 JPEG 返回 `400 INVALID_ARGUMENT`）<br>  - `task`（可选专项任务）：`"UPSCALE"`（2K/4K/8K 直出放大）、`"SVG_LAYERING"`（返回可编辑 `image/svg+xml` + PNG 预览）<br>• **`generationConfig.thinkingConfig`**：`{ "thinkingLevel": "minimal" \| "medium" \| "high" }`（默认 `medium`）<br>• **`tools`（联网搜索 Grounding）**：支持 Google Web & Image Search Grounding（SDK 写法 `[{"type": "google_search"}]`，REST `v1beta` 具体 key `google_search` vs `googleSearch` 需烟测确认） | `【官方源核实】` `ai.google.dev`、`google.com`；`【生态佐证·需实测确认】` `tools` 在原生 REST `v1beta` 的精确 JSON key |
| **严格禁止传递的参数（避坑！）** | `gemini-nano-banana-3` 严格禁止在 `generationConfig` 中传入 **`maxOutputTokens`、`temperature`、`topP`、`topK`、`seed`、`logprobs`、`responseLogprobs`**，传入任一项均会返回 `400 INVALID_ARGUMENT`。 | `【官方源核实】` `ai.google.dev`、`google.com` |
| **参考图与蒙版编辑** | • 最多 **14 张**参考图（约 10 个高保真物体 + 角色一致性约束），总请求体 inline 限制 20MB。<br>• 支持硬/软二值 PNG 蒙版局部编辑：原生结构通过 **`Part.image_metadata.reference_type: "BASE_IMAGE" \| "MASK"`** 区分底图与蒙版（具体 REST camelCase `imageMetadata.referenceType` 需烟测确认）。 | `【官方源核实】` `ai.google.dev`、`google.com`；`【生态佐证·需实测确认】` REST 蒙版字段 camelCase 拼写 |
| **原生 vs OpenAI 兼容差异** | 官方 Gemini 端点走 `gemini-generate-content` 协议；New API 等中转站常将 `gemini-nano-banana-3` 暴露在 `/v1/images/generations` 下（按 `size: "2K"` 接收）。v3 必须按**端点协议**分流，不再把 `gemini-*` 前缀强行绑定到原生协议。 | `【官方源核实】` + `【生态佐证·需实测确认】` |

### 2.3 字节跳动火山引擎 / BytePlus Seedream 系列（Seedream 5.5）

| 维度 | 规格详情 | 核实级别与来源 |
| --- | --- | --- |
| **最新型号与官方 ID** | • **Seedream 5.5（旗舰，2026-10-28）**：<br>  - 火山引擎国内方舟（`ark.cn-beijing.volces.com/api/v3`）：**`doubao-seedream-5-5-261028`**（常见短别名 `doubao-seedream-5-5`）<br>  - 海外 BytePlus ModelArk：**`dola-seedream-5-5-261028`**<br>• **Seedream 5.0 系列**：`doubao-seedream-5-0-260128`、`doubao-seedream-5.0-lite`、`doubao-seedream-5-0-pro` / `dola-seedream-5-0-pro-260628`、`dola-seedream-5-0-flash-260915`。<br>• 历史旧代：`doubao-seedream-4.5`（`4-5-251128`）、`4.0-250828`、`3.0-t2i`。 | `【官方源核实】` `bytedance.com`、`byteplus.com`、`volcengine.com`；`【生态佐证·需实测确认】` 国内 5.0 Pro/Flash 精确日期后缀、中转别名 `doubao-seedream-5-5-layerize` |
| **接口协议与核心升级** | • 端点：`POST /api/v3/images/generations`（生图与多图编辑均走 JSON body，`image` 传单张或数组）。<br>• **像素级稳定多轮编辑**：未编辑区域像素级保持，支持高达 100 轮连续编辑不漂移；显著提升复杂中文与密集小字渲染。<br>• **`background`**（5.5 新增）：`"auto" \| "opaque" \| "transparent"`；**`transparent` 必须配 `output_format: "png"`**，与 `jpeg` 组合返回 400。<br>• **`output_format`**：`"jpeg"`（默认）\| `"png"`。<br>• **`size`**：支持关键词 `"1K"`、`"1.5K"`、`"2K"`（默认 `2K`）及自定义 `WxH`（比例 `1:16 ~ 16:1`；不同渠道像素上限存在 `4.62MP` 与 `4K / 8.29MP` 差异，前端不宜过死拦截）。<br>• **`layer_decomposition: true`**（5.5 新增）：拆分为 1 张不透明底图 + 最多 99 张透明 PNG 图层，并可附带文本 OCR 布局信息；**不可与根级 `background: "transparent"` 同时使用**。 | `【官方源核实】` `bytedance.com`、`byteplus.com`；`【生态佐证·需实测确认】` `layer_decomposition` 返回体结构、国内方舟 4K 精确像素上限、5.5 是否继续支持 `optimize_prompt_options` 与 `tools: [{ type: "web_search" }]` |
| **破坏性变更（重点避坑！）** | 1. **禁用 `sequential_image_generation`**：Seedream 5.5 不支持组图参数（传入 `sequential_image_generation` 或 `sequential_image_generation_options` 会触发 400；仅 4.0 / 4.5 / 5.0-lite 支持）。<br>2. **参考图上限变更**：Seedream 5.5 最多 **10 张**参考图（4.0/4.5/5.0-lite 为 14 张）。 | `【官方源核实】` `bytedance.com`、`byteplus.com`、`github.com`、`apimaster.ai` |

### 2.4 商汤 SenseNova 及其他主流图像生态

| Provider / 家族 | 2026-12 核查状态与模型 ID | 核实级别与 v3 定位 |
| --- | --- | --- |
| **商汤 SenseNova**（仓库既有独立模板） | 原生统一多模态架构 NEO-unify 的 **SenseNova U1 系列**已迭代至 **U1.5 / U1.6**（美学增强 + 原生图像自修正，开源 `SenseNova-U1-8B-MoT`）；云端 `https://token.sensenova.cn/v1` 当前公开确认的 ID 为 `sensenova-u1-fast`；**`sensenova-u2` 未在官方公开文档查到**。 | `【官方源核实】` `sensenova.cn`、`sensetime.com`、`github.com/OpenSenseNova/SenseNova-U1`；`【生态佐证·需实测确认】` U1.6 云端准确 API model ID（v3 保留 `sensenova-u1-fast`，开放模型发现接入 U1.6 新 ID） |
| **其他主流图像生态**（通过 OpenAI 兼容端点/中转发现自动识别） | • **Black Forest Labs FLUX.2**：`flux-2-pro`、`flux-2-dev`、`flux-2-flex`<br>• **Alibaba Qwen-Image / Wan Image**：`qwen-image-3.0-pro`、`qwen-image-3.0`、`wan2.7-image-pro`、`wan2.7-image`<br>• **xAI Grok Imagine Image**：`grok-imagine-image-2.0`、`grok-imagine-image`<br>• **Google Imagen 4**：`imagen-4.0-generate-001`、`imagen-4.0-ultra-generate-001`、`imagen-4.0-fast-generate-001` | `【官方源核实】` Google Imagen 4 (`google.com`)、Qwen (`qwen.ai`)、Grok (`grok.com`)；`【生态佐证·需实测确认】` 聚合站前缀别名。v3 完善统一目录能力推断规则，使其经 `/v1/models` 发现后自动获得正确生图/编辑能力，不新增重型专用 Provider |

### 2.5 图生文（Vision-to-Text）与提示词润色 / 批量规划最新模型

| Provider | 2026-12 最新官方模型 ID | 特性与推荐场景 | 核实级别与来源 |
| --- | --- | --- | --- |
| **OpenAI** (`openai` / `openai-compatible`) | • **`gpt-5.6-sol`**（官方别名 `gpt-5.6`）：旗舰前沿，~1.1M 上下文，支持 `reasoning.effort`（`none/low/medium/high/xhigh/max`）<br>• **`gpt-5.6-terra`**：均衡主力（高视觉精度与性价比）<br>• **`gpt-5.6-luna`**：极速低成本轻量档<br>• 上代：`gpt-5.5`、`gpt-5.4` | • 图生文默认推荐：**`gpt-5.6-terra`**（旗舰可选 `gpt-5.6-sol`）<br>• 提示词润色 & 批量规划默认推荐：**`gpt-5.6-terra`**（快选 `gpt-5.6-luna`） | `【官方源核实】` `openai.com` |
| **Anthropic** (`anthropic` / `anthropic-compatible`) | • **`claude-sonnet-5-6`**（2026-12-21 发布，1M 上下文 / 128K 输出，默认支持 Adaptive Thinking）<br>• **`claude-opus-5-6`**（2026-12-21 发布，旗舰深度推理）<br>• **`claude-haiku-5-5`**（2026-10-07 发布，高速轻量） | • Anthropic 端点图生文与润色/规划默认推荐：**`claude-sonnet-5-6`**（快选 `claude-haiku-5-5`） | `【官方源核实】` `anthropic.com`、`claude.com` |
| **Google Gemini**（v3 新增复用支持） | • 2026-12 新一代通用多模态：**`gemini-4-neon`**（~$3/$15 per 1M，1M 上下文）、**`gemini-4-carbon`**（~$4/$20）、**`gemini-helium`**（~$1.5/$7.5）、**`gemini-3.5-flash-lite`**（~$0.3/$2.5）<br>• Gemini 3.x：`gemini-3.1-pro-preview`、`gemini-3.8-flash` | v3 若开放已有 Gemini 端点复用于图生文/润色，默认预置 **`gemini-4-neon`** 与 **`gemini-3.5-flash-lite`** | `【官方源核实】` `ai.google.dev`、`google.dev`、`deepmind.google`；`【生态佐证·需实测确认】` `gemini-3.8-flash` 正式态 |

### 2.6 视频生成生态（2026 年 12 月重大变局与 v3.0/v3.1 分期）

| 厂商 / 协议 | 2026-12 实际状态与最新模型 ID | 核实级别与 v3 处置方案 |
| --- | --- | --- |
| **OpenAI Sora** (`openai-videos`) | **已永久停服**：2026-03-24 宣布、2026-04-26 关闭 Web/App、**2026-09-24 正式关停 Sora API（返回 `410 Gone`）**，无官方继任视频端点。 | `【官方源核实】` `openai.com` → **v3.0 撤销 OpenAI Sora 官方模板**，将 `openai-videos` 协议降级重命名为「OpenAI Compatible Videos（`/v1/videos` 聚合网关）」，服务于兼容该协议的第三方视频中转站。 |
| **阿里云 DashScope Wan** (`dashscope-video-generation`) | • **Wan 3.0（全能旗舰）**：**`wan3.0-video`**（T2V/I2V/R2V/编辑/扩展一体，单次最高 30s + 原生音频，`480P~1080P`）、**`wan3.0-video-prime`**（快速版）<br>• **Wan 2.7**：`wan2.7-t2v`、`wan2.7-i2v`、`wan2.7-r2v`、`wan2.7-videoedit`<br>• **Wan 2.6**：`wan2.6-t2v`、`wan2.6-i2v`、`wan2.6-i2v-flash`<br>• **端点变更**：统一路径 `/api/v1/services/aigc/video-generation/video-synthesis` + Header `X-DashScope-Async: enable` + `parameters.resolution`；新文档域名为地域工作空间形态 **`https://{WorkspaceId}.{region}.maas.aliyuncs.com/...`**（如 `cn-beijing`、`ap-southeast-1`）。 | `【官方源核实】` `aliyun.com`、`alibabacloud.com` → **v3.0 视频主默认模型升级为 `wan3.0-video`**，同步更新 Web 适配器、端点模板与 Tauri Rust `video.rs` 实现（实施前需烟测旧 `https://dashscope.aliyuncs.com` 域名对 `wan3.0-video` 的兼容性）。 |
| **Google Veo**（v3.1 增量） | • Gemini API：`veo-3.1-generate-preview`、`veo-3.1-fast-generate-preview`、`veo-3.1-lite-generate-preview`<br>• Vertex AI：`veo-3.1-generate-001`、`veo-3.1-fast-generate-001`（原生音画同步、视频扩展） | `【官方源核实】` `ai.google.dev`（预览后缀由社区/生态源佐证）→ 复用 Gemini 凭证，**规划为 v3.1 首个新增视频适配器**。 |
| **字节 Seedance**（v3.1 增量） | • 火山方舟：`doubao-seedance-2-5-260628`、`doubao-seedance-2-5-flash-261115`、`doubao-seedance-2-0-260128`、`doubao-seedance-2-0-fast-260128`<br>• BytePlus：`dreamina-seedance-2-6-261215`、`dreamina-seedance-2-0-260128` | `【官方源核实】` `volcengine.com`、`byteplus.com` → 复用火山方舟 Ark 凭证，**规划为 v3.1 第二个新增视频适配器**。 |
| **其他视频厂商**（Kling 3.0/4.0、xAI `grok-imagine-video`、Runway Gen-4.5、MiniMax Hailuo 02/2.3、Tencent Hunyuan、Luma、fal.ai） | 市场已普遍收敛至多模型聚合网关；当前仓库 11 个占位适配器均为未实现空壳。 | `【生态佐证·需实测确认】` → **v3.0 彻底移除 11 个空壳占位适配器**，不向用户暴露假入口；确有直连需求者在 v3.1+ 按「完整 Web + Rust 实现 + 单测」标准逐一准入。 |

---

## 3. v3.0 统一模型能力注册中心架构（Single Source of Truth）

### 3.1 核心设计原则

1. **配置模型彻底归一（衔接架构重构文档）**：
   - 废除 v2 的三套历史并行结构（顶层 8 个散装凭证字段、`providerInstances`、`visionTextProviderInstances`、`customImageModels`、`visionTextModelId`）。
   - v3 Config Schema 仅保留三张表：**`providerEndpoints[]`**（连接与协议）+ **`modelCatalog[]`**（端点下可用模型，合并内置/发现/自定义）+ **`taskDefaults: Record<ModelTaskCapability, catalogEntryId>`**（任务默认绑定）。
2. **协议路由与模型能力彻底解耦**：
   - **彻底废弃 `inferProviderFromModelId()` 对请求路由的硬控制**。
   - **端点协议（`endpoint.protocol`）决定传输格式**（例如 New API OpenAI 兼容端点上的 `gemini-nano-banana-3` 走 `openai-images` `/v1/images/generations`；Google 原生端点上的 `gemini-nano-banana-3` 走 `gemini-generate-content` `:generateContent`）。
   - **模型规格表（`ModelSpec`）按规范 ID / 别名匹配能力与参数约束**，不同协议适配器仅序列化本协议支持的字段子集。
3. **单一数据源跨 TS 与 Rust 编译期共享**：
   - 将所有内置模型的静态定义、别名、能力开关、尺寸策略、参考图上限、专有扩展参数、费率表与 UI 提示 i18n Key 收敛到 **`shared/model-specs.json`**。
   - TypeScript（`src/lib/models/registry.ts`）直接 import 经 Zod 校验的 JSON；Tauri Rust（`src-tauri/src/proxy/model_specs.rs`）通过 **`include_str!("../../../shared/model-specs.json")`** + `OnceLock<ModelSpecCatalog>` 在编译期零 IO 嵌入，**彻底消除 Web 与 Rust 的重复硬编码与漂移**。

### 3.2 `shared/model-specs.json` Schema 契约

```ts
export type ModelSpecDocument = {
    schemaVersion: 3;
    updatedAt: string; // ISO date, e.g. "2026-12-27"
    defaults: {
        'image.generate': string;      // "gpt-image-2.6-sunburst"
        'image.edit': string;          // "gpt-image-2.6-sunburst"
        'vision.text': string;         // "gpt-5.6-terra"
        'prompt.polish': string;       // "gpt-5.6-terra"
        'prompt.batchPlan': string;    // "gpt-5.6-terra"
        'video.generate': string;      // "wan3.0-video"
        'video.imageToVideo': string;  // "wan3.0-video"
    };
    providerDefaults: Record<string, {
        'image.generate'?: string;
        'image.edit'?: string;
        'vision.text'?: string;
        'prompt.polish'?: string;
        'video.generate'?: string;
    }>;
    models: ModelSpec[];
};

export type ModelSpec = {
    id: string;                          // 官方规范 ID
    aliases?: string[];                  // 常见别名 / 海外版 / 短 ID（如 doubao-seedream-5-5、dola-seedream-5-5-261028）
    family: string;                      // 家族键，供启发式与聚合归类（如 "gpt-image-2.6" / "nano-banana-3" / "seedream-5.5"）
    vendor: 'openai' | 'google' | 'volcengine' | 'sensenova' | 'anthropic' | 'aliyun' | 'xai' | 'other';
    nativeProtocol: ProviderProtocol;    // 原生协议
    label: string;                       // UI 展示名称
    tier: 'flagship' | 'balanced' | 'fast';
    tasks: ModelTaskCapability[];
    inputModalities: ('text' | 'image' | 'video' | 'audio')[];
    outputModalities: ('text' | 'image' | 'video' | 'audio')[];

    // 图像任务能力与约束（同时供 TS UI/API 与 Rust Proxy 消费）
    image?: {
        streaming: boolean;
        partialImagesMax?: 1 | 2 | 3;
        editing: boolean;
        maskMode: 'none' | 'binary-mask' | 'markup-overlay' | 'both';
        qualityOptions?: ('auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max')[];
        defaultQuality?: string;
        complexityOptions?: ('low' | 'medium' | 'high')[];
        defaultComplexity?: 'low' | 'medium' | 'high';
        outputFormats: ('png' | 'jpeg' | 'webp' | 'svg' | 'gif')[];
        defaultOutputFormat: 'png' | 'jpeg' | 'webp';
        nonStreamingOutputFormats?: ('svg' | 'gif')[];
        transparentCompatibleFormats?: ('png' | 'webp')[];
        backgroundOptions?: ('auto' | 'opaque' | 'transparent')[];
        compression: boolean;
        moderation: boolean;
        maxOutputCount: number;
        sizePolicy:
            | {
                  kind: 'custom-bounds';
                  defaultSize: string;
                  minPixels: number;
                  maxPixels: number;
                  maxEdge: number;
                  multiple: number;
                  maxAspect: number;
                  tiers: ('1K' | '2K' | '3K' | '4K')[];
                  ratios: string[];
              }
            | {
                  kind: 'aspect-and-tier';
                  defaultSize: string;
                  defaultTier: string;
                  tiers: ('512' | '1K' | '1.5K' | '2K' | '4K' | '8K')[];
                  ratios: string[];
                  allowCustomPixels?: { minPixels: number; maxPixels: number; maxAspect: number };
                  legacyPixelToConfigMap?: Record<string, { aspectRatio: string; imageSize: string }>;
              }
            | {
                  kind: 'enumerated';
                  defaultSize: string;
                  options: Array<{ value: string; tier: string; ratio: string }>;
              };
        referenceLimits: {
            maxCount: number;
            maxFileBytes: number;
            maxTotalBytes?: number;
            allowedMimeTypes: string[];
            maxPixels?: number;
            minShortSideExclusive?: number;
            maxAspectRatio?: number;
            combinedOutputLimit?: number;
        };
        providerExtensions?: {
            // Gemini 专属
            geminiThinkingLevels?: ('minimal' | 'medium' | 'high')[];
            geminiGoogleSearch?: boolean;
            geminiTasks?: ('UPSCALE' | 'SVG_LAYERING')[];
            geminiForbiddenParams?: string[]; // ["maxOutputTokens", "temperature", "topP", "topK", "seed", "logprobs", "responseLogprobs"]
            geminiRequireGlobalLocationOnVertex?: boolean;
            // Seedream 专属
            seedreamEditMode?: 'generations-json';
            seedreamResponseFormats?: ('url' | 'b64_json')[];
            seedreamWatermarkControl?: boolean;
            seedreamLayerDecomposition?: boolean;
            seedreamSequentialGeneration?: boolean; // 5.5 必须为 false（绝不发送）
            seedreamWebSearch?: boolean;            // 待烟测确认后开关
            seedreamOptimizePrompt?: boolean;       // 待烟测确认后开关
        };
        uiNoteKeys?: {
            generate?: string; // i18n key，替代 editing-form.tsx 硬编码 Tooltip
            edit?: string;
        };
    };

    // 图生文 / 文本润色能力
    text?: {
        streaming: boolean;
        structuredOutput: boolean;
        visionDetailOptions?: ('auto' | 'low' | 'high' | 'original')[];
        maxInputImages?: number;
        maxImageBytes?: number;
        defaultMaxOutputTokens: number;
        reasoningEffortOptions?: ('none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max')[];
        thinkingFormat?: 'openai' | 'anthropic' | 'gemini';
    };

    // 视频生成能力
    video?: {
        asyncJob: true;
        progressPolling: boolean;
        cancel: boolean;
        downloadContent: boolean;
        resultUrlExpires?: boolean;
        inputImageUpload: 'base64' | 'publicUrl' | 'multipart';
        resolutions: ('480P' | '720P' | '1080P' | '4K')[];
        defaultResolution: string;
        aspectRatios: string[];
        minDurationSeconds: number;
        maxDurationSeconds: number;
        defaultDurationSeconds: number;
        nativeAudio?: boolean;
        promptEnhance?: boolean;
        startFrame?: boolean;
        endFrame?: boolean;
        referenceImages?: boolean;
        submitPath?: string; // 如 "/api/v1/services/aigc/video-generation/video-synthesis"
    };

    // 费率配置（驱动 cost-utils.ts 与 history-panel.tsx 费用弹窗动态渲染）
    pricing?: {
        currency: 'USD';
        textInputPerMillion?: number;
        cachedTextInputPerMillion?: number;
        imageInputPerMillion?: number;
        cachedImageInputPerMillion?: number;
        imageOutputPerMillion?: number;
        textOutputPerMillion?: number;
        noteKey?: string; // 如 2.6 输出 token 消耗高于 2.5 的提示或预览模型暂计 $0 说明
    };
};
```

### 3.3 核心内置条目 JSON 示例（节选）

```json
{
  "schemaVersion": 3,
  "updatedAt": "2026-12-27",
  "defaults": {
    "image.generate": "gpt-image-2.6-sunburst",
    "image.edit": "gpt-image-2.6-sunburst",
    "vision.text": "gpt-5.6-terra",
    "prompt.polish": "gpt-5.6-terra",
    "prompt.batchPlan": "gpt-5.6-terra",
    "video.generate": "wan3.0-video",
    "video.imageToVideo": "wan3.0-video"
  },
  "models": [
    {
      "id": "gpt-image-2.6-sunburst",
      "family": "gpt-image-2.6",
      "vendor": "openai",
      "nativeProtocol": "openai-images",
      "label": "GPT Image 2.6 Sunburst",
      "tier": "flagship",
      "tasks": ["image.generate", "image.edit", "image.maskEdit"],
      "inputModalities": ["text", "image"],
      "outputModalities": ["image"],
      "image": {
        "streaming": true,
        "partialImagesMax": 3,
        "editing": true,
        "maskMode": "both",
        "qualityOptions": ["auto", "low", "medium", "high", "xhigh", "max"],
        "defaultQuality": "auto",
        "complexityOptions": ["low", "medium", "high"],
        "defaultComplexity": "high",
        "outputFormats": ["png", "jpeg", "webp", "svg", "gif"],
        "defaultOutputFormat": "png",
        "nonStreamingOutputFormats": ["svg", "gif"],
        "transparentCompatibleFormats": ["png", "webp"],
        "backgroundOptions": ["auto", "opaque", "transparent"],
        "compression": true,
        "moderation": true,
        "maxOutputCount": 10,
        "sizePolicy": {
          "kind": "custom-bounds",
          "defaultSize": "auto",
          "minPixels": 655360,
          "maxPixels": 8294400,
          "maxEdge": 3840,
          "multiple": 16,
          "maxAspect": 3,
          "tiers": ["1K", "2K", "3K", "4K"],
          "ratios": ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "9:21"]
        },
        "referenceLimits": {
          "maxCount": 16,
          "maxFileBytes": 52428800,
          "allowedMimeTypes": ["image/png", "image/jpeg", "image/webp"]
        },
        "uiNoteKeys": {
          "generate": "models.notes.gptImage26Generate",
          "edit": "models.notes.gptImage26Edit"
        }
      },
      "pricing": {
        "currency": "USD",
        "textInputPerMillion": 5,
        "cachedTextInputPerMillion": 1.25,
        "imageInputPerMillion": 8,
        "cachedImageInputPerMillion": 2,
        "imageOutputPerMillion": 30,
        "noteKey": "models.pricing.gptImage26TokenNotice"
      }
    },
    {
      "id": "gemini-nano-banana-3",
      "family": "nano-banana-3",
      "vendor": "google",
      "nativeProtocol": "gemini-generate-content",
      "label": "Gemini Nano Banana 3",
      "tier": "flagship",
      "tasks": ["image.generate", "image.edit", "image.maskEdit"],
      "inputModalities": ["text", "image"],
      "outputModalities": ["image"],
      "image": {
        "streaming": false,
        "editing": true,
        "maskMode": "binary-mask",
        "outputFormats": ["png", "jpeg", "webp", "svg"],
        "defaultOutputFormat": "png",
        "transparentCompatibleFormats": ["png"],
        "backgroundOptions": ["auto", "opaque", "transparent"],
        "compression": false,
        "moderation": false,
        "maxOutputCount": 4,
        "sizePolicy": {
          "kind": "aspect-and-tier",
          "defaultSize": "2K",
          "defaultTier": "2K",
          "tiers": ["1K", "2K", "4K", "8K"],
          "ratios": ["1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"]
        },
        "referenceLimits": {
          "maxCount": 14,
          "maxFileBytes": 20971520,
          "maxTotalBytes": 20971520,
          "allowedMimeTypes": ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"]
        },
        "providerExtensions": {
          "geminiThinkingLevels": ["minimal", "medium", "high"],
          "geminiGoogleSearch": true,
          "geminiTasks": ["UPSCALE", "SVG_LAYERING"],
          "geminiForbiddenParams": ["maxOutputTokens", "temperature", "topP", "topK", "seed", "logprobs", "responseLogprobs"],
          "geminiRequireGlobalLocationOnVertex": true
        }
      }
    },
    {
      "id": "doubao-seedream-5-5-261028",
      "aliases": ["doubao-seedream-5-5", "dola-seedream-5-5-261028", "seedream-5-5"],
      "family": "seedream-5.5",
      "vendor": "volcengine",
      "nativeProtocol": "ark-openai-compatible",
      "label": "Doubao Seedream 5.5",
      "tier": "flagship",
      "tasks": ["image.generate", "image.edit"],
      "inputModalities": ["text", "image"],
      "outputModalities": ["image"],
      "image": {
        "streaming": false,
        "editing": true,
        "maskMode": "none",
        "outputFormats": ["jpeg", "png"],
        "defaultOutputFormat": "jpeg",
        "transparentCompatibleFormats": ["png"],
        "backgroundOptions": ["auto", "opaque", "transparent"],
        "compression": false,
        "moderation": false,
        "maxOutputCount": 10,
        "sizePolicy": {
          "kind": "aspect-and-tier",
          "defaultSize": "2K",
          "defaultTier": "2K",
          "tiers": ["1K", "1.5K", "2K", "4K"],
          "ratios": ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"],
          "allowCustomPixels": { "minPixels": 921600, "maxPixels": 8294400, "maxAspect": 16 }
        },
        "referenceLimits": {
          "maxCount": 10,
          "maxFileBytes": 31457280,
          "allowedMimeTypes": ["image/jpeg", "image/png", "image/webp", "image/bmp", "image/tiff", "image/gif", "image/heic", "image/heif"],
          "maxPixels": 36000000,
          "minShortSideExclusive": 14,
          "maxAspectRatio": 16
        },
        "providerExtensions": {
          "seedreamEditMode": "generations-json",
          "seedreamResponseFormats": ["url", "b64_json"],
          "seedreamWatermarkControl": true,
          "seedreamLayerDecomposition": true,
          "seedreamSequentialGeneration": false
        }
      }
    }
  ]
}
```

### 3.4 TS + Rust 编译期共享与远程发现统一规则

1. **Rust 端消费方式（`src-tauri/src/proxy/model_specs.rs`）**：
   - 使用 `const MODEL_SPECS_JSON: &str = include_str!("../../../shared/model-specs.json");`（配合 `build.rs` 输出 `cargo:rerun-if-changed=../shared/model-specs.json`）。
   - 解析为 `OnceLock<ModelSpecCatalog>`，提供 `lookup_model(id_or_alias)` 供 `openai.rs`、`openai_streaming.rs`、`gemini.rs`、`video.rs` 统一查询 `reference_limits`、`size_policy`、`default_model`、`forbidden_params` 与 `seedream_sequential_generation`。
   - **收益**：彻底删除 `openai.rs:88,126,135`、`openai_streaming.rs:247`、`gemini.rs:13,87,139,336-384` 中的全部硬编码常量和 56 行重复尺寸表！
2. **远程模型发现与 New API 托管模型统一能力推断（`src/lib/models/inference.ts`）**：
   - 合并当前重复维护在 `src/lib/provider-model-catalog.ts:953-1299` 与 `src/lib/account-workbench.ts:75-89` 的两套启发式逻辑：
     1. **精确/别名命中优先**：先剥离常见聚合前缀（如 `openai/`、`google/`、`volcengine/`、`anthropic/`、`alibaba/`）后匹配 `shared/model-specs.json` 的 `id` 与 `aliases`，命中即继承 `confidence: 'high'` 完整能力定义。
     2. **家族前缀规则兜底**：更新正则覆盖 `gpt-image-2.6` / `gpt-image-2.5`、`nano-banana-3`、`doubao-seedream-5-5` / `dola-seedream`、`wan3.` / `wan2.7`、`veo-3`、`seedance`、`gpt-5.6`、`claude-*-5-`、`gemini-4`、`flux-2`、`qwen-image`、`grok-imagine-image`、`imagen-4`。

---

## 4. v3.0 默认模型切换表与旧模型淘汰清单

### 4.1 “旧默认 → v3 新默认”完整对照表

| 功能域 | Provider / 协议 | v2.15.13 旧默认 | **v3.0 推荐新默认** | 内置同族备选（下拉预置） | 关键变更说明 |
| --- | --- | --- | --- | --- | --- |
| **文生图（全局默认）** | OpenAI / OpenAI Compatible | `gpt-image-2` | **`gpt-image-2.6-sunburst`** | `gpt-image-2.6-flare`（高速）、`gpt-image-2.5-sunburst`（低 token 成本备选） | 支持 6 档质量、`complexity`、原生透明背景、`svg`/`gif`（`gpt-image-2` 下线） |
| **图生图 / 蒙版编辑（全局默认）** | OpenAI / OpenAI Compatible | `gpt-image-2` | **`gpt-image-2.6-sunburst`** | `gpt-image-2.6-flare` | 16 张参考图、原生透明背景、支持二值 Mask 与 2.6 Markup 标注编辑 |
| **文生图 / 编辑** | Google Gemini 原生 | `gemini-3.1-flash-image-preview`（Nano Banana 2） | **`gemini-nano-banana-3`** | `gemini-3.1-flash-image-preview`（快选）、`gemini-3-pro-image` | 修正 `imageConfig` 协议；新增 8K、原生透明、蒙版编辑、Thinking、Search Grounding |
| **文生图 / 编辑** | 火山方舟 / BytePlus Seedream | `doubao-seedream-5-0-260128`（首项 `5.0-lite`） | **`doubao-seedream-5-5-261028`**（含别名 `doubao-seedream-5-5` / `dola-seedream-5-5-261028`） | `doubao-seedream-5-0-260128`、`doubao-seedream-5.0-lite`（组图专用） | 新增原生透明与图层拆分；参考图上限 10 张；严禁对 5.5 发 `sequential_image_generation` |
| **文生图** | 商汤 SenseNova | `sensenova-u1-fast` | **`sensenova-u1-fast`** | 经模型发现或自定义接入 U1.6 新 ID | U1.6 云端准确调用 ID 待官方控制台实测确认，不臆造 |
| **图生文（Vision-to-Text）** | OpenAI / Compatible | `gpt-5.5` | **`gpt-5.6-terra`** | `gpt-5.6-sol`（`gpt-5.6` 旗舰）、`gpt-5.6-luna`、`gpt-5.5` | 均衡主力兼顾视觉精度与延迟成本 |
| **图生文（Vision-to-Text）** | Anthropic / Compatible | 无预置 | **`claude-sonnet-5-6`** | `claude-opus-5-6`、`claude-haiku-5-5` | 2026-12-21 最新正式版，1M 上下文 |
| **图生文（Vision-to-Text）** | Google Gemini（v3 新增复用） | 不支持 | **`gemini-4-neon`** | `gemini-4-carbon`、`gemini-3.5-flash-lite` | 复用已有 Gemini 端点凭证 |
| **提示词润色 & 批量规划** | OpenAI / Compatible | 无默认（`.env.example` 残留 `gpt-4o-mini`） | **`gpt-5.6-terra`** | `gpt-5.6-luna`（极速）、`gpt-5.6-sol` | 同步清理 `.env.example` 废弃变量 |
| **提示词润色 & 批量规划** | Anthropic / Compatible | 无预置 | **`claude-sonnet-5-6`** | `claude-haiku-5-5`、`claude-opus-5-6` | 复用统一端点与 Thinking 参数 |
| **视频生成（T2V / I2V）** | 阿里云 DashScope Wan | 无默认（旧主实现为已停服 Sora） | **`wan3.0-video`** | `wan3.0-video-prime`、`wan2.7-t2v`、`wan2.7-i2v`、`wan2.7-r2v` | v3.0 唯一官方直连视频默认模型，含 Web + Tauri Rust 闭环 |
| **视频生成（聚合网关）** | OpenAI Compatible Videos (`/v1/videos`) | `openai-videos`（曾绑 OpenAI Sora） | 无固定官方默认（由端点发现/用户输入） | 兼容第三方 `/v1/videos` 网关返回的任意模型 | 撤销已停服 OpenAI Sora 官方模板，仅保留通用协议适配 |
| **视频生成（v3.1 规划）** | Google Veo / 字节 Seedance | 空壳占位 | v3.1 预置：`veo-3.1-generate-preview`、`doubao-seedance-2-5-260628` | `veo-3.1-fast-generate-preview`、`doubao-seedance-2-5-flash-261115` | 复用已有 Gemini 与火山方舟凭证，v3.1 随真适配器落地 |

### 4.2 v3.0 可果断淘汰 / 降级的旧模型与冗余协议清单（Clean-Break）

| 淘汰/降级项 | 处置策略 | 清理收益 |
| --- | --- | --- |
| `gpt-image-1`、`gpt-image-1-mini`、`gpt-image-1.5`、`gpt-image-2`、`gpt-image-2.5-flare` | **移出内置列表**（仅内置 `gpt-image-2.6-sunburst` / `gpt-image-2.6-flare`，可选留 1 项 `gpt-image-2.5-sunburst` 作低 token 成本对照；旧 ID 仍可通过用户自定义或模型发现正常使用） | 消除 1.x 与 2.x 尺寸/背景/保真度/费率历史分叉分支 |
| `doubao-seedream-3.0-t2i`、`doubao-seedream-4.0-250828`、`doubao-seedream-4.5` | **移出内置列表**（仅保留 `5-5-261028` + `5-0-260128` / `5.0-lite`） | 直接删除 `provider-advanced-options.ts` 中仅为 3.0 存在的 `supportsSeed`、`supportsGuidanceScale` 与 1K 专属分支 |
| `gpt-5.4`、`.env.example:43` `POLISHING_MODEL_ID=gpt-4o-mini` | **删除** | 消除文档与服务端代码脱节 |
| OpenAI Sora 官方模板（`provider-endpoint-templates.ts:116-125`） | **下线重命名**为 `OpenAI Compatible / Videos` | 避免引导用户对接已返回 `410 Gone` 的停服官方 API |
| **11 个空壳视频占位适配器**（`placeholder-adapters.ts` 全文件及对应 `ProviderKind` / `ProviderProtocol` 死枚举：`gemini-generate-videos`、`vertex-ai-veo`、`runway-api-v1`、`luma-dream-machine`、`minimax-video`、`kling-api`、`modelark-video-generation`、`tencent-vclm`、`tencent-tokenhub-video`、`fal-model-api`、`xai-imagine-video`） | **v3.0 整体删除**（不再在主类型树与设置模板中保留未实现协议；v3.1 实现 Veo / Seedance 时连同真实 Web + Rust 适配器与测试一并引入） | 彻底清理设置页“适配器待实现”假能力与 `provider-model-catalog.ts` 数百行冗余分支 |

---

## 5. 逐模型端到端适配改造明细（UI / 校验 / Web + Direct + Rust / i18n / 测试）

### 5.1 OpenAI `gpt-image-2.6-sunburst` & `gpt-image-2.6-flare`

- **UI 控件与表单偏好（模块化表单 + `src/lib/form-preferences.ts`）**：
  - `QUALITY_VALUES` 扩展为 `['auto', 'low', 'medium', 'high', 'xhigh', 'max']`，表单按 `spec.image.qualityOptions` 动态渲染。
  - `OUTPUT_FORMAT_VALUES` 在协议与类型层扩展支持 `['png', 'jpeg', 'webp', 'svg', 'gif']`（选中 `svg`/`gif` 时自动禁用 `enableStreaming` 与 `output_compression`）；完整 `svg`/`gif` 输出选择器 UI 控件按 §7.1 `M-D3`（对应总纲 `D2`）默认归入 **v3.1**，v3.0 协议层预留字段并先落齐安全渲染护栏。
  - 启用 `background` 选择器（`auto` / `opaque` / `transparent`）；选中 `transparent` 时若当前 `outputFormat === 'jpeg'` 自动切换为 `png` 并禁用 `jpeg`。
  - 新增 `complexity` 选择器（`low` / `medium` / `high`，默认 `high`），由 `spec.image.complexityOptions` 驱动显隐。
  - 涂鸦引导编辑（`markup`）：v3.0 协议层预留 `markup` 字段透传能力；「二值 Mask 擦除 / 透明 PNG 标注 Markup」双模式画布交互按 §7.1 `M-D3`（对应总纲 `D2`）默认归入 **v3.1**。
- **Web API Route / 客户端直连 / Tauri Rust Proxy**：
  - `src/app/api/images/route.ts`、`src/lib/taskExecutor.ts`、`src-tauri/src/proxy/openai.rs`、`openai_streaming.rs`、`types.rs`：新增 `complexity`、`markup` 文件透传；`validateOutputFormat` / Rust `validate_output_format` 支持 `svg`（`image/svg+xml`）与 `gif`（`image/gif`）；所有模型参考图上限统一查 `model_specs.rs`（`maxCount = 16`）。
  - **SVG 安全渲染红线（衔接安全加固文档）**：历史记录与预览器渲染 `image/svg+xml` 时，**严禁**使用 `dangerouslySetInnerHTML` 或同源 `<iframe src>`，必须通过 `URL.createObjectURL(blob)` + `<img src={blobUrl}>`（浏览器 `<img>` 强制禁用 SVG 内嵌脚本与外链请求）渲染！
- **费用计算与展示**：
  - `src/lib/cost-utils.ts` 重构为单函数读取 `spec.pricing`；`src/components/history-panel.tsx` 费用弹窗改为遍历 `registry` 动态输出已启用的定价卡片，并展示 `models.pricing.gptImage26TokenNotice`。

### 5.2 Google `gemini-nano-banana-3`

- **协议修正（`src/lib/providers/google-gemini.ts` + `src-tauri/src/proxy/gemini.rs`）**：
  - **核心修复**：将 `generationConfig.responseFormat.image` 全面替换为 **`generationConfig.imageConfig`**，支持写入 `aspectRatio`、`imageSize`（`1K`/`2K`/`4K`/`8K` 大写 `K`）、`background`（`auto`/`opaque`/`transparent`）以及可选 `task`（`UPSCALE`/`SVG_LAYERING`）。
  - 支持 `generationConfig.thinkingConfig = { thinkingLevel }` 与可选 `tools`（Google Search Grounding，键名按第 6 章烟测结果固化）。
  - **严格参数黑名单过滤**：序列化请求体前强制剔除 `spec.image.providerExtensions.geminiForbiddenParams`（`maxOutputTokens`、`temperature`、`topP`、`topK`、`seed`、`logprobs`、`responseLogprobs`），防止自定义参数误传触发 400。
  - **Vertex AI 约束提示**：若用户配置的 Base URL 指向 `aiplatform.googleapis.com` 且非 `locations/global`，在端点校验/错误提示中明确提醒必须使用全局端点 `locations/global`。
  - **蒙版支持**：移除 `src/app/api/images/route.ts:469` 对 `provider === 'google'` 一刀切拒绝 `mask` 的硬编码，改为按 `spec.image.maskMode` 校验，并按烟测确认后的 `Part.imageMetadata.referenceType: "BASE_IMAGE" | "MASK"` 组装多模态 parts。
  - **响应解析**：支持单次响应返回 `image/svg+xml` + `image/png` 多 part（`SVG_LAYERING` 场景），MIME 映射新增 `image/svg+xml -> 'svg'`；错误提示改为使用 `modelSpec.label`，消灭硬编码 `'Gemini Nano Banana 2'`。
- **UI 控件**：
  - 尺寸选择器按 `spec.image.sizePolicy` 动态支持 `1K / 2K / 4K / 8K` 与 `1:8 ~ 8:1` 全部 14 比例（Nano Banana 2 仍保留 `512` 档）。
  - 新增 `background`、`thinkingLevel`（`minimal` / `medium` / `high`）与 `Google Search Grounding` 开关；可选任务模式（标准生图 / 放大 `UPSCALE` / 分层 `SVG_LAYERING`）。

### 5.3 字节 `doubao-seedream-5-5-261028`（及别名）

- **参数序列化与校验（`src/lib/provider-advanced-options.ts`、`src/lib/providers/openai-compatible.ts`、`src-tauri/src/proxy/openai.rs`）**：
  - **核心修复**：仅当 `spec.image.providerExtensions.seedreamSequentialGeneration === true` 时才写入 `sequential_image_generation`；对 `doubao-seedream-5-5-261028` 及其别名**完全不发送**该字段。
  - 参考图上限由共享规格表驱动：Seedream 5.5 强制 **10 张**上限；`5.0-lite` 保留 `combinedOutputLimit = 15` 联合上限（Web 与 Rust 同步从 `shared/model-specs.json` 读取）。
  - 新增 `background`（`auto` / `opaque` / `transparent`）；选 `transparent` 时联动校验 `output_format === 'png'` 并互斥关闭 `layer_decomposition`。
  - 尺寸选项支持 `1K`、`1.5K`、`2K`、`4K` 关键词与自定义 `WxH`（1:16 ~ 16:1）。
  - `layer_decomposition`（若一期开放）：放开单次响应接收最多 100 张结果资产（底图 + 最多 99 层透明 PNG），并在历史详情支持打包/分层查看；`optimize_prompt_options` 与 `tools: [{ type: 'web_search' }]` 默认关闭且关闭时不发，待第 6 章烟测确认 5.5 兼容性后再决定在 5.5 UI 中显隐。

### 5.4 图生文、提示词润色与视频（DashScope Wan 3.0 + Rust 闭环）

- **图生文 & 润色**：
  - 将 `gpt-5.6-terra` / `gpt-5.6-sol` / `gpt-5.6-luna`、`claude-sonnet-5-6` / `claude-opus-5-6` / `claude-haiku-5-5`、`gemini-4-neon` / `gemini-3.5-flash-lite` 并入 `shared/model-specs.json`，彻底删除 `src/lib/vision-text-model-registry.ts`。
  - 润色 `PROMPT_POLISH_THINKING_EFFORT_OPTIONS` 补充 `'none'`（对齐 GPT-5.6 `reasoning.effort` 全档位）。
  - 可选补充 Gemini 原生 `:generateContent` 文本/图生文执行分支（Web + Direct + Rust），复用已有 Gemini 端点。
- **视频生成（v3.0 精简闭环）**：
  - `src/lib/video-providers/dashscope-video-generation.ts`：
    - 默认提交路径统一升级为 `/api/v1/services/aigc/video-generation/video-synthesis`（对旧 `wan2.6` 如有需要可按 `spec.video.submitPath` 覆写）。
    - 参数映射支持 `parameters.resolution`（`480P` / `720P` / `1080P`），兼容 `duration` 最长 `30s` 与 `audio: true`。
    - 端点模板（`provider-endpoint-templates.ts`）更新 Base URL 占位说明，提示阿里云地域工作空间域名形态 `https://{WorkspaceId}.{region}.maas.aliyuncs.com`（并兼容已填写的旧 `dashscope.aliyuncs.com`）。
  - `src/lib/video-providers/openai-videos.ts`：保留通用 `/v1/videos` 适配，UI 文案与错误码去 Sora 品牌硬编码，重命名为「OpenAI Compatible Videos」。
  - `src-tauri/src/proxy/video.rs`：修复 `Handle::block_on` panic（全部改为 `pub async fn`），按统一安全校验（含重定向与域名校验，修复安全审查 C3）真正实现 `dashscope-video-generation` 与 `openai-videos` 两个协议的 create / poll / download / cancel；**桌面端视频资产存储在 v3.0 优先统一落 IndexedDB 并移除 `src/lib/video-asset-store.ts:74-84` 中失效的 `save_local_video` 调用（缩小安全方案 H2 本地文件攻击面）；大视频受控本地目录落盘闭环（`save/serve/delete_local_video`）延至 v3.1 按 H2 沙箱标准落地**。

### 5.5 双语 i18n 更新清单（`zh-CN` & `en-US` 同步）

所有新增/变更用户可见文案必须按语义命名写入 `src/lib/i18n/messages.ts`（同时删除死文件 `src/lib/i18n/legacy-text.ts` 与旧 `phase4b.gptImage2*` 硬编码版本号 key）：

| 新增/重构 Key 命名空间 | 覆盖内容 |
| --- | --- |
| `models.quality.{auto,low,medium,high,xhigh,max}` | GPT Image 2.6 六档质量标签与说明 |
| `models.complexity.{label,low,medium,high,hint}` | GPT Image 2.6 构图复杂度说明 |
| `models.outputFormat.{png,jpeg,webp,svg,gif,svgGifStreamingDisabledHint}` | SVG / GIF 格式标签与流式/压缩互斥提示 |
| `models.background.{transparentFormatMismatch}` | 透明背景强制要求 PNG/WebP 提示 |
| `models.markup.{modeLabel,hint}` | 2.6 涂鸦标注引导模式说明 |
| `models.gemini.{thinkingLevel,googleSearch,taskMode,vertexGlobalHint}` | Nano Banana 3 Thinking / Grounding / Upscale / SVG 分层与 Vertex Global 提示 |
| `models.seedream.{layerDecomposition,layerDecompositionTransparentConflict}` | Seedream 5.5 图层拆分与透明互斥提示 |
| `models.notes.{gptImage26Generate,gptImage26Edit}` & `models.pricing.gptImage26TokenNotice` | 替代 `editing-form.tsx:3735` 与 `history-panel.tsx:1589` 硬编码说明 |
| `video.provider.{dashscopeWan,openaiCompatibleVideos}` & `video.dashscope.workspaceUrlHint` | 去 Sora 化文案与阿里云地域工作空间域名说明 |

### 5.6 自动化测试矩阵（TS Vitest + Rust `cargo test`）

| 测试类别 | 验证目标与关键用例 |
| --- | --- |
| **单一数据源一致性测试**（TS + Rust） | 1. TS Zod 校验 `shared/model-specs.json` Schema、无重复 `id`/`aliases`、所有 `defaults` / `providerDefaults` 均指向已存在模型；<br>2. 校验所有 `uiNoteKeys` / `pricing.noteKey` 在 `zh-CN` 与 `en-US` 字典 100% 存在；<br>3. Rust 单元测试反序列化同一份 `shared/model-specs.json`，断言关键模型（`gpt-image-2.6-sunburst` / `gemini-nano-banana-3` / `doubao-seedream-5-5-261028` / `wan3.0-video`）的 `reference_limits` 与 `defaults` 与 TS 零偏差。 |
| **OpenAI 2.6 协议矩阵单测**（Web / Direct / Rust） | `quality=xhigh/max`、`complexity=low/high`、`background=transparent` 与 `png/webp` 联动校验（拒绝 `jpeg`）、`output_format=svg/gif` 禁流式/禁压缩、16 张参考图边界（16 通过 / 17 拦截）、`image/svg+xml` 与 `image/gif` 输出归一化。 |
| **Gemini Nano Banana 3 协议矩阵单测**（Web / Direct / Rust） | 断言请求体写入 `generationConfig.imageConfig`（**不含 `responseFormat`**）、支持 `1K/2K/4K/8K` 与 `background`、`thinkingConfig.thinkingLevel`、**强制剔除 `maxOutputTokens`/`temperature`/`topP`/`topK`/`seed`**、14 张参考图与 20MB 总限拦截、多 part（SVG+PNG）解析。 |
| **Seedream 5.5 协议矩阵单测**（Web / Direct / Rust） | 断言 `doubao-seedream-5-5-261028` 及别名 `doubao-seedream-5-5` / `dola-seedream-5-5-261028` 请求体**绝不含 `sequential_image_generation`**；`background=transparent` 自动要求 `output_format=png`；10 张参考图拦截（10 通过 / 11 拦截）；`5.0-lite` 仍保留 15 张联合限制。 |
| **视频协议与 Rust 异步测试**（Web / Rust） | `dashscope-video-generation` 走统一路径 `/api/v1/services/aigc/video-generation/video-synthesis` + `resolution`；`wan3.0-video` 能力发现命中率 100%；Rust `proxy_video_*` 在 Tokio 异步运行时下无 `block_on` panic 且下载请求携带目标域名 SSRF 校验且不向异域透传 API Key。 |
| **模型发现与 New API 归一化单测** | 带厂商前缀的模型 ID（如 `openai/gpt-image-2.6-sunburst`、`volcengine/doubao-seedream-5-5`）正确匹配规格表并继承 `high` 置信度能力；同一 `gemini-nano-banana-3` 在 `openai-images` 端点走 OpenAI 兼容、在 `gemini-generate-content` 端点走原生协议。 |

---

## 6. 实施前真 Key 5 分钟烟测清单（消除所有“需实测确认”边界）

在 Phase 5 编写协议适配代码前，必须用真实 API Key 执行以下 6 项最小烟测并把实测结果回填本文档（严禁凭猜测固化未验证字段）：

| 序号 | 目标模型与接口 | 实测验证项 | 烟测失败/不符时的降级策略 |
| --- | --- | --- | --- |
| **S1** | OpenAI `gpt-image-2.6-sunburst` (`POST /v1/images/generations`) | 验证 `quality: "xhigh"`、`complexity: "low"`、`background: "transparent"` + `output_format: "png"`、`output_format: "svg"`、`output_format: "gif"`（及动图帧数/时长 JSON 精确字段名）。 | 帧参数未公开或报错时，GIF 先以无额外帧参数默认模式发请求，高级帧参数留待官方 SDK 明确定义。 |
| **S2** | OpenAI `gpt-image-2.6-sunburst` (`POST /v1/images/edits`) | 验证透明 PNG 涂鸦叠加的 multipart 字段精确名是否为 `markup`（对比 `mask`）及是否允许与 `image[]` 并存。 | 若 `markup` 字段名不同或仅支持 JSON Base64，按实测修正；若接口不稳定，v3.0 仅先开放标准 `mask`。 |
| **S3** | Google `gemini-nano-banana-3` (`POST /v1beta/models/gemini-nano-banana-3:generateContent`) | 验证：① `generationConfig.imageConfig` 内 `aspectRatio` / `imageSize: "2K"` / `background: "transparent"` / `task: "UPSCALE"` / `task: "SVG_LAYERING"` 精确大小写（如 `"transparent"` vs `"TRANSPARENT"`）；② `tools` 在 REST JSON 中为 `[{"google_search": {}}]` 还是 `[{"type": "google_search"}]`；③ 硬蒙版 `imageMetadata.referenceType` 精确字段名。 | `UPSCALE`/`SVG_LAYERING`/硬蒙版任一项若在 AI Studio `v1beta` 未开放（仅 Vertex Global 可用），则通过规格表标记 `vertexOnly` 或降级到 v3.1。 |
| **S4** | 火山方舟国内 `doubao-seedream-5-5-261028` (`POST https://ark.cn-beijing.volces.com/api/v3/images/generations`) | 验证：① 传入 `background: "transparent"` + `output_format: "png"`；② 确认 `size: "4K"` 及自定义像素上限；③ 验证 `optimize_prompt_options`、`tools: [{ type: "web_search" }]` 在 5.5 是否仍支持；④ 验证 `layer_decomposition: true` 返回 JSON 结构（是否全部落入 `data[]` 数组）。 | 若 `web_search` / `optimize_prompt_options` 报 400，则在 `shared/model-specs.json` 中将对应扩展标为 `false` 彻底隐藏；若 `layer_decomposition` 返回非标准结构，拆层 UI 延至 v3.1。 |
| **S5** | 阿里云 DashScope `wan3.0-video` | 验证：① `https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis` 是否支持 `wan3.0-video`，还是必须走 `https://{WorkspaceId}.{region}.maas.aliyuncs.com/...`；② 轮询 `GET /api/v1/tasks/{taskId}` 返回字段是否与现有解析器一致。 | 若强制地域工作空间域名，则端点表单校验并引导填写工作空间 URL。 |
| **S6** | 商汤 SenseNova (`https://token.sensenova.cn/v1/models`) | 查询平台最新可用模型列表，确认 **SenseNova U1.6** 云端正式 API model ID。 | 未查到新公开 ID 则维持 `sensenova-u1-fast` 为内置默认，新 ID 交由模型发现动态接入。 |

---

## 7. 待用户拍板决策项与 Phase 5 退出门禁（Exit Gates）

### 7.1 待用户确认的 4 项产品决策

| 编号 | 决策项 | 默认推荐 | 备选方案 |
| --- | --- | --- | --- |
| **M-D1** | OpenAI 图像全局默认模型 | **`gpt-image-2.6-sunburst`**（画质/排版/多轮一致优先） | `gpt-image-2.6-flare`（速度与迭代效率优先） |
| **M-D2** | OpenAI 图生文与提示词润色默认模型 | **`gpt-5.6-terra`**（精度与成本均衡） | `gpt-5.6-sol`（旗舰上限）或 `gpt-5.6-luna`（极致低价高速） |
| **M-D3**（对应总纲 `D2`） | v3.0 首版是否包含高阶多格式/多图层交互 UI（2.6 `svg`/`gif`/`markup`、Nano Banana 3 `UPSCALE`/`SVG_LAYERING`、Seedream 5.5 `layer_decomposition`） | **分两步（对应总纲 D2）**：v3.0 协议层预留字段与 SVG `<img>` 安全渲染护栏，UI 聚焦新模型基础生图/编辑/6 档质量/`complexity`/透明背景/4K–8K/Thinking/Grounding 闭环；完整 `svg`/`gif` 输出控件、`markup` 画布与 99 层拆层工作流统一归入 **v3.1**，避免阻塞 v3.0 主线发版 | 在 v3.0 一次性全部做完（预计增加 1–2 周 UI 与资产存储开发量） |
| **M-D4** | 是否在 v3.0 同步开放 Google Gemini 端点复用于图生文与提示词润色（`gemini-4-neon`） | **是**（复用已有凭证，实现成本低、收益高） | 延至 v3.1，v3.0 图生文/润色仅覆盖 OpenAI 与 Anthropic |

### 7.2 Phase 5（模型体系落地）不可妥协的退出门禁（Exit Gates）

1. **单一数据源门禁**：新增一个同族测试模型时，仅改动 `shared/model-specs.json`（及可选 i18n 文案），无需改动任何组件、代理逻辑或 Rust 源码。
2. **协议缺陷清零门禁**：§1.3 的 4 项协议缺陷全部修复并由 Web + Direct + Rust 自动化单测锁死（含 `imageConfig`、`supportsBackground`、Seedream 5.5 零 `sequential_image_generation`、DashScope 统一端点与 Rust `video.rs` 无 panic）。
3. **跨运行时与主题/语言门禁**：`npm run typecheck`、`npm run lint`、`npm test`、`npm run rust:test`、`npm run rust:clippy` 全绿；亮/暗主题与移动端/桌面端表单验证所有新控件无溢出截断；`zh-CN` 与 `en-US` 双语 0 遗漏、0 `phase4b.*` 新增 key。
4. **安全与预览门禁**：SVG 输出严格经 `<img>` Blob URL 安全渲染（无同源 XSS 路径）；所有上游调用统一经安全网关（防 SSRF / 防 Key 外泄）。
