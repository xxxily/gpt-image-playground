---
title: v3.0 安全加固与依赖升级规范
summary: GPT Image Playground v3.0 全面安全审计基线、Critical/High/Medium/Low 漏洞修复契约、跨运行时依赖升级矩阵与现网应急/运维加固清单。
createdAt: 2026-12-27
status: draft-plan
baselineVersion: 2.15.13
---

# v3.0 安全加固与依赖升级规范

> **相关文档交叉链接**
> - 总纲与分阶段路线图：[v3.0 大版本升级总纲](./V3_UPGRADE_MASTER_PLAN.md)
> - 架构瘦身与工程规范重构：[v3.0 架构与工程重构规划](./V3_ARCHITECTURE_AND_ENGINEERING_REFACTOR_PLAN.md)
> - 模型生态与注册中心规范：[v3.0 模型生态与注册中心规范](./V3_MODEL_ECOSYSTEM_AND_REGISTRY_SPEC.md)
> - 兼容退场策略（v3 同步改版）：[兼容退场策略](./COMPATIBILITY_SUNSET_POLICY.md)
> - 历史依赖安全排查参考：[依赖漏洞修复与依赖安全全面排查需求文档](./DEPENDENCY_SECURITY_AUDIT_REQUIREMENTS.md)

## 文档元信息

| 项目 | 说明 |
| --- | --- |
| 适用范围 | Web（Next.js 16 App Router + API Routes）、Tauri 2 Desktop（静态导出 + Rust Proxy）、Tauri Android、独立任务服务（`gpt-image-task-service/`）、Docker 与生产部署侧 |
| 审查基线 | `v2.15.13`（审计日期：2026-12-27；已完成全仓只读安全审查与独立交叉核验） |
| 升级前提 | **v3.0 采用 Clean-Break 原则**：当前用户量较少，不再为不安全的历史设计背负向前/向后兼容包袱；优先根治安全边界与依赖风险，再推进架构拆解与新模型接入 |
| 执行阶段定位 | **Phase 0（安全止血、CI 修复与供应链升级）** 为首要准入门禁；部分深度架构项联动 Phase 1–2 |

> [!CAUTION]
> **现网紧急处理提醒（先于 v3 开发立即核查）**：在进入 v3.0 编码前，运维侧应立即完成第五节中的 **5.1 现网应急排查与密钥轮换**（排查 C1 公开注册 `viewer` 账号与 `audit_logs` 中历史 `session.token` 泄露、排查 C2 `generated-images/` 异常文件、检查并轮换生产密钥及阻断构建参数泄露）。

---

## 一、审计基线与 2026 CVE / GHSA / RUSTSEC 清单

### 1.1 自动化审计实测基线（2026-12-26 / 2026-12-27）

| 审计维度 | 执行命令 | 实测结果 | 关键发现 |
| --- | --- | --- | --- |
| 主仓库全部 Node 依赖 | `npm audit --json` | **FAIL**：**26 个漏洞包**（Critical **4** / High **6** / Moderate **13** / Low **3**；总依赖 713） | `next`、`better-auth`、`vite`、`cross-spawn`、`zod`、`sharp`、`brace-expansion`、`js-yaml`、`browserslist`、`source-map-js` |
| 主仓库生产 Node 依赖 | `npm audit --omit=dev --json` / `npm run audit:prod` | **FAIL**：**14 个漏洞包**（Critical **3** / High **3** / Moderate **5** / Low **3**；prod 依赖 245） | `better-auth@1.6.25` 将 `vitest` 拖入树且 `package.json` `overrides` 死锁 `vite@6.4.3` 导致 Critical RCE 进入 prod 审计 |
| 主仓库过时依赖 | `npm outdated --json` | **48 个**直接/可选依赖落后 | `next`、`react`/`react-dom`、`better-auth`、`zod`、`openai`、`better-sqlite3`、`@aws-sdk/*`、`@tauri-apps/*` 均落后多个安全版本 |
| 独立任务服务依赖 | `(cd gpt-image-task-service && npm audit --json && npm outdated --json)` | **FAIL**：**8 个漏洞包**（High **5** / Moderate **3**；总依赖 80） | 钉死的 `@hatchet-dev/typescript-sdk@1.23.1`（最新 `1.53.1`）拖入旧版 `axios`（24 条通告）、`follow-redirects`、`form-data`，叠加 `@grpc/grpc-js@1.14.4` 与 `zod@4.4.3` |
| Tauri Rust 依赖 | `npm run rust:audit`（`cargo audit --file src-tauri/Cargo.lock`） | **FAIL**：**28 个安全漏洞 + 21 个告警**（11 unmaintained / 7 unsound / 3 yanked；扫描 640 crates） | `rustls`、`rustls-webpki`、`webpki-roots`、`zip`、`serde_json`、`quinn-proto`、`quinn-udp`、`quick-xml`、`cookie`、`url` 命中 2026 漏洞；且 `Cargo.lock` 存在 `reqwest` `0.12.28` 与 `0.13.3` 双主版本 |
| 密钥与环境文件扫描 | `npm run secret-scan` & `npm run release:env-check` | 已跟踪文件 0 命中内置 4 条正则 | `.env.production` **处于 Git 跟踪状态**（被 `scripts/secret-scan.mjs:115` 白名单放行）；内置扫描规则仅 4 条，覆盖偏窄 |

### 1.2 核心依赖 2026 高危/严重漏洞明细（本地审计 + 联网交叉核查）

#### A. Node / Web 主仓库核心漏洞

| 依赖与当前锁定版本 | 严重级别 | 精确 CVE / GHSA 编号与受影响范围 | 漏洞摘要 | 最低安全版本 / 最新版本 |
| --- | --- | --- | --- | --- |
| `next@16.3.5` | **Critical** | `GHSA-vcvr-r3jv-pc5j` / **`CVE-2026-94545`**（`>=16.2.0 <16.3.6`）<br>`GHSA-2464-fhr4-w9xw` / **`CVE-2026-96889`**（`>=16.0.0 <=16.4.0`，关联 `sharp`/`librsvg`）<br>`GHSA-673q-mjm6-r5xr`（`>=16.0.0 <=16.4.0`）<br>`GHSA-cjq9-62q9-8jv4` / **`CVE-2026-94483`**（High，`<16.3.8`）<br>`GHSA-p3m5-59mp-jv5r`（High，`<=16.4.0`）<br>另含 12 条中低危（`GHSA-pc58-hwjq-p385`、`GHSA-7qx7-33qx-rqx2`、`GHSA-f3mh-rxg3-f5g2`、`GHSA-4jqv-mc3x-m676`、`GHSA-mcj8-r9mp-w47p` 等，`<=16.4.4`） | `next/og` `ImageResponse` RCE、Image Optimization SVG 未认证 RCE、`use cache` TypedArray 反序列化 RCE、Image Optimization SSRF、Server Actions DoS、自托管响应注入与缓存投毒 | `>=16.4.5` / **`16.5.3`** |
| `react@19.2.7` & `react-dom@19.2.7` | **Critical** | **`CVE-2026-126187`**（Critical，CVSS 9.5，`19.2.0–19.2.8`）<br>**`CVE-2026-23864`**、**`CVE-2026-23869`**（High） | React Server Components（RSC）Flight 协议处理多 TypedArray 载荷时存在未认证反序列化 RCE 与 CPU 耗尽/递归 DoS（注意 `npm audit` 未单独告警 `react`，必须与 `next` 同步升级） | `>=19.2.9` / **`19.3.1`** |
| `better-auth@1.6.25` & `@better-auth/drizzle-adapter@1.6.25` | **Critical** | `GHSA-965c-763c-88jm`（Critical，`<1.7.7`）<br>`GHSA-r4xp-prcw-77qf`（High，`<1.7.7`）<br>`GHSA-q84f-53jg-9ppm`（High，`<1.7.0-rc.3`）<br>`GHSA-q747-mqgr-4gh7`（High，`<1.7.16`）<br>`GHSA-44jh-23m7-hpcf`（Low，`<1.7.7`）<br>v1.7.16 安全汇总：`CVE-2026-53517`、`CVE-2026-134320`、`CVE-2026-134314`、`CVE-2026-134317` | OAuth state 可当 Magic Link 接管他人账号、OAuth Proxy 越权、设备登录确认页缺权限展示、未验证手机号抢注、Refresh Token 并发竞争及插件鉴权绕过 | `>=1.7.16` / **`1.7.32`** |
| `vite@6.4.3`（被 `overrides` 锁死） | **Critical** | `GHSA-p4f5-76q4-ffq7`（Critical，`<6.4.6`）+ `GHSA-587h-7wmj-h5pm`（High）+ 4 条中低危（`<=6.4.3`） | 暴露于网络的开发服务器 RCE、`launch-editor` 参数注入与 `server.fs.allow` 越权读取 | 移除锁死，升至 `>=6.4.6` |
| `cross-spawn`（dev 传递依赖） | **Critical** | `GHSA-ghv9-86vm-4v8m`（Critical）、`GHSA-m6qr-m48x-3xhh`（High）、`GHSA-w3gc-668g-rf8f`（High，`<7.1.1`） | Windows 平台命令注入与参数注入 | `>=7.1.1` |
| `zod@4.4.3`（主仓 + Task Service） | **High** | `GHSA-mrhx-c7xc-m3w5`（`<4.6.6`） | 校验超大受限集合时内存耗尽（OOM DoS） | `>=4.6.6` / **`4.6.7`** |
| `sharp@0.35.4`（被 `overrides` 指定） | **High** | `GHSA-wq5f-xc86-pv6w` / **`CVE-2026-96889`**（`<0.35.5`） | 内置 `librsvg` SVG 处理高危漏洞（与 Next.js Image Optimization SVG RCE 联动） | `>=0.35.5` |
| `source-map-js` / `brace-expansion@1.1.14` / `js-yaml` / `browserslist` | **High** | `GHSA-68fv-2mgg-jv7q`；`brace-expansion` 6 条（含 `CVE-2026-14257` 绕过 `GHSA-rgw5-rvv9-x895`，`<1.1.21`）；`js-yaml` 4 条（含 `CVE-2026-59870`，`<4.3.2`）；`browserslist` 2 条（`<=4.28.6`） | 事件循环阻塞 DoS、指数/二次展开 CPU/内存耗尽、原型写入崩溃 | 随主依赖与 `overrides` 清理升级 |
| `fast-xml-parser`（经 `@aws-sdk/xml-builder`）& `vitest@4.1.8` / `@vitest/mocker` | **Moderate** | `GHSA-7cfw-w2rf-f3jc`、`GHSA-474x-hrwr-fgx4`；`GHSA-82fw-gwwq-j7x9`（路径穿越）、`GHSA-qxg6-89mg-rqv8`（Mock 代码注入） | XML 属性扫描二次复杂度 ReDoS；Vitest Mock 任意文件读取与代码注入 | 升级 `@aws-sdk/*` 至 `^3.1197.0`、`vitest` 至 `>=4.1.12` |
| `better-sqlite3@12.10.0` & `drizzle-orm@0.45.2` | **关注项** | SQLite 2026 引擎漏洞（`CVE-2026-159502`、`CVE-2026-119591`、`CVE-2026-154739`）；`drizzle-orm` `CVE-2026-39356`（已于 `0.45.2` 修复） | SQLite 深层表达式栈耗尽与 FTS5 堆溢出风险 | `better-sqlite3` 升 `^13.2.0`（或 `12.11.1+`），`drizzle-orm` 升 `^0.45.4` |

