---
title: GPT Image Playground v3.0 架构演进、技术债清理与工程规范重构方案
summary: 面向 v3.0 Clean-Break 大版本升级的系统性架构重构、兼容包袱清理、统一协议执行层、巨石组件真拆分、热路径性能修复、React 19/i18n/CI 门禁以及工程规范改版蓝图。
createdAt: 2026-12-27
status: proposed-v3-plan
baselineVersion: 2.15.13
---

# GPT Image Playground v3.0 架构演进、技术债清理与工程规范重构方案

> **关联 v3.0 升级文档簇**
> - 总纲与路线图：[V3_UPGRADE_MASTER_PLAN.md](./V3_UPGRADE_MASTER_PLAN.md)
> - 安全与依赖加固：[V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)
> - AI 模型生态与单一注册中心规范：[V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)
>
> **历史参考文档（将在 v3.0 归档或改版）**
> - [COMPATIBILITY_SUNSET_POLICY.md](./COMPATIBILITY_SUNSET_POLICY.md)
> - [STORAGE_REGISTRY.md](./STORAGE_REGISTRY.md)
> - [WORKBENCH_MODULARIZATION_REFACTOR_PLAN.md](./WORKBENCH_MODULARIZATION_REFACTOR_PLAN.md)
> - [PROJECT_HEALTH_REFACTOR_REQUIREMENTS.md](./PROJECT_HEALTH_REFACTOR_REQUIREMENTS.md)

---

## 1. 目标、Clean-Break 原则与核心跨审查裁决

### 1.1 核心前提（Clean-Break 窗口期）

当前项目（基线 `v2.15.13`，日期 `2026-12-27`）处于用户规模尚小的大版本跃迁窗口。用户明确要求：**v3.0 无需背负历史配置、旧存储键、旧协议与旧模型的向后兼容枷锁**；同时对于过去制定但已落后、形式主义或缺乏自动化门禁的工程规范（含 `AGENTS.md`），应一并审查更新。

本方案坚持以下架构铁律：

1. **先治本再接新模型**：必须先完成安全止血、去兼容瘦身、Config Schema v3、统一协议执行层与巨石组件真拆分，再在干净架构上接入 2026 年底最新一代模型体系（见 [V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)），绝不在 7,700 行巨石与旧四厂商硬编码上继续叠补丁。
2. **单一数据源（Single Source of Truth）**：配置仅保留 `providerEndpoints` + `modelCatalog` + `taskDefaults`；模型能力由共享注册表驱动；存储键由 `STORAGE_REGISTRY` 唯一声明并受单测守卫。
3. **协议驱动分发（Protocol-Driven Dispatch）**：Web 代理、浏览器直连、Tauri Rust 代理共享同一协议与错误码契约，彻底告别按四厂商硬编码分支。
4. **规范即代码（Policy as Gate）**：凡能用 ESLint、TypeScript、Vitest、Cargo、CI 强制拦截的约束，一律转化为机器门禁，不再依赖口头提醒。

### 1.2 核心架构裁决（跨审查统一基线）

为避免实施阶段出现规范冲突，本文与安全加固方案、模型规范对齐以下五项核心裁决：

| 议题 | v3.0 统一裁决 | 待确认点 / 备注 |
| --- | --- | --- |
| **a) `APP_PASSWORD` 历史鉴权** | **100% 删除旧 29 文件 122 处裸 Hash 链路**（`clientPasswordHash`、`x-app-password`、`?passwordHash=`、8 条 API Route + 2 个服务端 helper [`src/lib/video-route-helpers.ts:43-50`、`src/lib/server/managed-task-execution.ts:118-122`] 共 **10 处**非 timing-safe 手写 `sha256`、`src/lib/api-password.ts`、`src/app/api/auth-status/route.ts`）。 | **待用户最终拍板二选一**：① 完全归零（后台走 Better Auth、用户走 New API 账户或纯客户端直连）；② 如自托管个人/团队仍需轻量防盗刷门禁，则在干净代码上新建单一可选 `SITE_ACCESS_PASSWORD`（登录接口换发 `HttpOnly; Secure; SameSite=Lax` HMAC 签名 Cookie + 唯一 `requireAccessGate()` 守卫，零客户端 hash 存储）。 |
| **b) Web 端服务端磁盘模式（`fs`）** | **v3.0 Web 端默认彻底下线服务端本地磁盘存储模式（`fs`）**，删除 `/api/history-assets`、`/api/image/[filename]`、`/api/image-delete` 三条路由，并禁止 `src/app/api/images/route.ts:340, 357-380` 接受客户端 `x_config_storage_mode=fs` / `x-storage-mode: fs` 覆写。 | Web 端统一走 **IndexedDB + S3 云同步**；桌面/Android 端走**加固后的 Tauri 受控本地目录**（详见第 7 节与安全方案 C2）。若单机内网确有 `fs` 刚需，仅作为服务端默认关闭的 Opt-in 能力重做（强鉴权 + 随机文件名 + `sharp` 重编码 + `nosniff` + `CSP: default-src 'none'; sandbox`）。 |
| **c) `gpt-image-task-service` 与视频模块** | **分治收敛，不让半成品阻塞 v3.0 主干**：<br>• `gpt-image-task-service`：Phase 0 先完成安全止血（强制服务间鉴权、删明文角色头与测试崩溃接口、修 IDOR、清 8 个漏洞依赖），v3.0 默认以 `MANAGED_TASKS_ENABLED=false` 隐藏实验入口，持久化与真 Worker 留待 v3.1。<br>• **视频模块**：Phase 0 修复 C3 SSRF 与 Rust `video.rs` `Handle::block_on` panic；Phase 1 删除 11 个空壳 `placeholder-adapters.ts` 与已停服 Sora 官方预设；**v3.0 跑通 DashScope `wan3.0-video` + 通用 `/v1/videos` 聚合网关的 Web/Tauri 闭环**，Google Veo 3.1 / 字节 Seedance 2.5 列为 v3.1 增量适配器。 | 彻底终结“主类型树塞满空壳 placeholder 导致 UI 误导与维护膨胀”的问题。 |
| **d) `disable-devtool`** | **彻底移除** `disable-devtool` 生产依赖、`src/lib/disable-devtool.ts`、`src/components/disable-devtool-bootstrap.tsx`、`src/app/layout.tsx:87` 引用与 `.env.example:165-172`（同时消除文档写默认 `none` 而代码默认 `share` 的矛盾）。 | 对开源自托管工具无实质安全收益且干扰正常调试与浏览器扩展。 |
| **e) 工程规范同步改版** | 作为 **Phase 0 末 / Phase 1 首提交** 同步改版 `AGENTS.md`、`COMPATIBILITY_SUNSET_POLICY.md`、`RELEASE_PROCESS.md`、`eslint.config.mjs`、`tsconfig.json`、`.github/workflows/quality.yml`、`scripts/clean.mjs`。 | 解除旧规则对 Clean-Break 的制度掣肘，防止重构过程出现新债务回流。 |

---

## 2. 工程健康基线与代码热点画像（v2.15.13 实测）

### 2.1 自动化检查基线（2026-12-26 实测）

