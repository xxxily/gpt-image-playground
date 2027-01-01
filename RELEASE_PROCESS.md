# 版本发布规范

本文档记录 `gpt-image-playground` 的标准发版流程。执行“发布 x.y.z 版本”时，请严格按本文档逐步推进，确保版本号、变更日志、本地与 CI 全套质量/安全门禁、GitHub Release（桌面安装包 + Android APK）以及 `66` / `129` 生产服务器部署一致。

## 适用范围

- **Web 应用生产发布**：Node 22 LTS + Next.js Standalone（`NEXT_STANDALONE_BUILD=1`），支持 `66` 服务器（多阶段 Docker 生产节点，承接迁移）与 `129` 服务器（Linux x64 运行包 + systemd + Caddy）。
- **Tauri `2.13` 桌面端发布**：由 `v*` tag 触发 GitHub Actions 构建 macOS / Windows / Linux 安装包与 Updater `2.14` 签名清单（`latest.json`）。
- **Tauri Android APK 发布**：由 `v*` tag（或 `workflow_dispatch` + `android_only=true`）构建 `aarch64` / `arm64-v8a` APK。
- **独立托管任务服务（`gpt-image-task-service`）**：随主仓通过质量与安全审计门禁；v3.0 默认以 `MANAGED_TASKS_ENABLED=false` 隔离，仅在启用托管任务部署时按独立非 root 容器发布。

## 关键文件与版本一致性

每次发布必须同步以下文件：

| 文件 | 要求 |
| --- | --- |
| `package.json` | `version` 等于目标版本（不带 `v`）；`engines.node` 保持 `>=22.0.0` |
| `package-lock.json` | 根 `version` 与 `packages[""].version` 等于目标版本 |
| `src-tauri/tauri.conf.json` | `version` 等于目标版本，且保留非空严格 `csp` |
| `src-tauri/tauri.android.conf.json` | Android 包名配置存在且不含连字符 |
| `src-tauri/Cargo.toml` | `[package].version` 等于目标版本，Tauri `2.13+` 与 Updater `2.14+` 对齐 |
| `src-tauri/Cargo.lock` | 必须提交到仓库，确保桌面端与 Android Release 依赖锁定 |
| `CHANGELOG.md` | 顶部包含 `## v目标版本 - YYYY-MM-DD` 中文更新说明（Major 升级需明示 Clean-Break 与密钥轮换提醒） |

GitHub Actions 在 tag 推送后会校验以上版本号与 `CHANGELOG.md`；任一文件不一致均会阻断发布。

---

## 标准发版流程

### 1. 发版前确认

1. 确认当前处于 `master` 分支并已同步 `origin/master`。
2. 确认工作区干净：`git status --short --branch`（不混入与发布无关的草稿或临时文件）。
3. 核查上一版本 tag 与提交记录：`git tag --sort=-v:refname`、`git log <上一版本>..HEAD --oneline`。
4. 确认本次是否包含破坏性或安全配置变更（如 v3.0 Clean-Break、生产密钥拆分、`APP_PASSWORD` 归零、Web `fs` 模式移除），并在 `CHANGELOG.md` 的「升级注意事项」中明确列出。

### 2. 更新版本号与中文变更日志

1. 更新 Web 侧版本号（不自动创建提交与 tag）：

```bash
npm version --no-git-tag-version x.y.z
```

2. 同步更新 Tauri / Rust 版本号：

```text
src-tauri/tauri.conf.json  -> "version": "x.y.z"
src-tauri/Cargo.toml       -> version = "x.y.z"
```

3. 在 `CHANGELOG.md` 顶部 `# 更新日志` 后新增 `## vx.y.z - YYYY-MM-DD`，按实际有内容的分组编写「重点更新」「安全加固」「稳定性与错误处理」「文档与发布」「升级注意事项」。

### 3. 本地全套质量与安全门禁（全部 0 阻断）

