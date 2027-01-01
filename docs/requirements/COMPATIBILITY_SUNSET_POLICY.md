---
title: v3.0 Clean-Break & Deprecation Policy
summary: Semver-tiered compatibility lifecycle, v3.0 Clean-Break approved removals, and feature-flag discipline for experimental protocols and subsystems.
createdAt: 2026-06-03
updatedAt: 2026-12-27
status: active-v3-policy
baselineVersion: 2.15.13
targetVersion: 3.0.0
---

# v3.0 Clean-Break 与兼容退场策略

本策略适用于本项目全部配置字段、本地/服务端存储键、HTTP API 路由、协议适配器、第三方反调试/历史兼容依赖及实验性功能开关，与 [AGENTS.md](../../AGENTS.md) §4 及 v3.0 升级规划文档簇保持一致：

- 总纲与已锁定决策：[V3_UPGRADE_MASTER_PLAN.md](./V3_UPGRADE_MASTER_PLAN.md)
- 安全与依赖加固方案：[V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)
- 架构重构与工程规范升级方案：[V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)
- 模型生态与单一注册中心规范：[V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)

---

## 1. Semver 分层兼容与生命周期

| 状态 | 语义 | 写入策略 | 移除窗口 |
| --- | --- | --- | --- |
| `active` | 当前唯一权威数据源（Single Source of Truth）。 | 正常读写。 | 无。 |
| `read-only migration` | 仅在 `3.x.y` Patch/Minor 内允许短期读取旧字段并迁移至 `active` 字段。 | 禁止正常保存时继续双写。 | 具备迁移测试覆盖后，**最长存活不超过 1 个 Minor 版本**即删除。 |
| `deprecated` | 为 Minor 内过渡保留，已退出主推荐路径。 | 禁止新增写入或扩展用途。 | 下一个 Major 版本直接清除。 |
| `removed` / `major-clean-break` | 主版本 Clean-Break 已彻底移除，不在运行时代码中保留读取、双写或回退逻辑。 | 严禁读写。 | 仅保留本文档退场记录与启动期备份引导说明。 |

### v3.0 Clean-Break 核心规则

1. **禁止在 v3.0 主执行路径保留跨代兼容层**：不保留 v1/v2 配置互推、不保留旧存储键双写、不保留已废除鉴权或旧广告层回退分支。
2. **用户数据安全兜底（导出备份 + 干净初始化）**：客户端启动若检测到旧版配置（如旧键 `gpt-image-playground-config` 且无 `gip.v3.config` / `schemaVersion < 3`），**不得静默覆盖旧键**，而是提示用户一键导出旧配置 JSON 备份后，初始化全新 `AppConfigV3`（`gip.v3.*`）。
3. **单一真相强制校验**：所有 `localStorage`/`sessionStorage` 键及 Dexie `ImageDB` 表均须在 `src/lib/storage-registry.ts`（`STORAGE_REGISTRY`）登记并受自动化防漂移单测守护。

---

## 2. v3.0（Phase 0 / Phase 1）正式获批移除与隔离清单

> 以下移除项已于 **2026-12-27** 经用户拍板确认（锁定 **D1–D6 全部默认推荐方案，其中 D3 锁定彻底归零**），作为 Phase 0 / Phase 1 Clean-Break 实施的正式规范授权：