| 检查项 | 命令 | 状态 | 耗时 | 实测结果与发现 |
| --- | --- | --- | ---: | --- |
| TypeScript 检查 | `npm run typecheck` | PASS (`0`) | 10.91s | `tsconfig.typecheck.json` 0 错误（但 `tsconfig.json:9` 仍允许 `allowJs: true`，非测试 `src/` 含 55 处 `as unknown as`） |
| ESLint | `npm run lint` | PASS (`0`) | 22.92s | 0 error，**8 warnings**（4 处 `@next/next/no-location-assign-relative-destination`、4 处 unused vars）；`eslint.config.mjs:12-17` 关闭了 6 条 React 19 Hook 规则 |
| 单元测试 | `npm test` | PASS (`0`) | 4.90s | Vitest：138 测试文件，**1,184 passed** |
| 密钥扫描 | `npm run secret-scan` | PASS (`0`) | 0.28s | tracked 文件 0 命中（`.env.production` 在白名单内） |
| 生产依赖审计 | `npm run audit:prod` | **FAIL** | - | **14 漏洞（3 Critical / 3 High / 5 Moderate / 3 Low）**，`package.json:105-114` `overrides` 死锁了漏洞版本 `vite@6.4.3`、`sharp@^0.35.4`、`@better-auth/core@1.6.25` 等 |
| Rust 单元测试 | `npm run rust:test` | PASS (`0`) | 10.57s | 86 passed / 0 failed |
| Rust Clippy | `npm run rust:clippy` | PASS (`0`) | 5.50s | `-D warnings` 0 警告 |
| Rust 依赖审计 | `npm run rust:audit` | **FAIL (`1`)** | 3.98s | **28 vulnerabilities + 21 allowed warnings** |
| 任务服务测试 | `npm --prefix gpt-image-task-service test` | PASS (`0`) | 2.51s | 22 passed / 0 failed；缺少 `typecheck` 脚本且未接入主 CI |
| React 19 规则探测 | `npx eslint src --rule react-hooks/*:error` | 基线探测 | 22s | 若重开被关 6 条规则共 **161 处违规（58 文件）**：`set-state-in-effect` **117**、`preserve-manual-memoization` 21、`refs` 15、`purity` 5、`immutability` 2、`incompatible-library` 1 |

### 2.2 代码规模、API Route 治理度与巨石组件热点

全仓核心源码（`src/` + `src-tauri/src/` + `gpt-image-task-service/src/` + `scripts/`）总计约 **170,456 行**，含 `src/` 下 632 个 TS/TSX 文件（514 业务文件）、**117 个 API Route**、20 个 Rust 文件（5,442 行）。

- **API Route 治理失衡（117 个）**：仅 **47/117** 使用 Zod/Schema 校验，70 个手写 `formData`/`request.json()` 解析；**15/117** 仍含 `APP_PASSWORD` 逻辑（8 条 API Route + 2 个服务端 helper [`src/lib/video-route-helpers.ts:43-50`、`src/lib/server/managed-task-execution.ts:118-122`]，共 **10 处**非 timing-safe 手写 `sha256` 比较）；仅 **10/117** 接入 `createServerLogger`，`src/app/api/account/auth/password-reset/confirm/route.ts` 仍在直接调用 `console.*`。
- **巨石组件“换壳未拆骨”现状**：v2 Phase 2 仅将 `src/app/page.tsx`（7,211L -> 5L）和 `src/components/settings-dialog.tsx`（7,127L -> 1L）改为薄壳转发，内部状态池原封未动且继续膨胀：

| 热点文件 | 当前行数 | Hook / 状态密度 | 架构病灶 |
| --- | ---: | --- | --- |
| `src/features/workbench/page/workbench-page.tsx` | **7,758** | `state=107 / effect=46 / memo=30 / cb=151 / ref=33` | 较 Phase 0 基线再增 547 行；集中页面编排、同步、历史、分享、密码、桌面资产与任务流；占 React 19 违规 39 处；逃逸 `i18n-audit` 含 190 行硬编码中文 |
| `src/components/settings/settings-dialog-container.tsx` | **7,188** | `state=111 / effect=9 / memo=26 / cb=44 / ref=4` | 111 个 state 共享同一组件池，混杂 10+ 设置域与双写逻辑 |
| `src/lib/i18n/messages.ts` | **6,095** | 2,782 双语 key | **969 个（34.8%）为机器生成无语义 `phase4b.*` key**，单文件过胖 |
| `src/components/editing-form.tsx` | **4,579** | `state=36 / effect=26 / memo=31 / cb=73 / ref=23` | 较 Phase 0 再增 157 行；生图/修图/蒙版/图生文/视频/润色/斜杠命令混写 |
| `src/components/admin/showcase-admin-client.tsx` | **3,096** | `state=20 / effect=2` | 后台专题管理单文件表单、列表、发布与素材选择耦合 |
| `src/lib/sync/sync-client.ts` | **2,758** | 仅 S3 协议 | S3 直连/服务端/桌面代理、快照 diff、tombstone、Blob 恢复与历史合并揉在单文件 |
| `src/components/history-panel.tsx` | **2,392** | `state=25 / effect=6 / cb=30` | 图片/图生文/视频三套历史 UI、批量选择/移动与云同步操作耦合 |
| `src/components/asset-library-drawer.tsx` | **2,372** | `state=36 / effect=9 / cb=29` | 资产库抽屉与业务 CRUD 全量内联 |
| `src/lib/provider-model-catalog.ts` | **2,304** | 62 处 `legacy` 标识 | 承担三代配置互推、20 种协议建模与默认模型推导 |
| `src/lib/taskExecutor.ts` | **2,067** | 硬编码四厂商字段 | 混杂 Web Proxy / Direct / Rust Proxy / 托管任务 / SSE / 历史落库 |
| `src/components/creative-resource-workspace-panel.tsx` | **1,888** | `state=27 / effect=9` | 停靠工作区与资源库混合 |
| `src/lib/i18n/legacy-text.ts` | **1,728** | **0 生产引用** | Phase 4b 移除桥接层后的彻底死代码 |
| `src/lib/server/account-session.ts` | **1,549** | 账号网关核心 | 会话、OAuth、Passkey、Token 签发与刷新耦合 |
| `src-tauri/src/proxy/vision_text.rs` / `openai.rs` / `gemini.rs` | 819 / 716 / 687 | Rust 代理最大三模块 | 与 Web 端各维护一套模型校验与协议组装，易漂移 |

---

## 3. Clean-Break 可果断删除的兼容包袱与死代码清单

利用 v3.0 无需向后兼容的窗口，以下历史债务应一次性彻底清理，预计直接**净减 6,500+ 行冗余代码**，显著压缩回归面：