#### B. `gpt-image-task-service` 漏洞清单（8 包）

| 依赖 | 严重级别 | 精确 GHSA 编号与核心风险 | 修复路径 |
| --- | --- | --- | --- |
| `@grpc/grpc-js@1.14.4` | **High** | `GHSA-m9gg-hp2v-232j`（`getAuthContext` 可能将未授权证书视为已授权，`<1.14.5`）、`GHSA-f596-whhp-79r4`（Low） | 升级至 `^1.14.7` |
| `axios`（经 `@hatchet-dev/typescript-sdk@1.23.1`） | **High** | 24 条通告（`<1.22.0`），含 `GHSA-r4gj-5m52-g5wh`（fetch 适配器忽略 `maxRedirects: 0` 致 SSRF）、`GHSA-3pq3-5fj3-cg6v`（HTTP/2 绕过 DNS/代理控制）、`GHSA-m8m8-qj5v-23w3`（Socket 劫持）、`GHSA-c29m-xwm3-cm6r` & `GHSA-mghh-pgcx-3jjj`（ReDoS） | 升级 `@hatchet-dev/typescript-sdk` 至 `^1.53.1` |
| `follow-redirects`（间接） | **High** | `GHSA-q3jh-wrc6-jgq8`、`GHSA-8r9p-f939-6h3c`、`GHSA-mrwp-f3q8-3g9p`（跨源重定向凭据头剥离绕过） | 随 Hatchet SDK 升级同步拉升 |
| `form-data`（间接） | **High** | `GHSA-hmw2-7cc7-3qxx`（multipart 字段名/文件名未转义导致 CRLF 注入，`<4.0.6`） | 升级至 `>=4.0.6` |
| `zod@4.4.3` | **High** | `GHSA-mrhx-c7xc-m3w5`（`<4.6.6`） | 升级至 `^4.6.7` |
| `protobufjs` / `qs` / `semver` | **Moderate** | `GHSA-j3f2-48v5-ccww`、`GHSA-vr58-973w-rrxh`、`GHSA-x5fp-wj9c-mxmx`、`GHSA-4mjr-xmp4-gh2g`、`GHSA-rfgr-cjwv-66j6` | 升级锁文件同步拉齐 |

#### C. Tauri & Rust 生态漏洞清单（28 条 RustSec + Tauri 2026 CVE）

| Crate / 插件与锁定版本 | 编号与严重度 | 漏洞摘要 | 修复版本 |
| --- | --- | --- | --- |
| `tauri@2.11.0` & `@tauri-apps/api@2.11.0` | **`CVE-2026-42184`**（High，CVSS 8.8） | Windows/Android 下 `is_local_url()` 源混淆，外部匹配域名可冒充本地源调用受保护 IPC | `>=2.11.1`（建议 `^2.13.x`） |
| `tauri-plugin-updater@2.10.1` | **`CVE-2026-95624`**、**`CVE-2026-95626/95627`** | Updater `check` IPC 接受前端 JS 传入 `allowDowngrades`；CSP/scheme 处理缺陷 | `>=2.14.1` |
| `rustls@0.23.40` | `RUSTSEC-2026-0285`（`CVE-2026-123613`）、`0346`（`CVE-2026-123609`）、`0348`（`CVE-2026-123610`）、`0349`（`CVE-2026-123611`） | TLS 1.3 加密边界绕过、`Debug` 输出泄露 TLS 密钥、1 GiB Brotli 证书认证前内存耗尽、未认证 ServerHello 密钥交换降级 | `>=0.23.46` |
| `rustls-webpki@0.103.13`、`webpki-roots@1.0.7`、`webpki-root-certs@1.0.7` | `RUSTSEC-2026-0382`、`0381`、`0383` | 证书链校验可能信任已吊销的 emSign 中间 CA | `rustls-webpki >=0.103.16`、`webpki-roots* >=1.0.10` |
| `zip@4.6.1` | `RUSTSEC-2026-0367`、`0368`、`0369`、`0429`、`0545`、`0548` | 解压保留 SUID/SGID 提权、符号链接目录逃逸与目标权限覆写、AES 认证绕过、头不一致与进程中止 | `>=9.0.5`（随 Tauri/updater 工具链升级） |
| `quinn-proto@0.11.15` & `quinn-udp@0.5.14` | `RUSTSEC-2026-0338..0342`、`0523`、`0524`、`0538`（8 条） | QUIC 接收缓冲绕过、无限增长、零长帧 panic、空转死循环 DoS | `quinn-proto >=0.11.19`、`quinn-udp >=0.5.16` |
| `serde_json@1.0.149` | `RUSTSEC-2026-0649`、`0650`、`0659` | 非可信输入解析 `Value` 栈溢出、`RawValue` 跳过 JSON 校验、`bool` 键非 UTF-8 错误 | `>=1.0.157` |
| `quick-xml@0.39.2` | `RUSTSEC-2026-0194`、`0195`（High，CVSS 7.5） | 命名空间无界内存分配与重复属性二次复杂度 DoS | `>=0.41.0` |
| `cookie@0.18.1` & `url@2.5.8` | `RUSTSEC-2026-0594`（Medium）、`RUSTSEC-2026-0592` | `fork` 后私有 Cookie nonce 重复；嵌套 `blob:` URL 导致 `Url::origin()` 栈溢出 | `cookie >=0.18.3`、`url >=2.5.9` |
| Unsound 告警（7 项，含 `tokio@1.52.1`） | `RUSTSEC-2026-0386`（`tokio`）、`0717`（`tao`）、`0486`（`rustix`）、`0190`（`anyhow`）、`0221`、`0097`、`2024-0429` | 含 `AsyncFd::new` I/O 安全违例等；注意升级 `tokio` 时**跳过已被 yank 的 `1.54.0`（`CVE-2026-115567`）**，直接升至 `>=1.54.1` | `cargo update` 同步升级 |

### 1.3 `package.json` `overrides` 专项审查（`package.json:105-114`）

当前 `package.json:105-114` 的 8 条 `overrides` 已成为**安全升级阻力源**：

| Override 条目 | 当前值 | 风险定性 | v3 处置动作 |
| --- | --- | --- | --- |
| `"vite"` | `"6.4.3"` | **反向锁死 Critical RCE**（`<6.4.6`） | **直接删除**，让 `vitest`/`@tailwindcss/vite` 解析最新安全版 |
| `"@better-auth/core"` | `"1.6.25"` | **精确锁死阻断 `better-auth` 升 1.7.32** | **直接删除** |
| `"@better-auth/utils"` | `"0.4.2"` | **精确锁死阻断 `better-auth` 升 1.7.32** | **直接删除** |
| `"sharp"` | `"^0.35.4"` | 允许落入受 `CVE-2026-96889` 影响的 `0.35.4` | 删除或临时设为 `>=0.35.5`（随 `next@16.5.3` 复核） |
| `"brace-expansion"` | `"^1.1.14"` | 允许落入受 6 条高危 DoS 影响的 `<1.1.21` | 删除（升级 `eslint`/`typescript-eslint` 后由上游满足） |
| `"postcss"` / `"nanoid"` / `"esbuild"` | `"^8.5.25"` / `"^3.3.18"` / `"0.28.1"` | 历史审计遗留覆盖 | 全量移除后执行 `npm audit` 复核，仅在确有上游未修的传递漏洞时才设带注释与过期条件的临时覆盖 |

---

## 二、代码与配置安全问题分级修复契约

### 2.1 Critical（P0 阻断级：Phase 0 必须 100% 清零）

