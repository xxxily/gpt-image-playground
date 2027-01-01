<div align="center">
  <img src="./public/favicon.svg" alt="GPT Image Playground Logo" width="120" height="120" />
  <h1>GPT Image Playground</h1>
  <p>一个可自托管、多供应商、跨设备同步的 AI 图像与多模态创作工作台。</p>
</div>

<div align="center">

[![Docs](https://img.shields.io/badge/docs-user%20manual-4A90E2?logo=gitbook&logoColor=white)](./docs/README.md)
[![Architecture](https://img.shields.io/badge/architecture-v3.0-6B4FBB)](./docs/ARCHITECTURE.md)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/xxxily/gpt-image-playground?style=social)](https://github.com/xxxily/gpt-image-playground)
[![Next.js](https://img.shields.io/badge/Next.js-16.5-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Tauri](https://img.shields.io/badge/Tauri-2.13-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.x-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Self-hosted](https://img.shields.io/badge/self--hosted-ready-2E7D32)](./docs/desktop-and-deployment.md)

</div>

---

GPT Image Playground 是一个面向创作者、运营、设计师和产品团队的多运行时 AI 创作工作台（Web / Tauri Desktop / Tauri Android）。它不只是一个文生图页面，而是把图片生成、参考图与蒙版编辑、图生文、提示词润色与批量规划、视频生成、历史资产、多供应商模型管理、加密分享和跨设备 S3 同步组织在同一个可持续使用的工作流里。

![工作台总览](./docs/images/overview-workbench.png)

## v3.0 核心亮点

- **2026-12 新一代主流模型全栈默认接入**：基于 TypeScript 与 Rust 编译期共享的单一模型注册中心 [`shared/model-specs.json`](./shared/model-specs.json)，开箱内置最新一代旗舰与极速模型：
  - **图像生成 / 编辑**：OpenAI **`gpt-image-2.6-sunburst`**（全局默认）与 **`gpt-image-2.6-flare`**（6 档 `quality`、`complexity`、原生透明背景、16 张参考图）、Google **`gemini-nano-banana-3`**（官方 `imageConfig`、1K–8K、蒙版编辑、`thinkingLevel`、Google Search Grounding）、火山方舟 / 字节 **`doubao-seedream-5-5-261028`**（10 张参考图、原生透明 PNG、`1K–4K`）、商汤 **`sensenova-u1-fast`**。
  - **图生文 / 提示词润色 / 批量规划**：OpenAI **`gpt-5.6-terra`**（默认）/ `gpt-5.6-sol` / `gpt-5.6-luna`、Anthropic **`claude-sonnet-5-6`** / `claude-opus-5-6` / `claude-haiku-5-5`，以及新增的 Google Gemini 原生多模态 **`gemini-4-neon`** / `gemini-4-carbon` / `gemini-3.5-flash-lite`。
  - **视频生成（T2V / I2V）**：阿里云 DashScope **`wan3.0-video`**（支持统一端点与地域工作空间域名）及通用 OpenAI 兼容 `/v1/videos` 聚合网关，Web 与 Tauri Rust 双端闭环。
- **纵深安全与零漏洞供应链**：Web 服务端出站统一走 `safeServerFetch`（DNS 解析 + IP Pinning + 全 IPv4/IPv6 私网拦截 + 逐跳重定向复检 + 凭证隔离）；Web 端无状态运行（仅浏览器 `IndexedDB` + S3，下线服务端 `fs` 本地盘）；Tauri 桌面端将 API Key / S3 密钥存入系统 **OS Keyring**，本地目录走受控授权沙箱与严格 CSP；服务端加密全面升级为 6 域 HKDF-SHA256 隔离与 Fail-Closed。
- **Clean-Break 轻装架构**：确立 `Config Schema v3`（仅保留 `providerEndpoints` + `modelCatalog` + `taskDefaults`）与 `Storage Registry v3`（`gip.v3.*` + `ImageDB` 5 表），升级自 v2 时自动保留只读旧快照并提供一键 JSON 备份导出；移除旧 `APP_PASSWORD` 裸 Hash 链路与 `disable-devtool`；托管任务服务默认以 `MANAGED_TASKS_ENABLED=false` 隔离。

## 项目特色

- **不把创作流程绑死在某一家服务商上**：统一协议驱动架构支持官方 API、第三方中转、团队网关与自托管兼容服务并存，按命名端点与任务能力灵活切换。
- **完全自托管，数据掌握在自己手里**：支持本地运行、Node 22 多阶段非 root Docker、服务器部署、Vercel、Tauri 桌面端（macOS / Windows / Linux）与 Android APK。
- **从提示词到资产沉淀是一条完整链路**：模板库、`/` 快速搜索、提示词历史、一键润色、批量规划、参考图编辑、蒙版、历史预览、动态费用估算、下载和继续编辑全部一体化。
- **移动端与亮暗主题原生友好**：按触摸、窄屏和安全区组织交互，亮/暗主题与中/英双语全目录覆盖。
- **分享与云同步可控**：支持普通分享、PBKDF2 密码加密分享、短链与基于 S3 兼容对象存储的内容寻址跨设备同步（同步与导出均自动脱敏密钥）。

## 快速上手

1. 打开应用，点击右上角 **Settings**。
2. 在 **供应商与模型 -> 供应商端点管理** 中添加端点，填入 API Key 和 Base URL（官方端点可留空），点击 **获取模型列表** 勾选需要启用的模型。
3. 回到主界面，在提示词框输入需求，或点击 **提示词模板** 从模板库选择。
4. 点击 **高级** 选择端点、模型、尺寸、质量、复杂度、透明背景、输出格式等参数。
5. 点击 **开始生成**。结果会显示在输出区，并自动进入右侧历史；点击 **编辑** 可继续基于结果图迭代。

详细步骤请阅读 [快速开始](./docs/getting-started.md)。

## 文档入口

- [文档首页](./docs/README.md)：所有用户手册入口。
- [架构总览（ARCHITECTURE.md）](./docs/ARCHITECTURE.md)：v3.0 多运行时架构、安全防线、存储体系、模块边界与 `shared/model-specs.json` 单一模型注册中心。
- [快速开始](./docs/getting-started.md)：第一次打开应用时如何配置和生成第一张图。
- [工作台界面说明](./docs/workspace.md)：主界面、输出区、历史区、全屏预览、拖拽粘贴和任务队列。
- [生成与编辑图片](./docs/generation-editing.md)：文生图、参考图编辑、蒙版、流式预览、GPT Image 2.6 / Nano Banana 3 / Seedream 5.5 高级参数。
- [提示词工作流](./docs/prompt-workflow.md)：模板库、`/` 搜索、历史、一键润色、自定义模板。
- [历史与资产管理](./docs/history-and-assets.md)：查看、下载、多选、动态费用估算、继续编辑与工作空间。
- [供应商与系统设置](./docs/providers-and-settings.md)：统一端点管理、模型能力、Config Schema v3、云同步和桌面端安全设置。
- [分享与云同步](./docs/sharing-and-sync.md)：普通分享、加密分享、S3 兼容对象存储同步与恢复。
- [安装、部署与桌面端](./docs/desktop-and-deployment.md)：Node 22 本地运行、多阶段 Docker、自托管、Vercel、Tauri 2.13 桌面端与 Android 构建。
- [需求与规划文档](./docs/requirements/README.md)：v3.0 升级规划文档簇与历史归档。

## 界面预览

| 提示词模板库                                               | 高级选项                                        |
| ---------------------------------------------------------- | ----------------------------------------------- |
| ![提示词模板库](./docs/images/prompt-template-library.png) | ![高级选项](./docs/images/advanced-options.png) |

| 供应商设置                                          | 分享链接                                    |
| --------------------------------------------------- | ------------------------------------------- |
| ![供应商设置](./docs/images/settings-providers.png) | ![分享链接](./docs/images/share-dialog.png) |

## 本地运行

```bash
npm ci
npm run dev
```

然后访问 <http://localhost:3000>。

Node.js 需要 **22 或更高版本**（Node 22 LTS）。更多 Docker / 服务器部署、非破坏桌面端打包和环境变量说明见 [安装、部署与桌面端](./docs/desktop-and-deployment.md) 与 [版本发布规范](./RELEASE_PROCESS.md)。

## 许可证

MIT