发布前必须在 Node `22` 环境下执行并全部通过以下三端门禁（与 `.github/workflows/quality.yml` 保持一致）：

```bash
# 1. 主仓 Web 与非破坏桌面静态导出门禁
npm ci
npm run secret-scan
npm run release:env-check
npm run audit:prod
npm run typecheck
npm run lint
npm test
NEXT_STANDALONE_BUILD=1 npm run build
npm run build:desktop

# 2. 独立任务服务门禁
(cd gpt-image-task-service && npm ci && npm audit --omit=dev --audit-level=high && npm run typecheck && npm test)

# 3. Rust / Tauri 质量与安全审计门禁
npm run rust:test
npm run rust:clippy
npm run rust:audit
cargo metadata --manifest-path src-tauri/Cargo.toml --locked --format-version 1 >/dev/null
```

如本机未安装 `cargo-audit`，先执行 `cargo install cargo-audit --locked`。

补充核验要点：
- **三端漏洞门禁**：`npm run audit:prod`（0 High/Critical）、`gpt-image-task-service` `npm audit --omit=dev --audit-level=high`（0 High/Critical）、`npm run rust:audit`（0 漏洞 0 告警）。
- **非破坏桌面构建**：`npm run build:desktop` 使用 `.next-desktop-stage/` 隔离投影，完成后自动清理，**严禁**对 `src/app/` 产生任何目录变更或残留（可用 `git status --short` 复核）。
- **密钥与环境检查**：`secret-scan` 不打印疑似密钥原文；`release:env-check` 严禁把 `.env*` 内容复制到日志或发布说明。
- **版本号一致性校验**：

```bash
node -e "const fs=require('fs'); const pkg=require('./package.json'); const lock=require('./package-lock.json'); const tauri=require('./src-tauri/tauri.conf.json'); const cargo=fs.readFileSync('./src-tauri/Cargo.toml','utf8').match(/^version = \"(.+)\"/m)?.[1]; console.log({package:pkg.version, lock:lock.version, lockRoot:lock.packages[''].version, tauri:tauri.version, cargo}); if([pkg.version, lock.version, lock.packages[''].version, tauri.version, cargo].some(v=>v!==pkg.version)) process.exit(1);"
```

### 4. 提交、打 Tag 与推送

```bash
git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock CHANGELOG.md RELEASE_PROCESS.md docs/agent-reports/YYYY-MM-DD-release-x.y.z.md
git commit -m "chore: release vx.y.z"
git tag vx.y.z
git push origin master
git push origin vx.y.z
```

若 tag 推送后因版本或 `CHANGELOG.md` 校验失败，先删除远端与本地 tag，修复后重打（禁止无故 force push）：

```bash
git push --delete origin vx.y.z
git tag -d vx.y.z
```

### 5. GitHub Release（桌面端与 Android APK）

推送 `v*` tag 后触发 `.github/workflows/build-release.yml`（需确保 workflow 使用 Node `22` 与 `master` 质量门禁一致），自动完成：

1. 校验 tag 格式、四处版本号一致性与 `CHANGELOG.md` 对应小节；
2. 运行 lint、typecheck 与 Web build；
3. 创建/更新草稿 GitHub Release；
4. 构建并上传 macOS / Windows / Linux 桌面安装包及 Updater `2.14+` 签名产物（`latest.json` 与 `.sig`）；
5. 初始化 Android 工程（`npm run android:init -- --ci`，触发 `patch-android-account-secure-storage.mjs`）、同步图标（`npm run sync:android-icons`），构建并上传 `aarch64` / `arm64-v8a` APK（`GPT.Image.Playground_x.y.z_android_*.apk`）；
6. 全部平台成功后将草稿 Release 转为正式发布。