#### C1. Better Auth 开放公开注册 + 审计日志明文记录 Session Token + `viewer` 越权读取
- **精确位置**：
  - `src/app/api/auth/[...all]/route.ts:4-27`
  - `src/lib/server/auth.ts:145-148`（`emailAndPassword` 未设 `disableSignUp: true`）
  - `src/lib/server/auth.ts:249-287`（`bootstrapAdminOwner` 内部依赖 `/api/auth/sign-up/email`）
  - `src/lib/server/auth.ts:364`（`loginAdmin` 将 `payload.token || payload.user.id` 写入 `audit_logs.targetId`）
  - `src/lib/server/admin-api.ts:68` 及全部默认/显式放行 `viewer` 的后台读取接口（`audit-logs:14`、`audit:8`、`users:8`、`account-users:12`、`account-integrations:19`、`short-links:13`、`managed-task-services:25`、`showcase-media/[id]:17`）
- **根因与触发链路**：
  1. `/api/auth/[...all]` 全量暴露 Better Auth 端点，且 `emailAndPassword` 默认 `disableSignUp: false`，任意互联网未认证访客可直接注册获得 `role: 'viewer', status: 'active'` 后台账号及有效会话。
  2. 该自注册 `viewer` 可立即调用上述后台 GET 路由读取全部审计日志、管理员清单、用户影子账户资料、内网 New API 集成地址、短链数据与未发布专题媒体。
  3. 更严重的是，`loginAdmin`（`auth.ts:364`）将 Better Auth 签发的原始 `payload.token` 直接落入 `audit_logs.targetId`，导致 `viewer` 读取审计日志即可看到管理员/Owner 原始会话 Token（若同时发生 `BETTER_AUTH_SECRET` 泄露或弱密钥，可直接伪造签名 Cookie 接管 Owner）。
  4. 直接请求 `/api/auth/sign-in/email` 还能绕过 `/api/admin/login` 的限流、账号 `status !== 'active'` 拦截与登录审计。
- **v3 彻底修复契约**：
  1. 在 `createAdminAuth()` 中强制配置 `emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 }`。
  2. **⚠️ 实施避坑（强制同步改造 `bootstrapAdminOwner`）**：`src/lib/server/auth.ts:249-287` 中的 `bootstrapAdminOwner()` 当前内部调用 `auth.handler('/api/auth/sign-up/email')`；开启 `disableSignUp: true` 后该调用将被 Better Auth 拒绝，导致首次初始化 Owner 失败。必须将 `bootstrapAdminOwner()` 改为服务端内部受控初始化路径（在 SQLite `IMMEDIATE` 事务内原子检查 `ownerCount === 0`，使用 `hashPassword()` 写入 `user` 与 `account` 表后签发会话，同时消除并发竞态）。
  3. 收窄或移除对外通配路由 `src/app/api/auth/[...all]/route.ts`：管理后台认证统一收口到自有 `/api/admin/login`、`/api/admin/logout`、`/api/admin/bootstrap`，对外拒绝 `/api/auth/sign-up/*`、`/api/auth/sign-in/*` 等直通端点。
  4. 修改 `loginAdmin()`（`src/lib/server/auth.ts:364`）：`audit_logs.targetId` 严禁写入 `payload.token`，改为写入 `payload.user.id` 或非敏感的 `session.id`（并在 `recordAuditLog` 增加敏感键/token 形态断言过滤）。
  5. 重构角色最小权限矩阵：`viewer` 仅限只读业务看板/专题预览；**禁止 `viewer` 访问** `/api/admin/audit-logs`、`/api/admin/audit`、`/api/admin/users`、`/api/admin/account-users*`、`/api/admin/account-integrations*`（仅限 `owner`/`admin`，其中敏感凭证操作仅 `owner`）。
  6. 启动校验：生产环境缺少 `BETTER_AUTH_SECRET` 或长度 `< 32` 字节时直接 fail-closed 报错拒绝初始化认证实例。
- **验收测试清单**：
  - `POST /api/auth/sign-up/email` 返回 `403`/`404`；`POST /api/auth/sign-in/email` 无法绕过 `/api/admin/login` 限流。
  - 空库状态下 `POST /api/admin/bootstrap` 仍可正常创建唯一 Owner 并成功登录，并发两次 bootstrap 仅一次成功。
  - 管理员登录后检查 `audit_logs.targetId` 不包含 `session.token` 原文。
  - `viewer` 角色请求 `GET /api/admin/audit-logs`、`GET /api/admin/users`、`GET /api/admin/account-users`、`GET /api/admin/account-integrations` 全部返回 `403`。

---

#### C2. 未认证存储型 XSS + 客户端覆写服务端落盘策略 + 未认证删文件
- **精确位置**：
  - `src/app/api/history-assets/route.ts:63-91`
  - `src/app/api/image/[filename]/route.ts:11-39`
  - `src/app/api/images/route.ts:340,357-380`（**交叉核验新增高危**：允许客户端通过 `x_config_storage_mode=fs` / `x-storage-mode: fs` 强制覆盖服务端 `NEXT_PUBLIC_IMAGE_STORAGE_MODE=indexeddb` 落盘）
  - `src/app/api/image-delete/route.ts:34-80`（**交叉核验新增高危**：未配置 `APP_PASSWORD` 时允许未认证删除 `generated-images/` 下任意文件）
- **根因与触发链路**：
  1. `POST /api/history-assets` 在未设 `APP_PASSWORD`（公开部署默认）时免鉴权、忽略 `NEXT_PUBLIC_IMAGE_STORAGE_MODE=indexeddb` 直接写盘；且仅检查客户端自报的 `file.type.startsWith('image/')`，不检查扩展名与魔数，允许上传 `.svg` 或伪装 MIME 的 `.html` 文件。
  2. `GET /api/image/[filename]` 零鉴权，通过 `mime-types` `lookup(filename)` 按扩展名直接返回 `text/html` / `image/svg+xml`，且缺失 `X-Content-Type-Options: nosniff` 和 `Content-Security-Policy`，构成**未认证同源存储型 XSS**（可直接读取访问者 `localStorage` 中全部 API Key/S3 凭据并劫持同源后台/账户会话）。
  3. 同时，`/api/images` 允许客户端参数覆盖服务端存储策略强制写盘，`/api/image-delete` 在无密码时允许未认证删文件，共同形成完整的本地磁盘存储安全失控面。
- **v3 彻底修复契约（按跨报告统一裁决）**：
  1. **默认彻底下线 Web 端 `fs` 本地磁盘存储模式**：
     - 删除 `src/app/api/history-assets/route.ts`、`src/app/api/image/[filename]/route.ts`、`src/app/api/image-delete/route.ts` 三条路由；
     - 删除 `src/app/api/images/route.ts` 中的本地 `fs.writeFile` 路径及客户端 `x_config_storage_mode` / `x-storage-mode` 覆写逻辑；
     - Web 端统一走浏览器 IndexedDB + 用户自有 S3 对象存储，Desktop/Android 端走加固后的 Tauri 本地存储（见 H2）。
  2. **仅当用户明确提出单机内网 `fs` 刚需时的 Opt-in 兜底规范**（默认关闭 `ENABLE_SERVER_LOCAL_IMAGE_FS=false`）：
     - 强制接入访问门禁/账户鉴权；禁止客户端指定文件名，由服务端生成 `UUID + 白名单扩展名(.png/.jpg/.webp)`；经 `sharp` 完整解码并重编码剥离脚本/异常元数据；响应强制设置 `X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox` 与 `Content-Disposition: attachment`（或迁移至无 Cookie 独立媒体域）。
- **验收测试清单**：
  - 确认上述 3 条旧路由已移除（或默认返回 `404`），`/api/images` 传入 `x_config_storage_mode=fs` 不会在服务端磁盘产生任何文件。
  - 若启用 Opt-in 模式，上传 `.html`/`.svg`/伪造 MIME 文件均返回 `400/415`，读取响应头必含 `nosniff` 与 `sandbox` CSP。

---

#### C3. `POST /api/video/download` 完整回显型 SSRF + 请求体 API Key 外泄 + 视频路由缺失直链策略
- **精确位置**：
  - `src/app/api/video/download/route.ts:24-62`
  - `src/lib/video-route-helpers.ts:91-114`
  - `src/lib/video-providers/dashscope-video-generation.ts:242-250`
  - `src/lib/video-providers/openai-videos.ts:223-235`
  - `src/app/api/video/{create,poll,download,cancel}/route.ts`（全部 4 路由均未检查 `CLIENT_DIRECT_LINK_PRIORITY`）
- **根因与触发链路**：
  1. `POST /api/video/download` 仅对 `endpoint.apiBaseUrl` 调用 `validateEndpointUrl`，完全未对用户可控的 `body.resultRemoteUrl` 做 URL/DNS 安全校验。
  2. `dashscopeVideoAdapter.download` 与 `soraVideoAdapter.download` 直接把 `input.resultRemoteUrl` 交给 `buildServerFetcher` 发起服务端 `fetch()`（默认跟随重定向、无大小上限），随后路由将 `upstream.body` 与上游 `Content-Type` 原样回显给客户端，构成**未认证 Full-Read SSRF**（可读取云元数据 IMDS、本机与 Docker 内网服务）。
  3. **精确化说明**：`buildServerFetcher`（`video-route-helpers.ts:103-114`）自动将请求体中的 **`body.endpoint.apiKey`**（用户供应商密钥，非服务端 `process.env`）以 `Authorization: Bearer` / `x-goog-api-key` 注入到所有请求中，导致正常下载流会把用户的供应商 API Key 泄漏给第三方 OSS/CDN 域名或 302 跳转目标。
  4. 4 条视频路由均未检查 `CLIENT_DIRECT_LINK_PRIORITY`。
