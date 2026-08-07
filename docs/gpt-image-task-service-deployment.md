# gpt-image-task-service 独立部署与接入使用手册

这份文档面向需要把 `gpt-image-task-service` 单独跑起来，并让当前 GPT Image Playground Web App 对接使用的部署者。

## 1. 当前能力边界

`gpt-image-task-service` 是服务端任务接管方案的独立任务服务。它不是 Next.js API Route，也不会被当前 App 直接 import；当前 App 只能通过 HTTP contract 调用它。

当前 Phase 0-6 已完成的是 P0 验收链路：

- 支持任务类型：`image.generate`、`image.edit`。
- 支持接口：任务提交、单任务查询、批量查询、取消、用户重试、结果 manifest、受控资产下载、健康检查、capabilities、队列摘要、最近任务摘要、完整诊断、审计事件和重试策略管理。
- 支持运行时：内存任务队列、端点级并发、mock worker、mock provider 失败、自动重试退避、worker crash drill。
- 支持结果存储：任务服务本地文件系统，manifest 返回 `/v1/assets/{assetId}/download?token=...` 下载地址。

当前仍不是完整生产生图服务：

- P0 runtime 是 mock provider，不会真正调用 OpenAI、Gemini 或其它图片供应商。
- mock 输出是用于验证生命周期的本地文本资产，不能当真实图片生成结果上线。
- 任务、审计和下载 token 索引都在内存中，服务重启后会丢失。
- 资产文件默认写到操作系统临时目录；即使挂载 volume，重启后也没有持久任务索引。
- 服务进程没有内置公网鉴权校验；当前 App 可以发送 Bearer token，但必须由反向代理、API 网关、VPN 或内网 ACL 负责校验和隔离。
- S3 兼容存储、真实 provider adapter、多实例持久化、视频、图生文、批量、多租户和 Tauri 新提交接管仍属于 Phase 7 或后续单独立项，不在本文实施范围内。

## 2. 部署拓扑

推荐拓扑：

```text
用户浏览器
  -> 当前 GPT Image Playground Web App
  -> HTTPS 反向代理 / API 网关
  -> gpt-image-task-service
```

本地开发可以先单独验证任务服务 API：

```text
curl / smoke
  -> gpt-image-task-service http://127.0.0.1:8787
```

生产环境注意：

- 当前 App 后台保存任务服务 URL 时会拒绝 localhost、私网 IP、链路本地、回环和保留地址；本地开发也不能直接在后台填 `http://127.0.0.1:8787`。
- 当前 App 在 `NODE_ENV=production` 下还会额外要求任务服务 URL 使用 `https`。
- `gpt-image-task-service` 自身只启动 HTTP server；生产部署需要在前面放 TLS 终止层，例如 Caddy、Nginx、Traefik、Cloudflare Tunnel 或内网网关。
- 不要把裸 `http://host:8787` 直接暴露公网。
- 如果要在当前 App 中完整验证对接，请使用可被当前 App 服务器访问、且能通过 URL 安全校验的 HTTPS staging 地址或受控 dev tunnel。

## 3. 环境要求

- Node.js `>=20.0.0`
- npm
- 可选：Docker
- 可选：反向代理或网关，用于 HTTPS、鉴权、访问控制和日志

## 4. 本机独立启动

从仓库根目录进入服务目录：

```bash
cd gpt-image-task-service
npm ci
npm run build
TASK_SERVICE_PORT=8787 TASK_SERVICE_BASE_URL=http://127.0.0.1:8787 npm run start
```

启动成功后会看到类似输出：

```text
gpt-image-task-service listening on http://127.0.0.1:8787
```

健康检查：

```bash
curl http://127.0.0.1:8787/v1/admin/health
curl http://127.0.0.1:8787/v1/admin/capabilities
```

期望看到：

- `status: "ok"`
- `schemaVersion: "managed-generation-task/v1"`
- `taskTypes` 包含 `image.generate` 和 `image.edit`
- `storage.primary` 为 `local-filesystem`
- `events.batchPolling` 为 `true`

