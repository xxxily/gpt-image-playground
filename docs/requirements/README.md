# 需求与规划文档

这里集中存放产品需求、技术调研、阶段规划和架构演进文档。仓库架构总览见 [ARCHITECTURE.md](../ARCHITECTURE.md)；面向最终用户的操作手册放在 `docs/` 根层级；仓库根目录只保留项目入口、变更记录、Agent 指南与发布规范。

## v3.0 升级规划与架构方案

> 面向 `v3.0` Clean-Break 大版本升级的统一规划文档集（2026-12-27 已锁定 D1–D6 方案并进入分阶段实施，建议先阅读架构总览与总纲）：

- [架构总览（ARCHITECTURE.md）](../ARCHITECTURE.md)：v3.0 多运行时架构、安全纵深防线、Config/Storage v3、同构协议执行层、八大核心模块目录边界与 `shared/model-specs.json` 单一模型注册中心。
- [v3.0 大版本升级总纲与分阶段实施路线图](./V3_UPGRADE_MASTER_PLAN.md)：执行摘要、现网紧急安全提醒、Clean-Break 原则、已锁定 D1–D6 决策表、Phase 0–5 路线图与跨运行时验收基线。
- [v3.0 安全与依赖加固方案](./V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md)：Critical/High/Medium/Low 修复契约、CVE/GHSA/RUSTSEC 清单、Node/Rust/Task Service 依赖升级矩阵与现网应急/部署核查清单。
- [v3.0 架构重构与工程规范升级方案](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)：Config Schema v3、Storage Registry v3、6,500+ 行兼容包袱清理、协议驱动执行层、巨石真拆分与 `AGENTS.md`/CI/ESLint 门禁升级。
- [v3.0 模型生态与单一注册中心规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)：2026-12 主流模型核查矩阵、`shared/model-specs.json` 单一数据源契约、默认模型切换、4 项协议修复与真 Key 烟测清单。

## 现行有效核心规范

> 以下文档在 v3.0 周期内持续作为约束规范或专项基线维护：

- [v3.0 Clean-Break 与兼容退场策略](./COMPATIBILITY_SUNSET_POLICY.md)
- [存储注册表](./STORAGE_REGISTRY.md)
- [服务端生成任务服务 API Contract](./SERVER_GENERATION_TASK_SERVICE_API_CONTRACT.md)
- [New API 用户体系、账户中心与任务服务一体化需求文档](./NEW_API_USER_ACCOUNT_INTEGRATION_REQUIREMENTS.md)
- [gpt-image-2 PSD 输出支持调研](./GPT_IMAGE_2_PSD_OUTPUT_RESEARCH.md)

## v2 已落地与历史归档参考

> 以下文档记录 v2 周期已完成落地或已被 v3.0 方案取代的历史需求、调研与阶段进展；为保持仓库与历史报告链接不断裂，保留原文件路径仅作只读归档参考，不再作为 v3 新增开发的直接约束。

### 核心功能与多模态（v2 已落地）

- [国际化（i18n）支持需求文档](./INTERNATIONALIZATION_REQUIREMENTS.md)
- [国际化（i18n）实施清单](./INTERNATIONALIZATION_IMPLEMENTATION_CHECKLIST.md)
- [图生文与多模态文本生成需求文档](./IMAGE_TO_TEXT_MULTIMODAL_REQUIREMENTS.md)
- [图生文与多模态模型选择重构需求文档](./IMAGE_TO_TEXT_MULTIMODAL_MODEL_SELECTION_REFACTOR_REQUIREMENTS.md)
- [图生文历史与云同步需求文档](./IMAGE_TO_TEXT_HISTORY_REQUIREMENTS.md)
- [OpenAI 多模态图生文与闭环规划](./OPENAI_MULTIMODAL_PROMPT_LOOP_PLAN.md)
- [批量生图与任务规划需求文档](./BATCH_IMAGE_GENERATION_REQUIREMENTS.md)
- [批量功能独立配置与规划方式管理需求文档](./BATCH_CONFIGURATION_MANAGEMENT_REQUIREMENTS.md)
- [批量任务手动切分与 JSON 导入需求文档](./BATCH_TASK_MANUAL_SPLIT_AND_JSON_IMPORT_REQUIREMENTS.md)
- [批量改图与图片集处理能力需求文档](./BATCH_IMAGE_EDITING_WORKFLOW_REQUIREMENTS.md)
- [文生视频与图生视频需求文档](./VIDEO_GENERATION_REQUIREMENTS.md)
- [文生视频与图生视频需求文档 v2](./VIDEO_GENERATION_REQUIREMENTS_v2.md)
- [视频供应商与模型接入补齐需求文档](./VIDEO_PROVIDER_MODEL_ONBOARDING_REQUIREMENTS.md)
- [场景化比例与分辨率选择器需求文档](./SCENARIO_IMAGE_SIZE_PICKER_REQUIREMENTS.md)
- [提示词润色模型选择重构需求文档](./PROMPT_POLISH_MODEL_SELECTION_REFACTOR_REQUIREMENTS.md)