- **v3 彻底修复契约**：
  1. 对 `resultRemoteUrl` 与 `endpoint.apiBaseUrl` 强制接入 v3 统一安全网关 `safeFetch`（完整 DNS Pinning、禁止私网/保留地址、禁用自动重定向并逐跳复检、仅允许 `https:` 与 `443` 端口、设置最大响应体积上限如 200MB）。
  2. 拆分 `download` 用的无凭据 `safeDownloadFetcher`：当下载第三方签名结果 URL（如 OSS/CDN `resultRemoteUrl`）且 Origin 与 `endpoint.apiBaseUrl` 不同时，**严禁附带任何 `Authorization` / `x-goog-api-key` 头**。
  3. `POST /api/video/download` 响应强制校验 `Content-Type` 白名单（仅 `video/*`、`application/octet-stream`）并附加 `X-Content-Type-Options: nosniff`、`Content-Disposition: attachment`、`Content-Security-Policy: default-src 'none'; sandbox`。
  4. 全部视频代理路由统一接入 `CLIENT_DIRECT_LINK_PRIORITY` 与统一访问控制守卫；同时按架构规划联动修复 Rust `src-tauri/src/proxy/video.rs:111-178` 的 `Handle::block_on` 运行时 panic。
- **验收测试清单**：
  - `POST /api/video/download` 传入内网 IP、域名解析至内网 IP、`302` 跳转至内网 IP 或非视频 `text/html` 响应均被拒绝（`400/403/415`）。
  - 下载跨域 `resultRemoteUrl` 时，抓包/Mock 断言请求头不含 `Authorization` 与 `x-goog-api-key`。
  - 开启 `CLIENT_DIRECT_LINK_PRIORITY=true` 时，非官方视频 Base URL 被全部 4 条视频代理路由拒绝。

---

#### C4. 多条服务端代理路由 Header 绕过 SSRF 与服务端 Env API Key 窃取链
- **精确位置**：
  - `src/app/api/prompt-polish/route.ts:104-139`（Header `x-provider-api-base-url` 绕过 `bodyApiBaseUrl` 校验 + 混用服务端 Env Key）
  - `src/app/api/batch-plan/route.ts:102-137`（同上双缺陷）
  - `src/app/api/provider-models/route.ts:68-80`（零 `CLIENT_DIRECT_LINK_PRIORITY`、零 `validatePublicHttpBaseUrl` + 混用服务端 Env Key）
  - `src/app/api/images/route.ts:147-187,333-355,422-451`（0 处调用 `validatePublicHttpBaseUrl`；当 `CLIENT_DIRECT_LINK_PRIORITY=false` 时全部 4 供应商通道存在 SSRF + 混用服务端 Env Key）
  - `src/app/api/image-to-text/route.ts:185-200,649`（`L649` 已对最终 `apiBaseUrl` 做语法级校验无 Header 绕过，但仍存在无 DNS 校验及混用服务端 Env Key 窃取风险）
- **根因与触发链路**：
  1. **Header 绕过**：`prompt-polish:139` 与 `batch-plan:137` 仅校验了 body 的 `bodyApiBaseUrl`，构造最终 `apiBaseUrl` 时却回退读取未校验的请求头 `x-provider-api-base-url`，使客户端仅凭 Header 即可同时穿透 `CLIENT_DIRECT_LINK_PRIORITY` 与 `validatePublicHttpBaseUrl`。
  2. **缺失校验**：`/api/provider-models` 既未校验直链策略也未校验公网 URL；`/api/images` 在未启用 `CLIENT_DIRECT_LINK_PRIORITY` 时完全未对任何 Provider 的 `baseUrl` 做 SSRF 校验。
  3. **服务端 Env Key 窃取**：5 条路由均允许「客户端指定自定义 `baseUrl` + 留空 `apiKey` -> 服务端自动注入 `process.env.OPENAI_API_KEY / GEMINI_API_KEY / ANTHROPIC_API_KEY / VISION_TEXT_API_KEY / SENSENOVA_API_KEY / SEEDREAM_API_KEY`」，导致服务端环境变量密钥可被定向发送至任意外部服务器。
- **v3 彻底修复契约**：
  1. **硬性凭据隔离铁律（Server Key Isolation）**：抽离统一 `resolveServerProxyTarget()`：
     - 当使用服务端环境变量 API Key（`process.env.*_API_KEY`）时，**强制且仅允许**使用对应的服务端环境变量 Base URL 或官方默认 Base URL，**彻底忽略/拒绝**任何客户端传入的 `baseUrl`；
     - 当客户端传入自定义 `baseUrl` 时，**必须同时携带客户端自有 `apiKey`**（禁止回退任何服务端环境变量 Key）。
  2. **单一规范化输入**：删除隐式多通道 Header 兜底（统一只从受 Schema 校验的请求载体解析最终 `(apiBaseUrl, apiKey)`），先解析最终 URL，再统一依次执行 `CLIENT_DIRECT_LINK_PRIORITY` -> 统一 `safeFetch`（含 DNS Pinning 与重定向防护）。
  3. `/api/provider-models` 接入 `CLIENT_DIRECT_LINK_PRIORITY`、凭据隔离与 `safeFetch`（内网 Ollama/LM Studio 模型发现仅走浏览器直连或 Tauri Desktop 端，不经公共 Web 服务端中转）。
- **验收测试清单**：
  - 5 条路由全矩阵单测：传自定义 `baseUrl` + 空 `apiKey`（即使服务端配置了 Env Key）必须返回 `400` 且不发起任何出站请求。
  - `prompt-polish` / `batch-plan` 仅在 Header 传 `x-provider-api-base-url` 时不再被接受或绕过策略校验。
  - `/api/images`（含 `CLIENT_DIRECT_LINK_PRIORITY=false`）与 `/api/provider-models` 传入私网 IP / 指向私网的域名均被拦截。

---

#### C5. `gpt-image-task-service` 全端点零鉴权与自声明角色提权
- **精确位置**：
  - `gpt-image-task-service/src/server.ts:36-207`（全路由零认证；`L112` 仅校验明文 `x-managed-task-admin-role === 'owner'`；`L136` 无条件暴露 `/v1/admin/test/simulate-worker-crash`）
  - `gpt-image-task-service/src/assets.ts:127`（`token !== asset.downloadToken` 非恒定时间比较）
  - `gpt-image-task-service/src/runtime.ts:87-91`（纯内存 `tasks`/`idempotency` Map 无上限淘汰）
  - `gpt-image-task-service/Dockerfile:1-18`（未设非 root `USER`）
- **根因与触发链路**：
  - 主站后台虽可配置 `authMode: 'bearer'` 并发送 `Authorization: Bearer <token>`，但 Task Service 本身完全未实现任何鉴权校验；所有 `/v1/admin/*` 与 `/v1/tasks/*` 接口对网络可达者完全开放，且伪造请求头 `x-managed-task-admin-role: owner` 即可查看任意用户的完整 Prompt/参数/输入资产、修改重试策略或触发 Worker 崩溃模拟 DoS。
- **v3 彻底修复契约（按跨报告统一裁决：Phase 0 止血 + v3.0 默认隔离）**：
  1. **Phase 0 强制安全止血**：
     - 引入强制启动环境变量 `TASK_SERVICE_AUTH_SECRET`（缺失拒绝启动），对所有非 `/healthz` 接口实施服务间强鉴权（HMAC-SHA256 时间戳防重放签名或区分作用域的高熵 Bearer Token，使用 `crypto.timingSafeEqual`）；
     - 废除明文 `x-managed-task-admin-role` 头：管理员角色与权限仅由服务端签名 Token（JWT/HMAC claims）携带；
     - 从生产路由移除 `/v1/admin/test/simulate-worker-crash`（仅测试环境显式注入开启）；
     - `assets.ts:127` 改用 `crypto.timingSafeEqual` 校验下载 Token；为内存 Map 增加最大容量与 TTL 过期清理；
     - 修复 `gpt-image-task-service/src/url-safety.ts:53-63`（补齐 DNS 解析 + IPv6 `fe80::/10`、`ff00::/8`、`64:ff9b::/96`）；
     - `gpt-image-task-service/Dockerfile` 添加非 root 用户并默认仅绑定 `127.0.0.1`（或内网接口）；升级其全部 8 个漏洞依赖。
  2. **v3.0 范围边界**：同步修复主站 `/api/managed-tasks/query|result` IDOR（见 H4），并在主应用以 `MANAGED_TASKS_ENABLED=false` 默认关闭托管任务实验入口，不让完整数据库持久化与真实 Worker 改造阻塞 v3.0 主干（归入 v3.1 生产化或独立拆仓）。
- **验收测试清单**：
  - 未带有效服务间签名/Token 访问任意 `/v1/admin/*`、`/v1/tasks/*` 均返回 `401`；仅传明文 `x-managed-task-admin-role: owner` 返回 `401`/`403`。
  - 生产模式下请求 `/v1/admin/test/simulate-worker-crash` 返回 `404`。
  - 容器内执行 `id` 确认为非 root 用户；`cd gpt-image-task-service && npm audit --omit=dev` 0 High/Critical。

---

#### C6. 关键生产依赖存在 2026 Critical RCE 与 `overrides` 死锁
- **精确位置**：`package.json:63-80,105-114`、`package-lock.json`
- **根因**：`next@16.3.5`（3 枚 Critical RCE + 2 枚 High）、`react@19.2.7`（`CVE-2026-126187` RSC RCE）、`better-auth@1.6.25`（`GHSA-965c-763c-88jm` Critical 接管）、`overrides` 锁死 `vite@6.4.3`（Critical RCE）与 `@better-auth/core@1.6.25`。
- **v3 彻底修复契约**：按第三节依赖升级矩阵全量升级并清空过时 `overrides`，同时修复 `.github/workflows/quality.yml:6-7` 监听真实默认分支 `master`、补充 `gpt-image-task-service` 审计与 `npm run rust:audit` 强制门禁。

