# GPT Image Playground v3.0 大版本升级总纲与分阶段实施路线图

| 字段 | 内容 |
| --- | --- |
| 目标版本 | `v3.0.0`（Clean-Break 主版本升级） |
| 审查基线 | `v2.15.13`（分支 `master`，基线提交 `0f57c94`） |
| 编制日期 | `2026-12-27` |
| 文档状态 | 已完成（`v3.0.0` 全部 Phase 0–5 实施与终极验收通过，2026-12-30） |
| 覆盖运行时 | Web（Next.js Proxy / Direct）、Tauri Desktop（macOS / Windows / Linux）、Tauri Android、`gpt-image-task-service` |
| 关联文档 | [v3.0 安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) · [v3.0 模型生态与单一注册中心规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) · [审查与规划任务报告](../agent-reports/2026-12-27-v3-upgrade-review-and-plan.md) |

> [!CAUTION]
> **现网紧急安全提醒（务必先于 v3.0 开发立即排查）**
>
> 审查与独立源码核验确认，当前已部署的 `v2.15.13` 存在多条可被未认证公网直接利用的 Critical 安全链路，请**立即对现网环境执行以下应急排查与止血**，不要等到 v3.0 发布：
> 1. **排查 C1（公开注册与审计日志 Token 泄露）**：检查现网 SQLite `user` 表是否存在非预期自注册的 `viewer` 账号（`src/lib/server/auth.ts:145-148` 未设 `disableSignUp: true`）；清理现网 `audit_logs` 中 `action = 'admin_login'` 记录里明文写入的原始会话令牌 `targetId`（`src/lib/server/auth.ts:364`）；清空 `session` 表强制所有管理员重新登录。
> 2. **排查 C2（未认证落盘存储型 XSS 与任意删文件）**：检查现网 `generated-images/` 目录是否存在 `.html`、`.svg` 或非预期文件（`src/app/api/history-assets/route.ts:63-91`、`src/app/api/images/route.ts:340, 357-380` 允许客户端用 `x_config_storage_mode=fs` 覆写落盘、`/api/image/[filename]` 同源直出、`/api/image-delete` 未认证可删）。若现网未依赖服务端 `fs` 模式，请立即在反代层临时封禁 `/api/history-assets`、`/api/image/`、`/api/image-delete`。
> 3. **立即轮换并拆分生产密钥**：为 `BETTER_AUTH_SECRET`、`APP_ENCRYPTION_MASTER_KEY`、`ACCOUNT_GATEWAY_SECRET`、`MANAGED_TASK_*_SECRET`、`ADMIN_BOOTSTRAP_SECRET`、`AUDIT_LOG_MAINTENANCE_KEY` 生成各自独立的 ≥ 32 字节高熵随机值，**严禁复用、严禁继续通过 Docker `ARG`（`Dockerfile:12`）注入镜像层**。
> 4. **核查反代与网络边界**：确保 Caddy / Nginx **强制覆写（set 而非 append）** `X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`；禁止公网直连宿主机 `14000`（Next.js）与 `8787`（Task Service）；出口防火墙（egress）阻断 `169.254.169.254` 及内网管理网段。
>
> 详细应急步骤与逐项修复契约见 [v3.0 安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)。

---

## 1. 执行摘要与 v3.0 Clean-Break 核心原则

### 1.1 现状诊断与升级动因

对 `v2.15.13` 进行的全仓源码、依赖供应链、运行基线与 2026 年 12 月 AI 模型生态联合审查（并经独立交叉核验零误报确认）表明，项目当前虽功能完整且单测基线全绿（1,184 Vitest + 86 Rust + 22 Task Service），但已累积四类系统性瓶颈，不适合再在 v2 架构上小步打补丁：

| 维度 | 当前实测基线（`v2.15.13`） | 核心瓶颈与阻断项 | 对应专项规范 |
| --- | --- | --- | --- |
| **安全与供应链** | 6 Critical + 6 High + 7 Medium 代码安全问题；主仓 `npm audit` 26 漏洞（生产 14，含 3C/3H）；Task Service 8 漏洞；`rust:audit` 28 漏洞 + 21 告警 | Better Auth 公开注册+Token 进审计日志、未认证存储型 XSS、多条 SSRF/Header 绕过与 Env Key 窃取、Task Service 零鉴权、Tauri 任意路径 IPC + `csp: null` + `opener: "*"`、`package.json:105-114` `overrides` 死锁 Critical RCE 版本、Node 20 临近 EOL | [安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) |
| **架构与工程卫生** | 核心代码 ~170,456 行（632 TS/TSX、117 API Route、20 Rust 文件）；`workbench-page.tsx` 7,758L（107 state）、`settings-dialog-container.tsx` 7,188L（111 state）、`editing-form.tsx` 4,579L | 三代供应商/模型配置叠罗汉且生图执行层硬编码旧四厂商；6 条 React 19 ESLint 规则被关闭（161 处违规）；`i18n-audit` 漏扫 `src/features/`（219 处未翻译中文）+ 969 个 `phase4b.*` 机器 key；`quality.yml` 监听 `main` 在 `master` 上失效；`blobUrlStore` 无 LRU 淘汰；Rust `video.rs` `Handle::block_on` 必发 panic | [架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) |
| **模型生态与协议** | 默认停留在 `gpt-image-2` / `gemini-3.1-flash-image-preview` / `doubao-seedream-5-0` / `gpt-5.5`；OpenAI Sora API 已于 `2026-09-24` 停服（`410 Gone`） | 新增同族模型需联动 12–22 处文件且 Web/Rust 重复维护；存在 4 项已核实协议缺陷（Gemini `responseFormat.image` 误用、GPT Image 2.5 透明背景误禁、Seedream 5.5 误发 `sequential_image_generation`、DashScope 旧三路径路由与工作空间域名缺口） | [模型生态与单一注册中心规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) |

### 1.2 v3.0 Clean-Break 四大核心原则

鉴于当前真实用户规模较小、尚无沉重的历史线上迁移枷锁，v3.0 确立以下四条不可动摇的顶层原则：

1. **彻底断舍离（Clean-Break Major）**：主动放弃 v1/v2 `localStorage`、IndexedDB、旧版配置字段双写与废弃协议兼容。客户端检测到旧 Schema 版本时，提供**一键导出备份 JSON + 干净初始化 v3 Schema** 的显式引导，不在主执行链路保留任何跨代兼容代码，一步净减 **6,500+ 行** 死代码与兼容包袱。
2. **先安全止血与架构治理，后接入新一代模型**：严格遵循「安全与依赖止血（Phase 0）→ 去包袱与 Schema v3（Phase 1）→ 统一协议执行层（Phase 2）→ 巨石拆骨与性能/React 19/i18n 治理（Phase 3）→ 规范与门禁固化（Phase 4）→ 单一模型注册中心与 2026-12 新模型接入（Phase 5）」的实施顺序，彻底避免在 7,758 行巨石和旧四厂商硬编码上继续堆砌补丁。
3. **单一真相与协议驱动（Single Source of Truth & Protocol-Driven）**：
   - **配置单一真相**：`Config Schema v3` 仅保留 `providerEndpoints` + `modelCatalog` + `taskDefaults`。
   - **模型单一真相**：`shared/model-specs.json` 同时驱动 TypeScript 前端/服务端与 Rust `include_str!` 编译期嵌入，将“新增模型改 12–22 处”压缩为“改 1 处声明”。
   - **执行协议驱动**：解耦模型 ID 与厂商枚举，所有图像/图生文/润色/批量/视频任务统一走 `{ endpoint, modelId, capability, params }` 与统一上游安全网关 `safeFetch`。