| 清理类别 | 清理目标 | 涉及文件 / 存储键 / 路由（精确锚点） | 预计清理收益 |
| --- | --- | --- | --- |
| **彻底死代码** | 旧 DOM 翻译字典及单测 | `src/lib/i18n/legacy-text.ts`（1,728L）、`src/lib/i18n/legacy-text.test.ts` | -1,800+ 行，零业务风险 |
| **彻底死代码** | 已废弃独立生图表单 | `src/components/generation-form.tsx`（932L，0 生产引用、0 测试引用） | -932 行，清理 27 处 `phase4b.*` 噪音 |
| **彻底死代码** | 已下线 142 部署脚本 | `scripts/deploy.sh`（22KB，142 节点已永久停用） | 消除误部署风险 |
| **一/二代配置兼容** | 平铺密钥 + 旧分离实例 + v1->v2 迁移管线 | • `src/lib/config.ts` 中 8 个平铺字段（`openaiApiKey`/`openaiApiBaseUrl`/`geminiApiKey`/`geminiApiBaseUrl`/`sensenovaApiKey`/`sensenovaApiBaseUrl`/`seedreamApiKey`/`seedreamApiBaseUrl`）及二代字段（`providerInstances`/`selectedProviderInstanceId`/`customImageModels`/`visionTextProviderInstances`/`selectedVisionTextProviderInstanceId`/`visionTextModelId`/`visionTextApiCompatibility`/`customPolishPrompts`）<br>• 删除 `src/lib/provider-instances.ts`（309L）、`src/lib/provider-instances.test.ts`、`src/lib/vision-text-provider-instances.ts`、`src/lib/config-migrations.ts` 旧迁移、`src/lib/project-health-regression-fixtures.ts` 旧 v1 夹具<br>• 清理 `src/lib/provider-model-catalog.ts` 中 62 处 `legacy*` / `LegacyUnifiedConfig` | 彻底终结三代配置互推，`provider-model-catalog.ts` 瘦身 >50%，消除双写与双重归一化 |
| **废弃密码裸 Hash 链路** | `APP_PASSWORD` 与 `clientPasswordHash` | 29 文件 122 处引用（含 `workbench-page.tsx` 50 处、`src/lib/api-password.ts`、`src/app/api/auth-status/route.ts`、15 条 API Route 与 2 个服务端 helper [`src/lib/video-route-helpers.ts:43-50`、`src/lib/server/managed-task-execution.ts:118-122`] 共 **10 处**非 timing-safe 手写 `sha256`、`localStorage['clientPasswordHash']`、`src/lib/s3-server.ts:33-34`） | 消除不完整密码边界与长期客户端明文 hash 风险；按 §1.2 拍板归零或替换为单一 Cookie 门禁 |
| **Web 服务端本地盘（`fs`）** | 服务端 `generated-images/` 落盘路由与覆盖参数 | 删除 `src/app/api/history-assets/route.ts`（`L63-91`）、`src/app/api/image/[filename]/route.ts`（`L11-39`）、`src/app/api/image-delete/route.ts`（`L34-80`）；移除 `src/app/api/images/route.ts:340, 357-380` 的客户端 `x_config_storage_mode=fs` 覆写及服务端写盘逻辑 | 根除 C2 未认证存储型 XSS 与任意删文件风险，Web 状态彻底无状态化 |
| **旧版环境变量广告层** | 头部广告环境变量 fallback 兼容体系 | `src/lib/ad-config.ts`、`src/lib/ad-config.test.ts`、`src/components/promo-legacy-adapter.tsx`、`src/components/generation-header-ad.tsx`、`src/lib/server/promo/public.ts` 中 `buildLegacyPlacement` 及 `source: 'legacy'`、`src/app/admin/(shell)/settings/page.tsx` 旧提示 | 展示位统一归口后台 Promo 系统，减少 4 个冗余文件与 fallback 分支 |
| **假视频占位与停服预设** | 11 个空壳视频适配器 + 停服 Sora 官方预设 | `src/lib/video-providers/placeholder-adapters.ts`（104L）、`src/lib/provider-model-catalog.ts` 中无实现的视频协议占位项与 `grok-imagine-video` 硬编码占位；`src/lib/video-providers/openai-videos.ts` 降级为通用 `/v1/videos` 网关适配器 | 消除误导性 UI 与无效分支，类型树只声明可运行协议 |
| **双版本存储键与旧同步路径** | 遗留 `localStorage` 键名与非内容寻址 S3 路径 | 删除 `gpt-image-playground-showcase-catalog-v1`（仅保留单一 v3 契约）、`openaiImageHistory` 旧键、`imageGenSkipDeleteConfirm` 散装键；`src/lib/sync/manifest.ts` / `snapshot.ts` / `sync-client.ts` 删除旧 `/images/{filename}` 路径与 `legacy-device` 兼容；删除 `src/lib/providers/google-gemini.ts:75-80` 的 `GEMINI_LEGACY_IMAGE_CONFIG_BY_SIZE` | 存储与同步逻辑彻底收敛，杜绝键名分裂与旧路径兜底 |
| **合并冗余配置路由** | 独立 `/api/config` 与散装 `x_config_*` 字段 | 将 `src/app/api/config/route.ts` 所需最小公开状态并入 `/api/public-runtime-config`；删除 `/api/images` 中 4 组独立厂商 `x_config_*` header/formData 解析 | 统一公开配置与执行请求契约 |
| **反调试依赖** | `disable-devtool` 整套模块 | `package.json` 移除 `disable-devtool`；删除 `src/lib/disable-devtool.ts`、`src/lib/disable-devtool.test.ts`、`src/components/disable-devtool-bootstrap.tsx`、移除 `src/app/layout.tsx:87` 与 `.env.example:165-172` | 移除无效安全错觉与前端兼容副作用 |

---

## 4. Config Schema v3 与 Storage Registry v3 规范

### 4.1 Config Schema v3：终结三代叠罗汉

当前 `src/lib/config.ts:132-275` 同时并存第一代平铺字段、第二代分离实例和第三代目录字段，且 `loadConfig()` 在调用 `migrateConfigToCurrent()` 后**重复执行了 5 个重型归一化函数两遍**，每次 `getConfigValue()` 又重跑一次完整 `localStorage` 读取与解析。

#### v3 目标 Schema（`CONFIG_SCHEMA_VERSION = 3`）

```ts
export const CONFIG_SCHEMA_VERSION = 3 as const;

export interface AppConfigV3 {
    schemaVersion: typeof CONFIG_SCHEMA_VERSION;
    appLanguage: AppLanguage;

    // 唯一供应商与模型数据源（彻底移除 8 个平铺密钥、providerInstances、customImageModels、visionTextProviderInstances）
    providerEndpoints: ProviderEndpoint[];
    modelCatalog: ModelCatalogEntry[];
    taskDefaults: Partial<Record<ModelTaskCapability, string>>; // catalogEntryId 映射

    // 按任务域分组的纯行为偏好（不重复存放模型/端点凭证）
    visionText: {
        taskType: VisionTextTaskType;
        detail: VisionTextDetail;
        responseFormat: VisionTextResponseFormat;
        streamingEnabled: boolean;
        structuredOutputEnabled: boolean;
        maxOutputTokens: number;
        systemPrompt: string;
        historyEnabled: boolean;
    };
    promptPolish: {
        presetId: string;
        systemPrompt: string;
        thinkingEnabled: boolean;
        thinkingEffort: string;
        thinkingEffortFormat: PromptPolishThinkingEffortFormat;
        customPrompts: StoredCustomPolishPrompt[];
        pickerOrder: PolishPickerToken[];
    };
    video: {
        taskDefaults: VideoTaskDefaults;
        syncOptions: VideoSyncOptions;
    };
    batch: BatchFeatureConfig;

    // 运行时与工作台偏好
    runtime: {
        connectionMode: 'proxy' | 'direct';
        maxConcurrentTasks: number;
        promptHistoryLimit: number;
        hiddenPromptToolbarButtons: PromptToolbarButtonId[];
        // 仅桌面端有效：本地目录由 Rust 受控配置持久化，前端只存模式标记
        desktopStorageMode: 'indexeddb' | 'fs';
        desktopProxyMode: DesktopProxyMode;
        desktopProxyUrl: string;
        desktopPublicServiceMode: DesktopPromoServiceMode;
        desktopPublicServiceUrl: string;
        desktopDebugMode: boolean;
    };
}
```

#### Clean-Break 升级处理（无历史迁移代码）

- 取消 `config-migrations.ts` 中 v1/v2 字段推演代码，改为极简 `parseAppConfigV3(raw: unknown)`（基于 Zod v4 校验 + 安全默认值补齐）。
- **版本检测与用户保护**：当启动检测到旧存储键 `gpt-image-playground-config`（`schemaVersion < 3`）而尚未初始化 `gip.v3.config` 时：
  1. 保留旧原始 JSON 快照 1 份供用户在设置弹窗中一键「导出旧配置 JSON 备份」；
  2. 初始化全新干净的 `AppConfigV3` 写入 `gip.v3.config`，展示一次性升级提示条（可关闭并清除旧键）。
- **引入内存缓存 Store（`src/lib/config-store.ts`）**：
  - 使用模块级缓存快照 + `storage` / 自定义事件失效 + `useSyncExternalStore` 订阅，**消除每次 `getConfigValue()` 重复 `JSON.parse` 与双重归一化**。
- **修复 `DESKTOP_BUILD` 客户端失效 Bug（`src/lib/config.ts:117`）**：
  - 原 `const isDesktopBuild = process.env.DESKTOP_BUILD === '1'` 缺少 `NEXT_PUBLIC_` 前缀且未在 `next.config.ts` 中声明，在客户端 bundle 中恒为 `false`，导致桌面包默认 `desktopPromoServiceMode` 失效。
  - v3 改为：**构建期**在 `next.config.ts` 显式注入 `env: { NEXT_PUBLIC_DESKTOP_BUILD: isDesktop ? '1' : '0' }`，**运行期**在计算默认配置时优先基于 `isTauriDesktop()` 动态求值。