---

### 2.2 High（P1 高危：Phase 0 同步治理）

#### H1. 跨运行时 SSRF 防护碎片化、缺 DNS Pinning、重定向绕过与 SVG 反射型 XSS
- **精确位置**：
  - `src/lib/server-url-safety.ts:27-107`（无 DNS 解析、无 IP Pinning、漏 NAT64 `64:ff9b::/96`）
  - `src/app/api/image-proxy/route.ts:60-86,238-257,284-296`（`L247` 重定向未复调 `parseRemoteImageUrl` 可绕过 80/443 端口与凭证校验；`L284-296` 允许 `image/svg+xml` 同源返回构成反射型 XSS）
  - `gpt-image-task-service/src/url-safety.ts:53-63`（无 DNS 解析；漏 `fe81..febf`、`ff00::/8`、`64:ff9b::/96`）
  - `src-tauri/src/proxy/security.rs:14-48,199-205`（DNS 校验与连接未固定 IP 存在 TOCTOU；`is_unsafe_ipv6` 漏 `ff00::/8`、`64:ff9b::/96`、`2002::/16`、`2001:db8::/32`）
  - `src-tauri/src/proxy/remote_image.rs:23-32,58,136-148`（重定向回调仅调无 DNS 的 `validate_image_url` 且 `L136` 未剥离 IPv6 方括号 `[::1]`，导致跳转至 `[::1]` 或内网域名时会**先发请求**后才在 `L58` 被拒）
  - `src-tauri/src/proxy/s3.rs:11-18,79-114`（无 SSRF 校验且 `get` 无字节上限）
- **v3 彻底修复契约**：
  1. **Web 统一 `safeFetch` 网关**（参考 `src/lib/server/showcase/remote-media.ts` 重构为共享模块 `src/lib/server/safe-fetch.ts`）：
     - 补全 `BlockList`：IPv6 增补 `64:ff9b::/96`、`::ffff:0:0:0/96`、站点本地 `fec0::/10`、`::/96`；
     - 强制 `dns.lookup(hostname, { all: true, verbatim: true })` 校验**所有**返回地址均为公网 IP，并通过自定义 `lookup` / Undici Dispatcher 固定本次连接使用的已校验 IP（消除 DNS Rebinding）；
     - 默认 `redirect: 'manual'`，如需跟随重定向则每跳重新执行完整 URL 协议/端口/凭证 + DNS + IP 校验（上限 3 跳）。
  2. **`/api/image-proxy` 加固**：
     - 复用 `safeFetch`；明确拒绝 `image/svg+xml`（仅允许 `image/png`、`image/jpeg`、`image/webp`、`image/gif`、`image/avif`）；
     - 强制附加 `X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox`、`Cross-Origin-Resource-Policy: same-origin`。
  3. **Tauri Rust 统一安全网络层**：
     - `security.rs` 补全 IPv6 保留段（`ff00::/8`、`64:ff9b::/96`、`2002::/16`、`2001:db8::/32`、`2001::/32`、`100::/64`），并统一使用去方括号 `normalize_hostname`；
     - `remote_image.rs` 禁用 `reqwest` 自动重定向（`Policy::none()`），改为手动最多 3 跳循环：每跳先做 `validate_image_url` + `lookup_host` 全 IP 校验，再用 `ClientBuilder::resolve(host, validated_socket_addr)` 固定连接目标 IP；
     - `s3.rs` 为 `get` 增加硬性最大响应体字节限制（如 100MB）。
- **验收测试清单**：
  - 单元测试覆盖：`64:ff9b::7f00:1`、`[::ffff:127.0.0.1]`、`[::1]`、DNS 解析返回私网 IP、302 跳转至非 80/443 端口或内网域名、`/api/image-proxy` 返回 `image/svg+xml` 均被正确拦截。
  - Rust 单测覆盖：`remote_image` 重定向至 `http://[::1]/` 或私网目标前即中止（零实际外发请求）。

---

#### H2. Tauri 桌面端 IPC 任意本地文件读写删 + `csp: null` + `opener` 全通配 + Tauri 2.11.0 源混淆
- **精确位置**：
  - `src-tauri/src/proxy/local_image.rs:27-42`
  - `src-tauri/src/proxy/commands.rs:268-452`（`serve_local_image`、`delete_local_images`、`save_local_image`、`save_image_to_downloads`）
  - `src-tauri/tauri.conf.json:22-28`（`L23` `"csp": null`）
  - `src-tauri/capabilities/default.json:11-18`（`opener:allow-open-url` 配置 `"url": "*"`）
  - `src-tauri/Cargo.toml:23` / `package.json:58,62`（`tauri@2.11.0` 命中 `CVE-2026-42184`、`tauri-plugin-updater@2.10.1` 命中 `CVE-2026-95624`）
- **根因与触发链路**：
  - 前端 IPC 可传入任意绝对路径 `custom_storage_path`，直接通过 Rust 读写删宿主机任意目录文件，绕过 `assetProtocol.scope`；`save_image_to_downloads` 未限制扩展名允许落地脚本/可执行文件。
  - `tauri.conf.json:23` 关闭 CSP、`capabilities/default.json:11-18` 允许 `opener` 打开任意协议（含 `file://`、`smb://`、任意本地 URI Scheme）。叠加 `CVE-2026-42184`，任何 WebView XSS 或外部导航注入均可直接升级为本地文件读写与命令执行。
- **v3 彻底修复契约**：
  1. **收紧本地文件 IPC 边界**：
     - 废除前端任意传入 `custom_storage_path` 的接口签名；
     - 若需自定义图片目录，改为由 Rust 侧通过官方系统目录选择对话框（用户显式交互）选择并持久化已授权根目录（存于应用配置/受控状态），每次读写删必须 `canonicalize()` 校验目标路径严格位于授权根目录内（防符号链接逃逸）；
     - `serve_local_image`、`save_local_image`、`delete_local_images`、`save_image_to_downloads` 强制校验安全文件名与图片/视频扩展名白名单（仅 `.png/.jpg/.jpeg/.webp/.gif/.avif/.mp4/.webm`）。
  2. **启用 Tauri 严格 CSP**：在 `src-tauri/tauri.conf.json:23` 配置明确 CSP（如 `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' asset: http://asset.localhost https://asset.localhost blob: data: https:; connect-src 'self' ipc: http://ipc.localhost https:; frame-src https:; object-src 'none'; base-uri 'self'`，并消除需要 `unsafe-inline` 脚本的静态注入或使用 hash）。
  3. **收紧 Opener 权限**：`src-tauri/capabilities/default.json` 中 `opener:allow-open-url` 改为仅允许 `[{ "url": "https://*" }, { "url": "http://*" }]`，禁止任意 Scheme。
  4. **升级 Tauri 运行时与插件**：升级至 `tauri >= 2.13.x`、`@tauri-apps/api >= 2.13.0`、`tauri-plugin-updater >= 2.14.1`；核查更新逻辑不向前端暴露 `allowDowngrades`。
- **验收测试清单**：
  - Rust 单测验证：符号链接指向授权目录外、`..` 路径、非图片扩展名（`.sh`/`.bat`/`.exe`/`.html`）均返回 `ProxyError::bad_request`。
  - Tauri Desktop / Android 构建后验证外部链接仅能打开 `http(s)://`，`file://` 与自定义危险 Scheme 被 capabilities 拦截；CSP 生效且主流程/资产加载无报错。

---

#### H3. 无条件信任 `X-Forwarded-Host` / `X-Forwarded-For` 导致 CORS/CSRF 绕过、Better Auth 源投毒与全站限流失效
- **精确位置**：
  - `src/lib/server/request-origin.ts:75-87`
  - `src/lib/server/auth.ts:69-74,129-133,169-179`（动态 `trustedOrigins` + 无上限信任代理头 + 仅 20 槽位的 `authOrigin` 缓存易被伪造 Host 驱逐）
  - `src/lib/server/admin-api.ts:36-60`
  - `src/lib/server/account-api.ts:20-60,138-154`（`X-Forwarded-Host` 反馈进入 `Access-Control-Allow-Origin` + `Allow-Credentials: true`；限流键含 `User-Agent`）
  - `src/lib/server/security.ts:8,32-50`（`rateLimitStore` 无过期淘汰与容量上限，易 OOM）
  - `src/app/api/admin/login/route.ts:13-22`、`src/app/api/admin/bootstrap/route.ts:20-30`
  - `src/lib/server/short-links.ts:591-594`（调用 `checkInMemoryRateLimit(..., 'short-link-passphrase-failed', ...)` 后**丢弃返回值**，短链口令防爆破完全失效）