### 工作空间、资产、展示与云同步（v2 已落地）

- [专题案例与引导式创作能力需求文档](./SHOWCASE_TOPICS_AND_GUIDED_CREATION_REQUIREMENTS.md)
- [素材灵感库与资源物料仓库需求文档](./ASSET_LIBRARY_AND_INSPIRATION_HUB_REQUIREMENTS.md)
- [素材灵感库与资源物料仓库分区工作台需求细化](./CREATIVE_RESOURCE_SPLIT_WORKSPACE_REQUIREMENTS.md)
- [创作工作空间需求文档](./CREATIVE_WORKSPACES_REQUIREMENTS.md)
- [生成历史批量移动工作空间需求文档](./HISTORY_BATCH_MOVE_WORKSPACE_REQUIREMENTS.md)
- [Web 图像编辑器接入调研](./WEB_IMAGE_EDITOR_INTEGRATION_RESEARCH.md)
- [网络存储同步可行性与改造规划](./NETWORK_STORAGE_SYNC_RESEARCH.md)
- [云同步功能改进与协议扩展规划](./CLOUD_SYNC_IMPROVEMENT_AND_PROTOCOL_EXPANSION.md)
- [分享短链功能需求文档](./SHORT_LINK_SHARING_REQUIREMENTS.md)
- [展示组可配置展示比例需求文档](./PROMO_GROUP_ASPECT_RATIO_REQUIREMENTS.md)
- [展示组可扩展约束与域名约束显示需求文档](./PROMO_GROUP_DOMAIN_CONSTRAINT_REQUIREMENTS.md)
- [API Key 购买或使用引导入口与后台配置管理需求文档](./API_KEY_PURCHASE_CTA_ADMIN_CONFIG_REQUIREMENTS.md)

### 供应商设置、桌面端、任务服务与 v2 健康度治理（历史参考）

- [统一供应商与模型能力管理需求文档](./UNIFIED_PROVIDER_MODEL_CAPABILITY_REQUIREMENTS.md)
- [统一供应商配置复用与设置体验重构需求文档](./UNIFIED_PROVIDER_CONFIGURATION_REUSE_REQUIREMENTS.md)
- [供应商与模型设置深度整合需求文档](./PROVIDER_MODEL_SETTINGS_CONSOLIDATION_REQUIREMENTS.md)
- [首次使用缺配置引导与快捷入口需求文档](./FIRST_RUN_PROVIDER_CONFIGURATION_GUIDANCE_REQUIREMENTS.md)
- [服务端生成任务接管与独立任务服务需求文档](./SERVER_GENERATION_TASK_ORCHESTRATION_REQUIREMENTS.md)
- [服务端生成任务接管 Phase 0 ADR](./SERVER_GENERATION_TASK_SERVICE_PHASE0_ADR.md)
- [Tauri Rust 请求代理服务规划](./TAURI_RUST_PROXY_PLAN.md)
- [交互细节与功能完备性优化需求文档](./INTERACTION_OPTIMIZATION_REQUIREMENTS.md)
- [UI 升级整改需求文档](./UI_UPGRADE_REQUIREMENTS.md)
- [工作台大文件模块化重构规划](./WORKBENCH_MODULARIZATION_REFACTOR_PLAN.md)
- [依赖漏洞修复与依赖安全全面排查需求文档](./DEPENDENCY_SECURITY_AUDIT_REQUIREMENTS.md)
- [项目健康度问题梳理与系统性改造需求](./PROJECT_HEALTH_REFACTOR_REQUIREMENTS.md)
- [项目健康度系统性改造执行任务单](./PROJECT_HEALTH_REFACTOR_EXECUTION_TASKS.md)
- [项目健康度系统性改造 Phase 0 基线](./PROJECT_HEALTH_REFACTOR_BASELINE.md)
- [项目健康度系统性改造 Phase 2 进展](./PROJECT_HEALTH_REFACTOR_PHASE2_PROGRESS.md)
- [项目健康度系统性改造 Phase 4 进展](./PROJECT_HEALTH_REFACTOR_PHASE4_PROGRESS.md)

## 维护约定

- 新增需求、规划、调研类文档默认放在本目录，并在本索引按生命周期归类（现行规划 / 现行规范 / 历史归档）。
- 面向最终用户的操作手册继续放在 `docs/` 根层级；架构唯一真值文档维护于 [docs/ARCHITECTURE.md](../ARCHITECTURE.md)。
- 根目录不再新增零散需求文档，除非它是仓库级入口文件。
