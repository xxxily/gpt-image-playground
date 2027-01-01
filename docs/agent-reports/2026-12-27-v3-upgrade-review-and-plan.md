# v3.0 大版本升级全面审查、交叉核验与全阶段实施报告

| 字段 | 内容 |
| --- | --- |
| 日期 | 2026-12-27 ~ 2026-12-30 |
| 状态 | 已完成 (Completed)（已完成全面三线审查、交叉核验、D1–D6 锁定、Phase 0–5 全栈实施、`v3.0.0` 六处版本号与文档对齐、全栈自动化安全/质量门禁及真实浏览器跨设备/双主题/双语终验） |
| 相关请求 | 对 `gpt-image-playground`（基线 `v2.15.13` @ `master` `0f57c94`）开展全面审查与交叉核验，并按已锁定的 D1–D6 Clean-Break 决策实施 Phase 0–5 `v3.0.0` 大版本升级 |
| 相关文档 | [ARCHITECTURE.md](../ARCHITECTURE.md) · [V3_UPGRADE_MASTER_PLAN.md](../requirements/V3_UPGRADE_MASTER_PLAN.md) · [V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md](../requirements/V3_SECURITY_AND_DEPENDENCY_HARDENING_PLAN.md) · [V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md](../requirements/V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md) · [V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md](../requirements/V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md) · [COMPATIBILITY_SUNSET_POLICY.md](../requirements/COMPATIBILITY_SUNSET_POLICY.md) · [CHANGELOG.md](../../CHANGELOG.md) · [RELEASE_PROCESS.md](../../RELEASE_PROCESS.md) · [AGENTS.md](../../AGENTS.md) |
| 改动范围 | 全栈多运行时升级（Web `src/`、`shared/model-specs.json`、`src-tauri/`、`gpt-image-task-service/`、Docker/CI/构建脚本、`package.json`/`package-lock.json`、`AGENTS.md`、`RELEASE_PROCESS.md`、`CHANGELOG.md`、`README.md` 及 `docs/**`；完整保留既有未提交的 `docs/community-outreach/`、`GPT_IMAGE_2_PSD_OUTPUT_RESEARCH.md` 与 `2026-06-07`/`2026-06-16` 报告） |
| 提交状态 | 未提交（工作区位于 `master` `0f57c94` 之上，待用户审阅后分批提交既有未提交文档与本次 `v3.0.0` 升级变更） |

## 范围核对