- **v3 彻底修复契约**：
  1. **静态受信 Origin 白名单**：新增显式配置 `PUBLIC_ALLOWED_ORIGINS`（或沿用规范化后的 `AUTH_TRUSTED_ORIGINS` + `NEXT_PUBLIC_SITE_URL`），**严禁将未校验的 `X-Forwarded-Host` 反射纳入** Better Auth `trustedOrigins`、`admin-api` CSRF 白名单、`account-api` CORS `Allow-Origin` 或短链目标源白名单；仅当显式开启 `TRUST_PROXY_HEADERS=true` 且推导出的 Origin 命中静态白名单时才予以采信。
  2. **重构 Better Auth 单例**：移除按任意 `authOrigin` 动态创建多实例的 `Map` 缓存，改为基于静态配置的单一/白名单 Origin 集合初始化。
  3. **限流器硬化**：
     - 仅在配置受信反代时按受信任代理跳数解析真实客户端 IP（直连场景取 socket/回退键），**从限流键移除 `User-Agent`**；
     - `rateLimitStore` 增加最大键数上限（如 10,000）与惰性/定期过期淘汰（或落地 SQLite 持久化限流表，避免重启清零与内存无限增长）；
     - 修复 `src/lib/server/short-links.ts:591-594`：在验证口令**之前**检查失败计数桶，超限直接返回 `429`。
- **验收测试清单**：
  - 伪造 `X-Forwarded-Host: evil.example` + `Origin: https://evil.example` 请求 `/api/account/*` 与 `/api/admin/*`：响应不含 `Access-Control-Allow-Origin: https://evil.example`，写操作返回 `403`。
  - 连续改换 `User-Agent` 尝试登录/短链口令爆破时，第 N+1 次准确触发 `429`。
  - 压测注入高基数限流键时，`rateLimitStore.size` 严格不超过设定上限。

---

#### H4. `APP_PASSWORD` 遗留裸 Hash 体系脆弱 + 托管任务未鉴权 IDOR
- **精确位置**：
  - 10 处手写非恒定时间 `!==` 比对：`src/app/api/images/route.ts:382-395`、`image-proxy/route.ts:261-270`、`image-to-text/route.ts:91-103`、`prompt-polish/route.ts:77-89`、`batch-plan/route.ts:76-88`、`provider-models/route.ts:37-47`、`image-delete/route.ts:34-46`、`history-assets/route.ts:48-61`、`src/lib/video-route-helpers.ts:41-52`、`src/lib/server/managed-task-execution.ts:116-122`
  - URL Query 传递裸 Hash：`src/app/api/image-proxy/route.ts:262`、`src/app/api/storage/s3/object/route.ts:85`
  - 客户端明文缓存 Hash：`src/features/workbench/page/workbench-page.tsx:1217,1511`、`src/lib/sync/sync-client.ts:135`
  - 托管任务 IDOR：`src/lib/server/managed-task-execution.ts:572-607,956-961`、`src/app/api/managed-tasks/{query,result}/route.ts`（在 `APP_PASSWORD` 未设置时，知晓 `(taskServiceId, managedTaskId)` 即可无归属校验读取他人任务状态与结果图片）
- **v3 彻底修复契约（按跨报告统一裁决）**：
  1. **100% 清除旧 `APP_PASSWORD` 裸 Hash 体系**（涉及约 29 文件）：彻底删除 `clientPasswordHash`、`x-app-password`、`?passwordHash=`、10 处手写 sha256 比较及前端 `localStorage` 持久化 Hash。
  2. **访问门禁二选一（待用户在总纲最终拍板，默认推荐方案 B 的可选化形态或方案 A）**：
     - **方案 A（彻底归零）**：若个人/团队自托管均走客户端直连或 New API 账户体系，则彻底移除站级密码门禁，所有用户面鉴权统一归口 New API 账户会话、管理面归口 Better Auth。
     - **方案 B（单一可选站点门禁 `SITE_ACCESS_PASSWORD`）**：若保留给无账户体系的自托管部署防盗刷，重构为单一登录接口 `POST /api/access-gate/login`（`scrypt` + 限流校验）签发短期 `HttpOnly; Secure; SameSite=Lax` HMAC-SHA256 签名 Cookie，全站代理/S3 路由统一调用唯一守卫 `requireAccessGate(request)`（零客户端 Hash 存储、零 URL Query 传递）。
  3. **修复托管任务 IDOR**：`/api/managed-tasks/{submit,query,result,resolve}` 在账户模式下强制绑定 `AccountSessionContext` 归属校验；非账户模式在 v3.0 默认关闭（`MANAGED_TASKS_ENABLED=false`），即便显式开启也必须要求绑定调用方临时签名 Task Token 或会话归属，禁止仅凭裸 `(taskServiceId, managedTaskId)` 跨租户拉取结果。
- **验收测试清单**：
  - 全仓 grep `clientPasswordHash`、`x-app-password`、`passwordHash` 结果归零。
  - `/api/managed-tasks/query` 与 `/api/managed-tasks/result` 跨会话/未授权访问返回 `401`/`403`/`404`。

---

#### H5. Docker 构建参数暴露 `BETTER_AUTH_SECRET` 与镜像硬化不足
- **精确位置**：
  - `Dockerfile:9-23`（`L12` `ARG BETTER_AUTH_SECRET`；单阶段保留 `python3 make g++` 与全量 `devDependencies`）
  - `docker-compose.yml:6-20`（`L11` `build.args` 传递 `BETTER_AUTH_SECRET`；`L19` 端口暴露 `0.0.0.0:14000:3000`）
  - `gpt-image-task-service/Dockerfile:1-18`（运行阶段未指定 `USER`，默认 `root` 运行）
- **v3 彻底修复契约**：
  1. 立即从 `Dockerfile` 与 `docker-compose.yml` 的 `build.args` 中删除 `BETTER_AUTH_SECRET`（所有密钥仅在容器**运行时**经 `env_file` / Secret 管理注入；`next build` 不应依赖生产 `BETTER_AUTH_SECRET`）。
  2. 主 `Dockerfile` 升级为 **Node 22 LTS 多阶段 `standalone` 构建**（`deps` -> `builder` 启用 `NEXT_STANDALONE_BUILD=1` -> `runner` 仅拷贝 `.next/standalone`、`.next/static`、`public`，不含编译工具链与 `devDependencies`，以非 root `nextjs` 运行）。
  3. `gpt-image-task-service/Dockerfile` 升级为 Node 22 LTS，创建专用非 root 用户并切换 `USER tasksvc`。
  4. `docker-compose.yml` 默认将端口映射收紧为 `"127.0.0.1:14000:3000"`，并配置独立命名卷挂载 SQLite 数据库目录（脱离 `/tmp`，呼应 `src/lib/server/db.ts:16-17` 持久化重构）。
- **验收测试清单**：
  - `docker history <image>` 检索不到任何 `BETTER_AUTH_SECRET` 或其他密钥片段。
  - 两个镜像运行 `whoami` 均返回非 root 用户；主镜像内无 `gcc`/`g++`/`python3`。

---

#### H6. Rust 生态 28 条 2026 安全漏洞（TLS / 吊销根证书 / ZIP 解压 / QUIC / JSON）
- **精确位置**：`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`
- **v3 彻底修复契约**：
  1. 升级 `tauri` 及全套 `tauri-plugin-*` 至最新 `2.13.x` / `2.14.x`；统一 `reqwest` 为单一主版本（消除 `0.12.28` + `0.13.3` 双版本并存）。
  2. 执行 `cargo update` 将 `rustls>=0.23.46`、`rustls-webpki>=0.103.16`、`webpki-roots*>=1.0.10`、`zip>=9.0.5`、`serde_json>=1.0.157`、`quinn-proto>=0.11.19`、`quinn-udp>=0.5.16`、`quick-xml>=0.41.0`、`cookie>=0.18.3`、`url>=2.5.9`、`tokio>=1.54.1` 全部拉齐。
  3. 在 `.github/workflows/quality.yml` 中启用 `npm run rust:audit` 作为 PR/主干阻断门禁。
- **验收测试清单**：`npm run rust:audit` 输出 **0 vulnerabilities**，`npm run rust:test` 与 `npm run rust:clippy` 全绿。

---

### 2.3 Medium（P2 中危：Phase 0 末 / Phase 1–2 治理）