## 5. Docker 部署

从仓库根目录构建镜像：

```bash
docker build -t gpt-image-task-service:phase0-6 ./gpt-image-task-service
```

本机试跑：

```bash
docker run --rm \
  --name gpt-image-task-service \
  -p 8787:8787 \
  -e TASK_SERVICE_PORT=8787 \
  -e TASK_SERVICE_BASE_URL=http://127.0.0.1:8787 \
  -v gpt-image-task-assets:/tmp/gpt-image-task-service-assets \
  gpt-image-task-service:phase0-6
```

生产部署时把 `TASK_SERVICE_BASE_URL` 改成外部可访问的 HTTPS 地址：

```bash
docker run -d \
  --name gpt-image-task-service \
  --restart unless-stopped \
  -p 127.0.0.1:8787:8787 \
  -e TASK_SERVICE_PORT=8787 \
  -e TASK_SERVICE_BASE_URL=https://tasks.example.com \
  -v gpt-image-task-assets:/tmp/gpt-image-task-service-assets \
  gpt-image-task-service:phase0-6
```

说明：

- Linux 容器中默认资产目录是 `/tmp/gpt-image-task-service-assets`。
- volume 只能保留资产文件，不能保留内存任务记录、审计事件和下载 token。
- 如果容器重启，旧任务状态和 manifest 下载能力会丢失；P0 只适合生命周期验证和单节点 mock 验收。

## 6. systemd 部署示例

如果不使用 Docker，可以把服务目录放到 `/srv/gpt-image-task-service`，完成 `npm ci` 和 `npm run build` 后创建 systemd unit：

```ini
[Unit]
Description=GPT Image Task Service
After=network.target

[Service]
Type=simple
WorkingDirectory=/srv/gpt-image-task-service
Environment=NODE_ENV=production
Environment=TASK_SERVICE_PORT=8787
Environment=TASK_SERVICE_BASE_URL=https://tasks.example.com
ExecStart=/usr/bin/node /srv/gpt-image-task-service/dist/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

启用：

```bash
systemctl daemon-reload
systemctl enable --now gpt-image-task-service
systemctl status gpt-image-task-service
```

## 7. 任务服务环境变量

| 变量名                  | 必填 | 示例                        | 说明                                                                                   |
| ----------------------- | ---- | --------------------------- | -------------------------------------------------------------------------------------- |
| `TASK_SERVICE_PORT`     | 否   | `8787`                      | HTTP 监听端口。未设置时默认 `8787`。                                                   |
| `TASK_SERVICE_BASE_URL` | 否   | `https://tasks.example.com` | 返回 `statusUrl`、`resultUrl`、资产下载 URL 时使用的外部地址。未设置时按本地端口拼接。 |
| `HATCHET_CLIENT_TOKEN`  | 否   | `<redacted>`                | 仅用于 Hatchet probe/live 验证命令；P0 mock runtime 没有配置也可以运行。               |

当前进程入口没有公开这些 env：

- 资产根目录 env
- 资产保留时间 env
- 最大输出资产大小 env
- 内置 Bearer token 校验 env
- 持久数据库 env
- S3/R2/MinIO env

如果部署需要这些能力，需要作为后续任务服务生产化工作单独实现，不能通过配置直接打开。

## 8. 反向代理与鉴权

当前服务本身不校验 `Authorization` header。推荐做法：

1. 只监听 `127.0.0.1:8787` 或内网地址。
2. 用反向代理暴露 `https://tasks.example.com`。
3. 在反向代理、API 网关、Zero Trust、VPN 或内网安全组里做访问控制。
4. 如果当前 App 中把任务服务认证方式设为 `bearer`，反向代理应校验同一个 Bearer token；任务服务只会接收到已经通过网关的请求。

Caddy 最小反代示例：