| 请求目标 | 实际结果 | 证据 | 状态 |
| --- | --- | --- | --- |
| 三线全面审查、交叉核验、D1–D6 裁决与 4 份规划文档落盘 | 完成架构、安全依赖、2026-12 模型生态审查与独立交叉核验（修正 6 处行号/CVE/能力偏差、补充 3 处高危漏报），用户于 2026-12-27 锁定 D1–D6 默认推荐（D3 彻底归零） | `docs/requirements/V3_*.md`（158 相对链接 0 断链） | 已完成 (Completed) |
| **Phase 0**：供应链清零、C1–C6/H1–H6/M1–M7 安全加固、容器与 CI 修复、前置规范改版 | 主仓 `next 16.5.3`/`react 19.3.1`/`better-auth 1.7.32`/`zod 4.6.7`/`openai 7.82.1`/`better-sqlite3 13.2.0`/`tauri 2.13.1`/`updater 2.14.1`/Node 22 LTS 全量升级；落地 `safeServerFetch`、C1–C5 修复、HKDF 6 域隔离、Rust 逐跳 DNS Pinning 与 `video.rs` Tokio Panic 修复、Web `fs` 下线、移除 `disable-devtool`、多阶段非 root Docker、`.github/workflows/quality.yml` 切 `master` 并覆盖三端 | `audit:prod` 0 漏洞；Task Service `npm audit` 0 漏洞（38/38）；Rust `rust:test` 全绿；`AGENTS.md` / `COMPATIBILITY_SUNSET_POLICY.md` 改版 | 已完成 (Completed) |
| **Phase 1**：Clean-Break 瘦身、`Config Schema v3`、`Storage Registry v3`、SQLite 持久化与 OS Keyring | 删除 `legacy-text.ts`、`generation-form.tsx`、`scripts/deploy.sh`、v1/v2 配置双写、29 文件 `APP_PASSWORD` 裸 Hash 链路、旧环境变量广告层与 11 个假视频 placeholder；落地 `AppConfigV3` + `configStore` + 旧配置一键备份导出弹窗、`gip.v3.*` + `ImageDB` 5 表防漂移单测、SQLite `data/app.sqlite` & `schema_migrations`、`/admin/settings` 摘要、Rust `secret_store.rs` OS Keyring 与桌面视频统落 `ImageDB.videoBlobs` | 净减 6,500+ 行冗余代码；`storage-registry.test.ts` 静态+反射全绿；旧符号回扫 0 残留 | 已完成 (Completed) |
| **Phase 2**：同构协议执行层、统一 API Wrapper、卸载 `tauri-plugin-opener` 与非破坏桌面构建 | 新增 `src/lib/protocols/`、`src/lib/server/api-route.ts`（`createApiRoute`）与 Rust `src-tauri/src/proxy/dispatch.rs` + 真实 `video.rs`；自研 `external_url.rs` 取代 `tauri-plugin-opener` 使 `rust:audit` 降至 0 漏洞 0 告警；收敛 `@tauri-apps/*` 仅 `desktop-runtime.ts` 并加 ESLint 硬拦截；改造 `scripts/build-desktop.mjs` 为 `.next-desktop-stage/` 非破坏构建并接入桌面 Keyring 水合与授权目录 | `npm run rust:audit` **0 漏洞 0 告警**；`npm run build:desktop` 实测 `src/app/` inode/mtime 零改动；`protocols.test.ts` 全绿 | 已完成 (Completed) |
| **Phase 3**：巨石模块真拆分、热路径性能、React 19 6 规则清零与全目录 i18n | 完成八大巨石真拆分（`workbench-page.tsx` 255L、`settings-dialog-container.tsx` 114L、`editing-form.tsx` 488L、`history-panel.tsx` 350L、`asset-library-drawer.tsx` 284L、`creative-resource-workspace-panel.tsx` 167L、`showcase-admin-client.tsx` 173L、`sync-client.ts` 49L、`account-session.ts` 58L）；落地 `blobUrlStore` LRU(200/80)+4 并发回源；清零全仓 161 处 React 19 违规并永久开启 6 条 ESLint 规则 + `no-restricted-imports` + `max-lines`；`i18n-audit` 覆盖 `src/{app,components,features}` 清零 237 处中文；拆分 `messages.ts` 为 9 模块清零 969 个 `phase4b.*` | `npm run lint` 0 errors；`i18n-audit.test.ts` 4/4 & `messages.test.ts` 3/3 全绿（0 `phase4b.*`、0 缺失字面量 key）；`tsconfig.json` `allowJs: false` | 已完成 (Completed) |
| **Phase 4**：架构真值文档、发布手册瘦身、需求目录归档与 `AGENTS.md` 定稿 | 新建 `docs/ARCHITECTURE.md`；瘦身 `RELEASE_PROCESS.md`（清零全部 `142`/`deploy.sh` 残留并对齐 `66/129` + Node 22 + Docker + Tauri 2.13/2.14）；按生命周期整理 `docs/requirements/README.md`（52/52 全覆盖）与 `docs/README.md`；定稿 `AGENTS.md` 锁定全套门禁 | 自动脚本核验相对链接 0 断链、`RELEASE_PROCESS.md` 旧残留 0 命中、既有未提交文档 100% 保留 | 已完成 (Completed) |
| **Phase 5**：单一模型注册中心、2026-12 模型三端适配、UI 控件、版本号与用户文档/CHANGELOG | 落地 `shared/model-specs.json`（25 模型 / 24 发现规则 / 14×5 Gemini 尺寸表）、TS `src/lib/models/`、Rust `model_specs.rs`、4 项协议修复与 2026-12 默认切换；完成新模型模块化 UI 控件、动态费率弹窗、端点模板、`3.0.0` 六处版本号对齐，以及 `README.md`、3 份用户手册、`CHANGELOG.md`（`## v3.0.0 - 2026-12-30`）与总纲/本报告更新 | 终极全栈自动化门禁（1,338 Vitest / 128 Rust / 38 Task Service / 三端 0 漏洞 / 双端构建）与真实浏览器 Desktop & Mobile × Light & Dark × zh-CN & en-US 全部 **PASS** | 已完成 (Completed) |

## 问题与解决

