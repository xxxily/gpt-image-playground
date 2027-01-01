# 供应商与系统设置

系统设置是把 GPT Image Playground 变成长期工作台的关键。这里可以配置供应商端点、模型目录与能力、任务默认、提示词润色、批量规划、运行参数、S3 云同步和桌面端安全选项。

![供应商设置](./images/settings-providers.png)

## Config Schema v3 与单一模型数据源

从 `v3.0` 起，系统设置采用全新的 **Clean-Break `Config Schema v3`** 与跨端单一模型注册中心 [`shared/model-specs.json`](../shared/model-specs.json)：

- **配置结构收敛**：仅保留 `providerEndpoints`（供应商端点与凭证）、`modelCatalog`（内置/远端发现/自定义模型目录）与 `taskDefaults`（各任务默认绑定），彻底移除 v1/v2 历史平铺密钥和双写逻辑。
- **从 v2 升级时的旧配置保护**：首次启动若检测到旧版 `gpt-image-playground-config` 且尚未建立 `gip.v3.config`，应用会自动保留一份只读旧配置快照并初始化全新 v3 配置；工作台启动弹窗与设置页横幅均提供**一键导出旧配置 JSON 备份**与清理入口，避免静默丢失历史配置。
- **单一模型真相**：所有内置模型能力、参考图限制、尺寸策略、远程发现启发式与动态计费费率均由 `shared/model-specs.json` 统一提供，Web、客户端直连与 Tauri Rust 三端自动对齐。

## 供应商与模型

**供应商与模型** 是 API Key、Base URL、模型发现、模型纳管和能力标注的主入口，分为四个清晰视图：

- **供应商端点管理**：统一新增和维护文本、图片、视频供应商端点、API Key、Base URL 和模型白名单。
- **图片模型端点管理**：按图片供应商查看和维护生图/修图端点。
- **视频端点管理**：按已实现视频协议模板查看和维护视频端点。
- **模型能力检视**：跨端点检查模型来源、启用状态和能力标注。

图生文、提示词润色、批量规划与视频设置页只负责绑定“任务如何消费已纳管模型”，不再重复填写凭证。

### 内置默认模型基准（2026-12）

| 任务域 | 供应商 / 协议 | v3.0 默认模型 | 同族推荐预置 |
| --- | --- | --- | --- |
| **文生图 / 修图（全局默认）** | OpenAI / OpenAI Compatible | `gpt-image-2.6-sunburst` | `gpt-image-2.6-flare`、`gpt-image-2.5-sunburst` |
| **文生图 / 蒙版编辑** | Google Gemini 原生 | `gemini-nano-banana-3` | `gemini-3.1-flash-image-preview`、`gemini-3-pro-image` |
| **文生图 / 编辑** | 火山方舟 / Seedream | `doubao-seedream-5-5-261028`（别名 `doubao-seedream-5-5`、`dola-seedream-5-5-261028`） | `doubao-seedream-5-0-260128`、`doubao-seedream-5.0-lite` |
| **文生图** | 商汤 SenseNova | `sensenova-u1-fast` | 可通过模型发现/自定义接入新 ID |
| **图生文 / 润色 / 批量规划** | OpenAI / Compatible | `gpt-5.6-terra` | `gpt-5.6-sol`（别名 `gpt-5.6`）、`gpt-5.6-luna`、`gpt-5.5` |
| **图生文 / 润色 / 批量规划** | Anthropic / Compatible | `claude-sonnet-5-6` | `claude-opus-5-6`、`claude-haiku-5-5` |
| **图生文 / 润色 / 批量规划** | Google Gemini 原生（v3.0 新增） | `gemini-4-neon` | `gemini-4-carbon`、`gemini-3.5-flash-lite` |
| **视频生成（T2V / I2V）** | 阿里云 DashScope Wan | `wan3.0-video` | `wan3.0-video-prime`、`wan2.7-t2v`、`wan2.7-i2v`、`wan2.7-r2v` |
| **视频生成（通用聚合）** | OpenAI Compatible Videos | 通用 `/v1/videos` 聚合网关 | 按中转站发现/自定义视频模型 ID |

### 缺配置引导与命名端点

首次使用时，如果当前任务缺少供应商端点、API Key 或已绑定模型，工作台会提示 **点我配置** 并直达最短配置入口；若站点管理员在后台配置了 API Key 购买或使用引导，还会附带纯文字外链入口。

建议为同一类供应商保存多个面向场景的命名端点（例如“官方精修”“团队中转”“极速迭代”），每个端点独立维护名称、API Key、Base URL、已纳管模型白名单与自定义模型 ID。

## 模型列表管理与网络边界

图片、文本、视频端点统一使用 **获取模型列表** 弹窗管理模型白名单（支持搜索、多选、全选、清空与手动添加隐藏模型），并由 `shared/model-specs.json` 中的 `discoveryRules` 自动识别 `gpt-image-2.6`、`nano-banana-3`、`seedream-5-5`、`wan3.`、`flux-2`、`qwen-image`、`grok-imagine-image`、`gpt-5.6`、`claude-*-5-6`、`gemini-4` 等模型能力。

> **SSRF 与内网端点说明（v3.0 安全加固）**：
> Web **服务器中转模式**对所有出站请求（含 `/api/provider-models` 模型发现）强制执行 `safeServerFetch` 公网安全校验，禁止通过公网 Web 服务器探测 `localhost`、局域网或云元数据地址。若需连接自建局域网/内网兼容网关，请切换为 **客户端直连模式** 或使用 **Tauri 桌面端**。

## Seedream / 火山方舟

