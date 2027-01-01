# 安装、部署与桌面端

这一页面向需要自行运行、容器化部署、Vercel 发布或构建 Tauri 桌面/Android 客户端的用户。日常使用只需在应用内配置端点与 API Key；完整发版流水线见 [版本发布规范](../RELEASE_PROCESS.md)，系统架构见 [架构总览](./ARCHITECTURE.md)。

选择运行方式：

- **本地开发/个人运行**：Node.js 22 LTS 直接启动。
- **多阶段 Docker 自托管（推荐）**：内置 `node:22-alpine` Standalone 非 root 镜像与持久化 SQLite 卷，适合个人与团队长期部署。
- **Vercel 部署**：快速获得公网 Web 入口，Web 端默认完全无状态（浏览器 `IndexedDB` + 可选 S3 同步）。
- **Tauri 2.13 桌面端 / Android APK**：适合需要 OS Keyring 密钥安全存储、受控本机图片目录、绕开浏览器 CORS 或离线工作台体验的用户。

## 环境要求

- **Node.js `22.0.0` 或更高版本**（推荐 Node 22 LTS；Node 20 已不再受支持）。
- 桌面端与 Android 构建另需 Rust `1.92+` 与对应平台 Tauri 2.13 工具链。

## 本地运行与构建

```bash
npm ci
npm run dev
```

访问 <http://localhost:3000>。生产构建：

```bash
npm ci
NEXT_STANDALONE_BUILD=1 npm run build
npm run start
```

## 本地质量门禁与清理

常规开发和发版前校验（与 `.github/workflows/quality.yml` 对齐）：

```bash
# 1. 主仓 Web 与非破坏桌面静态导出
npm ci
npm run secret-scan
npm run release:env-check
npm run audit:prod
npm run typecheck
npm run lint
npm test
npm run build
npm run build:desktop

# 2. 独立任务服务
(cd gpt-image-task-service && npm ci && npm audit --omit=dev --audit-level=high && npm run typecheck && npm test)

# 3. Rust / Tauri 测试、静态检查与漏洞审计
npm run rust:test
npm run rust:clippy
npm run rust:audit
```

清理可重建产物：

```bash
npm run clean
npm run clean:deep
```

- `npm run clean` 会清理 `.next`、`.next-desktop-stage`、`.next-desktop-out-tmp`、`out`、`tsconfig.typecheck.tsbuildinfo`、测试报告与覆盖率等临时构建产物。
- `npm run clean:deep` 额外删除 `node_modules`、`src-tauri/target` 与 Android 构建输出。
- 清理脚本不会删除 `.env*` 或 `data/app.sqlite` 等持久化数据文件。
- `npm run secret-scan` 覆盖 OpenAI / Anthropic（`sk-ant-`）/ Google（`AIza`）/ JWT / 私钥块规则，绝不回显疑似密钥原文。

## 多阶段非 root Docker 部署（推荐）

仓库内置多阶段 `Dockerfile`（`node:22-alpine` + `NEXT_STANDALONE_BUILD=1` + 非 root `USER nextjs` + 无构建期密钥 `ARG`）与 `docker-compose.yml`（默认绑定 `127.0.0.1:14000:3000` 并挂载 `./data:/app/data`）：

1. 在宿主机准备运行时 `.env`（文件权限 `0600`，**切勿提交到 Git**），配置下方必填安全密钥与可信域名。
2. 构建并启动：

```bash
docker compose build --no-cache
docker compose up -d
```

3. 通过宿主机 Caddy / Nginx 反向代理将 HTTPS 流量转发至 `127.0.0.1:14000`，并配置反代**覆写（set 而非 append）** `X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`，禁止公网直连 `14000` 端口，出口防火墙（egress）阻断云元数据 `169.254.169.254`。

## 常用环境变量（v3.0）