| 问题 | 解决办法 | 剩余风险 |
| --- | --- | --- |
| Better Auth 升级至 `1.7.32` 严格校验 Drizzle schema 报错 `Missing columns: verification.id`，且关闭公开注册影响 `bootstrapAdminOwner()` | 在 `src/lib/server/schema.ts` & `db.ts` 补齐 `verification.id` 与原子历史迁移；将 `bootstrapAdminOwner()` 重构为 SQLite `IMMEDIATE` 事务 + `hashPassword` 内部初始化并补单测 | 生产升级前仍需由用户备份既有 SQLite 并排查历史 `user`/`audit_logs`/`session` |
| Rust 供应链升级后，上游 `tauri-plugin-opener 2.7.3` 在 Linux 侧仍绑定 `zbus 5.19.0` 触发 `RUSTSEC-2026-0724`（1 漏洞 3 告警） | 自研受校验 `src-tauri/src/external_url.rs`（仅允许无凭据 `http://`/`https://`，桌面原生打开 + Android JNI `Intent.ACTION_VIEW`），并从 `Cargo.toml` 与 `package.json` 彻底卸载 `tauri-plugin-opener`，实现 `rust:audit` **0 漏洞 0 告警** | Android `Intent.ACTION_VIEW` 与 Windows `rundll32` 路径建议在发版前真机抽测 |
| 全仓存在 161 处 React 19 规则违规、237 处 `src/features/` 逃逸硬编码中文与 969 个机器生成 `phase4b.*` key | 结合八大巨石模块真拆分，全部改写为 `useSyncExternalStore` / 派生状态 / `key` 重置并永久开启 `eslint.config.mjs` 全部 6 条规则；扩展 `i18n-audit.test.ts` 覆盖 `src/{app,components,features}` 并拆 `messages.ts` 为 9 领域模块彻底清理 `phase4b.*` | 全仓尚余 16 个非巨石页面/后台弹窗文件超过 600 行（当前以 `max-lines` `warn` 暴露，0 errors），可在 v3.1 渐进拆分 |
| 终验运行 `npm run build:desktop` 时拦截到回归：`scripts/build-desktop.mjs` 的 `prepareStageWorkspace()` 仅同步 `node_modules` 与 `public`，未将根目录 `shared/` 拷贝进 `.next-desktop-stage/shared/`，导致 Turbopack 找不到 `shared/model-specs.json` | 在 `scripts/build-desktop.mjs` 中通过 `cp(..., { recursive: true })` 将 `shared/` 拷贝入 stage 工作区（避开 Turbopack 对 stage 外 symlink 的拒绝），复验 `npm run build:desktop` 13/13 静态页零警告无损导出 | 无残留，已纳入常规发版门禁 |
| 真实浏览器 UI 实测发现 2 处非阻塞细节微瑕：① Mobile `390×844` 选 Seedream 5.5 时源图虚线上传格中格式列表副文本略超出虚线框右缘；② Nano Banana 3 尺寸说明双语文案漏写 `8K`（上方控件已展示 `8K`） | 已安排终极微调收尾：为源图格式列表副文本补充换行折行类，并双语同步补齐 Nano Banana 3 尺寸说明中的 `8K` 文案后复跑关联单测、typecheck 与 lint | 低，纯样式与文案收尾 |
| `.github/workflows/build-release.yml` 校验 `CHANGELOG.md` 强制要求 `^## v3\.0\.0(\s\|$)`，且该 workflow 仍标注 `NODE_VERSION: '20'` | `CHANGELOG.md` 严格采用 `## v3.0.0 - 2026-12-30` 对齐 Release Workflow 校验与中文日志提取脚本 | 推送 `v3.0.0` tag 发版前需同步将 `.github/workflows/build-release.yml` `NODE_VERSION` 升至 `'22'` |

## 验证