### 4.2 Storage Registry v3：修正漂移并建立防漂移门禁

实测发现 `src/lib/storage-registry.ts:218-241` 存在严重漂移：
- 将 Dexie 库名错写为 `ImageHistoryDB.images` / `ImageHistoryDB.videos`，实际 `src/lib/db.ts:74` 库名为 **`ImageDB`**；
- 漏记 3 张 IndexedDB 表：`videoJobs`、`assetLibraryItems`、`assetLibraryBlobs`；
- 漏记 **10+ 个实际在用的 `localStorage` 键**（`imageGenSkipDeleteConfirm`、`gpt-image-playground-managed-task-records-v1`、`gpt-image-playground-managed-task-app-instance-id`、`gpt-image-playground-inspiration-sites-v1`、`gpt-image-playground-hidden-example-history-v1`、`gpt-image-playground-floating-feature-menu-position-v1`、`gpt-image-playground-pinned-prompt-template-categories`、`gpt-image-playground-showcase-catalog-v1/v2`、`gpt-image-playground-showcase-analytics-queue-v1`、`gpt-image-playground-showcase-impressions-v2`、`theme`）。

#### v3 统一命名空间与登记规范

1. 所有 v3 `localStorage` 键统一收敛至 `gip.v3.<group>.<name>` 命名空间（例如 `gip.v3.config`、`gip.v3.sync.config`、`gip.v3.sync.deviceId`、`gip.v3.history.images`、`gip.v3.history.prompts`、`gip.v3.history.visionText`、`gip.v3.history.video`、`gip.v3.workspaces`、`gip.v3.assets.templates`、`gip.v3.assets.categories`、`gip.v3.ui.formOptions`、`gip.v3.ui.layout`、`gip.v3.ui.skipDeleteConfirm`、`gip.v3.ui.drafts.*`、`gip.v3.showcase.catalog` 等），删除 `clientPasswordHash` 与双版本旧键。
2. `STORAGE_REGISTRY` 准确登记 `ImageDB` 全部 5 张表（`images`、`videoBlobs`、`videoJobs`、`assetLibraryItems`、`assetLibraryBlobs`）及桌面受控文件系统目录。
3. **新增自动化防漂移测试（`src/lib/storage-registry.test.ts`）**：
   - 静态扫描 `src/` 中所有 `localStorage`/`sessionStorage` 键常量，断言 **100% 必须命中 `STORAGE_REGISTRY` 的 `key` 或通配模式**；
   - 反射比对 `ImageDB.tables` 列表与 `STORAGE_REGISTRY` 中 `medium === 'indexedDB'` 条目完全一致。
   - 任何新增本地存储未登记直接导致 `npm test` 失败。

---

## 5. 统一协议执行层（Protocol-Driven Dispatch）设计

### 5.1 现存架构阻塞点

目前生图链路仍被旧四厂商模型死锁：
- `src/lib/taskExecutor.ts:86-96` 与 `src/hooks/useTaskManager.ts:68-80` 仍在透传 `apiKey` / `apiBaseUrl` / `geminiApiKey` / `geminiApiBaseUrl` / `sensenovaApiKey` / `sensenovaApiBaseUrl` / `seedreamApiKey` / `seedreamApiBaseUrl` 8 个散装字段；
- `src/app/api/images/route.ts:147-187,336-354,421-451` 按 4 套独立函数提取 header/formData，且全线缺失 `validatePublicHttpBaseUrl`；
- `src-tauri/src/proxy/commands.rs:64-73` 仍把 `ProxyProvider` 写死为 `Openai | Google | Sensenova | Seedream` 四个枚举。

此结构导致每接入一个新模型或新协议（如 `gpt-image-2.6`、`gemini-nano-banana-3`、`doubao-seedream-5-5-261028`、FLUX/Qwen/Grok 或原生 Gemini 多模态），都需要跨前端、Web Route、Rust Proxy 修改 12–22 个文件。

### 5.2 v3 统一协议执行契约

对接 [V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) 的 `shared/model-specs.json` 单一注册表，建立自上而下的统一执行分层：

```mermaid
flowchart TD
    UI["Workbench Form / Task Manager"] --> Resolver["Capability & Endpoint Resolver (AppConfigV3 + shared/model-specs.json)"]
    Resolver --> Req["UnifiedExecutionRequest (endpoint / modelId / capability / params / files)"]
    Req --> Transport{"Runtime & ConnectionMode"}
    Transport -->|Web Proxy| WebAPI["Next.js /api/v3/execute/* (apiRoute Wrapper + Zod + safeFetch)"]
    Transport -->|Browser Direct| Direct["Direct Protocol Adapters (src/lib/protocols/*)"]
    Transport -->|Tauri Desktop / Android| RustIPC["Tauri invokeDesktopCommand (src-tauri/src/proxy/dispatch.rs)"]
    WebAPI --> SharedAdapters["Shared Protocol Adapters (openai-images / gemini-generate-content / openai-responses / anthropic-messages / dashscope-video / openai-videos)"]
    Direct --> SharedAdapters
    RustIPC --> RustAdapters["Rust Protocol Adapters (shared/model-specs.json)"]
```

#### 核心设计要点

1. **统一端点描述符**：前端提交任务时，只从 `AppConfigV3.providerEndpoints` + `modelCatalog` 解析出单一 `ResolvedEndpoint`：
   ```ts
   type ResolvedExecutionTarget = {
       endpointId: string;
       source: 'external-local' | 'account-managed';
       provider: ProviderKind;
       protocol: ProviderProtocol; // 如 'openai-images' | 'gemini-generate-content' | 'ark-images' | 'openai-responses' | 'anthropic-messages' | 'dashscope-video-generation' | 'openai-videos'
       apiBaseUrl: string;
       apiKey: string;
       rawModelId: string;
       capability: ModelTaskCapability;
   };
   ```
   彻底删除 `TaskExecutionParams` 和 `ImageSubmitParams` 中 8 个旧厂商散装密钥/URL 字段。
2. **协议适配器注册表（Protocol Registry）**：
   - 将图像（generate/edit/mask/stream）、图生文、提示词润色、批量规划、视频（submit/poll/download/cancel）全部抽象为按 `ProviderProtocol` 注册的适配器接口；
   - Web API Route 与客户端直连复用同一套 `src/lib/protocols/<protocol>.ts` 请求构造与响应解析纯函数，仅注入不同的 `fetcher`（Web 端注入带 DNS/IPv6/重定向防护的 `safeServerFetch`，浏览器直连注入标准 `fetch`）；
   - Tauri Rust 侧将 `ProxyProvider` 升级为按 `protocol` 字符串分发的 `src-tauri/src/proxy/dispatch.rs`，并通过 `include_str!("../../shared/model-specs.json")` 共享模型能力元数据，彻底消灭 TS/Rust 两端规则漂移。
3. **统一 API Route 中间件 Wrapper（`src/lib/server/api-route.ts`）**：
   - 解决当前 117 个 Route 中 70 个缺 Zod 校验、107 个缺 `createServerLogger`、多处 SSRF 漏网的问题；
   - 提供声明式包装器 `createApiRoute({ schema, auth, rateLimit, directLinkCheck, loggerScope, handler })`：
     - 自动 Zod v4 解析（支持 JSON 与 Multipart FormData）；
     - 统一 SSRF 守卫：所有用户传入的 `endpoint.apiBaseUrl` 及重定向目标均通过统一 `safeServerFetch`（含异步 DNS 解析 + 完整 IPv4/IPv6 私网段拦截 + 禁止自定义 `baseUrl` 时回退拼接 `process.env.*_API_KEY`，详见安全方案 C4/H1）；
     - 统一结构化错误契约：`{ error: { code: ApiErrorCode, message: string, params?: Record<string, string | number>, retryable?: boolean } }`，前端按 `code` 走 i18n 本地化渲染，终结后端硬编码中文。