```caddy
tasks.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

需要 Bearer 校验时，应在网关层添加认证插件、forward auth、边缘访问策略或其它等效控制。不要依赖 P0 服务进程自身拒绝未授权请求。

## 9. 独立 API 验证

提交一个 mock `image.generate` 任务：

```bash
curl -sS http://127.0.0.1:8787/v1/tasks \
  -H 'content-type: application/json' \
  -d '{
    "idempotencyKey": "manual-demo-1",
    "taskType": "image.generate",
    "providerEndpointRef": {
      "id": "endpoint-openai-compatible",
      "provider": "openai-compatible",
      "protocol": "openai-images",
      "baseUrl": "https://gateway.example.com/v1",
      "baseUrlFingerprint": "fp_gateway_example"
    },
    "executionCredential": {
      "mode": "user-delegated",
      "keyEnvelope": "sealed-demo-key",
      "expiresAt": "2099-01-01T00:00:00.000Z",
      "fingerprint": "key_fp_demo",
      "algorithm": "sealed-box-v1"
    },
    "model": {
      "catalogEntryId": "model-catalog-entry",
      "rawModelId": "gpt-image-1"
    },
    "prompt": "Draw a compact task-service mock image.",
    "parameters": {
      "mock": {
        "delayMs": 10,
        "providerDelayMs": 10,
        "downloadDelayMs": 10
      }
    },
    "inputAssets": [],
    "clientContext": {
      "appInstanceId": "manual-demo",
      "clientTaskId": "manual-demo-task-1",
      "source": "web",
      "locale": "zh-CN"
    }
  }'
```

响应里取 `taskId` 后查询：

```bash
curl http://127.0.0.1:8787/v1/tasks/<taskId>
curl http://127.0.0.1:8787/v1/tasks/<taskId>/events
curl http://127.0.0.1:8787/v1/tasks/<taskId>/result
```

批量查询：

```bash
curl -sS http://127.0.0.1:8787/v1/tasks/query \
  -H 'content-type: application/json' \
  -d '{"taskIds":["<taskId>"]}'
```

管理接口：

```bash
curl http://127.0.0.1:8787/v1/admin/queues
curl http://127.0.0.1:8787/v1/admin/tasks
curl 'http://127.0.0.1:8787/v1/admin/tasks/<taskId>?visibility=summary'
curl -H 'x-managed-task-admin-role: owner' \
  'http://127.0.0.1:8787/v1/admin/tasks/<taskId>?visibility=full'
curl http://127.0.0.1:8787/v1/admin/audit-events
curl http://127.0.0.1:8787/v1/admin/retry-policy
```

修改自动重试策略：

```bash
curl -sS http://127.0.0.1:8787/v1/admin/retry-policy \
  -H 'content-type: application/json' \
  -d '{"enabled":true,"maxAttempts":3,"backoffMs":1000}'