> **v3.0 Clean-Break 变更提醒**：已彻底移除以下历史环境变量与机制，请从旧部署配置中清理：
> - `APP_PASSWORD`（旧共享密码机制已归零，后台走 Better Auth，多用户走 New API 账户体系）；
> - `NEXT_PUBLIC_DISABLE_DEVTOOL_SCOPE`（`disable-devtool` 已彻底移除）；
> - `NEXT_PUBLIC_GENERATION_HEADER_AD_*`（旧环境变量广告层已移除，统一归口后台 Promo 展示系统）；
> - `POLISHING_API_KEY` / `POLISHING_API_BASE_URL` / `POLISHING_MODEL_ID`（统一由端点管理驱动）；
> - Web 端 `NEXT_PUBLIC_IMAGE_STORAGE_MODE=fs`（Web 端无服务端本地磁盘存储，统一走 `IndexedDB` + S3）。

### 1. 认证、加密与持久化（生产必填）

```dotenv
# 每项须为独立随机生成的高熵密钥（建议 >= 32 字节），严禁复用、严禁作为 Docker ARG 传入
BETTER_AUTH_SECRET=
APP_ENCRYPTION_MASTER_KEY=
ADMIN_BOOTSTRAP_SECRET=
AUDIT_LOG_MAINTENANCE_KEY=

# 默认落盘 <cwd>/data/app.sqlite（Docker 容器内默认 /app/data/app.sqlite），切勿放 /tmp
ADMIN_DATABASE_PATH=./data/app.sqlite

# 站点静态可信 Origin 白名单（多个用空格或逗号分隔）
AUTH_BASE_URL=https://your-domain.example
NEXT_PUBLIC_SITE_URL=https://your-domain.example
NEXT_PUBLIC_APP_URL=https://your-domain.example
AUTH_TRUSTED_ORIGINS=https://your-domain.example
PUBLIC_ALLOWED_ORIGINS=https://your-domain.example

# 仅当明确处于可信反向代理后且反代强制覆写 X-Forwarded-* 时设为 true
TRUST_PROXY_HEADERS=false
```

- **`APP_ENCRYPTION_MASTER_KEY`（HKDF 6 域隔离）**：服务端通过 `crypto.hkdfSync('sha256')` 为账户凭据、托管任务配置、托管任务执行凭据、短链目标加密、短链口令 Pepper 与访问盐分别派生独立 32 字节子密钥（也可按需单独配置各域专属环境变量）。生产环境缺失主密钥或长度不足时直接 Fail-Closed，**绝不回退 `ADMIN_BOOTSTRAP_SECRET` 或降级明文存储**。
- **管理后台安全边界**：Better Auth 强制禁用公开注册；初始化首位管理员仅通过受 `ADMIN_BOOTSTRAP_SECRET` 保护的 bootstrap 流程完成；`/admin/settings` 会集中展示数据库持久化状态、`schema_migrations` 版本与密钥就绪度自检。

### 2. 服务端模型默认凭证（可选）

```dotenv
OPENAI_API_KEY=
OPENAI_API_BASE_URL=

GEMINI_API_KEY=
GEMINI_API_BASE_URL=

ANTHROPIC_API_KEY=
ANTHROPIC_API_BASE_URL=

SENSENOVA_API_KEY=
SENSENOVA_API_BASE_URL=

SEEDREAM_API_KEY=
SEEDREAM_API_BASE_URL=

POLISHING_PROMPT=
CLIENT_DIRECT_LINK_PRIORITY=true
```

- **凭据与地址硬隔离**：服务端环境变量中的 `*_API_KEY` 仅允许配合服务端官方/环境变量配置的 Base URL 使用。只要客户端请求传入了自定义 `baseUrl`，服务端绝不会回退拼接环境变量密钥，必须由客户端自带对应 API Key。
- **`CLIENT_DIRECT_LINK_PRIORITY=true`**：指向非官方服务站点时强制要求浏览器直连，配合 `safeServerFetch` 防止 Web 服务端被用作第三方中转或 SSRF 跳板。

### 3. 托管任务服务开关（默认隔离）

```dotenv
MANAGED_TASKS_ENABLED=false
TASK_SERVICE_AUTH_SECRET=
```