| 编号 | 问题与精确位置 | 风险说明 | v3 彻底修复契约与验收点 |
| --- | --- | --- | --- |
| **M1** | **全局缺失 HTTP 安全响应头与 CSP + 外部 Umami 脚本注入全站含 `/admin`**<br>`next.config.ts:1-16`<br>`src/app/layout.tsx:31-33,77-84` | 无 `CSP`、`X-Frame-Options`/`frame-ancestors`、`X-Content-Type-Options`、`Referrer-Policy`、`HSTS`、`Permissions-Policy`；外部无 SRI 统计脚本加载到 `/admin` 与 `/account` 路由，放大供应链风险面。 | 在 `next.config.ts` `headers()`（及反代层）统一注入标准安全响应头；对 `/admin/*` 与 `/account/*` 设置 `frame-ancestors 'none'` 并**禁止加载第三方统计脚本**；统计脚本强制校验 `https:`。验收：响应头测试校验全路径含 `nosniff`/`Referrer-Policy`/`CSP`，`/admin` HTML 无 Umami `<script>`。 |
| **M2** | **服务端加密密钥域混用、回退 `ADMIN_BOOTSTRAP_SECRET` 及短链明文降级**<br>`src/lib/server/account-secret.ts:5-19`<br>`src/lib/server/managed-task-admin.ts:127-140`<br>`src/lib/server/managed-task-execution.ts:79-89`<br>`src/lib/server/short-links.ts:267-318` | 4 个子系统共用同一密钥回退链（最终回退至网页表单提交的 `ADMIN_BOOTSTRAP_SECRET`），且用裸 `SHA-256` 派生无域隔离；短链缺密钥时静默降级 `plain:<base64url>`，pepper 回退硬编码开发字符串。 | 建立统一密钥派生模块 `src/lib/server/crypto-keys.ts`：引入专用 `APP_ENCRYPTION_MASTER_KEY` + `crypto.hkdfSync('sha256', masterKey, salt, info, 32)` 为账户凭证、托管任务 Token、执行封包、短链密文、短链 Pepper 分别派生独立子密钥；彻底移除对 `ADMIN_BOOTSTRAP_SECRET` 的回退和 `plain:` / 硬编码降级，生产缺失直接 fail-closed。 |
| **M3** | **客户端明文存 API Key/S3 密钥 + 导出脱敏遗漏**<br>`src/lib/config.ts:245,359`<br>`src/lib/sync/provider-config.ts:335-350`<br>`src/lib/config-export.ts:9-48`<br>`src/components/settings/settings-dialog-container.tsx:3034`<br>`src-tauri/src/account_secure_storage.rs:4-5` | Provider API Key、S3 `secretAccessKey`、带凭据 `desktopProxyUrl` 均明文存 `localStorage`（桌面端已有 `keyring-core` 但仅存 `account-session`）；`config-export.ts` `SECRET_PATTERN` 漏脱敏 `token`/`cookie`/`credential` 及 `desktopProxyUrl` 的 `user:pass@`。 | Tauri Desktop/Android 端扩展 `keyring-core` 统一托管全部 Provider API Key 与 S3 密钥（`localStorage` 仅存非敏感元数据）；Web 端在未启用账户模式时明确提示并清理旧版迁移备份副本；`config-export.ts` 补全 `token|cookie|credential|passphrase` 及 URL 内嵌凭据脱敏。 |
| **M4** | **短链策略未生效、OAuth 回调重定向缺口与分享解密 PBKDF2 DoS**<br>`src/lib/server/short-links.ts:422-424`<br>`src/app/oauth/[provider]/route.ts:8,29`<br>`src/lib/server/account-session.ts:199-205,520`<br>`src/lib/share-crypto.ts:197-201` | (a) `allowInlineSecurePassword = false` 仅写 warning 未拦截 `#key=`；(b) OAuth 回调以 `request.url` 拼重定向（反代下易跳回 `localhost:3000`），且 `normalizeNextPath` 漏拦 `/\evil.com` 反斜杠开放重定向；(c) OIDC/自定义 OAuth 允许明文 `http:`；(d) `share-crypto.ts` 解密无 `iterations` 上限（最高 42.9 亿次），可致浏览器主线程卡死。 | 强制执行 `allowInlineSecurePassword` 开关；`normalizeNextPath` 禁止 `\` 并用 `new URL(candidate, 'https://placeholder.local').origin === 'https://placeholder.local'` 校验；OAuth 回调改用静态配置可信站点 Origin 且生产强制 `https:`；`share-crypto.ts` 增加 `MAX_PBKDF2_ITERATIONS = 2_000_000`。 |
| **M5** | **灵感站 `<iframe>` 高风险 `sandbox` 组合且未排除同源 URL**<br>`src/components/creative-resource-workspace-panel.tsx:1623-1628`<br>`src/components/asset-library-drawer.tsx:2247-2252`<br>`src/lib/inspiration-sites.ts:107-116` | 同时开启 `allow-same-origin allow-scripts` 与 `allow-popups-to-escape-sandbox`，而 `validateInspirationUrl` 未拒绝与当前应用同源的 URL（同源 iframe 可移除自身 sandbox）；`referrerPolicy` 为 `no-referrer-when-downgrade`。 | 在 `validateInspirationUrl` 与渲染层禁止加载与 `window.location.origin` 同源的 URL；移除 `allow-popups-to-escape-sandbox`；将 `referrerPolicy` 收紧为 `no-referrer`。 |
| **M6** | **Gemini 路径拼接未编码 `model` 与多处代理无界内存缓冲（OOM）**<br>`src/lib/providers/google-gemini.ts:144`<br>`src-tauri/src/proxy/gemini.rs:94,142`<br>`src/app/api/storage/s3/object/route.ts:121`<br>`src/lib/server/managed-task-execution.ts:939`<br>`src-tauri/src/proxy/s3.rs:104` | `model` 直接插值 URL 路径未编码，存在路径/查询参数注入风险；S3 上传下载与托管任务结果拉取未限字节上限直接读入内存。 | 对 `model` 做路径段字符白名单校验 + `encodeURIComponent` / percent-encoding；所有代理读写实施流式字节上限（如 50–100MB）并在超限时立即中止连接返回 `413`/`502`。 |
| **M7** | **`disable-devtool` 安全价值极低、文档与代码矛盾且具兼容副作用**<br>`package.json:71`<br>`src/lib/disable-devtool.ts:7,23-27`<br>`src/components/disable-devtool-bootstrap.tsx:29-42`<br>`.env.example:165-172` | `.env.example` 写默认 `none`，源码实际默认 `share`；前端反调试可被代理抓包/预开 DevTools/禁用脚本轻松绕过，无法保护明文分享 Key，反而导致分屏/无障碍/移动端误判。 | **按统一裁决在 v3.0 彻底移除**：卸载 `disable-devtool` 依赖，删除 `src/lib/disable-devtool.ts`、`src/lib/disable-devtool.test.ts`、`src/components/disable-devtool-bootstrap.tsx`、`src/app/layout.tsx` 引用与 `.env.example` 配置项；分享场景的 Key 保护改由账户代理/受限短效 Token 实现。 |

---

### 2.4 Low（P3 低危与工程卫生：Phase 1–4 同步清理）

| 编号 | 问题与位置 | v3 改进方案 |
| --- | --- | --- |
| **L1** | **`.env.production` 纳入 Git 跟踪且 `secret-scan.mjs` 规则过窄**（`.env.production`、`scripts/secret-scan.mjs:11-28,115`） | 取消 Git 对 `.env.production` 的跟踪（改由部署侧注入）；扩展 `secret-scan.mjs` 覆盖 Anthropic `sk-ant-`、Google `AIza`、常见 JWT/高熵 secret 赋值，或在 CI 引入 `gitleaks`。 |
| **L2** | **未鉴权配置接口暴露服务端拓扑**（`src/app/api/config/route.ts:4-51`、`src/app/api/admin/bootstrap/status/route.ts:4-11`） | `/api/config` 不再公开上游中转站 `env*ApiBaseUrl` 明文域名（仅返回布尔可用态）；`/api/admin/bootstrap/status` 仅返回 `{ requiresSetup: boolean }`，不暴露 `ownerCount`。 |
| **L3** | **Android 安全存储 JNI 构建补丁依赖正则改写**（`scripts/patch-android-account-secure-storage.mjs:46-68`、`src-tauri/src/account_secure_storage.rs:116-148`） | 升级 Tauri Android 模板后建立自动化断言校验注入产物，长远封装为标准 Tauri Plugin 消除脆弱正则改写。 |
| **L4** | **旧 129 构建脚本使用 EOL Debian Buster 并关闭 APT 有效期校验**（`scripts/build-129-runtime-docker.sh:24-28`） | 随生产服务向 66 服务器迁移逐步淘汰该旧 glibc 2.28 构建链路，改用受支持的现代容器基础镜像（Node 22 LTS）。 |

---

## 三、v3 依赖升级矩阵与破坏性变更提醒

### 3.1 主仓库 Node / Web 依赖升级矩阵

| 依赖 | 当前锁定版本 | v3 目标版本 | 关联安全修复 | 破坏性变更与验证重点 |
| --- | --- | --- | --- | --- |
| `next` & `eslint-config-next` | `16.3.5` | `^16.5.3` | 清除 3 Critical RCE + 2 High + 12 中低危 | 验证 `output: 'export'`（桌面静态导出）、`output: 'standalone'`（容器部署）与安全响应头配置 |
| `react` & `react-dom` & `@types/*` | `19.2.7` | `^19.3.1` | 清除 `CVE-2026-126187` RSC RCE 与 DoS | 与 `next@16.5.3` 同步升级；复测 Radix UI 组件与 React 19 Hook 规则 |
| `better-auth` & `@better-auth/drizzle-adapter` | `1.6.25` | `^1.7.32` | 清除 `GHSA-965c-763c-88jm` 等 5+ 漏洞及 1.7.16 安全汇总 | **先删除 `overrides` 中的 `@better-auth/core` / `@better-auth/utils`**；核对 1.7 SQLite schema 字段与 `nextCookies()` 兼容 |
| `zod` | `4.4.3` | `^4.6.7` | 清除 `GHSA-mrhx-c7xc-m3w5` High DoS | 小版本兼容升级，复跑全部 schema 单测 |
| `openai` | `6.41.0` | `^7.82.1` | 依赖更新 + 对齐最新 Images/Responses/Videos API | **6.x -> 7.x 主版本升级**：核查流式图像事件类型、错误类导出与 multipart 上传签名 |
| `@aws-sdk/client-s3` & `s3-request-presigner` | `3.1060.0` | `^3.1197.0` | 拉升 `fast-xml-parser` 修复 ReDoS | 保持两包版本一致；复测客户端直连 S3 与服务端预签名 |
| `better-sqlite3` & `@types/better-sqlite3` | `12.10.0` | `^13.2.0` | 获取最新内置 SQLite 修复 2026 引擎 CVE | 主版本升级，核对 Node 22 LTS 预编译二进制与容器编译 |
| `drizzle-orm` | `0.45.2` | `^0.45.4` | 保持最新补丁（已含 `CVE-2026-39356` 修复） | 小版本兼容，配合 `better-sqlite3` 回归 DB 单测 |
| `vitest` / `eslint` / `overrides` | `vitest@4.1.8` / 8 条 `overrides` | `vitest@^4.1.12`（或 `5.x`）；**清空 `overrides`** | 清除 `vite` Critical RCE、`vitest` 路径穿越、`cross-spawn`、`brace-expansion`、`js-yaml`、`browserslist`、`sharp` | 清空 `overrides` 后重新生成 `package-lock.json` 并验证 `npm audit --omit=dev` 归零 |
| `disable-devtool` | `0.3.9` | **彻底移除** | 清除无效前端反调试依赖与副作用 | 同步删引导组件与 `.env.example` 说明 |

### 3.2 Tauri & Rust 依赖升级矩阵

| 依赖 | 当前锁定版本 | v3 目标版本 | 关联安全修复 | 破坏性变更与验证重点 |
| --- | --- | --- | --- | --- |
| `@tauri-apps/api` & `@tauri-apps/cli` & Rust `tauri` / `tauri-build` | `2.11.0` / `2.11.2` / `2.6.0` | `^2.13.x` | 修复 **`CVE-2026-42184`**（Windows/Android 源混淆） | 核对 JS API 与 Rust crate 主次版本同步；验证 macOS/Windows/Linux/Android 构建 |
| `@tauri-apps/plugin-updater` & Rust `tauri-plugin-updater` | `2.10.1` | `^2.14.x` | 修复 **`CVE-2026-95624/95626/95627`** | 核查 updater `check()` 调用不传入前端可控降级参数 |
| `@tauri-apps/plugin-{opener,clipboard-manager,process}` | `2.5.4` / `2.3.2` / `2.3.1` | `^2.7.3` / `^2.5.0` / `^2.4.0` | 拉升传递 crate（`quick-xml` 等）与权限收紧 | 配合 `capabilities/default.json` `opener` 白名单回归 |
| Rust `Cargo.lock`（`rustls`、`rustls-webpki`、`webpki-roots*`、`zip`、`serde_json`、`quinn-*`、`quick-xml`、`cookie`、`url`、`tokio`、`reqwest`） | 28 漏洞 + `reqwest` 双版本 | `cargo update` + 统一 `reqwest` 单主版本 | 清除全部 **28 条 RustSec 漏洞**（注意 `tokio >= 1.54.1` 避开 `1.54.0`） | 确认 `reqwest` `0.12 -> 0.13`（若升级）API 适配与 `rustls-tls` feature 名称变化 |

### 3.3 `gpt-image-task-service` 与基础运行时升级矩阵

| 依赖 / 运行时 | 当前版本 | v3 目标版本 | 关联安全修复 | 迁移注意 |
| --- | --- | --- | --- | --- |
| `@hatchet-dev/typescript-sdk` | `1.23.1`（精确锁） | `^1.53.1` | 清除 `axios`（24 条）、`follow-redirects`（3 条）、`form-data`（CRLF 注入） | 跨 30 个 minor，需回归 `src/hatchet/*` 与测试套件 |
| `@grpc/grpc-js` | `1.14.4` | `^1.14.7` | 清除 `GHSA-m9gg-hp2v-232j` 证书校验绕过 | 小版本兼容 |
| `zod` | `4.4.3` | `^4.6.7` | 清除 `GHSA-mrhx-c7xc-m3w5` | 小版本兼容 |
| Node.js 运行时（`Dockerfile`、CI、`engines.node`） | Node 20 | **Node 22 LTS**（或 24 LTS） | 规避 Node 20 2026 年 EOL 窗口安全断供 | 同步更新两份 `Dockerfile`、`.github/workflows/*.yml`、`package.json` `engines.node` |

---

## 四、Phase 0 安全准出硬门禁（Exit Gate）

进入 Phase 1（大重构）前，必须全部满足以下可自动化验证条件：

1. **依赖零高危/严重漏洞**：
   - `npm audit --omit=dev --audit-level=high` 退出码为 `0`；
   - `(cd gpt-image-task-service && npm audit --omit=dev --audit-level=high)` 退出码为 `0`；
   - `npm run rust:audit` 输出 `0 vulnerabilities`；
   - `package.json` 中已清除死锁漏洞版本的 `overrides`。
2. **代码级安全回归测试全绿**：
   - 新增/更新覆盖 C1–C5 与 H1–H4 的自动化安全测试套件（Better Auth 禁公开注册 + Bootstrap 正常 + 审计不记 token + `viewer` 最小权限；Web `fs` 下线/防覆写；`safeFetch` DNS Pinning/重定向/IPv6/SVG 防护；5 条代理路由凭据隔离与无 Header 绕过；Task Service 强鉴权与无明文角色头；Tauri IPC 路径越权与扩展名白名单拦截；伪造 `X-Forwarded-Host`/`X-Forwarded-For` 防护；`share-crypto` PBKDF2 迭代上限）。
   - `npm run typecheck && npm run lint && npm test && npm run rust:test && npm run rust:clippy && npm --prefix gpt-image-task-service test` 全绿。
3. **CI 门禁生效**：
   - `.github/workflows/quality.yml` 已修正触发分支为 `master`（或与仓库真实默认分支一致），接入 `audit:prod`、`rust:audit`、Task Service 测试与审计。

---

## 五、现网应急排查与部署运维加固清单（需人工/运维侧同步核查）

### 5.1 现网应急排查（建议先于 v3 开发立即执行）

- [ ] **排查 C1 异常后台账号**：查询现网 SQLite `user` 表（`SELECT id, email, name, role, status, createdAt FROM "user";`），确认不存在未授权自注册的 `viewer` 账号；如有异常立即删除并排查访问日志。
- [ ] **清理历史明文 Token 审计日志并轮换会话**：检查现网 `audit_logs` 中 `action = 'admin_login'` 的记录（`targetId` 曾记录原始 `session.token`），清理或脱敏相关历史 `targetId`，并清空 `session` 表强制所有管理员重新登录。
- [ ] **排查 C2 本地图片目录**：检查现网宿主机/容器 `./generated-images/` 目录是否存在 `.html`、`.svg`、`.js` 等非预期文件；如有立即清除并排查来源日志。
- [ ] **排查构建镜像历史密钥**：对现网运行中的 Docker 镜像执行 `docker history --no-trunc`，确认未残留 `BETTER_AUTH_SECRET`；若曾通过 `build.args` 传入，须视为已暴露并立即轮换。

### 5.2 环境变量与密钥治理

- [ ] **拆分独立高熵密钥**（每项使用 `openssl rand -base64 32` 生成，>=32 字节，严禁复用、严禁出现在 Docker build `ARG` 或 Git 仓库）：
  - `BETTER_AUTH_SECRET`（仅用于 Better Auth 会话签名）
  - `APP_ENCRYPTION_MASTER_KEY`（v3 统一主加密密钥，通过 HKDF 派生账户/任务/短链子密钥；不再回退 `ADMIN_BOOTSTRAP_SECRET`）
  - `ADMIN_BOOTSTRAP_SECRET`（仅用于首次初始化与应急重置 Owner，平时可置空关闭重置入口）
  - `AUDIT_LOG_MAINTENANCE_KEY`（仅用于审计日志人工清理）
  - `TASK_SERVICE_AUTH_SECRET`（若启用托管任务服务，主站与 `gpt-image-task-service` 共享的服务间鉴权密钥）
- [ ] **配置静态可信站点白名单**：明确配置 `PUBLIC_ALLOWED_ORIGINS` / `AUTH_TRUSTED_ORIGINS` / `ACCOUNT_GATEWAY_CLIENT_ORIGINS` / `SHOWCASE_PUBLIC_ALLOWED_ORIGINS`，仅列出自有生产 HTTPS 域名。
- [ ] **核查生产默认开关**：公网部署保持 `CLIENT_DIRECT_LINK_PRIORITY=true`；若未上线独立任务服务，保持 `MANAGED_TASKS_ENABLED=false`。

### 5.3 反向代理（Caddy / Nginx）与网络边界

- [ ] **覆盖而非透传代理头**：在反向代理层强制覆盖（`set` / `header_up`）`X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`（取 `$remote_addr`），禁止信任客户端直传值。
- [ ] **封堵容器宿主机直连端口**：防火墙与 `docker-compose.yml` 仅允许 `127.0.0.1` 或内网反代访问 `14000`（Next.js）与 `8787`（Task Service），禁止公网直连。
- [ ] **配置出口防火墙（Egress Filtering）**：在宿主机/容器网络层阻断 Next.js 与 Task Service 进程访问云元数据地址（`169.254.169.254`、`fd00:ec2::254`）及内网管理网段/本地敏感服务端口。
- [ ] **剥离非预期 WebSocket 升级头**：若业务无需 WebSocket，在反代层剥离非预期的 `Upgrade: websocket` / `Connection: Upgrade` 请求头，缓解自托管 Node 服务历史代理升级风险面。
- [ ] **强制 HTTPS 与安全头**：全站开启 HTTPS + `Strict-Transport-Security: max-age=31536000; includeSubDomains`，核验管理后台与账户会话 Cookie 具备 `HttpOnly; Secure; SameSite=Lax`。

### 5.4 存储权限与桌面/移动端发布签名

- [ ] **SQLite 持久化与权限**：确认 `ADMIN_DATABASE_PATH` 指向独立持久化目录（严禁位于 `/tmp` 或 Web 静态目录），数据库文件及 WAL 文件权限为 `0600`，纳入定期加密备份。
- [ ] **Tauri Updater 签名与 Android 签名**：核查 Minisign 更新私钥与 Android Release Keystore 的离线保管与 GitHub Secrets 最小权限；v3 升级 `tauri >= 2.13.x` 与 `tauri-plugin-updater >= 2.14.1` 后重新签发全平台安装包与 `latest.json`。