```

自动重试可能再次调用上游供应商并产生费用。P0 默认关闭自动重试，只有管理员显式开启才会启用。

## 10. 当前 App 对接前准备

当前 App 侧建议明确配置这些环境变量：

| 变量名                                     | 建议 | 说明                                                                                                   |
| ------------------------------------------ | ---- | ------------------------------------------------------------------------------------------------------ |
| `MANAGED_TASK_CONFIG_SECRET`               | 必填 | 用于加密保存任务服务 Bearer token。未设置时会回退 `BETTER_AUTH_SECRET` 或 `ADMIN_BOOTSTRAP_SECRET`。   |
| `MANAGED_TASK_EXECUTION_CREDENTIAL_SECRET` | 必填 | 用于把用户本地供应商 Key 封装成短 TTL execution credential envelope。未设置时会回退上面的配置 secret。 |
| `ADMIN_DATABASE_PATH`                      | 建议 | 当前 App 后台 SQLite 路径，任务服务配置和接管策略保存在这里。                                          |
| `ADMIN_BOOTSTRAP_SECRET`                   | 建议 | 初始化后台管理员账号。                                                                                 |
| `BETTER_AUTH_SECRET`                       | 建议 | 后台认证 secret。                                                                                      |
| `APP_PASSWORD`                             | 可选 | 如果当前 App 开启访问密码，managed-task resolve/query/result API 也会校验浏览器提交的 password hash。  |

安全建议：

- `MANAGED_TASK_CONFIG_SECRET` 和 `MANAGED_TASK_EXECUTION_CREDENTIAL_SECRET` 使用不同的高熵值。
- 不要在日志、监控或文档中打印 Bearer token、API Key、`keyEnvelope`、下载 URL token。
- 当前 App 和任务服务的 URL 安全校验是 defense-in-depth：当前 App 会校验任务服务 URL，任务服务会校验供应商 `baseUrl`，两者不能互相替代。

## 11. 当前 App 后台接入步骤

1. 部署并验证任务服务。

    ```bash
    curl https://tasks.example.com/v1/admin/health
    curl https://tasks.example.com/v1/admin/capabilities
    ```

2. 打开当前 App 后台。

    ```text
    https://<your-app-domain>/admin/managed-tasks
    ```

3. 新增任务服务。
    - 名称：例如 `P0 task service`
    - URL：填 `https://tasks.example.com` 这类能通过 URL 安全校验的地址；后台不会接受 `localhost`、`127.0.0.1` 或私网地址
    - 启用：打开
    - 鉴权：如果网关层校验 Bearer token，选择 `bearer` 并填写 token；否则选择 `none`
    - 健康检查：保持开启
    - 健康检查间隔：默认 `60` 秒即可

4. 点击健康检查或保存后刷新能力摘要。

    确认后台能看到：
    - 健康状态为 `ok` 或可接受的 `degraded`
    - 任务类型包含 `image.generate` 和 `image.edit`
    - 存储为 `local-filesystem`
    - 批量轮询为 enabled

5. 新增接管策略。

    常见配置：
    - 策略名称：例如 `OpenAI 兼容图片端点接管`
    - 启用：打开
    - 优先级：数字越大越优先；同优先级下更具体的匹配条件优先
    - 匹配条件：至少选择一种，例如 Provider Endpoint、normalized Base URL、provider kind、protocol、model catalog entry 或 task capability
    - 任务类型：选择 `image.generate`、`image.edit` 或同时选择两者
    - 执行模式：选择 `managed-task`
    - 任务服务：选择刚创建的服务
    - fallback：按业务风险选择

6. 选择 fallback。

    | fallback      | 行为                                                     | 适合场景                                           |
    | ------------- | -------------------------------------------------------- | -------------------------------------------------- |
    | `fail-closed` | 任务服务缺失、禁用或不可用时阻止提交。                   | 不希望误走直连或普通中转，最适合严格接管策略。     |
    | `proxy`       | 任务服务不可用时回到当前 App 的服务器中转。              | 希望保持可用性，并接受当前 App 服务器继续代调。    |
    | `direct`      | 任务服务不可用时回到客户端直连。                         | 用户本地网络能直连供应商，且愿意由浏览器承担流量。 |
    | `ask-user`    | 当前实现会阻止本次提交并提示联系管理员检查任务服务状态。 | 未来需要用户选择前可先作为保守阻断模式。           |

7. 用后台策略预览验证命中结果。

    输入要接管的 provider endpoint、base URL、model 和 task capability，确认解析结果为 `managed-task`，并命中预期策略和任务服务。

8. 用户侧提交任务。

    在 Web 工作台选择被策略匹配的端点和模型后提交图片生成或图片编辑任务。当前 App 会：
    - 调用 `/api/managed-tasks/resolve` 判断是否接管。
    - 调用 `/api/managed-tasks/submit` 把任务提交给任务服务。
    - 在浏览器 localStorage 保存 pending managed task record。
    - 通过 `/api/managed-tasks/query` 批量轮询状态。
    - 成功后通过 `/api/managed-tasks/result` 读取 manifest，下载任务服务返回的资产并导入当前 App 历史。
    - 页面启动、网络恢复、窗口 focus 和 visibility 恢复时重新同步 pending 任务。