4. **半成品子系统收敛边界**：
   - **视频模块**：删除 `src/lib/video-providers/placeholder-adapters.ts`（11 个空壳）；修复 `src-tauri/src/proxy/video.rs:111-178`（将 `validate_endpoint` 改为 `async fn`，消除 Tokio `Handle::block_on` 必发 panic）并补齐 `dashscope-video-generation` + 通用 `openai-videos` 两条真实 Rust 代理实现；桌面端视频资产统一落 IndexedDB（移除调用不存在命令 `save_local_video` 的失效代码 `src/lib/video-asset-store.ts:74-84`）。
   - **`gpt-image-task-service`**：Phase 0 修复全部安全漏洞（C5 + IDOR + 8 依赖漏洞）后，主站通过 `MANAGED_TASKS_ENABLED`（默认 `false`）门控隔离实验入口，保留独立包可测性并接入 CI，v3.1 再规划 SQLite/Postgres 持久化与真 Worker 替换 `runMockTask`。

---

## 6. 巨石组件真拆分目标、状态架构与目录规划

### 6.1 破除“换壳式重构”反模式

Phase 2 的教训已充分验证：仅仅把 7,000 行代码搬进新文件名，或把 100 个 props 打包透传，既不能降低认知负荷也无法消除级联重渲染。v3.0 拆分必须执行**三项硬约束**：

1. **状态所有权下沉**：先拆领域 Hook / 外部 Store，再拆视图组件；禁止在顶层页面组件持有 100+ `useState`。
2. **文件行数硬红线**：通过 ESLint `max-lines`（排除空行与注释）强制约束——普通展示/交互组件 `<= 400` 行，容器/控制器模块 `<= 600` 行，纯业务引擎/Adapter `<= 500` 行。
3. **单向依赖边界**：`app/*` -> `features/*` -> `components/ui/*` & `lib/*`；禁止 `components/*` 反向引用 `features/workbench/page/*`。

### 6.2 六大巨石模块真拆分蓝图

#### A. 主工作台：`src/features/workbench/page/workbench-page.tsx`（7,758L -> 容器 < 350L）

```text
src/features/workbench/
  page/
    workbench-page.tsx              # <= 350L：Provider 组合与顶层生命周期装配
    workbench-shell.tsx             # 布局骨架（保留并补齐剩余 3 处 i18n）
  stores/
    workbench-history-store.ts      # 图片/图生文/视频历史状态、删除、筛选、工作区归属
    workbench-sync-store.ts         # S3 配置状态、自动同步防抖队列、上传/恢复确认流
    workbench-selection-store.ts    # 多选模式、批量下载/移动/删除状态
  hooks/
    use-url-share-bootstrap.ts      # URL 参数解析、安全分享解锁、共享配置导入、自动启动
    use-workbench-submission.ts     # 生图/修图/图生文/视频统一提交、剪贴板粘贴、托管任务恢复
    use-workbench-desktop-assets.ts # Tauri 本地图片读取/保存/下载/拖拽桥接
    use-workspace-layout.ts         # 响应式分屏、停靠面板与快捷键绑定
  components/
    workbench-header.tsx
    workbench-dialogs.tsx
    sync-confirmation-dialog.tsx    # 补齐 11 处硬编码中文 i18n
    batch-delete-dialogs.tsx        # 补齐 15 处硬编码中文 i18n
```

#### B. 设置中心：`src/components/settings/settings-dialog-container.tsx`（7,188L -> 外壳 < 300L）

采用 **Settings Draft Context + 声明式 View Registry**，每个子页面独立管理自身局部交互态，仅在保存/放弃时与 `AppConfigV3` 草稿交互：

```text
src/components/settings/
  settings-dialog.tsx               # <= 300L：Dialog 外壳、导航栈、Dirty 检查与保存/放弃
  settings-draft-context.tsx        # ConfigV3 草稿上下文与分段更新器
  settings-view-registry.ts         # 视图元数据、标题/描述 i18n key、桌面可见性守卫
  views/
    general-view.tsx                # 语言、主题、并发数、工具栏显示
    endpoints-view.tsx              # 统一 ProviderEndpoint 管理与连通性测试
    model-catalog-view.tsx          # 模型发现、能力展示、自定义模型与任务默认绑定
    prompt-polish-view.tsx          # 润色提示词、预设排序与思考强度
    vision-text-view.tsx            # 图生文默认参数
    video-settings-view.tsx         # 视频默认参数与同步策略
    batch-settings-view.tsx         # 批量规划配置
    cloud-sync-view.tsx             # S3 配置、自动同步范围与导入导出
    desktop-runtime-view.tsx        # Tauri 代理、公共服务源、受控存储目录、更新检查
    storage-reset-view.tsx          # 基于 Storage Registry v3 的分区备份与清理（含旧 v2 导出）
```

#### C. 编辑表单：`src/components/editing-form.tsx`（4,579L -> 容器 < 400L）

```text
src/components/editing-form/
  editing-form.tsx                  # <= 400L：模式切换与提交装配
  editing-form.types.ts
  hooks/
    use-prompt-draft.ts
    use-prompt-polish.ts
    use-slash-command.ts
    use-model-capabilities.ts       # 直接消费 shared/model-specs.json 能力声明
  sections/
    prompt-editor-section.tsx       # 文本框、草稿恢复条、模板/历史入口
    prompt-toolbar.tsx              # 清空/润色/批量/图生文/视频/分享/高级设置按钮
    source-images-section.tsx       # 源图上传、拖拽排序、引用上限校验提示
    mask-editor-section.tsx         # 蒙版上传/绘制与状态管理
    advanced-options-dialog.tsx     # 弹窗外壳
    image-advanced-options.tsx      # 尺寸（复用 size-controls.tsx）、质量、复杂度、透明背景、输出格式、压缩
    vision-text-options.tsx
    video-options.tsx
    provider-options-editor.tsx     # 高级 JSON 参数校验器
```

#### D. 其余 4 个超 2,000 行大模块

- **`src/components/history-panel.tsx`（2,392L）**：按标签页拆分为 `history-panel.tsx`（外壳与顶部工具栏 <= 350L）、`image-history-grid.tsx`（虚拟滚动网格）、`video-history-grid.tsx`（抽离 `VideoHistoryCard` 与详情弹窗）、`history-sync-menu.tsx`（同步操作与时间范围弹窗）；`vision-text-history-*` 继续独立。
- **`src/lib/sync/sync-client.ts`（2,758L）**：拆分为 `s3-transport.ts`（直连 / Web 中转 / Tauri Rust 传输）、`snapshot-planner.ts`（本地/远端 diff、tombstone 与冲突合并纯函数，可 100% 单测）、`blob-transfer.ts`（有界并发上传/恢复与内容寻址校验）、`sync-orchestrator.ts`（对外统一入口）。
- **`src/components/asset-library-drawer.tsx`（2,372L）与 `creative-resource-workspace-panel.tsx`（1,888L）**：抽离共享 `useAssetLibraryActions` Hook 与 `AssetCard` / `AssetFilterBar` / `AssetUploadDialog` 叶子组件，消除两处界面重复逻辑。
- **`src/components/admin/showcase-admin-client.tsx`（3,096L）**：拆为 `showcase-topic-list.tsx`、`showcase-topic-editor.tsx`、`showcase-case-editor.tsx`、`showcase-asset-picker.tsx`。

---

## 7. 热路径性能、稳定性与跨运行时工程改造

### 7.1 `blobUrlStore` LRU 内存治理与并发回源（`src/lib/blob-url-store.ts`）

- **现状缺陷**：`cache: Map<string, string>`（`L10`）无容量上限，大历史浏览时所有 `URL.createObjectURL(blob)` 常驻内存直至刷新，移动端 WebView/Safari 极易 OOM；`loadBatch()`（`L115-122`）对未命中 IndexedDB 的项在 `for` 循环中**串行 `await this.fallbackLoader(filename)`**，慢速网络下阻塞整批 32 张渲染。
- **v3 改造方案**：
  1. 为 `cache` 引入 LRU 顺序维护（命中即移至队尾）与环境自适应容量上限（桌面 `MAX_CACHED_BLOB_URLS = 200`，移动端/触屏 `80`）；
  2. 淘汰策略：**仅淘汰 `subscribers.get(key)?.size === 0`（当前视口未挂载）的最旧条目**，并立即调用 `URL.revokeObjectURL(url)` 释放底层内存；
  3. `loadBatch()` 将 IndexedDB 命中项立即通知渲染，未命中项交给独立的有界并发回源队列（`FALLBACK_CONCURRENCY = 4`），避免单张远程图拖慢整批本地缩略图。