4. **同步革新工程规范与自动化门禁**：改版与 Clean-Break 直接冲突的 `AGENTS.md` §4 及 `COMPATIBILITY_SUNSET_POLICY.md`，将过去仅靠人工自觉的规范（SSRF、Tauri IPC 隔离、React 19 Hook、全目录 i18n、单文件体积、依赖审计）全部硬化为 ESLint + Vitest + Cargo + GitHub Actions 自动拦截门禁。

---

## 2. 跨审查核心裁决与待用户拍板决策表

### 2.1 交叉核验已确立的统一裁决与关键纠偏

三份审查报告经独立源码与联网交叉核验，以下事实修正与跨模块裁决已同步沉淀到三份子规范中，后续各阶段必须严格遵守：

- **CVE 与源码边界修正**：
  - Next.js `CVE-2026-94545` 对应 `GHSA-vcvr-r3jv-pc5j`（`next/og` `ImageResponse` RCE，修于 `>=16.3.6`）；`GHSA-2464-fhr4-w9xw`（Image Optimization SVG RCE，修于 `>=16.4.1`）对应 `CVE-2026-96889`（上游 `sharp`/`librsvg`，修于 `sharp >=0.35.5`）。
  - C1 实施避坑：`bootstrapAdminOwner()`（`src/lib/server/auth.ts:249-287`）内部复用 `auth.handler('/api/auth/sign-up/email')`，关闭公开注册时**必须同步重构 bootstrap 路径**，避免破坏首次初始化 Owner。
  - C2 同链堵漏：除下线/加固 `/api/history-assets` 与 `/api/image/[filename]` 外，必须同步堵死 `src/app/api/images/route.ts:340, 357-380` 的客户端 `x_config_storage_mode=fs` / `x-storage-mode: fs` 覆写，以及 `src/app/api/image-delete/route.ts:34-80` 的未认证删文件漏洞。
  - C3 精确边界：`POST /api/video/download` 的 `buildServerFetcher` 外泄的是请求体 `body.endpoint.apiKey`（用户供应商 Key 被发往第三方 OSS/CDN 或跳转目标），而非服务端 `process.env`。
- **模型协议关键纠偏**：
  - `gpt-image-2` 基础版确实不支持透明背景（`src/lib/model-registry.ts:130` 原标 `false` 正确）；仅 `gpt-image-2.5-*`（原 `L100/L115` 误标）与 `gpt-image-2.6-*` 支持 `background: "transparent"`。
  - `gemini-nano-banana-3` 修正 `generationConfig.responseFormat.image`（`google-gemini.ts:146-150`、`gemini.rs:315-318`）为 `generationConfig.imageConfig`；Vertex AI 须走 `locations/global`，且禁传 `maxOutputTokens`/`temperature`/`topP`/`topK`/`seed`/`logprobs`/`responseLogprobs`；硬蒙版采用 `Part.image_metadata.reference_type: "BASE_IMAGE" | "MASK"`。
  - DashScope `wan3.0-video` 统一端点为 `/api/v1/services/aigc/video-generation/video-synthesis`，且需兼容阿里云新地域工作空间域名 `https://{WorkspaceId}.{region}.maas.aliyuncs.com/...`（实施前需实测旧 `dashscope.aliyuncs.com` 兼容性）。
- **工程规范同步改版时机**：`AGENTS.md` §4 与 `COMPATIBILITY_SUNSET_POLICY.md` 作为 **Phase 0 末 / Phase 1 首提交** 同步改版，解除“全存储永久向后兼容”束缚后再执行 Phase 1 大规模清包袱。

### 2.2 已锁定核心决策表（D1–D6，2026-12-27 用户已确认）

> **决策锁定状态（2026-12-27）**：用户已正式确认锁定 **D1–D6 全部默认推荐方案**（其中 **D3 已明确锁定为方案 B：彻底归零**，不保留共享站点口令门禁），并已进入 **Phase 0 实施**。以下锁定口径对全部阶段与子规范生效。