- v3.0 默认 `MANAGED_TASKS_ENABLED=false`，隐藏实验性托管任务入口。
- 如需启用独立的 `gpt-image-task-service`（其自身已具备 Node 22 非 root 容器、`127.0.0.1` 默认监听、运行面/管理面分离的 Bearer / `tsv1.` HMAC 强鉴权与 IPv6 SSRF 防护），请配置至少 32 字节的 `TASK_SERVICE_AUTH_SECRET`（或分角色静态 Token）后显式开启。

### 4. S3 兼容对象存储（可选服务端中转兜底）

优先推荐用户在 **Settings -> 云存储同步** 中按设备配置；如需服务端中转默认兜底：

```dotenv
S3_ENDPOINT=
S3_REGION=us-east-1
S3_BUCKET=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=true
S3_PREFIX=gpt-image-playground/v1
S3_PROFILE_ID=
```

### 5. Umami 统计（可选）

```dotenv
UMAMI_SCRIPT_URL=
UMAMI_WEBSITE_ID=
```

v3.0 强制校验 `UMAMI_SCRIPT_URL` 为 `https:`，并自动将统计脚本隔离出 `/admin`、`/account` 与 Tauri 桌面端，避免外部脚本接触后台与敏感会话页面。

## Vercel 部署

Vercel 属于无服务器环境，与 v3.0 Web 端默认无状态架构天然匹配（浏览器 `IndexedDB` + S3 云同步，无服务端 `fs` 依赖）。公开部署时建议：

- 开启 `CLIENT_DIRECT_LINK_PRIORITY=true`，让用户输入自己的 API Key 并按需直连；
- 切勿在公开站点环境变量中硬编码无额度限制的共享 API Key；
- 如需启用后台、短链与账户功能，请确保配置了持久化外部存储方案及完整高熵密钥。

## Tauri 2.13 桌面端与 Android 应用

### 桌面端核心能力与安全特性

- **非破坏性静态导出**：`npm run build:desktop` 在 `.next-desktop-stage/` 隔离目录投影非服务端源码并导出 `out/`，完成后自动清理，全程不修改或移动 `src/app/`。
- **Rust 原生代理与单一模型规格**：内置 `shared/model-specs.json`，支持全部 2026-12 图像、图生文、润色、批量规划、S3 与视频（DashScope Wan 3.0 + 通用 `/v1/videos`）代理，所有出站请求执行手动逐跳重定向 + DNS Pinning。
- **系统级密钥存储（OS Keyring）**：API Key、S3 密钥与代理凭据存入系统钥匙串，不落明文 `localStorage`。
- **受控沙箱与严格 CSP**：仅允许访问默认目录或经原生对话框授权并持久化至策略文件的本机目录（`canonicalize()` 防逃逸 + 图片扩展名白名单）；内置严格 WebView CSP；外链经自研 `open_external_url` 仅放行 `http://`/`https://`。

### 本地构建桌面端与 Android APK

```bash
# 桌面安装包
npm ci
npm run build:desktop
npx @tauri-apps/cli build --verbose

# Android APK（aarch64 / arm64-v8a，prebuild:android 自动执行安全存储补丁与图标同步）
npm run android:init -- --ci
npm run build:android
```

### 桌面端自动更新（Updater `2.14+`）

Tauri 桌面端在“关于 -> 检查更新”中通过 GitHub Release 的 `latest.json` 与签名文件校验并一键安装更新。发布前必须在 GitHub Secrets 中配置：

- `TAURI_SIGNING_PRIVATE_KEY`（必填，私钥离线保管绝不提交仓库）
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`（可选，若私钥设密则必填）

### macOS 签名与公证（可选）

同时配置 `APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_API_ISSUER`、`APPLE_API_KEY`、`APPLE_API_KEY_P8` 五项 GitHub Secrets 即可启用 Developer ID 签名与 Apple notarization。未配置时继续产出未签名 DMG，用户拖入“应用程序”后执行以下命令即可放行 Gatekeeper：

```bash
xattr -dr com.apple.quarantine "/Applications/GPT Image Playground.app"
```