**签名与补发规则**：
- **Tauri Updater 签名（必填）**：配置 GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY`（及可选 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`），私钥离线保管绝不入库。v3 升级 `tauri-plugin-updater >= 2.14.1` 后须发布完整签名更新包。
- **macOS 签名与公证（可选）**：同时配置 `APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_API_ISSUER`、`APPLE_API_KEY`、`APPLE_API_KEY_P8` 五项即启用 Developer ID 签名与 Apple notarization；未配置时产出未签名 DMG，Release notes 自动附带 Gatekeeper 打开说明。
- **Android 签名与单端补发**：同时配置 `ANDROID_KEY_BASE64`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 产出 release-signed APK，缺失任一项将降级为仅限测试的 debug-signed APK；已发 tag 补发 APK 时使用 `workflow_dispatch` 并勾选 `android_only=true`。

---

## 6. 生产服务器部署（`66` 与 `129`）

### 6.1 生产运行前提与安全红线（`66` / `129` 通用）

- **独立高熵运行时密钥（严禁构建期注入）**：在服务器运行时环境（Docker env 文件或 `shared/.env`，权限 `0600`）独立配置至少 32 字节的 `BETTER_AUTH_SECRET`、`APP_ENCRYPTION_MASTER_KEY`（及按需拆分的 `ACCOUNT_GATEWAY_SECRET` / `SHORT_LINK_*` / `TASK_SERVICE_AUTH_*`）、`ADMIN_BOOTSTRAP_SECRET`、`AUDIT_LOG_MAINTENANCE_KEY`。严禁通过 Docker `ARG` 传密钥，严禁复用同一值。
- **数据库与持久化**：`ADMIN_DATABASE_PATH` 必须指向独立持久化目录（Docker 容器默认 `/app/data/app.sqlite` 挂载宿主 `./data:/app/data`，宿主机部署指向独立持久化目录，严禁落在 `/tmp`）。
- **反向代理与网络边界**：Caddy / Nginx 必须**覆写（set 而非 append）** `X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`；公网防火墙禁止直连宿主机 `14000`（Next.js）与 `8787`（Task Service）；`AUTH_TRUSTED_ORIGINS` / `ACCOUNT_GATEWAY_CLIENT_ORIGINS` / `NEXT_PUBLIC_SITE_URL` 仅填自有生产域名；配置 egress 阻断 `169.254.169.254`。

### 6.2 `66` 服务器部署（多阶段 Standalone Docker，推荐目标形态）

`66` 服务器（线上新主节点，逐步承接 `129` 业务迁移）推荐直接采用仓库内置多阶段 `Dockerfile`（`node:22-alpine` + `NEXT_STANDALONE_BUILD=1` + 非 root `USER nextjs`）与 `docker-compose.yml`（默认绑定 `127.0.0.1:14000:3000` 与 `./data:/app/data`）：

1. 在独立干净工作树或服务器部署目录拉取目标 tag `vx.y.z`。
2. 确认运行时 `.env`（未纳入 Git，权限 `0600`）包含全部必填密钥与 `AUTH_TRUSTED_ORIGINS`、`ADMIN_DATABASE_PATH=/app/data/app.sqlite`。
3. 构建并启动容器：

```bash
docker compose build --no-cache
docker compose up -d
```

4. 如需启用独立的 `gpt-image-task-service`，须将其 `Dockerfile`（Node 22 非 root `USER tasksvc`，默认 `HOST=127.0.0.1`）单独部署于内网，配置强随机 `TASK_SERVICE_AUTH_SECRET`（或独立静态平面 Token），并仅在验证后将主站 `MANAGED_TASKS_ENABLED=true` 显式打开。

### 6.3 `129` 服务器部署（Linux x64 运行包 + systemd + Caddy）

`129` 服务器资源有限，严禁在宿主机直接执行 `npm ci` / `npm run build`。必须从目标 tag 建独立 worktree 在本地或 `161` 构建最小化运行包后上传切换：