## 12. Web 与 Tauri 差异

当前已接通的是 Web 用户侧路径。

- Web：可以通过当前 App API Route 完成 resolve、submit、query 和 result import。
- Tauri desktop / mobile：新任务提交仍保持旧的 direct 或 Rust proxy 路径，不会自动走 managed-task。
- Tauri 如果要支持新提交接管，需要单独设计原生任务服务配置、凭证委托、HTTP client、静态导出可达路径和结果导入路径；这属于后续工作。

如果桌面端用户访问的是远端 Web App 页面，而不是静态 Tauri 包内直接提交，则行为取决于 Web App 的运行路径和后台策略。

## 13. 验收清单

任务服务侧：

```bash
npm test --prefix gpt-image-task-service
npm run smoke --prefix gpt-image-task-service
npm run phase6:drill --prefix gpt-image-task-service
```

当前 App 侧：

```bash
npm run typecheck
npm test -- src/lib/managed-task-config.test.ts src/lib/server/managed-task-admin.test.ts src/lib/server/managed-task-execution.test.ts src/lib/taskExecutor.test.ts
```

浏览器场景：

- `/admin/managed-tasks` 能新增服务并完成 health/capabilities 检查。
- 策略预览能从默认 `proxy` 或 `direct` 命中 `managed-task`。
- Web 工作台提交被匹配任务后，本地 pending record 能进入 `succeeded/imported` 或明确失败状态。
- 刷新页面、断网恢复、窗口重新 focus 后，pending record 能重新同步。
- 深色/浅色、桌面/移动视口下后台服务配置和策略表单无横向溢出。

## 14. 常见问题

### 14.1 后台保存任务服务 URL 失败

当前 App 后台只允许保存安全的公开 http/https URL；生产环境还要求 `https`。请确认：

- 已通过反向代理提供 HTTPS。
- URL 不包含用户名、密码、query 或 hash。
- URL 不是 localhost、私网 IP、链路本地、保留地址或其它不安全目标。
- 本地联调不要直接填 `http://127.0.0.1:8787`；如需完整联调，请使用受控 HTTPS staging 地址或 dev tunnel。

### 14.2 health 是 degraded

如果只看到 Hatchet degraded，通常表示未配置 `HATCHET_CLIENT_TOKEN`。P0 mock runtime 仍可运行；Hatchet live 验证命令才需要 token。

### 14.3 当前 App 配了 bearer，但任务服务仍能被 curl 访问

这是当前 P0 预期行为：服务进程不校验 Bearer。需要在反向代理或网关层拦截没有 Bearer token 的请求。

### 14.4 Docker 挂载 volume 后重启仍找不到旧任务

P0 只把资产文件写入本地文件系统，任务记录、审计和下载 token 在内存里。重启后旧 manifest 无法恢复，这是当前限制。

### 14.5 用户侧没有走 managed-task

依次检查：

- 服务是否启用。
- 最近一次健康检查是否为 `unavailable`。
- 策略是否启用。
- 策略匹配条件是否包含当前 endpoint、base URL、provider、protocol、model 或 task type。
- 策略模式是否为 `managed-task`。
- fallback 是否把不可用服务解析回 `proxy` 或 `direct`。
- 当前是否在 Tauri 新提交路径；Tauri 新提交目前不启用 managed-task。

### 14.6 `image.edit` 提交失败

P0 `image.edit` 要求 `inputAssets` 里至少有一个 `kind: "image"` 的输入资产。当前真实上传和任务服务侧资产预置仍是后续生产化能力，P0 更适合验证协议和恢复链路。

## 15. 上线建议

在真实 provider adapter、持久数据库、持久审计、S3 兼容对象存储和网关鉴权完成前，建议只把当前 P0 服务用于：

- 本地开发
- 内网验收
- 接管策略和 Web 恢复链路演示
- Phase 6 故障演练回归

不建议把当前 P0 mock 服务作为公开生产生图任务服务直接交付给普通用户。