### 7.2 桌面构建非破坏化与 Tauri 运行时边界收敛

- **禁止原地移动源码（`scripts/build-desktop.mjs:52-67`）**：
  - 现状在构建时将 `src/app/{api,admin,s,user,oauth}` 5 个目录 `rename` 移至 `.desktop-build-api-backup`（中断即污染源码树，且 `if (!entry.isDirectory()) continue` 会漏移顶层文件）。
  - **v3 改造**：采用独立的临时构建投影目录（如 `.desktop-build-stage/`，使用硬链接/符号链接映射源码与依赖，并只包含静态导出白名单路由 `/`、`/topics`、`/account/*` 等）执行 `next build`，或通过 Next 独立 `src/desktop-app/` 入口装配；**绝对不再修改或重命名 `src/app/` 原目录**，任何中断下 `git status --short` 保持零残留。
- **100% 收敛 `@tauri-apps/*` 导入**：
  - 在 `src/lib/desktop-runtime.ts` 新增 `convertDesktopFileSrc(filePath: string): Promise<string>`（或同步初始化后的安全包装器），替换 `src/features/workbench/page/workbench-page.tsx:253`、`src/features/workbench/utils/image-files.ts`、`src/components/history-panel.tsx:41`、`src/components/history/history-image-card.tsx` 中的 4 处直导 `@tauri-apps/api/core`。
  - 通过 ESLint `no-restricted-imports` 强制锁定。
- **Tauri 本地存储沙箱化与安全配置对齐**（联动安全方案 H2）：
  - `src-tauri/src/proxy/local_image.rs:27-42` 与 `commands.rs:268-395` 不再信任前端传入任意 `custom_storage_path`，改为 Rust 侧维护经系统目录选择器授权的唯一存储根目录，且校验 canonical path 前缀与允许的图像扩展名；
  - `src-tauri/tauri.conf.json:23` 启用最小可用 CSP；`src-tauri/capabilities/default.json:11-18` 移除 `url: "*"`，外链统一经 Rust 命令校验 `http/https` 后打开；
  - `src-tauri/src/proxy/s3.rs:11-18,79-114` 补齐 `validate_url_domain` SSRF 校验与 `s3::get` 最大字节限制（如 100MB）。

### 7.3 服务端持久化、脱敏、限流与同步完整性修复

| 模块与行号 | 缺陷实锤 | v3 改造方案 |
| --- | --- | --- |
| `src/lib/server/db.ts:16-17,581-636` | 默认 SQLite 落盘 `/tmp/gpt-image-playground/promo-admin.sqlite`（重启丢库）；无 `schema_migrations` 表，靠 19 条 `ALTER TABLE` + catch 吞错维护 | 默认路径改为 `<cwd>/data/app.sqlite`（加入 `.gitignore` 并保留 `ADMIN_DATABASE_PATH` 覆盖）；引入 `schema_migrations(id, checksum, applied_at)` 版本表与幂等顺序迁移器，v3 固化全新基线脚本 |
| `src/lib/server/security.ts:8,32-50` | `rateLimitStore = new Map()` 只增不删，长期运行或遭多 IP 扫描存在无界内存泄漏 | 增加最大桶数上限（如 `10_000`）与惰性+定时（每 60s）过期淘汰，淘汰最旧条目防止 OOM |
| `src/lib/server/server-logger.ts:20-21,63-88` | `ABSOLUTE_PATH_PATTERN` 漏匹配 129 生产路径 `/root/`（及 `/srv/`、`/app/`）；递归 `redactLogValue` 缺少循环引用检测 | 补齐 `/root|/srv|/app` 路径正则；为 `redactLogValue` 增加 `seen: WeakSet<object>` + 最大递归深度 `8` 防止 `RangeError` |
| `src/lib/server/short-links.ts:266-318,591-594` | 缺 secret 回退硬编码 `'gpt-image-playground-short-link-dev'` 与 `plain:` 明文存储；`L591-594` 丢弃口令限流返回值 | 接入统一服务端安全配置校验器（生产环境缺 secret 时 Fail-Closed 拒绝启用加密/敏感短链）；补齐 `L591-594` 限流拦截与 `429` 返回（详见安全方案 H3） |
| `src/lib/server/auth.ts:169-179` + `request-origin.ts:75-87` | 无白名单信任 `X-Forwarded-Host` 动态实例化 BetterAuth 并放入 `trustedOrigins` | 收敛为仅信任 `getConfiguredSiteOrigins()` 白名单 Origin（本地开发允许 `localhost`/`127.0.0.1`），杜绝 Host 投毒与缓存驱逐 |
| `src/lib/sync/snapshot.ts:185-210` | `verifyManifestRoundtrip()` 漏校验 `providerEndpoints[].apiKey` 是否为空，存在未脱敏密钥误同步风险 | 改为严格断言 `manifest.appConfig.providerEndpoints` 中每项 `apiKey === ''` 且不残留任何敏感字段，同步清理旧 `/images/{filename}` 路径校验 |
| `src/app/admin/(shell)/settings/page.tsx:1-98` | 直接散读 `process.env`，无法识别安全降级风险与数据库 schema 版本 | 抽离 `src/lib/server/runtime-config-summary.ts`，后台设置页结构化展示：数据库路径、当前 `schema_migrations` 版本、必填 secret 就绪度（红/黄/绿状态）、功能开关（`MANAGED_TASKS_ENABLED` 等） |

---

## 8. React 19 现代化、i18n 全目录门禁与主题卫生

### 8.1 React 19 ESLint 6 条规则分批清零路线

`eslint.config.mjs:12-17` 当前关闭了 6 条 React 19 Compiler 相关规则，但实测全仓仅 **161 处违规（58 文件）**，完全具备在 v3 一次性清零并重开的条件：

| 规则 | 当前违规数 | 主要热点与根因 | v3 治理模式 |
| --- | ---: | --- | --- |
| `react-hooks/set-state-in-effect` | 117 | `workbench-page.tsx` (39)、`zoom-viewer.tsx` (12)、`settings-dialog-container.tsx` (8) — 在 `useEffect` 中同步派生状态或重置表单 | 改为渲染期派生（`useMemo`/直接计算）、`key` 重置子树、事件处理器触发或 `useSyncExternalStore` |
| `react-hooks/preserve-manual-memoization` | 21 | 手动 `useCallback`/`useMemo` 依赖与内部解构不完整 | 拆分大组件后修正依赖，或交由纯函数/局部回调简化 |
| `react-hooks/refs` | 15 | 渲染期读取/写入 `ref.current` | 移至 `useEffect`/事件回调，或将需触发渲染的值改为 state |
| `react-hooks/purity` | 5 | 渲染期调用 `Date.now()` / `Math.random()` 等非纯函数 | 移入 `useState(() => ...)` 惰性初始化或事件触发点 |
| `react-hooks/immutability` | 2 | 渲染期或 hook 后原地修改对象/数组 | 改为不可变复制 |
| `react-hooks/incompatible-library` | 1 | `useVirtualizer` 兼容标注 | 核对 `@tanstack/react-virtual` 最新版或局部隔离 |

**验收目标**：随 Phase 3 巨石拆分逐批修复，最终**彻底删除 `eslint.config.mjs:12-17` 的 6 条 `"off"` 覆写**，并修复现有 8 条 ESLint warning（含 4 处 `window.location.assign` 替换为 Next `useRouter().push()` 或合理外部跳转）。

### 8.2 i18n 全目录门禁与 969 个 `phase4b.*` Key 重构