Seedream 走火山方舟的 OpenAI Images 兼容协议，Base URL 填写兼容接口根路径：

- 国内火山方舟：`https://ark.cn-beijing.volces.com/api/v3`
- 海外 BytePlus ModelArk：可配合模型别名 `dola-seedream-5-5-261028`

请勿把 Coding Plan / Agent Plan 工具地址（`/api/plan`、`/api/plan/v3`）当作生图接口填写。v3.0 默认模型已升级为 **`doubao-seedream-5-5-261028`**（支持原生透明 PNG、10 张参考图，且自动不发送 `sequential_image_generation` 防 400）；若需要组图序列生成，可在模型下拉中选择 `doubao-seedream-5.0-lite`。

## 图生文、提示词润色与批量配置

这三个文本/多模态任务均复用 **供应商端点管理** 中已配置的端点，不再单独维护凭证。v3.0 除 **OpenAI / OpenAI 兼容** 与 **Anthropic / Anthropic 兼容** 端点外，**新增全面支持 Google Gemini 原生端点**（如 `gemini-4-neon`、`gemini-4-carbon`、`gemini-3.5-flash-lite`，支持原生流式与结构化 JSON 输出，让已配置的 Gemini 密钥一钥多用）：

- **图生文与多模态**：配置端点与模型（推荐 `gpt-5.6-terra`、`claude-sonnet-5-6` 或 `gemini-4-neon`）、任务类型、视觉 detail、响应格式、流式输出、结构化输出、最大输出 Token、系统提示词与历史开关。
- **提示词润色配置**：管理单条 prompt 润色模型、思考模式开关、思考强度（兼容 `none`/`low`/`medium`/`high`/`xhigh`/`max`）、内置与自定义润色提示词及下拉顺序。
- **批量配置**：独立绑定 `prompt.batchPlan` 任务默认模型（不与润色模型互相覆盖），配置默认规划方式、AI 系统提示词、批量参数润色、最大任务数与二次确认阈值（默认超过 100 条触发二次确认）。文本切分和 JSON 导入不依赖模型。

## 视频供应商与模型

v3.0 彻底清理了已于 `2026-09-24` 停服的 OpenAI Sora 官方预设及 11 个空壳占位适配器，聚焦**Web 与 Tauri Rust 均已打通真实闭环**的两大视频协议：

1. **阿里云 DashScope Wan（`dashscope-video-generation`）**：默认模型 **`wan3.0-video`**（另内置 `wan3.0-video-prime` 与 `wan2.7-*`），升级至统一异步端点 `/api/v1/services/aigc/video-generation/video-synthesis`，支持传统 `https://dashscope.aliyuncs.com` 与阿里云新地域工作空间域名 `https://{WorkspaceId}.{region}.maas.aliyuncs.com`。
2. **通用 OpenAI 兼容视频网关（`openai-videos`）**：适配主流聚合中转站提供的 `/v1/videos` 协议。

Google Veo 3.1 与字节 Seedance 2.5 规划于 v3.1 作为增量适配器引入。v3.0 中 Web 与桌面端视频结果统一存储于 `ImageDB.videoBlobs`。

## 运行、存储与连接模式

- **API 连接模式**：
  - **服务器中转（默认推荐）**：`浏览器 -> 应用服务器 -> 模型供应商`，结合统一安全网关转发。
  - **客户端直连**：`浏览器 -> 模型供应商`，适合目标端点支持 CORS 或需访问本机/局域网服务的场景。
- **最大并发任务数 / 提示词历史数量**：控制任务队列并发与最近提示词保留上限。
- **图片存储架构（v3.0 Clean-Break）**：
  - **Web 端**：彻底下线服务端本地盘（`fs`）模式，统一使用浏览器 **`IndexedDB`（`ImageDB` 5 张表）+ 可选 S3 云同步**，服务端零本地图片落盘，彻底杜绝未认证落盘风险。
  - **Tauri 桌面端**：可选择 `IndexedDB` 或受控本机授权目录（须通过系统目录选择授权，由 Rust 持久化策略与 `canonicalize()` 守卫校验，拒绝任意绝对路径与非图片扩展名）。

## 认证与访问控制

v3.0 已彻底移除旧版基于明文 SHA-256 哈希的 `APP_PASSWORD` 共享密码机制与前端 `disable-devtool` 反调试模块：

- **后台管理（`/admin`）**：由 Better Auth `1.7` 统一保护，禁用公开注册，审计日志脱敏且 `viewer` 角色遵循最小权限原则。
- **多用户站点**：通过 New API 账户网关（`/account`）隔离用户配额与代理请求。
- **个人/轻量自托管**：无需共享口令，可直接通过客户端直连或反代层基础访问控制保护站点。

## 桌面端安全与网络设置

Tauri `2.13` 桌面端相比 Web 端额外提供原生网络层与系统级密钥安全保护：

- **OS Keyring 密钥安全存储**：Provider API Key、S3 `secretAccessKey` 与含凭据的桌面代理地址在桌面端自动剥离出 `localStorage`，加密存入系统钥匙串/凭据管理器（macOS Keychain / Windows Credential Manager / Linux Secret Service / Android Keystore），冷启动时自动水合至内存。
- **受控本地存储目录**：在设置页选择并授权本机目录，Rust 侧持久化授权边界并强制图片扩展名白名单。
- **桌面网络代理 / 公共服务源 / 调试模式**：用于自定义桌面出站代理、展示内容读取来源与日志排查。

更多部署与打包细节见 [安装、部署与桌面端](./desktop-and-deployment.md) 与 [架构总览](./ARCHITECTURE.md)。