| 决策编号 | 决策议题 | 备选方案对比 | 已锁定方案（2026-12-27 生效） | 决策状态 / 生效阶段 | 关联规范 |
| --- | --- | --- | --- | --- | --- |
| **D1** | **v3.0 全局默认模型选型**<br>• **D1a（OpenAI 图像默认变体）**：`gpt-image-2.6-sunburst` vs `gpt-image-2.6-flare`<br>• **D1b（图生文/润色默认模型）**：`gpt-5.6-terra` vs `gpt-5.6-sol` | • **D1a**：`sunburst`（旗舰画质、复杂构图、小字排版与多轮一致性更强，延迟与输出 token 略高） vs `flare`（速度比 2.5 快 ~50%，适合高频迭代与成本敏感）<br>• **D1b**：`gpt-5.6-terra`（均衡主力、性价比最佳） vs `gpt-5.6-sol`（旗舰深度推理，成本更高） | • **D1a**：默认 **`gpt-image-2.6-sunburst`**，同族下拉首项内置 `gpt-image-2.6-flare` 并标注“精修 / 极速”<br>• **D1b**：默认 **`gpt-5.6-terra`**，内置 `gpt-5.6-sol` 与 `gpt-5.6-luna` 供一键切换 | **已锁定** · Phase 5 | [模型规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) |
| **D2** | **GPT Image 2.6 / Seedream 5.5 高级输出 UI 分期**<br>v3.0 首版是否包含 `output_format: svg / gif`、`markup` 涂鸦叠加编辑与 `layer_decomposition`（最多 99 层拆层）完整 UI？ | • **方案 A（务实分期）**：v3.0 协议层预留字段能力，UI 先交付基础生图/编辑/6 档 `quality`/`complexity`/原生透明背景/`1K–8K`/Gemini Thinking & Grounding 闭环；v3.1 专项交付 SVG 沙盒预览、GIF 动图参数、Markup 涂鸦画布与 99 层拆层工作流<br>• **方案 B（v3.0 一步到位）**：全部纳入 v3.0 Phase 5，需增加画布与多图层历史存储开发周期 | **方案 A（v3.0 先交付稳定核心闭环，SVG/GIF/Markup/拆层完整 UI 进 v3.1）**；同时 v3.0 确保安全渲染约束（SVG 仅 `<img>`/沙盒渲染，严禁 `dangerouslySetInnerHTML`） | **已锁定** · Phase 5 | [模型规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) |
| **D3** | **`APP_PASSWORD` 处置策略**<br>完全归零 vs 替换为单一可选签名 Cookie 门禁（`SITE_ACCESS_PASSWORD`）？ | • **前提一致**：100% 删除当前 29 文件 122 处裸 SHA-256 Hash、`localStorage['clientPasswordHash']`、`?passwordHash=` 与 10 处手写 `!==`<br>• **方案 A（单一可选门禁）**：面向无 New API 账号系统的自托管个人/小团队，保留单一 `SITE_ACCESS_PASSWORD` -> 独立登录接口签发短期 `HttpOnly; Secure; SameSite=Lax` HMAC Cookie + 唯一 `requireAccessGate()` 守卫<br>• **方案 B（彻底归零）**：自托管全部走账户系统或客户端直连模式，不再提供共享站点口令 | **方案 B（彻底归零）**：100% 移除旧 29 文件裸 Hash 链路，不再引入共享站点口令门禁；后台统一走 Better Auth，用户侧走 New API 账户体系或客户端直连模式 | **已锁定（彻底归零）** · Phase 1 | [安全方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [架构方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) |
| **D4** | **Web 端服务端本地磁盘存储（`fs` 模式）彻底下线确认** | • **方案 A（彻底下线）**：Web 端移除 `fs` 存储模式及 `/api/history-assets`、`/api/image/[filename]`、`/api/image-delete` 三条路由，禁止 `/api/images` 接受 `x_config_storage_mode=fs` 覆写；Web 统一走 IndexedDB + S3，桌面/Android 走加固后的 Tauri 本地目录<br>• **方案 B（默认关闭 Opt-in 强加固保留）**：仅在明确有单机内网服务端落盘刚需时，改为服务端显式开关 + 强鉴权 + 随机文件名 + `sharp` 重编码 + `nosniff` + `CSP: default-src 'none'; sandbox` + `attachment` | **方案 A（Web 端彻底下线 `fs` 模式与 3 条路由）**，从根源消除 C2 存储型 XSS 与未认证文件删写面 | **已锁定** · Phase 0（实施中） | [安全方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [架构方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) |
| **D5** | **半成品子系统范围裁决：`gpt-image-task-service` 与视频模块分期** | • **Task Service**：Phase 0 必做安全止血（C5 鉴权、删测试故障接口、升 8 漏洞依赖、修 IDOR）后，v3.0 以 **`MANAGED_TASKS_ENABLED=false`** 默认隔离，不在 v3.0 阻塞主线重写持久化/真 Worker（留 v3.1 生产化或拆仓）<br>• **视频模块**：Phase 0 修 C3 SSRF 与 Rust `video.rs` panic；Phase 1 删 11 个空壳 `placeholder-adapters.ts` 与停服 Sora 官方预设；v3.0 跑通 **DashScope `wan3.0-video` + 通用 `/v1/videos` 聚合网关** 的 Web/Tauri 闭环；**Google Veo 3.1 / 字节 Seedance 2.5** 进 v3.1 | **分治落地**：`MANAGED_TASKS_ENABLED=false` 默认隔离 + 视频 v3.0 聚焦 `wan3.0-video` 与通用 `/v1/videos` 闭环，Veo 3.1 / Seedance 2.5 排入 v3.1 | **已锁定** · Phase 0 / Phase 1 | [安全方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [架构方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) · [模型规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) |
| **D6** | **`disable-devtool` 彻底移除确认** | • **方案 A（彻底移除）**：删除 `disable-devtool` 依赖、`src/lib/disable-devtool.ts`、`src/components/disable-devtool-bootstrap.tsx`、`src/app/layout.tsx` 挂载及 `.env.example:165-172`（同时消除文档写 `none`、源码默认 `share` 的矛盾）<br>• **方案 B（保留）**：无真实安全边界且持续引入缩放/分屏/插件误判风险 | **方案 A（彻底移除）**；分享防密钥外泄改由服务端受限临时 Token 或账户代理模式提供真实安全边界 | **已锁定** · Phase 0（已完成移除） | [安全方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [架构方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) |

> [!NOTE]
> **Phase 5 启动前 5 分钟真 Key 烟测清单（技术核验项，无需提前拍板）**
> 1. `gpt-image-2.6` `/v1/images/edits` 中 `markup` multipart 精确字段名及 GIF 帧参数字段名；
> 2. `gemini-nano-banana-3` REST `v1beta` 下 `tools` 使用 `google_search` 还是 `googleSearch`，以及硬蒙版 `Part.image_metadata.reference_type` 实测；
> 3. 火山方舟国内 `doubao-seedream-5-5-261028` 4K 像素上限、`web_search`/`optimize_prompt_options` 保留情况，以及 `5-0-260128` 传 `sequential_image_generation: 'disabled'` 是否 400；
> 4. DashScope `wan3.0-video` 在旧域名 `dashscope.aliyuncs.com` 与新工作空间域名 `{WorkspaceId}.{region}.maas.aliyuncs.com` 的兼容性；
> 5. 商汤控制台确认 SenseNova U1.6 最新云端调用 Model ID（未确认前维持 `sensenova-u1-fast` + 模型发现）。

---

## 3. Phase 0 → Phase 5 分阶段实施路线图

```mermaid
flowchart TD
  P0["Phase 0: 安全止血、CI 修复与供应链升级"] --> P1["Phase 1: Clean-Break 瘦身与 Schema v3"]
  P1 --> P2["Phase 2: 统一协议执行层与跨运行时对齐"]
  P2 --> P3["Phase 3: 巨石真拆分、热路径性能、React 19 与 i18n/主题清零"]
  P3 --> P4["Phase 4: 工程规范固化、门禁锁定与文档归档"]
  P4 --> P5["Phase 5: 单一模型注册中心与 2026-12 新模型全栈接入"]
  G0["前置: 现网应急排查 + 决策 D4/D5"] -.-> P0
  G1["前置: 决策 D3/D6 + AGENTS.md §4 改版"] -.-> P1
  G5["前置: 决策 D1/D2 + 5 分钟真 Key 烟测"] -.-> P5
```

### 3.1 阶段总览矩阵

| 阶段 | 核心目标 | 前置依赖 | 预计代码/状态变化 | 关键 Exit Gate |
| --- | --- | --- | --- | --- |
| **Phase 0** | 全部 Critical/High 安全止血、供应链漏洞清零、CI 修复 | 现网应急排查、决策 D4/D5 | 消除 C1–C6、H1–H6、核心 M 项；升级 Node/Rust/Task Service 依赖与 Node LTS；修复 `quality.yml` 监听 `master` | `audit:prod` 0 High/Critical；`rust:audit` 0 漏洞；Task Service `npm audit` 0 High/Critical；新增安全单测与 CI 全绿 |
| **Phase 1** | 一次性清除 6,500+ 行兼容包袱与死代码，落地 Schema v3 与持久化基线 | Phase 0 完成、决策 D3/D6、`AGENTS.md` §4 改版 | 删除 v1/v2 配置与死代码；确立 `Config Schema v3` + `Storage Registry v3` + SQLite `schema_migrations`；桌面密钥迁 OS Keyring | 仓库净减 5,000+ 行；`legacy-text`/`provider-instances`/`APP_PASSWORD` 裸 Hash 归零；Storage Registry 与迁移单测全绿 |
| **Phase 2** | 统一协议驱动执行层、统一 API Wrapper 与跨运行时对齐 | Phase 1 完成 | 解耦 `taskExecutor`/`/api/images`/Rust Proxy 为 `{ endpoint, modelId, capability, params }`；`convertDesktopFileSrc` 收敛；非破坏桌面构建；补齐 Rust `video.rs` | 5 条业务链路 × 3 运行模式（Web Proxy / Web Direct / Tauri Proxy）协议矩阵单测全绿；`build-desktop` 零源码目录移动 |
| **Phase 3** | 巨石组件真拆分、热路径性能修复、React 19 现代化、i18n/主题清零 | Phase 2 完成 | 核心巨石文件降至 ≤ 600L；`blobUrlStore` LRU+并发回源；清零 161 处 React 19 违规；清零 219 处 `src/features/` 中文与 969 个 `phase4b.*` | React 19 6 规则全开 0 报错；`i18n-audit` 全目录 0 违例；亮/暗主题与移动端浏览器回归通过 |
| **Phase 4** | 工程规范定稿、自动化边界门禁锁定与历史文档归档 | Phase 3 完成 | 定稿 `AGENTS.md`、`COMPATIBILITY_SUNSET_POLICY.md`、`RELEASE_PROCESS.md`；新建 `docs/ARCHITECTURE.md`；归档 v2 需求文档 | 所有规范条目均由 ESLint/Vitest/CI 对应守护，无文档与实现漂移 |
| **Phase 5** | `shared/model-specs.json` 单一注册中心与 2026-12 新模型全栈接入 | Phase 4 完成、决策 D1/D2、5 分钟真 Key 烟测 | TS+Rust 共享模型注册中心；修复 4 项协议缺陷；接入 GPT Image 2.6、Nano Banana 3、Seedream 5.5、GPT-5.6、Claude 5.6、Gemini 4、Wan 3.0 并切换 v3 默认 | 新增/修改模型仅改单一注册中心；Web/Direct/Rust 序列化单测、全仓构建与桌面/Android 打包全绿 |

---

### 3.2 各阶段详细计划与 Exit Gates

#### Phase 0：安全止血、CI 修复与供应链升级

- **目标**：在任何业务重构或新模型接入之前，彻底消除全部 Critical（C1–C6）与 High（H1–H6）安全隐患及供应链红灯，恢复主分支 CI 有效守卫。
- **前置依赖**：完成置顶现网应急排查；确认 **D4**（Web `fs` 模式处置）与 **D5**（`MANAGED_TASKS_ENABLED=false` 默认隔离）。
- **核心模块与规范链接**：
  - 详见 [v3.0 安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)（全量修复契约与依赖矩阵）及 [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)（CI 与规范先行改版）。
  - 关键路径：`src/lib/server/auth.ts`、`src/app/api/auth/[...all]/route.ts`、`src/lib/server/admin-api.ts`、`src/lib/server/account-api.ts`、`src/lib/server/request-origin.ts`、`src/lib/server/short-links.ts`、`src/lib/server/upstream-fetch.ts`（新建统一 `safeFetch`）、`src/app/api/{images,image-proxy,provider-models,prompt-polish,batch-plan,image-to-text,video/*,history-assets,image/[filename],image-delete}/route.ts`、`src-tauri/src/proxy/{security,remote_image,local_image,commands,s3,video}.rs`、`src-tauri/tauri.conf.json`、`src-tauri/capabilities/default.json`、`gpt-image-task-service/src/*`、`Dockerfile`、`docker-compose.yml`、`package.json`、`src-tauri/Cargo.toml`、`.github/workflows/quality.yml`、`next.config.ts`。
- **可拆分的并行工作流**：
  - **Stream 0A（Web 服务端安全止血）**：C1（禁公开注册 + 重构 `bootstrapAdminOwner()` + 审计日志去 `payload.token` + 收窄 `viewer`）、C2（按 D4 下线 Web `fs` 与 3 路由 + 禁 `x_config_storage_mode=fs` 覆写）、C3/C4/H1（抽离统一 `safeFetch` + 切断自定义 `baseUrl` 复用服务端 Env Key + 封堵 Header 绕过 + 禁 `/api/image-proxy` 返回 SVG）、H3/M1/M2/M4/M5/M6（静态可信 Origin 白名单、短链 Fail-Closed 与 `L591-594` 限流拦截、HKDF 密钥隔离、`next.config.ts` 安全头与 Umami 路由隔离、`share-crypto.ts` PBKDF2 上限、OAuth `/\` 防御、`iframe` 同源拦截、`encodeURIComponent(model)`）。
  - **Stream 0B（Tauri Rust 安全与崩溃止血）**：修复 `video.rs` `Handle::block_on` 必发 panic；H2（取消前端任意 `custom_storage_path` 传参 + `canonicalize()` 守卫 + `tauri.conf.json` 严格 CSP + 收紧 `opener` 仅 `http(s)://`）；H1 Rust 侧（`remote_image.rs`/`security.rs`/`s3.rs` 逐跳 DNS+`resolve()` 固定 IP、补齐 IPv6 保留段与字节上限）。
  - **Stream 0C（Task Service 止血与容器硬化）**：C5（服务间 HMAC/Bearer 鉴权、废除明文 `x-managed-task-admin-role`、删 `/v1/admin/test/simulate-worker-crash`、恒定时间比较、修 `/api/managed-tasks/query|result` IDOR、`MANAGED_TASKS_ENABLED=false` 默认隔离）；H5（移出 `ARG BETTER_AUTH_SECRET`、多阶段 `NEXT_STANDALONE_BUILD=1`、非 root Task Service 镜像、Compose 绑 `127.0.0.1:14000`）。
  - **Stream 0D（全栈供应链升级与 CI 修复）**：C6 & H6（清空 `package.json:105-114` 过期 `overrides`，升级 `next ^16.5.3`、`react ^19.3.1`、`better-auth ^1.7.32`、`zod ^4.6.7`、`sharp >=0.35.5`、`@aws-sdk/*`、`better-sqlite3`、`vitest`/`vite`、Task Service `@hatchet-dev/typescript-sdk`/`@grpc/grpc-js`、Tauri `^2.13.x` + updater `^2.14.x` + `cargo update` + 统一单版本 `reqwest`、Node 22/24 LTS）；修复 `.github/workflows/quality.yml` 监听 `master` 并纳入 Task Service 与审计门禁；Phase 0 末提交 `AGENTS.md` §4 与 `COMPATIBILITY_SUNSET_POLICY.md` 授权 Clean-Break。
- **不可妥协的 Exit Gate**：
  - `npm run audit:prod`（`--audit-level=high`）：**0 Critical / 0 High**；
  - `npm --prefix gpt-image-task-service audit --audit-level=high`：**0 Critical / 0 High**；
  - `npm run rust:audit`：**0 未豁免漏洞**；
  - `npm run typecheck && npm run lint && npm test && npm run rust:test && npm run rust:clippy && npm --prefix gpt-image-task-service test` **全绿**；
  - 新增自动化安全回归单测全部通过：C1 公开注册拒绝 + `bootstrapAdminOwner` 正常初始化 + `audit_logs` 无 token、C2 `x_config_storage_mode=fs` 拒绝、C3/C4/H1 内网/IPv6/Header 绕过/重定向/Env Key 窃取全拦截、C5 无鉴权与伪造头全 401/403、H2 Rust 任意路径与 `video.rs` 无 panic。

---

#### Phase 1：v3 Clean-Break 瘦身、Config Schema v3 与持久化基线

- **目标**：一次性清空历史兼容债与死代码（净减 5,000–6,500+ 行），确立单一 `Config Schema v3`、`Storage Registry v3`、SQLite 持久化迁移机制与桌面端密钥安全存储。
- **前置依赖**：Phase 0 Exit Gate 全部通过；确认 **D3**（`APP_PASSWORD` 归零 vs `SITE_ACCESS_PASSWORD` 单一门禁）与 **D6**（移除 `disable-devtool`）；`AGENTS.md` §4 已完成 Clean-Break 授权改版。
- **核心模块与规范链接**：
  - 详见 [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)（Schema v3、死代码清理表、Storage Registry v3、SQLite 迁移）与 [v3.0 安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)（M3 密钥迁移与脱敏、L1/L2）。
  - 关键路径：`src/lib/config.ts`、`src/lib/config-migrations.ts`、`src/lib/provider-model-catalog.ts`、`src/lib/storage-registry.ts`、`src/lib/db.ts`、`src/lib/server/db.ts`、`src/lib/config-export.ts`、`src-tauri/src/account_secure_storage.rs`、`src/app/admin/(shell)/settings/page.tsx`、`scripts/secret-scan.mjs`、`.env.production`、29 处旧 `APP_PASSWORD` 文件。
- **可拆分的并行工作流**：
  - **Stream 1A（死代码与兼容层大扫除）**：删除 `legacy-text.ts` + 测试、`generation-form.tsx`、`scripts/deploy.sh`、旧环境变量广告层（`ad-config.ts`、`promo-legacy-adapter.tsx`、`generation-header-ad.tsx`、`promo/public.ts` legacy 分支）、11 个视频 `placeholder-adapters.ts` 与停服 Sora 官方预设、`disable-devtool` 依赖与引导组件、旧 `APP_PASSWORD` 29 文件裸 Hash 链路（按 D3 归零或替换为单一 `SITE_ACCESS_PASSWORD` 签名 Cookie 守卫）、`GEMINI_LEGACY_IMAGE_CONFIG_BY_SIZE`、同步旧非内容寻址路径。
  - **Stream 1B（Config Schema v3 与 Storage Registry v3）**：裁剪 `config.ts` 仅留 `providerEndpoints` + `modelCatalog` + `taskDefaults`；删除 `provider-instances.ts` / `vision-text-provider-instances.ts` / `provider-model-catalog.ts` 62 处 `legacy*`；引入带失效通知的内存 `configStore` 消除双重归一化；修复 `DESKTOP_BUILD` 客户端失效问题；旧版本启动检测实现“一键导出备份 + 重置 v3”；重写 `storage-registry.ts` 统一 `gip.v3.*` 键并修正 `ImageDB` 5 张表，新增自动化一致性单测。
  - **Stream 1C（服务端持久化、拓扑收口与桌面密钥安全）**：SQLite 默认路径迁离 `/tmp` 至持久化目录 `data/app.sqlite` 并引入 `schema_migrations` 版本表；`/admin/settings` 接入统一 `server-runtime-summary`；最小化 `/api/config`（并入 `/api/public-runtime-config`）与 `/api/admin/bootstrap/status` 响应；取消 Git 跟踪 `.env.production` 并扩充 `secret-scan` 规则；Tauri 端 API Key / S3 密钥迁入 OS Keyring 并补全 `config-export.ts` 对 URL 内嵌凭据与 `token`/`cookie` 的脱敏。
- **不可妥协的 Exit Gate**：
  - 仓库净减代码 **≥ 5,000 行**（`git diff --stat` 可核验）；
  - 全仓检索 `legacy-text`、`provider-instances`、`clientPasswordHash`、`?passwordHash=`、`disable-devtool`、`placeholder-adapters` 生产引用全部 **归零**；
  - `STORAGE_REGISTRY` 与实际 `localStorage` / Dexie `ImageDB` 自动化一致性测试通过；
  - SQLite 冷启动与迁移测试、旧配置导入备份/重置测试、导出脱敏单测、Web/Rust 现有全套单测与类型检查 **全绿**。

---

#### Phase 2：统一协议执行层（Protocol-Driven Execution）与跨运行时对齐

- **目标**：终结“旧四厂商枚举 + 8 个散装凭证字段 + 70 个手写校验 API Route”的紧耦合格局，建立 Web Proxy / Web Direct / Tauri Rust 三端对齐的统一协议执行层。
- **前置依赖**：Phase 1 Exit Gate 全部通过（配置已收敛为 `providerEndpoints`）。
- **核心模块与规范链接**：
  - 详见 [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)（Protocol-Driven Dispatch、统一 API Wrapper、`desktop-runtime.ts` 收敛、非破坏桌面构建）与 [v3.0 模型生态与单一注册中心规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)（协议解耦与视频 Rust 对齐）。
  - 关键路径：`src/lib/taskExecutor.ts`、`src/app/api/images/route.ts`、`src/app/api/{image-to-text,prompt-polish,batch-plan,video/*}/route.ts`、`src/lib/server/api-route-wrapper.ts`（新建）、`src/lib/server/server-logger.ts`、`src/lib/desktop-runtime.ts`、`src-tauri/src/proxy/{commands,types,openai,openai_streaming,gemini,vision_text,video}.rs`、`scripts/build-desktop.mjs`、`scripts/clean.mjs`。
- **可拆分的并行工作流**：
  - **Stream 2A（统一 API Route Wrapper 与协议分发网关）**：新建统一 Route Wrapper（Zod 请求契约、统一 `{ code, params, message }` 错误码响应消灭后端 927 行硬编码中文、`createServerLogger` 补齐 `/root/`/`/srv/`/`/app/` 脱敏与 `WeakSet` 环引用防护、强制接入 `safeFetch`）；重构 `/api/images` 及 `taskExecutor.ts` 为统一 `{ endpoint: { provider, protocol, baseUrl, apiKey }, modelId, capability, params }` 协议分发，彻底取消 4 组独立 `x_config_*` 散装字段提取。
  - **Stream 2B（Tauri Rust 协议层对齐与视频闭环）**：重构 `src-tauri/src/proxy/types.rs` 与 `commands.rs` 同步改为协议驱动分发（消除 `ProxyProvider` 硬编码 4 枚举）；实现 `src-tauri/src/proxy/video.rs` 真实代理（覆盖 DashScope 异步提交/轮询/下载/取消 + 通用 `openai-videos` `/v1/videos` 网关）；v3.0 桌面端视频资产统一落 IndexedDB 并移除 `video-asset-store.ts:74-84` 失效 `save_local_video` 调用（受控本地大视频目录落盘闭环延至 v3.1 按 H2 沙箱标准落地）。
  - **Stream 2C（跨运行时边界与非破坏构建改造）**：将全部 4 处直导 `@tauri-apps/api/core` 的 `convertFileSrc` 收敛至 `src/lib/desktop-runtime.ts`（`convertDesktopFileSrc`）并在 `eslint.config.mjs` 启用 `no-restricted-imports` 拦截；改造 `scripts/build-desktop.mjs` 脱离原地移动 `src/app/` 源码目录；修复 `scripts/clean.mjs` 清理 `tsconfig.typecheck.tsbuildinfo`。
- **不可妥协的 Exit Gate**：
  - 生图 / 修图 / 图生文 / 润色 / 批量规划 / 视频（DashScope + 通用 `/v1/videos`）全部走统一协议契约，**Web Proxy × Web Direct × Tauri Rust Proxy** 三端契约矩阵单测全绿；
  - `src/` 下除 `src/lib/desktop-runtime.ts` 外直接导入 `@tauri-apps/*` 数量为 **0**（ESLint 强制报错）；
  - `npm run build`（Web）与桌面静态导出构建均可独立执行且中断不破坏 `src/app/` 工作区；
  - `npm run typecheck && npm run lint && npm test && npm run rust:test && npm run rust:clippy` 全绿。

---

#### Phase 3：巨石组件真拆分、热路径性能、React 19 与 i18n / 主题清零

- **目标**：真正拆骨 7,758L / 7,188L / 4,579L 巨石组件，根治大历史内存与回源阻塞，重开全部 6 条 React 19 ESLint 规则，并实现全仓 i18n 与亮暗主题 0 违例。
- **前置依赖**：Phase 2 Exit Gate 全部通过（执行层与配置层已解耦，避免在拆分 UI 时背负旧协议耦合）。
- **核心模块与规范链接**：
  - 详见 [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)（巨石拆分蓝图、热路径性能、React 19 6 规则清零、i18n/主题治理）。
  - 关键路径：`src/features/workbench/page/workbench-page.tsx`、`src/components/settings/settings-dialog-container.tsx`、`src/components/editing-form.tsx`、`src/components/history-panel.tsx`、`src/components/asset-library-drawer.tsx`、`src/components/admin/showcase-admin-client.tsx`、`src/lib/sync/{sync-client,snapshot}.ts`、`src/lib/server/account-session.ts`、`src/lib/blob-url-store.ts`、`src/lib/server/security.ts`、`src/lib/i18n/{messages,i18n-audit.test}.ts`、`eslint.config.mjs`、`tsconfig.json`。
- **可拆分的并行工作流**：
  - **Stream 3A（主工作台与表单/历史真拆分）**：将 `workbench-page.tsx`（7,758L → ≤ 600L 容器）按领域拆分为独立 Store/Hooks（`config`、`history`、`sync`、`submission`、`url-share`、`assets`）；将 `editing-form.tsx`（4,579L）拆为提示词/参考图/蒙版/模型参数/润色/草稿子模块；拆解 `history-panel.tsx`（2,392L）与 `asset-library-drawer.tsx`（2,372L）。
  - **Stream 3B（设置中心、后台与后端大文件拆解）**：将 `settings-dialog-container.tsx`（7,188L）拆为声明式 View Registry + 各领域独立子页；拆解 `showcase-admin-client.tsx`（3,096L）、`sync-client.ts`（2,758L）与 `account-session.ts`（1,549L）。
  - **Stream 3C（热路径性能、安全细节与 React 19 清零）**：改造 `blobUrlStore` 为带引用计数的 LRU（桌面 200 / 移动 80，安全 `revokeObjectURL`）+ 有界并发 4 回源；为 `rateLimitStore` 增加 TTL/LRU 淘汰；修复 `sync/snapshot.ts` `verifyManifestRoundtrip()` 校验 `providerEndpoints[].apiKey` 为空；清零 58 文件 161 处 React 19 Hook 违规并**重开 `eslint.config.mjs` 全部 6 条 React 19 规则**；修复既有 8 条 ESLint warning；关闭 `tsconfig.json` `allowJs: true`。
  - **Stream 3D（i18n 全目录门禁与主题色治理）**：将 `src/features/` 纳入 `i18n-audit.test.ts` 并清零 219 处未翻译中文；按领域拆分 `src/lib/i18n/messages/*.ts` 并重写 969 个 `phase4b.*` 为语义化 key；审计清理 37 文件 173 处裸 `bg-white`/`bg-black`/`text-white` 为语义主题面（保留合理遮罩/画布场景）；清理 `.playwright-cli/` 与 `graphify-out/` 残留。
- **不可妥协的 Exit Gate**：
  - 核心页面/容器文件全部 **≤ 600 行**，普通业务组件 **≤ 400 行**；
  - `eslint.config.mjs` 全部 6 条 React 19 Hook 规则开启为 `error` 且 `npm run lint` **0 error / 0 warning**；
  - `i18n-audit.test.ts` 覆盖 `src/{app,components,features}` 且 **0 违例**，`phase4b.*` key 数量归零；
  - 浏览器实测覆盖 **Desktop + Mobile × Light + Dark × zh-CN + en-US** 全部主流程无溢出、无硬编码对比度缺陷、无中英混杂；`blobUrlStore` 大历史滚动无内存持续攀升与批量卡顿。

---

#### Phase 4：工程规范定稿、自动化门禁固化与历史文档归档

- **目标**：将 Phase 0–3 落地的全部架构边界、安全红线与工程标准固化为仓库权威文档与长期自动化防线，防止技术债复燃。
- **前置依赖**：Phase 3 Exit Gate 全部通过。
- **核心模块与规范链接**：
  - 详见 [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)（规范改版对照与自动化门禁章节）。
  - 关键路径：`AGENTS.md`、`docs/requirements/COMPATIBILITY_SUNSET_POLICY.md`、`RELEASE_PROCESS.md`、`docs/ARCHITECTURE.md`（新建）、`docs/requirements/README.md`、`eslint.config.mjs`、`.github/workflows/quality.yml`、`scripts/secret-scan.mjs`。
- **可拆分的并行工作流**：
  - **Stream 4A（规范与架构文档体系升级）**：定稿新版 `AGENTS.md`（Semver 兼容规则、Tauri IPC 安全红线、统一 `safeFetch`、API 错误码契约、全目录 i18n 与主题约束、轻量报告阈值）；更新 `COMPATIBILITY_SUNSET_POLICY.md` 登记全部 v3 移除项与 Feature Flag 准入制度；瘦身 `RELEASE_PROCESS.md` 删除 142 节点与 `deploy.sh` 残留，对齐 66/129 + GitHub Release + Node 22/24 LTS + Tauri 2.13/2.14 签名；新建唯一架构真值文档 `docs/ARCHITECTURE.md`；将 `docs/requirements/` 历史 v2 文档按状态归档。
  - **Stream 4B（自动化架构门禁固化）**：在 `eslint.config.mjs` 启用 `max-lines`（600 行限制）与模块层级 `no-restricted-imports`（禁 `components` 反向引用 `features/workbench/page`、禁业务层直导 `@tauri-apps/*`）；将 `gpt-image-task-service` 接入主仓统一 typecheck/test CI；完善 `secret-scan`（或接入 `gitleaks`）扩展密钥模式覆盖。
- **不可妥协的 Exit Gate**：
  - `AGENTS.md` 中的安全、跨运行时、i18n、体积与依赖规则 **100% 均有自动化脚本或 CI 门禁对应**；
  - CI Workflow 在 `master` 上完整跑通 Typecheck、ESLint、Vitest、i18n 审计、Storage Registry 一致性、Rust Test/Clippy/Audit、Task Service Test、Prod Audit 全套门禁；
  - `docs/` 与 `RELEASE_PROCESS.md` 无过时 142 / `deploy.sh` / `APP_PASSWORD` 残留引用。

---

#### Phase 5：单一模型注册中心落地与 2026-12 新一代模型全栈接入

- **目标**：在彻底洁净的协议驱动与模块化架构上，一次性落地 TS + Rust 共享的 `shared/model-specs.json` 单一模型注册中心，修复 4 项协议缺陷，接入 2026-12 最新旗舰图像/图生文/润色/视频模型并切换 v3.0 默认模型。
- **前置依赖**：Phase 4 Exit Gate 全部通过；确认 **D1**（默认模型变体）与 **D2**（高级输出 UI 一期范围）；完成 **5 分钟真 Key 边缘参数烟测**。
- **核心模块与规范链接**：
  - 详见 [v3.0 模型生态与单一注册中心规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)（完整 Schema 契约、模型矩阵、新旧默认对照、改造明细与测试矩阵）。
  - 关键路径：`shared/model-specs.json`（新建）、`src/lib/models/registry.ts`（新建，替代分散的 `model-registry.ts` / `vision-text-model-registry.ts` / 重复费率与限额表）、`src/lib/providers/{google-gemini,openai-compatible,openai-compatible-presets}.ts`、`src/lib/video-providers/{dashscope-video-generation,openai-videos}.ts`、`src/lib/{cost-utils,image-reference-limits,provider-advanced-options,size-utils,scenario-image-sizes,provider-model-catalog,account-workbench,form-preferences,example-history}.ts`、`src-tauri/src/proxy/{openai,openai_streaming,gemini,vision_text,video}.rs`、模块化表单与历史费用组件、`src/lib/i18n/messages/*.ts`、`.env.example`。
- **可拆分的并行工作流**：
  - **Stream 5A（单一数据源模型注册中心 + TS/Rust 消费重构）**：建立 `shared/model-specs.json` 完整 Schema 与校验脚本；TS 端统一由 `registry.ts` 驱动能力、尺寸、参考图限制、费率计算（消除 `cost-utils.ts` 双表与 `history-panel.tsx` JSX 硬编码）、远程发现启发式（合并 `provider-model-catalog.ts` 与 `account-workbench.ts` 重复逻辑）；Rust 端通过 `include_str!("../../shared/model-specs.json")` 读取参考图上限、尺寸映射与默认规格，删除 `gemini.rs` 56 行 `GEMINI_IMAGE_SIZE_ROWS` 与 `openai.rs`/`openai_streaming.rs` 重复硬编码。
  - **Stream 5B（4 项协议缺陷修复与 2026-12 模型全栈适配）**：
    - **OpenAI GPT Image 2.6**（`gpt-image-2.6-sunburst` / `gpt-image-2.6-flare`）：开放 6 档 `quality`（含 `xhigh`/`max`）、`complexity` 3 档、原生 `background: transparent`（`2.5`/`2.6` 为 `true`，`gpt-image-2` 保持 `false`），按 D2 决定 `svg`/`gif`/`markup` 放行范围（SVG 仅安全 `<img>`/沙盒渲染）。
    - **Google Nano Banana 3**（`gemini-nano-banana-3`）：将 `generationConfig.responseFormat.image` 修正为 `generationConfig.imageConfig`（`1K/2K/4K/8K`、`1:8–8:1`、`background`、可选 `task`）；接入 `thinkingConfig.thinkingLevel` 与 `tools`；严禁发送 `maxOutputTokens`/`temperature`/`topP`/`topK`/`seed`/`logprobs`/`responseLogprobs`；支持 Vertex `locations/global` 与 `Part.image_metadata.reference_type` 蒙版；解除对 Google 蒙版的硬拒绝；消灭硬编码 `'Gemini Nano Banana 2'` 文案。
    - **字节 Seedream 5.5**（`doubao-seedream-5-5-261028` / `dola-seedream-5-5-261028`）：严格按能力开关**禁止发送 `sequential_image_generation`**；参考图上限 10 张；新增 `background: transparent` 强制联动 `output_format: png`；新增 `1K/1.5K/2K/4K` 与自定义尺寸支持；移除 Seedream 3.0 历史专属分支。
    - **图生文 / 润色 / 视频**：预置 `gpt-5.6-terra` / `gpt-5.6-sol` / `gpt-5.6-luna`、`claude-sonnet-5-6` / `claude-opus-5-6` / `claude-haiku-5-5`，新增 Google Gemini 原生多模态文本支持（`gemini-4-neon` / `gemini-4-carbon` / `gemini-3.5-flash-lite`），清理 `.env.example` `gpt-4o-mini`；升级 `dashscope-video-generation` 与 Rust `video.rs` 至统一端点 + `wan3.0-video` + 地域工作空间域名模板，将旧 `openai-videos` 降级命名为通用 `/v1/videos` 聚合网关。
    - 淘汰旧内置默认模型（`gpt-image-1*`、`gpt-image-2`、`seedream-3.0/4.0/4.5`、`gpt-5.4`），更新 `example-history.ts`、端点模板与双语 i18n。
  - **Stream 5C（模型契约测试与三端全量回归）**：编写 `shared/model-specs.json` Schema + 别名唯一性 + i18n key 存在性单测；编写 GPT Image 2.6 / Nano Banana 3 / Seedream 5.5 / GPT-5.6 / Claude 5.6 / Gemini 4 / Wan 3.0 在 Web Proxy、Web Direct、Tauri Rust 三端的载荷序列化与错误边界单测；完成 Web、Tauri Desktop、Tauri Android 完整构建与 UI 回归。
- **不可妥协的 Exit Gate**：
  - 任意新模型变更（无新协议字段时）仅需编辑 `shared/model-specs.json` 1 处文件即可在 TS 与 Rust 生效；
  - `shared/model-specs.json` 一致性测试 + 三端协议序列化矩阵单测 + 全仓 Vitest / Rust Test / Clippy / ESLint / Typecheck / Audit **全绿**；
  - Web（Proxy + Direct）、Tauri Desktop、Tauri Android 端到端冒烟（含亮/暗主题、中/英切换、参考图/蒙版/透明背景/费用展示）全部通过；
  - 同步更新用户手册（`docs/generation-editing.md`、`docs/providers-and-settings.md`、`docs/desktop-and-deployment.md`、`CHANGELOG.md`）与发布说明。

---

## 4. 风险矩阵与缓解策略

| 风险 ID | 风险描述 | 概率 / 影响 | 触发阶段 | 缓解与回退策略 |
| --- | --- | --- | --- | --- |
| **R1** | 关闭 Better Auth 公开注册破坏首次初始化 Owner（`bootstrapAdminOwner` 内部复用 `/api/auth/sign-up/email`） | 高 / 高 | Phase 0 | 强制将 `bootstrapAdminOwner` 重构为 Better Auth 内部 API / 直接写库事务，并纳入 Phase 0 自动化单测覆盖空库冷启动 |
| **R2** | `next@16.5` + `react@19.3` + `better-auth@1.7` + `openai@7` + `better-sqlite3@13` + Tauri `2.13/2.14` 集中升级引发破坏性兼容问题 | 中 / 高 | Phase 0 / 5 | 按子系统分 PR 顺序升级：先 Next/React/Zod/Sharp/Vitest → 再 Better Auth（核对 1.7 Schema） → 再 Tauri/Rust（统一 `reqwest` 单版本） → 最后 `openai` v7；每批独立验证构建与测试 |
| **R3** | Clean-Break 清除 v1/v2 `localStorage` 与 IndexedDB 结构导致少量老用户升级后配置丢失 | 中 / 中 | Phase 1 | 启动期识别旧版本号（无 `gip.v3.schemaVersion`）时弹出项目内置模态框，优先提供**一键导出旧配置 JSON 备份**再执行干净初始化，绝不静默清空 |
| **R4** | 拆解 `workbench-page.tsx`（107 state / 46 effect）与重开 React 19 `set-state-in-effect`（117 处）引发 subtle 状态同步回归 | 高 / 中 | Phase 3 | 按领域逐域剥离（先纯读/派生状态，再提交/历史/同步副作用），每剥离一个域立即运行 Vitest + Playwright 关键流回归（文生图、编辑、历史复用、分享导入、S3 同步） |
| **R5** | 2026-12 新模型边缘参数存在文档与线上接口细微差异（`markup` 字段名、Gemini `tools` JSON key、Seedream 5.5 4K/拆层返回结构、DashScope 旧域名兼容） | 中 / 中 | Phase 5 | 进入 Phase 5 编码前执行 **5 分钟真 Key 烟测**；对标记 `【生态佐证·需实测确认】` 的可选参数采取默认关闭不发送策略，确保基础主链路零 400 失败 |
| **R6** | Android 安全存储 JNI 补丁（`patch-android-account-secure-storage.mjs`）在 Tauri `2.13+` 升级后正则失效 | 中 / 中 | Phase 0 / 2 | 将该补丁封装为显式构建校验或原生 Tauri Plugin，Phase 0 升级 Tauri 后即刻执行 Android 构建冒烟验证 |
| **R7** | 生产反代配置遗漏导致 `X-Forwarded-Host`/`X-Forwarded-For` 或宿主机 `14000`/`8787` 端口暴露 | 中 / 高 | 现网 & 发布 | 应用层已改为静态 `AUTH_TRUSTED_ORIGINS` 白名单与 `127.0.0.1` 监听实现纵深防御，并在发布前逐项核对 [安全方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) 部署核查清单 |

---

## 5. 跨运行时验收基线

v3.0 正式发布前，必须全部满足以下跨运行时验收基线，任何单一运行时未验证不得宣称发布就绪：

### 5.1 运行时功能与安全验收矩阵

| 验收维度 | 必测场景与不可妥协标准 |
| --- | --- |
| **Web（Next.js Proxy 模式）** | 1) 新一代模型文生图/图生图/蒙版/图生文/润色/批量/视频（Wan 3.0）端到端成功；<br>2) SSRF 攻击用例（`127.0.0.1`、`169.254.169.254`、IPv6 `[::1]`/`64:ff9b::`、302 跳转内网、Header 注入、`resultRemoteUrl` 探针）与 Env Key 窃取用例 100% 拦截；<br>3) HTTP 安全响应头（CSP、`nosniff`、`X-Frame-Options`/`frame-ancestors`、`Referrer-Policy`）生效，`/admin` 与 `/account` 无外部统计脚本；<br>4) 管理后台公开注册禁用、`bootstrapAdminOwner` 冷启动可用、`audit_logs` 零 token、`viewer` 权限最小化；<br>5) IndexedDB + S3 同步/恢复与 `verifyManifestRoundtrip` 密钥脱敏校验通过；Web `fs` 路径与覆写参数彻底关闭（按 D4）。 |
| **Web（Direct 客户端直连模式）** | 1) 直连链路独立工作，不依赖 Next.js 代理路由；<br>2) 统一协议序列化与 Proxy 模式一致（GPT Image 2.6 / Nano Banana 3 / Seedream 5.5 / GPT-5.6 / Claude 5.6 / Gemini 4）；<br>3) 分享加密链接（含 PBKDF2 迭代上限校验）、旧版配置备份引导与重置正常。 |
| **Tauri Desktop（macOS / Windows / Linux）** | 1) 非破坏静态导出构建成功，不移动 `src/app/`；<br>2) `shared/model-specs.json` 嵌入生效，Rust 代理（图像/流式/Gemini/图生文/润色/S3/视频 Wan 3.0）全部走协议驱动且无 `Handle::block_on` panic；<br>3) 本地目录仅通过原生目录选择授权 + `canonicalize()` 守卫生效，API Key 与 S3 密钥存入 OS Keyring；<br>4) `tauri.conf.json` 启用 CSP，`opener` 仅放行 `http(s)://`，Updater `2.14+` 签名更新链路验证通过；<br>5) 全部外部链接、文件读写、剪贴板均经 `src/lib/desktop-runtime.ts`（0 直导 `@tauri-apps/*`）。 |
| **Tauri Android** | 1) Android 打包构建成功且安全存储 JNI/插件校验通过；<br>2) 移动端触摸交互、安全区（safe-area）、弹窗/抽屉无横向溢出与重叠；<br>3) 大历史列表滚动触发 `blobUrlStore` 80 张 LRU 回收与 4 并发回源，无 WebView 内存激增崩溃。 |
| **`gpt-image-task-service`** | 1) 未带有效服务间签名/Token 的全部非健康检查接口返回 401/403；明文角色头与测试崩溃端点已移除；<br>2) `/api/managed-tasks/query|result` 归属校验拦截越权访问；<br>3) 默认 `MANAGED_TASKS_ENABLED=false` 时主站隐藏入口；开启 Flag 时服务冒烟与单测通过；<br>4) `npm --prefix gpt-image-task-service audit --audit-level=high` 为 0。 |
| **亮暗主题（Light & Dark）** | 工作台、设置中心、模型参数面板、历史预览（含透明棋盘/高清预览）、蒙版编辑器、管理后台在 Light 与 Dark 主题下均无裸 `white/black` 失真与对比度不足；所有交互均使用项目 Dialog/Notice 组件，无原生 `alert/confirm/prompt`。 |
| **双语 i18n（`zh-CN` & `en-US`）** | `i18n-audit.test.ts` 覆盖 `src/{app,components,features}` 为 **0 违例**；新增模型名称外的所有标签、提示、费用说明、API 错误码在英文与中文界面均完整翻译，无 `phase4b.*` 遗留 key，无后端中文错误直出英文界面。 |

### 5.2 发布前统一验收命令门禁

```bash
# 1. 类型检查、Lint（含 React 19 6 规则与边界规则）、密钥扫描
npm run typecheck && npm run lint && npm run secret-scan

# 2. 全仓单元测试（含 i18n 全目录审计、Storage Registry 一致性、模型契约与安全单测）
npm test && npm --prefix gpt-image-task-service test

# 3. 供应链安全审计（全部 0 High/Critical / 0 未豁免漏洞）
npm run audit:prod
npm --prefix gpt-image-task-service audit --audit-level=high
npm run rust:audit

# 4. Rust 测试与静态检查
npm run rust:test && npm run rust:clippy

# 5. Web 生产构建与桌面静态导出验证
npm run build && npm run build:desktop
```

---

## 6. 关联规范与后续接力入口

- **安全与依赖专项规范**：[V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)
- **架构重构与工程规范升级方案**：[V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)
- **模型生态与单一注册中心规范**：[V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)
- **本次审查、核验与规划落盘报告**：[2026-12-27-v3-upgrade-review-and-plan.md](../agent-reports/2026-12-27-v3-upgrade-review-and-plan.md)