| 类别 | 获批移除 / 隔离项 | 涉及精确文件、路由或键名 | 关联决策与替代路径 |
| --- | --- | --- | --- |
| **彻底死代码** | 旧 DOM 翻译字典、废弃独立生图表单、已停用 142 部署脚本 | `src/lib/i18n/legacy-text.ts`、`src/lib/i18n/legacy-text.test.ts`、`src/components/generation-form.tsx`、`scripts/deploy.sh` | 直接删除，零替代需求；部署归口 `66/129` + GitHub Release |
| **一/二代配置兼容与双写** | 平铺密钥、分离实例、v1→v2 迁移及 62 处 `legacy*` | `config.ts` 中 8 个平铺字段（`openaiApiKey`/`openaiApiBaseUrl`/`geminiApiKey`/`geminiApiBaseUrl`/`sensenovaApiKey`/`sensenovaApiBaseUrl`/`seedreamApiKey`/`seedreamApiBaseUrl`）及二代字段（`providerInstances`/`selectedProviderInstanceId`/`customImageModels`/`visionTextProviderInstances`/`selectedVisionTextProviderInstanceId`/`visionTextModelId`/`visionTextApiCompatibility`/`customPolishPrompts`）；`src/lib/provider-instances.ts`（及测试）、`src/lib/vision-text-provider-instances.ts`、`src/lib/config-migrations.ts` 旧迁移、`src/lib/project-health-regression-fixtures.ts` 旧夹具、`src/lib/provider-model-catalog.ts` 中 62 处 `legacy*` | 统一收敛为 **Config Schema v3**：仅保留 `providerEndpoints` + `modelCatalog` + `taskDefaults` |
| **`APP_PASSWORD` 旧裸 Hash 链路** | 全部 29 文件 122 处引用与手写 `sha256` 鉴权 | `src/lib/api-password.ts`、`src/app/api/auth-status/route.ts`、`localStorage['clientPasswordHash']`、`x-app-password`、`?passwordHash=`、`src/lib/s3-server.ts:33-34`、`workbench-page.tsx` 50 处引用、15 条 API Route 与 2 个服务端 helper 共 10 处非 timing-safe `sha256` | **按 D3 锁定彻底归零**：不保留共享站点口令门禁；管理后台统一走 Better Auth，用户侧走 New API 账户体系或纯客户端直连 |
| **Web 服务端本地磁盘模式（`fs`）** | 3 条本地图片路由与客户端 `fs` 覆写参数 | 删除 `src/app/api/history-assets/route.ts`、`src/app/api/image/[filename]/route.ts`、`src/app/api/image-delete/route.ts`；禁止 `src/app/api/images/route.ts:340, 357-380` 接受 `x_config_storage_mode=fs` / `x-storage-mode: fs` 覆写 | **按 D4 锁定彻底下线**：Web 端统一走 IndexedDB + S3；桌面/Android 端走加固后的 Tauri 受控授权目录 |
| **旧版环境变量广告层** | 头部广告环境变量 fallback 兼容体系 | `src/lib/ad-config.ts`、`src/lib/ad-config.test.ts`、`src/components/promo-legacy-adapter.tsx`、`src/components/generation-header-ad.tsx`、`src/lib/server/promo/public.ts` 中 `buildLegacyPlacement` 与 `source: 'legacy'`、`admin/settings` 旧提示 | 统一由后台 Promo 展示位系统管理 |
| **假视频占位适配器与停服 Sora 预设** | 11 个空壳视频适配器、硬编码占位及停服官方模板 | `src/lib/video-providers/placeholder-adapters.ts`（11 个空壳）、`provider-model-catalog.ts` 中无实现视频协议占位与 `grok-imagine-video` 硬编码占位；停服 OpenAI Sora 官方预设 | **按 D5 锁定**：v3.0 聚焦 DashScope `wan3.0-video` + 降级重命名后的通用 `/v1/videos` 聚合网关闭环；Google Veo 3.1 / 字节 Seedance 2.5 排入 v3.1 增量适配器 |
| **托管任务半成品入口隔离** | `gpt-image-task-service` 实验入口默认隐藏 | 主站托管任务入口受 `MANAGED_TASKS_ENABLED`（默认 `false`）门控；删除服务侧 `/v1/admin/test/simulate-worker-crash` 与明文 `x-managed-task-admin-role` 头 | **按 D5 锁定**：Phase 0 先完成安全加固（C5 + IDOR + 依赖清零），v3.0 默认关闭隐藏，持久化与真 Worker 留待 v3.1 |
| **双版本存储键、旧同步路径与冗余配置接口** | 遗留 `localStorage` 键、旧 S3 路径、Gemini 旧表、散装 `x_config_*` | 删除 `gpt-image-playground-showcase-catalog-v1`、`openaiImageHistory`、`imageGenSkipDeleteConfirm`；`sync/{manifest,snapshot,sync-client}.ts` 删除旧 `/images/{filename}` 路径与 `legacy-device` 兼容；删除 `google-gemini.ts:75-80` `GEMINI_LEGACY_IMAGE_CONFIG_BY_SIZE`；精简 `/api/config` 并入 `/api/public-runtime-config` 并移除 `/api/images` 4 组散装 `x_config_*` | 统一 `gip.v3.*` 键空间、内容寻址同步与 `{ endpoint, modelId, capability, params }` 协议分发 |
| **反调试库** | `disable-devtool` 全套依赖与前端引导 | `package.json` `disable-devtool`、`src/lib/disable-devtool.ts`（及测试）、`src/components/disable-devtool-bootstrap.tsx`、`src/app/layout.tsx` 挂载及 `.env.example` 相关配置 | **按 D6 锁定彻底移除**；防密钥泄露依赖服务端受限令牌与账户代理模式 |

---

## 3. 实验性协议、新能力与短期兼容分支准入铁律

### 3.1 实验功能与新协议纪律（严禁空壳入树）

- **禁止无实现先塞 Placeholder**：任何尚未完成端到端真实可执行闭环的新供应商、新模型协议或实验子系统，**严禁以空壳 placeholder、全抛错 stub 或未注册命令的形式写入主类型树（`ProviderProtocol` / `ModelSpec` / 默认设置模板）或默认展示给用户**。
- **强制 Feature Flag 隔离**：跨版本孵化中的实验能力必须挂在显式服务端/编译期 Feature Flag 下（默认 `false`），在默认配置下不得暴露半成品 UI、未鉴权端点或误导性选项。

### 3.2 `3.x` 周期内引入临时兼容分支的硬性前置条件

若在 `3.x` Minor/Patch 版本中确有不可避免的短期兼容分支，PR 必须在本文档登记以下全部 6 项，否则不予合入：

1. **责任模块（Owner Module）**：精确到负责清理的目录或文件；
2. **现行替代项（Active Replacement）**：对应的 v3 规范字段、存储键或路由；
3. **只读迁移行为（Migration Behavior）**：幂等读取与失败安全默认值；
4. **禁写策略（Write Policy）**：明确保证正常保存路径不再写入旧格式；
5. **移除版本号（Removal Window）**：精确到目标版本号（Minor 兼容最长存活不超过 1 个 Minor）；
6. **自动化测试覆盖（Test Coverage）**：覆盖旧值迁移、非法值兜底与移除后的回归断言。