1. **补齐审计盲区（立即生效）**：
   - 修改 `src/lib/i18n/i18n-audit.test.ts:23`，将扫描范围从 `src/app/` + `src/components/` 扩展为 **`src/app/` + `src/components/` + `src/features/`**；
   - 清零当前逃逸的 **219 处硬编码中文**：
     - `src/features/workbench/page/workbench-page.tsx`（190 行）
     - `src/features/workbench/batch-delete-dialogs.tsx`（15 行）
     - `src/features/workbench/sync-confirmation-dialog.tsx`（11 行）
     - `src/features/workbench/page/workbench-shell.tsx`（3 行）
2. **拆分 `messages.ts`（6,095L）并消除 `phase4b.*` 债务**：
   - 将巨型 `src/lib/i18n/messages.ts` 按领域拆分为 `src/lib/i18n/locales/{zh-CN,en-US}/{common,workbench,settings,history,models,sync,share,account,admin,errors}.ts`；
   - 将全部 **969 个 `phase4b.*` 机器 key**（占 34.8%）重命名为稳定语义 key，并新增门禁测试禁止再引入 `phase4b.*` 或临时前缀 key；
   - 同步删除无用的 `src/lib/i18n/legacy-text.ts`（1,728L）。
3. **API 与领域层错误码国际化**：
   - 现有 `src/lib/**` & `src/app/api/**` 含 112 文件、927 行硬编码中文错误文案（热点：`prompt-polish-core.ts` 79、`scenario-image-sizes.ts` 54、`taskExecutor.ts` 49、`account-session.ts` 38、`promo.ts` 33）；
   - v3 建立 `src/lib/errors/codes.ts` 强类型错误码枚举，API 与执行层统一返回 `{ code, params, fallbackMessage }`，UI 层通过 `translateError(error, t)` 渲染双语文案。

### 8.3 主题与移动端/无障碍规范检查

- 审计当前 37 个 TSX 文件中的 **173 处硬编码 `bg-white`/`bg-black`/`text-white`/`border-white`**（重点：`zoom-viewer.tsx` 28、`creative-resource-workspace-panel.tsx` 23、`asset-library-drawer.tsx` 23、`history-image-card.tsx` 14）；
- 区分两类场景：
  - **允许保留**：图片预览深色画布遮罩（如 `ZoomViewer` lightbox 背景上的纯白控制图标），但必须使用语义化类或显式注释标注；
  - **必须替换**：常规面板、卡片、徽章、输入控件一律改用 `globals.css` 已定义的语义 token（`bg-panel-surface`、`bg-card`、`text-foreground`、`text-on-panel-muted`、`border-panel-divider`）。
- 确保所有弹窗、抽屉与工具栏在移动端（`375px` 宽 + `env(safe-area-inset-*)`）与亮/暗双主题下无溢出、无悬停依赖操作、焦点环与键盘可达性完整。

---

## 9. 工程规范、范式与 CI/发布体系改版蓝图

以下对照可直接作为 Phase 0 末 / Phase 1 首提交更新 `AGENTS.md` 与相关工程配置的执行蓝图。

### 9.1 `AGENTS.md` 逐节修订蓝图

| 现行章节 | 旧规范问题 / 与 v3 冲突点 | v3.0 新规范条文（精确更新方向） |
| --- | --- | --- |
| **§2 UI 与布局规则** | 仅口头要求 i18n 与主题规范，未绑定自动化检查边界；未禁止临时 key 命名 | 增补硬门禁说明：<br>• 所有 `src/{app,components,features}/**/*.tsx` 强制通过 `i18n-audit.test.ts`；禁止新增 `phase4b.*` 类无语义 key。<br>• API 与 `src/lib/**` 用户可见错误必须使用错误码契约，禁止新增硬编码中文错误直出 UI。<br>• 常规容器禁止硬编码 `bg-white`/`bg-black`/`text-white`，仅图片/视频深色画布遮罩例外。 |
| **§3 Web vs Tauri 规则** | 仅文字要求走 `desktop-runtime.ts`，未靠 lint 阻断；缺少 Tauri IPC 安全红线 | 增补硬门禁与安全红线：<br>• ESLint `no-restricted-imports` 强制禁止业务层直接 import `@tauri-apps/*`（仅 `desktop-runtime.ts` 与测试 mock 例外）。<br>• **Tauri IPC 安全红线**：禁止 IPC 接受前端任意文件路径；禁止 `csp: null` 与 `opener: "*"`；Rust `async` command 内严禁调用 `Handle::block_on`。<br>• Web 端默认不提供服务端磁盘存储（`fs`）；桌面端本地存储通过受控目录实现。 |
| **§4 数据、配置与安全规则** | **核心冲突**：强制要求所有 localStorage/IndexedDB/SQLite 永久向后兼容，导致 AI 持续堆叠三代兼容层 | 改为 **Semver 分层兼容原则**：<br>• Patch/Minor（`3.x.y`）内保持存储与配置兼容，禁止破坏现有数据。<br>• **Major（v3.0）执行 Clean-Break**：严禁在主路径保留跨代旧字段双写、旧存储键读取或废弃鉴权兼容；检测到旧版存储时仅提供导出备份 + 重置初始化。<br>• 所有新增本地存储键必须同步登记到 `STORAGE_REGISTRY` 并通过自动防漂移测试。<br>• 所有服务端外部请求必须走统一 `safeServerFetch`（含 DNS 校验、重定向复检、禁止私网/回环、禁止自定义 `baseUrl` 混用服务端 env key）。 |
| **§5 性能与规模规则** | 有异步/无扫描原则，但无组件体积与状态复杂度约束，导致 7,758 行巨石复燃 | 增补结构健康护栏：<br>• 单文件 `max-lines` 软上限 400 行、硬上限 600 行（超出需拆分或显式豁免理由）。<br>• 外部资源缓存（Object URL、内存限流 Map 等）必须具备明确容量上限与淘汰策略。<br>• 保持 React 19 全部 `react-hooks/*` 规则开启，禁止全局关闭。 |
| **§6 运行时与实验功能规则** | 未约束未完成功能的入树纪律，导致 11 个空壳视频适配器与纯内存 mock 服务进入主路径 | 增补 **实验能力隔离纪律**：<br>• 未完成端到端闭环的新协议/实验子系统禁止注册空壳 placeholder 进入主类型树或默认 UI；必须置于显式 Feature Flag（默认关闭）或独立分支下开发。 |
| **§7 & §10 文档与完成报告规则** | 要求任何微小改动都写冗长 `docs/agent-reports/`，成本过高；`docs/requirements/` 50 份文档无生命周期分类 | 轻量化与结构化并重：<br>• 仅架构重构、新大特性、安全专项、版本发布要求沉淀 `docs/agent-reports/`；日常单点修补以清晰 Commit/PR 说明与简洁中文交付为准。<br>• `docs/requirements/` 维护状态分类（`active` / `implemented` / `archived`），归档 v2 已完结/作废文档；新增 `docs/ARCHITECTURE.md` 作为单一架构地图。 |

### 9.2 配套规范与配置文件具体改版清单

1. **`docs/requirements/COMPATIBILITY_SUNSET_POLICY.md`**
   - 从 2026-06-03 的「Phase 1 保留 v1 只读 + 保留 `APP_PASSWORD`」升级为 **v3 Clean-Break Policy**：列出 §3 全部已移除项；规定任何新引入的临时兼容层必须附带明确移除版本号与 owner，且最长存活不超过 1 个 Minor 版本；严禁无实现协议以 placeholder 形式写入生产注册表。
2. **`eslint.config.mjs`**
   - Phase 3 清零 161 处违规后，**删除 `L12-17` 全部 6 条 `react-hooks/*: "off"` 覆写**；
   - 新增规则：
     - `no-restricted-imports`：禁止除 `src/lib/desktop-runtime.ts` 外导入 `@tauri-apps/*`；禁止 `src/components/**` 导入 `@/features/workbench/page/*`；
     - `max-lines`：对 `src/**/*.{ts,tsx}`（排除 `locales/**` 与 `*.test.*`）设置 `{ max: 600, skipBlankLines: true, skipComments: true }`（Phase 3 过渡期 `warn`，拆分完成后升级 `error`）；
     - 禁止在 `src/app/api/**` 中直接调用 `console.*`（强制使用 `createServerLogger`）。