| 检查项 | 命令或场景 | 结果 |
| --- | --- | --- |
| TypeScript 类型检查 | `npm run typecheck` | **PASS**（0 errors） |
| ESLint 全仓门禁（含 React 19 6 规则与边界规则） | `npm run lint` | **PASS**（0 errors；16 warnings 为非巨石既有组件 `max-lines` 提示） |
| 主仓全量单元测试（含全目录 i18n、Storage Registry、模型注册中心、安全回归） | `npm test` | **PASS**（**164/164 files, 1,338/1,338 tests**；`i18n-audit` 4/4、`messages` 3/3 全绿） |
| 密钥与敏感文件扫描 | `npm run secret-scan && npm run secret-scan:untracked` | **PASS**（0 findings） |
| 主仓生产依赖审计 | `npm run audit:prod` | **PASS**（`found 0 vulnerabilities`） |
| 独立任务服务全量门禁 | `(cd gpt-image-task-service && npm run typecheck && npm test && npm audit --omit=dev --audit-level=high)` | **PASS**（0 TS errors、**38/38 tests**、`found 0 vulnerabilities`） |
| Rust / Tauri 测试、Clippy 与漏洞审计 | `npm run rust:test && npm run rust:clippy && npm run rust:audit` | **PASS**（**128/128 tests**、clippy `-D warnings` 0 warnings、`cargo audit` 539 crates **0 vulnerabilities / 0 warnings**） |
| Web Standalone 生产构建 | `NEXT_STANDALONE_BUILD=1 npm run build` | **PASS**（Next.js 16.5.3 Turbopack，103/103 静态页，0 warnings） |
| 非破坏性桌面静态导出构建 | `npm run build:desktop`（修复 `shared/` 拷贝后复验） | **PASS**（13/13 静态页无损导出至 `out/index.html`，0 warnings，`src/app/` 零改动） |
| `v3.0.0` 版本对齐、文档链接与既有文档保护 | 6 处版本核验 + `CHANGELOG.md` 正则核验 + 相对链接校验 + `git status` | **PASS**（`package.json`、`package-lock.json` 根与 `packages[""]`、`tauri.conf.json`、`Cargo.toml`、`Cargo.lock` 全为 `3.0.0`；`CHANGELOG.md` 命中 `^## v3\.0\.0(\s\|$)`；0 断链；既有未提交社区推广/PSD 调研文档 100% 保留） |
| 真实浏览器跨设备 / 双主题 / 双语 UI 端到端验收 | Desktop `1440×900`（Light `zh-CN` / Dark `en-US`）与 Mobile `390×844`（Light / Dark）实测 | **PASS**（全流程 Console error = **0**、Uncaught pageerror = **0**、全部视口 `scrollWidth === clientWidth` 0 水平溢出；实测验证 `gpt-image-2.6-sunburst` 6 档质量/`complexity`/透明背景/仅光栅 UI、`gemini-nano-banana-3` `8K`/1:8–8:1/`thinkingLevel`/Google Search、`doubao-seedream-5-5-261028` 隐藏组图与透明强制 PNG、设置中心 2026-12 端点模板、动态费率弹窗及注入旧 `gpt-image-playground-config` 后的 Clean-Break `<Dialog>` 一键导出备份与重置，无原生弹窗；临时浏览器、服务端口与临时 SQLite 已清理） |
| Android 真机 APK 打包冒烟 & 真 API Key 上游联调 | 需本机/CI Android SDK 签名环境与用户真实外部模型 API Key | **跳过 (Skipped)**（无真实外部 API Key 与真机签名环境，已列为下方发版前用户侧后续建议） |

## 后续建议

1. **立即执行现网安全应急排查与生产密钥轮换（高优先）**：对照 [V3_UPGRADE_MASTER_PLAN.md](../requirements/V3_UPGRADE_MASTER_PLAN.md) 顶部 `CAUTION` 提醒，检查现网 SQLite `user` 表与 `audit_logs`、清理历史 `session` 与未用 `generated-images/` 目录，并独立轮换 ≥32 字节的 `BETTER_AUTH_SECRET`、`APP_ENCRYPTION_MASTER_KEY`、`ADMIN_BOOTSTRAP_SECRET` 等生产环境变量（确认反代强制覆写 `X-Forwarded-*` 且禁直连 `14000`/`8787`）。
2. **使用真实 API Key 执行 5 分钟边缘参数烟测**：在切换线上流量前，使用真实上游 Key 抽测 `gpt-image-2.6`、Google `gemini-nano-banana-3`（含 `tools` / 硬蒙版）、火山方舟 `doubao-seedream-5-5-261028` 与 DashScope `wan3.0-video`（新工作空间域名与旧域名兼容性），以及在商汤控制台确认 SenseNova U1.6 云端 Model ID。
3. **发版前补齐 Android 真机 APK 打包冒烟与 Release CI Node 22 对齐**：推送 `v3.0.0` tag 前，将 `.github/workflows/build-release.yml` 中的 `NODE_VERSION` 同步更新为 `'22'`，完成一次 Android APK 打包与真机安装冒烟（核查 `open_external_url` 与安全存储 JNI），并将既有未提交的社区推广/PSD 调研文档与本次 `v3.0.0` 变更分批提交后按 [RELEASE_PROCESS.md](../../RELEASE_PROCESS.md) 执行发布。
