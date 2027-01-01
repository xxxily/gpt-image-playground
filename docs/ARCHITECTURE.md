# GPT Image Playground 架构总览（v3.0）

| 字段 | 内容 |
| --- | --- |
| 适用版本 | `v3.0`（演进基线 `v2.15.13`，Clean-Break 架构） |
| 维护定位 | 仓库唯一架构真值文档（Single Architectural Source of Truth） |
| 更新日期 | `2026-12-29` |
| 核心技术栈 | Next.js `16.5`（App Router / Standalone / Static Export）· React `19.3` · TypeScript · Tailwind CSS · Dexie (`ImageDB`) · Better Auth `1.7` + Drizzle ORM + SQLite · Tauri `2.13` (Rust) |
| 关联文档 | [AGENTS.md](../AGENTS.md) · [RELEASE_PROCESS.md](../RELEASE_PROCESS.md) · [v3.0 升级总纲](./requirements/V3_UPGRADE_MASTER_PLAN.md) · [安全与依赖加固方案](./requirements/V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [架构重构方案](./requirements/V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) · [模型生态与单一注册中心规范](./requirements/V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) · [兼容退场策略](./requirements/COMPATIBILITY_SUNSET_POLICY.md) |

---

## 1. 多运行时全景架构

GPT Image Playground 是一个**多运行时 AI 图像与多模态生产工作台**，同一套前端工程与同构协议层服务于四类运行形态：

1. **Web Proxy 模式（Next.js 16.5 Node Standalone）**：浏览器通过 Next.js App Router API Routes 发起模型请求、S3 中转、账户会话与后台管理；服务端完全无状态，**不提供服务端本地磁盘（`fs`）图像落盘**，Web 端图像与资产统一存储于浏览器 `IndexedDB`（`ImageDB`）+ 可选 S3 云同步。
2. **Web Direct 客户端直连模式**：浏览器绕过 Next.js 代理路由，直接复用同构 `src/lib/protocols/` 与客户端 `fetch` 访问用户配置的模型端点与 S3 存储，适合无服务端转发或静态部署场景。
3. **Tauri 2.13 Desktop（macOS / Windows / Linux）与 Tauri Android**：基于非破坏性隔离静态导出（`npm run build:desktop` → `out/`）封装为原生应用；所有外部模型请求、流式 SSE、S3 签名对象传输、视频任务、系统外链打开、受控本地目录与密钥持久化均通过 `src/lib/desktop-runtime.ts` 委托至 Rust 后端命令执行。
4. **独立托管任务服务（`gpt-image-task-service`）**：独立 Node 22 服务，负责长耗时托管任务的执行面（`/v1/tasks/*`）与管理面（`/v1/admin/*`）。v3.0 中已完成 C5 安全加固并**默认通过 `MANAGED_TASKS_ENABLED=false` 隔离**，不阻塞主工作台链路。

```mermaid
flowchart TD
    User["User (Web Browser / Tauri Desktop / Tauri Android)"] --> UI["Modular Workbench UI (features/workbench + components)"]
    UI --> Config["Config Schema v3 (configStore + Storage Registry v3 + ImageDB 5 Tables)"]
    UI --> Models["Single Model Registry (shared/model-specs.json -> src/lib/models)"]
    UI --> Dispatch{"Runtime & Connection Mode"}

    Dispatch -->|Browser Direct| Direct["Isomorphic Protocols (src/lib/protocols + browser fetch)"]
    Dispatch -->|Web Proxy| NextAPI["Next.js 16.5 API Routes (createApiRoute + Zod v4 + safeServerFetch)"]
    Dispatch -->|Tauri IPC| DesktopRT["src/lib/desktop-runtime.ts (sole @tauri-apps/* gateway)"]

    NextAPI --> Protocols["Shared Protocols & Video Adapters (src/lib/protocols + video-providers)"]
    NextAPI --> ServerCore["Server Core (Better Auth 1.7 + SQLite data/app.sqlite + HKDF 6 Domains)"]
    NextAPI -.->|Opt-in MANAGED_TASKS_ENABLED=true| TaskSvc["gpt-image-task-service (Bearer/HMAC Plane Isolation)"]

    DesktopRT --> RustProxy["Tauri 2.13 Rust Proxy (src-tauri/src/proxy/dispatch.rs + DNS Pinning)"]
    DesktopRT --> RustSec["Rust Native Security (secret_store Keyring + external_url + local_image Sandbox)"]

    Direct --> Providers["Upstream AI Providers & S3 (OpenAI / Gemini / Seedream / SenseNova / Anthropic / DashScope / S3)"]
    Protocols --> Providers
    RustProxy --> Providers
```

---

## 2. 安全纵深防线

v3.0 将安全边界前移到所有跨网络、跨进程、跨存储入口，形成四层纵深防护：

### 2.1 Web 服务端出口与 SSRF 网关

- **统一安全出站网关**：`src/lib/server/upstream-fetch.ts`（`safeServerFetch` / `createSafeServerFetch`）+ `src/lib/server-url-safety.ts`（基于 `node:net` `BlockList` 拦截全部 IPv4/IPv6 私有与保留段，含 `64:ff9b::/96`、`64:ff9b:1::/48`、`fe80::/10`、`fec0::/10`、`ff00::/8`、`2002::/16`、`2001:db8::/32`、`fc00::/7`、`::ffff:0:0/96`）。
- **抗 DNS Rebinding 与逐跳重定向**：请求前异步解析 DNS 并校验全部返回 IP，在连接期固定已校验 IP（IP Pinning），禁用自动跟随重定向，手动逐跳（最多 5 跳）复检协议、端口、内嵌凭据与解析 IP，并强制流式响应字节上限。
- **凭证与地址硬隔离**：`src/lib/server/proxy-credentials.ts` 严格切断客户端自定义 `baseUrl` 与服务端 `process.env.*_API_KEY` 的混用；先归并最终 `apiBaseUrl` 再统一过 `CLIENT_DIRECT_LINK_PRIORITY` 与 SSRF 校验，杜绝 Header 绕过。
- **反射/存储型 XSS 阻断**：Web 端彻底下线 `fs` 本地落盘及 `/api/history-assets`、`/api/image/[filename]`、`/api/image-delete` 三条路由，并拒绝 `/api/images` 的 `x_config_storage_mode=fs` 覆写；`/api/image-proxy` 与 `/api/video/download` 拒绝 `image/svg+xml`、下载第三方 `resultRemoteUrl` 时剥离 `endpoint.apiKey` 并附加 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: default-src 'none'; sandbox`；`google-gemini.ts` 对路径段 `model` 执行白名单校验与 `encodeURIComponent`。

### 2.2 Tauri / Rust 原生安全边界

- **逐跳 DNS Pinning 与流式限流**：`src-tauri/src/proxy/security.rs` 补齐全部 IPv6 保留段与 `[::1]` 方括号规范化，导出 `resolve_and_validate_url_target`；`remote_image.rs`（30MB 上限，拒绝 SVG）、`s3.rs`（100MB 上限）、`video.rs`（200MB 上限，第三方下载与跨源跳转剥离 `Authorization`）均启用 `Policy::none()` 手动逐跳重定向 + `ClientBuilder::resolve()`/`resolve_to_addrs()` + `.no_proxy()`；`gemini.rs` 对 `model` 做严格字符校验与 RFC 3986 编码；`video.rs` 全链路异步化彻底消除 `Handle::block_on` Tokio Panic。
- **OS Keyring 通用密钥存储（`src-tauri/src/secret_store.rs`）**：独立 Keyring 服务 `site.anzz.gptimageplayground.secret-store`（与 `account-session` 隔离），仅允许 `provider_api_key:*`、`s3_secret:*`、`proxy_credential:*` 命名空间白名单与 `__index__` 前缀清理；桌面端 `config-store.ts` 与 `sync/provider-config.ts` 写入 `localStorage` 前自动剥离敏感凭据，仅在内存水合，实现浏览器存储零明文密钥。
- **自研受校验外链打开（`src-tauri/src/external_url.rs`）**：完全取代 `tauri-plugin-opener`（同步清除上游 Linux `zbus 5` 中危传递漏洞，达成 `rust:audit` 0 漏洞 0 告警）；仅放行无内嵌凭据、无控制字符的 `http://`/`https://` URL，桌面直调原生打开机制、Android 走 JNI `Intent.ACTION_VIEW`。
- **IPC 本地目录沙箱与严格 CSP**：`src-tauri/src/proxy/local_image.rs` 不再信任前端传入任意绝对路径，仅放行 `$APPLOCALDATA/generated-images` 或 `$APPLOCALDATA/image-storage-policy.json` 持久化的用户显式授权目录，执行 `canonicalize()` 防符号链接逃逸与原子 `create_new(true)` 写入，并强制白名单图片扩展名（`png`/`jpg`/`jpeg`/`webp`/`gif`）；`src-tauri/tauri.conf.json` 启用严格 CSP。

### 2.3 服务端认证、6 域 HKDF 密钥隔离与托管服务隔离

- **管理后台与账户网关（C1 / H3）**：Better Auth `1.7.32` 强制 `disableSignUp: true`，收窄 `/api/auth/[...all]`，`bootstrapAdminOwner()` 通过内部安全路径初始化，`loginAdmin()` 严禁将原始会话令牌写入 `audit_logs.targetId`，收紧 `viewer` 最小权限；`request-origin.ts` / `admin-api.ts` / `account-api.ts` 采用静态可信 Origin 白名单（不再回写伪造 `X-Forwarded-Host`）；`security.ts` 限流器具备 TTL 过期与容量上限；`short-links.ts` 强制口令限流拦截并硬阻断违规内嵌密码。
- **旧鉴权与反调试归零（D3 / D6）**：彻底移除 `APP_PASSWORD` 29 文件裸 Hash 链路与 `disable-devtool` 依赖；客户端加密分享 `share-crypto.ts` 设置 `MAX_PBKDF2_ITERATIONS = 2_000_000`；灵感站 iframe 拒绝同源 URL 并锁定 `sandbox` + `referrerPolicy="no-referrer"`；`next.config.ts` 下发全套安全响应头，Umami 统计脚本严格校验 `https:` 并隔离出 `/admin`、`/account` 与桌面端。
- **HKDF 6 域密钥隔离（`src/lib/server/crypto-keys.ts`）**：统一使用 `crypto.hkdfSync('sha256', ...)` 与独立域盐派生 32 字节子密钥，彻底切断向 `ADMIN_BOOTSTRAP_SECRET` 或明文 `plain:` 降级，生产环境缺失或长度不足直接 Fail-Closed：
  - `account-secrets` · `managed-task-config` · `managed-task-execution` · `short-link-target` · `short-link-passphrase-pepper` · `short-link-visit-salt`
- **`gpt-image-task-service` 平面分离鉴权（C5）**：除 `/healthz` / `/health` 外全部强制 `Authorization: Bearer`（独立静态令牌 `crypto.timingSafeEqual` 比对或 `tsv1.*` HMAC-SHA256 角色签名），分离 `runtime`（`/v1/tasks/*`、`/v1/assets/*`）与 `admin` / `owner`（`/v1/admin/*`）权限，废除明文 `x-managed-task-admin-role` 与测试故障注入接口，主站对 `/api/managed-tasks/query|result` 实施归属校验并以 `MANAGED_TASKS_ENABLED=false` 默认隔离。

---

## 3. 配置、持久化与存储体系

### 3.1 `Config Schema v3` 与内存缓存 `configStore`

- **单一配置真相（`src/lib/config.ts` + `src/lib/config-migrations.ts`）**：`CONFIG_SCHEMA_VERSION = 3`，仅保留 `providerEndpoints`（端点凭证与协议）、`modelCatalog`（模型目录与自定义覆写）、`taskDefaults`（按任务能力映射到 `catalogEntryId`）以及按领域分组的行为偏好（`visionText` / `promptPolish` / `video` / `batch` / `runtime`），彻底清除 v1 平铺密钥与 v2 分离实例双写。
- **高性能缓存订阅（`src/lib/config-store.ts`）**：维护模块级 `cachedConfig` / `cachedRaw` 快照，通过 `useSyncExternalStore` + `storage`/自定义事件按需失效，消除重复 `JSON.parse` 与双重归一化；桌面构建通过 `NEXT_PUBLIC_DESKTOP_BUILD=1` 与运行时 `isTauriDesktop()` 准确求值。
- **Clean-Break 升级保护**：启动检测到旧键 `gpt-image-playground-config` 且不存在 `gip.v3.config` 时，将旧原始配置只读留存至 `gip.v3.config.legacyBackup`，初始化全新 `AppConfigV3` 并在工作台弹窗与设置页横幅提供一键导出旧配置 JSON 备份与清理入口。

### 3.2 `Storage Registry v3` 与浏览器 `ImageDB`

- **统一键空间（`src/lib/storage-registry.ts`）**：全部浏览器 `localStorage` / `sessionStorage` 键统一收口到 `gip.v3.*`（`config` / `sync` / `history` / `tasks` / `assets` / `workspaces` / `ui` / `cache` / `session`）。
- **IndexedDB 5 表真值（`src/lib/db.ts`）**：Dexie 数据库名为 `ImageDB`，准确注册全部 5 张表：`images`、`videoBlobs`、`videoJobs`、`assetLibraryItems`、`assetLibraryBlobs`。v3.0 中 Web 与桌面端视频资产统一落 `ImageDB.videoBlobs`（受控本地大视频目录落盘留待 v3.1）。
- **防漂移测试门禁（`src/lib/storage-registry.test.ts`）**：静态扫描 `src/` 所有非测试 Web Storage 访问并运行时反射比对 `ImageDB.tables`，任何未登记键或表即刻阻断 `npm test`。
- **热路径 `blobUrlStore`（`src/lib/blob-url-store.ts`）**：内置 LRU 上限（桌面 `200` / 移动端 `80`），淘汰前跳过活跃订阅者并及时 `URL.revokeObjectURL`；`loadBatch` 对本地命中项即时通知渲染，缺失项走有界 4 并发回源队列。

### 3.3 服务端 SQLite 与云同步 v3

- **SQLite 持久化迁移（`src/lib/server/db.ts` + `schema.ts`）**：未设 `ADMIN_DATABASE_PATH` 时默认落盘 `<cwd>/data/app.sqlite`（Docker 镜像默认 `/app/data/app.sqlite`），彻底脱离 `/tmp`；引入 `schema_migrations` 表执行幂等有序迁移，`/admin/settings` 通过 `src/lib/server/server-runtime-summary.ts` 集中展示数据库模式、Schema 版本、必填密钥就绪度与功能开关状态。
- **云同步 v3（`src/lib/sync/`）**：`MANIFEST_VERSION = 3`，仅支持内容寻址路径，移除 `legacy-device` 与旧鉴权头；`snapshot.ts` 的 `verifyManifestRoundtrip()` 强制断言同步清单中 `providerEndpoints[].apiKey`、`runtime.desktopProxyUrl` 均已脱敏为空；`config-export.ts` 覆盖 `token`/`cookie`/`credential` 与 URL 内嵌 `user:pass@` 脱敏。

---

## 4. 同构协议执行层与跨运行时契约

1. **同构协议适配器（`src/lib/protocols/` + `src/lib/video-providers/`）**：
   - `src/lib/protocols/{types,image-adapters,text-adapters}.ts` 统一 7 大文本与图像 `ExecutionProtocol`：`openai-images`、`gemini-generate-content`、`ark-images`、`sensenova-images`、`openai-responses`、`openai-chat-completions`、`anthropic-messages`。
   - `src/lib/video-providers/` 精简为 2 个真实可执行协议：`dashscope-video-generation`（阿里云 Wan）与 `openai-videos`（通用 `/v1/videos` 聚合网关）。
   - Web Proxy 与浏览器 Direct 共用 `executeImageProtocol` / `executeImageProtocolStream` / `executeTextCompletionProtocol` / `executeVisionTextProtocol` / `executeVisionTextProtocolStream`，仅注入不同 `fetcher`（服务端注入 `createSafeServerFetch`，浏览器直连注入原生 `fetch`）。
2. **统一 API Route 包装器（`src/lib/server/api-route.ts`）**：
   - `createApiRoute` 统一承担 Zod v4 校验、限流（429 + `Retry-After`）、直连策略检查、凭证与 SSRF 校验、`createServerLogger`（脱敏 `/root/`、`/srv/`、`/app/` 与 `sk-ant-`/`AIza` 并防循环引用）以及结构化错误码契约 `{ error: { code, message, params?, retryable? }, code }`（配合 `src/lib/api-error.ts` 由前端按当前语言渲染）。
3. **Rust 协议分发与唯一桌面桥接**：
   - `src-tauri/src/proxy/dispatch.rs` 定义与 TypeScript `SerializedEndpointPayload` 对齐的 `ProxyProtocol` 与 `ResolvedEndpointPayload`，统一驱动生图、流式生图、图生文、润色、批量规划与视频命令。
   - `src/lib/desktop-runtime.ts` 是全仓唯一允许导入 `@tauri-apps/*` 的业务模块（封装 `isTauriDesktop`、`invokeDesktopCommand`、`invokeDesktopStreamingCommand`、`openExternalUrl`、`convertDesktopFileSrc`、`desktopSecretStore*` 与授权目录命令）。

---

## 5. 八大核心模块目录边界

Phase 3 完成了全仓巨石模块的领域真拆分，所有核心入口文件均降至 `≤ 600` 行，并遵循单向依赖边界（`src/app/*` → `src/features/*` → `src/components/*` & `src/lib/*`，严禁 `src/components/*` 反向依赖 `src/features/workbench/page/*`）：

| 领域模块 | 入口门面（拆分后规模） | 内部子模块目录与职责划分 |
| --- | --- | --- |
| **1. 主工作台编排** | `src/features/workbench/page/workbench-page.tsx`（255 行） | `state/`（`useSyncExternalStore` 存储工厂、提交/批量纯函数）、`hooks/`（配置、表单偏好、输入媒体、历史、工作空间、提交队列、批量规划、URL 分享、Showcase、S3 同步）、`sections/`（视图与弹窗 Props 装配）、`page/workbench-shell.tsx` |
| **2. 系统设置中心** | `src/components/settings/settings-dialog-container.tsx`（114 行） | `src/components/settings/panels/`（声明式 `view-registry.tsx` 覆盖全部 9 个视图 + 草稿/目录/持久化/保存/IO Hook + 领域子面板） |
| **3. 编辑与参数表单** | `src/components/editing-form.tsx`（488 行） | `src/components/editing-form/`（模型状态、提示词草稿/浮层/润色、源图与 Canvas 蒙版 Hook + 独立参数面板与尺寸控件） |
| **4. 历史记录面板** | `src/components/history-panel.tsx`（350 行） | `src/components/history/`（状态 Hook、工具栏、云同步控件、虚拟化图片网格与卡片弹窗、视频区与详情弹窗、图生文列表与预览、批量移动弹窗） |
| **5. 素材灵感库** | `src/components/asset-library-drawer.tsx`（284 行） | `src/components/asset-library/`（资产库/灵感站 Hook、工具栏、网格/列表、批量操作、详情/删除弹窗、沙盒 iframe 抽屉） |
| **6. 后台专题管理** | `src/components/admin/showcase-admin-client.tsx`（173 行） | `src/components/admin/showcase/`（Admin API 与 NDJSON 导出、草稿纯函数、专题列表/编辑器/案例槽位/发布版本/素材与确认弹窗） |
| **7. 云同步引擎** | `src/lib/sync/sync-client.ts`（49 行门面） | `src/lib/sync/client/`（`types`、`s3-relay`、`transport`、`merge`、`blob-sync`、`upload-orchestrator`、`restore-orchestrator`）+ 顶层 `manifest` / `snapshot` / `provider-config` |
| **8. 账号会话网关** | `src/lib/server/account-session.ts`（58 行门面） | `src/lib/server/account-session/`（`types`、`cookies-and-helpers`、`shadow-and-tokens`、`session-store`、`auth-flows`、`external-auth`） |

---

## 6. 单一模型注册中心（`shared/model-specs.json` · Phase 5）

为彻底终结“新增模型联动 12–22 处文件、TS 与 Rust 双份硬编码易漂移”的历史结构，v3.0 在 Phase 5 建立跨语言共享的单一模型注册中心（详参 [V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./requirements/V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)）：

- **单一真相文件**：`shared/model-specs.json` 集中声明 `schemaVersion`、`defaults`（按任务域与厂商映射）、`models[]`（能力开关、尺寸策略、参考图限制、厂商扩展参数、禁用参数列表、动态 `pricing` 费率与 i18n 提示 key）、`discoveryRules[]`（统一远程发现启发式）以及 `geminiSizeMappings`（替代 TS/Rust 重复维护的 56 项映射表）。
- **双端零漂移消费**：
  - TypeScript 侧由 `src/lib/models/{types,registry,index}.ts`（配 Zod v4 校验与 `registry.test.ts`）统一提供别名解析、任务过滤、能力查询、费用计算与远程模型发现推断；
  - Rust 侧通过 `include_str!("../../shared/model-specs.json")` 在编译期嵌入，驱动 `openai.rs`、`openai_streaming.rs`、`gemini.rs`、`video.rs` 的参考图上限、尺寸映射与默认规格。
- **v3.0 已锁定默认模型基线（D1 / D2 / D5）**：
  - 图像：`gpt-image-2.6-sunburst`（全局默认，同族速选 `gpt-image-2.6-flare`）、`gemini-nano-banana-3`、`doubao-seedream-5-5-261028`（别名 `doubao-seedream-5-5` / `dola-seedream-5-5-261028`）、`sensenova-u1-fast`；
  - 图生文与提示词润色：`gpt-5.6-terra`（同族 `gpt-5.6-sol` / `gpt-5.6-luna`）、`claude-sonnet-5-6`（同族 `claude-opus-5-6` / `claude-haiku-5-5`）、Google 原生多模态 `gemini-4-neon`；
  - 视频生成（v3.0 范围）：阿里云 DashScope `wan3.0-video` + 通用 `/v1/videos` 聚合网关（Veo 3.1 / Seedance 2.5 排入 v3.1）；
  - 协议纠偏固化：Gemini 修正为 `generationConfig.imageConfig` 并禁用 7 项非法采样参数；GPT Image `2.5`/`2.6` 开放透明背景（`gpt-image-2` 保持 `false`）；Seedream 5.5 严格省略 `sequential_image_generation` 且限制 10 张参考图；DashScope 升级统一端点 `/api/v1/services/aigc/video-generation/video-synthesis` 并支持地域工作空间域名；SVG/GIF/Markup/99 层拆层完整 UI 归入 v3.1（协议层预留字段与 SVG `<img>` 沙盒护栏）。

---

## 7. 工程质量门禁与构建体系

| 门禁维度 | 对应配置 / 脚本 | 强制约束与执行时机 |
| --- | --- | --- |
| **CI 流水线** | `.github/workflows/quality.yml` | 监听 `master` 分支、PR 与周定时任务；Node `22`；并行执行 `web`（`secret-scan`、`audit:prod`、`typecheck`、`lint`、`test`、`build`、`build:desktop`）、`task-service`（`audit`、`typecheck`、`test`）与 `rust`（`rust:test`、`rust:clippy`、`rust:audit`）三 Job |
| **ESLint 静态门禁** | `eslint.config.mjs` | 禁止除 `src/lib/desktop-runtime.ts` 外导入 `@tauri-apps/*`；禁止 `src/components/**` 反向导入 `@/features/workbench/page/*`；Phase 3 收口后全开 React 19 全部 6 条 `react-hooks/*` 规则并实施 `max-lines: 600` 体积红线 |
| **类型与测试门禁** | `tsconfig.json` (`allowJs: false`) · `vitest` · `cargo test` | 覆盖 `i18n-audit.test.ts`（`src/{app,components,features}` 全目录 0 违例）、`storage-registry.test.ts`（防漂移）、`models/registry.test.ts`（单一注册中心契约）与全套安全/协议单测 |
| **非破坏桌面构建** | `scripts/build-desktop.mjs` · `scripts/clean.mjs` | 在隔离目录 `.next-desktop-stage/` 投影非服务端源码并执行静态导出，成功后原子替换 `out/`，中断或完成后自动清理，全程零修改 `src/app/`；`clean.mjs` 覆盖 `tsconfig.typecheck.tsbuildinfo` 与临时构建目录 |
| **容器与密钥扫描** | `Dockerfile` · `docker-compose.yml` · `scripts/secret-scan.mjs` | `node:22-alpine` 多阶段 `NEXT_STANDALONE_BUILD=1` 非 root 镜像（无构建期密钥 `ARG`），Compose 绑定 `127.0.0.1:14000:3000` 与 `./data:/app/data`；密钥扫描覆盖 OpenAI / Anthropic / Google / JWT / 私钥块 |