```bash
RELEASE_REF="$(git rev-parse vx.y.z)"
git worktree add --detach ../gpt-image-playground-deploy-129 "$RELEASE_REF"

cd ../gpt-image-playground-deploy-129
npm ci
./scripts/deploy-129.sh --check-build-env
./scripts/deploy-129.sh --check-env
./scripts/deploy-129.sh --backend 161

cd -
git worktree remove ../gpt-image-playground-deploy-129
```

- `--check-build-env` 确保构建阶段不携带任何认证密钥；`--check-env` 确保目标运行环境具备非空 `BETTER_AUTH_SECRET` 等必填键（缺键即在切换 `current` 前失败）。
- 如需代理传入 `--proxy host:port`；运行包封装后必须剔除 `.env*`、文档、脚本、Tauri 目录等非运行时文件；服务端解压至 `releases/`、切换 `current` 软链并重启 `gpt-image-playground.service`。

---

## 7. 部署后验收清单

以生产主域名（如 `https://img-playground.anzz.site`）逐项核验：

```bash
# 1. 根路径 200 与 HTML 禁缓存头（防止发版后命中旧 HTML）
curl -sI https://img-playground.anzz.site | grep -iE '^(http/|cache-control:|x-content-type-options:|x-frame-options:|referrer-policy:|content-security-policy:)'

# 2. 管理后台未登录必须 307/308 跳转 /admin/login（绝不可返回 200 或 500）
curl -sI https://img-playground.anzz.site/admin
curl -sI https://img-playground.anzz.site/admin/promo
curl -sI https://img-playground.anzz.site/admin/showcases
```

- 确认根页面返回 `200` 且含 `Cache-Control: no-cache, no-store, must-revalidate` 及完整 HTTP 安全响应头（`X-Content-Type-Options: nosniff`、`Referrer-Policy`、`Content-Security-Policy` 等）。
- 确认 `/admin/settings`（登录后）展示的数据库路径非 `/tmp`、`schema_migrations` 版本正常且必填密钥状态全绿。
- 服务进程核查：
  - `66` Docker：`docker compose ps` 状态 `Up`，`docker compose logs --tail=100` 无启动错误；
  - `129` systemd：`systemctl status gpt-image-playground --no-pager` 为 `active (running)`，且 `readlink -f /root/work/gpt-image-playground/current` 指向本次 `releases/` 目录。

---

## 8. 交付总结与常见故障回滚

发布完成后向用户汇报：目标版本与 tag、更新文件与 `CHANGELOG.md`、三端本地校验与审计输出、GitHub Actions / Release（桌面 + Android）产物链接、`66`/`129` 部署验证结果、回滚点与剩余风险。

| 失败场景 | 处置与回滚方案 |
| --- | --- |
| 本地/CI 任一门禁或安全审计失败 | 立即修复并重跑，**严禁跳过安全或类型门禁** |
| tag 已推送但版本/Changelog 校验失败 | `git push --delete origin vx.y.z && git tag -d vx.y.z`，修复后重打 |
| Tauri Updater 签名失败 | 核对 `TAURI_SIGNING_PRIVATE_KEY` 与 `src-tauri/tauri.conf.json` 内置公钥一致 |
| macOS 未签名包触发 Gatekeeper | 按 Release notes 引导执行 `xattr -dr com.apple.quarantine "/Applications/GPT Image Playground.app"` |
| Android APK 缺失或签名异常 | 核对 `ANDROID_KEY_*` 三个 Secrets，删除异常 asset 后用 `workflow_dispatch` + `android_only=true` 补发 |
| `66` Docker 发布异常 | 查看 `docker compose logs`，回退至上一版本镜像 tag 并重启（`./data` 卷先备份 SQLite） |
| `129` systemd 发布异常 | 查看 `journalctl -u gpt-image-playground -n 100 --no-pager`，将 `current` 软链切回上一版 `releases/` 并 `systemctl restart gpt-image-playground` |