3. **`tsconfig.json` & `tsconfig.typecheck.json`**
   - 关闭 `tsconfig.json:9` 的 `"allowJs": true` -> `false`；
   - 评估将 `gpt-image-task-service` 的 `tsc --noEmit` 纳入根 `package.json` 的 `typecheck:all` 脚本（并为 `gpt-image-task-service/package.json` 补齐 `"typecheck": "tsc --noEmit"`）；
   - 新增代码评审规则：禁止新增无原因说明的 `as unknown as`。
4. **`.github/workflows/quality.yml` & `build-release.yml`**
   - **修复严重漏跑 Bug**：`quality.yml:6-7` 将 `branches: [main]` 修正为 **`branches: [master]`**（与 `remotes/origin/HEAD -> origin/master` 一致）；
   - 将 `NODE_VERSION` 从 `'20'`（2026 年 EOL）升级至 **`'22'`**（与 `Dockerfile`、`package.json` `engines.node` 同步）；
   - `web` job 增补：`(cd gpt-image-task-service && npm ci && npm run typecheck && npm test)`、`i18n-audit` 全目录检查、Storage Registry 一致性测试；
   - 保持 `npm run audit:prod` 与 `npm run rust:audit` 作为阻断门禁（仅允许通过 `audit.toml` 显式登记带到期日的上游不可修告警，禁止静默忽略高危漏洞）。
5. **`RELEASE_PROCESS.md` & `scripts/`**
   - 清理 `RELEASE_PROCESS.md` 中所有关于已永久停用 `142` 服务器与 `scripts/deploy.sh` 的历史冗余说明，更新为 `66/129` 生产部署（支持向 `66` 服务器迁移）+ GitHub Release（桌面 + Android）手册；
   - `scripts/clean.mjs:11-20` 增补清理 `tsconfig.typecheck.tsbuildinfo` 与 `.desktop-build-stage`；
   - `scripts/build-desktop.mjs` 改造为非破坏式临时投影目录构建（详见 §7.2）；
   - 删除 `scripts/deploy.sh`；在 `.gitignore` 中保持 `.playwright-cli/`、`graphify-out/`、`/data/` 忽略并在本地卫生指南说明定期清理。

---

## 10. 实施阶段映射与准出验收门禁

本重构方案与 [V3_UPGRADE_MASTER_PLAN.md](./V3_UPGRADE_MASTER_PLAN.md) 的 Phase 0–5 严格对齐：

| 阶段 | 本方案对应核心任务 | 架构与工程准出硬门禁（Exit Gate） |
| --- | --- | --- |
| **Phase 0：安全止血、CI 修复与供应链升级** | • 配合安全方案修复全部 P0 SSRF / Rust `video.rs` `block_on` panic / Tauri IPC / BetterAuth Host 白名单 / 短链 Fail-Closed；<br>• 清理 `package.json:105-114` 过期 `overrides`，升级 Node/Rust/Task Service 依赖与 Node 22 LTS；<br>• 修复 `.github/workflows/quality.yml` 监听 `master` 并接入 `gpt-image-task-service`；<br>• 同步改版 `AGENTS.md` 与 `COMPATIBILITY_SUNSET_POLICY.md`（解除 Clean-Break 规则冲突）。 | `npm run audit:prod` 0 High/Critical；`npm run rust:audit` 0 未豁免漏洞；`quality.yml` 在 `master` 全绿（含 `task-service`）；Rust `video.rs` 无 `block_on`；新安全单测全过。 |
| **Phase 1：Clean-Break 瘦身与 Schema/Storage v3** | • 一次性删除 §3 全部 6,500+ 行兼容包袱与死代码（`legacy-text.ts`、`generation-form.tsx`、`deploy.sh`、`APP_PASSWORD` 旧链路、Web `fs` 3 路由、环境变量广告层、11 个假视频 placeholder、`disable-devtool`）；<br>• 落地 `AppConfigV3` + `configStore` 内存缓存 + `DESKTOP_BUILD` 修复 + 旧配置备份重置引导；<br>• 落地 `Storage Registry v3`（统一 `gip.v3.*`、修 `ImageDB` 5 表）与防漂移单测；<br>• 落地 SQLite `data/app.sqlite` 默认路径、`schema_migrations` 表与 `/admin/settings` 运行时摘要页。 | `rg` / 静态检查确认 `legacy-text`、`generation-form`、`provider-instances`、`clientPasswordHash`、`placeholder-adapters`、`disable-devtool` 归零；Storage Registry 防漂移测试通过；SQLite 空库初始化与重复迁移幂等测试通过。 |
| **Phase 2：统一协议执行层与跨端硬化** | • 重构 `taskExecutor`、Web API Routes 与 Rust `proxy/dispatch.rs` 为统一 `{ endpoint, modelId, capability, params }` 协议分发，接入 `createApiRoute` Wrapper + Zod v4 + `safeServerFetch` + 错误码契约；<br>• 封装 `convertDesktopFileSrc` 至 `desktop-runtime.ts` 并加 ESLint 限制；<br>• 改造 `scripts/build-desktop.mjs` 为非破坏构建；<br>• 补齐视频模块 DashScope + 通用 `/v1/videos` 的 Web/Tauri 闭环；隔离 `MANAGED_TASKS_ENABLED=false`。 | 生图/修图/图生文/润色/批量/视频（闭环范围）全走统一协议契约，无旧四厂商散装字段；`npm run build:desktop` 中断/完成后 `git status` 零目录残留；业务代码直导 `@tauri-apps/*` 为 0。 |
| **Phase 3：巨石组件真拆分、热路径性能与 React 19/i18n** | • 真拆分 `workbench-page.tsx`、`settings-dialog-container.tsx`、`editing-form.tsx`、`history-panel.tsx`、`sync-client.ts`、`asset-library-drawer.tsx`、`showcase-admin-client.tsx`；<br>• 落地 `blobUrlStore` LRU 淘汰与并发回源、内存限流器淘汰、`server-logger` `/root/` 脱敏与环引用防护、`sync/snapshot` `providerEndpoints.apiKey` 校验；<br>• 清零 161 处 React 19 违规并重开 `eslint.config.mjs` 全部 6 条规则，修复 8 条警告；<br>• `i18n-audit` 纳入 `src/features/` 清零 219 处中文，拆 `messages.ts` 重构 969 个 `phase4b.*` key，清理 173 处主题硬编码色。 | 核心业务文件全部 `<= 600` 行；React 19 6 条 ESLint 规则全开 0 错 0 警；`i18n-audit` 覆盖 `src/{app,components,features}` 0 违例、`phase4b.*` 归零；亮/暗主题与 375px 移动端实测通过；`blobUrlStore` LRU 单测通过。 |
| **Phase 4：工程文档收口与历史归档** | • 归档 `docs/requirements/` v2 历史文档；更新 `RELEASE_PROCESS.md`、`scripts/clean.mjs`、`tsconfig.json`（`allowJs: false`）；创建 `docs/ARCHITECTURE.md`。 | 文档、CI、ESLint、脚本与真实代码 100% 同步无漂移。 |
| **Phase 5：最新模型体系声明式接入** | • 移交 [V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) 在全新统一注册中心（`shared/model-specs.json`）与协议执行层上接入 `gpt-image-2.6-*`、`gemini-nano-banana-3`、`doubao-seedream-5-5-261028`、`gpt-5.6-*`、`claude-sonnet-5-6`、`wan3.0-video` 等最新模型并切换默认配置。 | 新增/切换模型仅改动单一注册中心与对应协议适配器，无需改动巨石页面；Web + Desktop + Android + Rust 全量测试与构建全绿。 |
