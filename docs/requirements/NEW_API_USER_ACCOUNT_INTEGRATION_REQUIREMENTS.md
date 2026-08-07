---
title: New API 用户体系、账户中心与任务服务一体化需求文档
summary: 规划通过可配置的 Account Gateway 对接任意兼容 New API 实例，在不破坏本地第三方端点能力的前提下，为 Web、Tauri 桌面和 Android 提供登录注册、账户中心、API Key、用量日志、钱包兑换、后台用户管理，以及按用户额度归属的服务端任务接管闭环。
createdAt: 2026-08-06
updatedAt: 2026-08-06
status: p0-partially-implemented
---

# New API 用户体系、账户中心与任务服务一体化需求文档

## 1. 文档目的与核心结论

本文将“接入 New API 用户体系”的初步设想细化为可实施、可测试、可分阶段验收的产品与技术需求，并作为当前代码实施的验收基线。截至 2026-08-06，核心账户网关、密码认证、账户中心、新版后台、Web 扩展登录代码和任务归属骨架已经部分落地，但尚未使用真实 New API 与 OAuth/Passkey/微信/Telegram 提供方完成联调，Tauri/Android 设备授权交接、任务服务生产化和跨运行时端到端验证仍未完成，不能视为可生产上线。

### 1.1 核心结论

| 主题         | 需求结论                                                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 账户权威     | New API 是普通用户身份、状态、额度、令牌和上游用量日志的权威数据源；当前应用只保存最小影子身份、应用会话映射、默认令牌绑定状态和任务归属。                                                                                                   |
| 身份隔离     | 现有 Better Auth 后台运营账号与 New API 普通用户严格分离；New API 的 `admin`、`root` 或其他上游角色不得自动获得当前应用后台权限。                                                                                                            |
| 实例绑定     | 后台可以保存多个 New API 实例配置，但首版同一应用部署只能启用一个活动身份域。实例切换必须递增 `integrationEpoch`、注销现有用户会话，并且不迁移余额、令牌或上游账号。                                                                         |
| 接入方式     | 增加独立 Account Gateway/BFF 和版本化 New API Adapter。Web 使用同源 HttpOnly 应用会话；Tauri 桌面与 Android 连接共享网关并使用系统安全存储，不依赖静态导出中的 Next.js API Route。                                                           |
| 登录能力     | 登录注册 UI 按 `/api/status` 和运行时契约探测动态展示。支持账号密码、邮箱验证、Turnstile、2FA、Passkey、GitHub、Discord、LinuxDO、OIDC、自定义 OAuth、Telegram、微信等 New API 已启用方式，但只有状态为 `ready` 的方式可以显示为可操作入口。 |
| 回调边界     | OAuth、Passkey、微信、Telegram、支付回跳并非在任意 New API 实例上都能零配置复用。必须提供同源回调网关，或为 New API 增加经评审的一次性授权码/PKCE 桥接能力。                                                                                 |
| 默认 API Key | 注册或首次成功登录后执行幂等 provision：先识别 New API 已自动创建的初始令牌，没有可采用令牌时再创建应用专用默认令牌，避免重复。用户主动删除后不得每次登录强制重建。                                                                          |
| 工作台共存   | 增加 `account-managed` 虚拟供应商来源，但保留现有 `external/local` 端点。登录、注销、实例切换和远端故障都不得覆盖、删除或禁用用户已有 Base URL、API Key 与模型选择。                                                                         |
| 凭证处理     | `account-managed` 请求不把 New API Access Token、Refresh Token 或 API Key 写入 `localStorage`。默认由 Account Gateway 或任务凭证代理注入用户自己的 New API Token。                                                                           |
| 任务归属     | 服务端任务接管新增 `account-managed` 凭证模式，必须使用任务所属用户自己的 New API Token，使费用、余额与日志正确归属；禁止静默改用平台公共 Key。                                                                                              |
| 生产门禁     | 当前任务服务仍是 mock/in-memory PoC，且 Tauri 新任务未接管。持久化、真实 provider、可信鉴权、凭证代理、输入资产、幂等找回和跨运行时恢复是本需求上线的硬依赖。                                                                                |
| UI 方向      | 登录、账户中心和新后台使用与工作台一致的主题、密度和交互语言。新后台不得沿用当前后台的布局和卡片堆叠方式；先建立统一 Console Shell，再承载实例、用户和任务运营页面。                                                                         |

### 1.2 “支持所有登录方式”的准确含义

“支持”必须同时满足以下条件，不能只以按钮是否存在判断：

1. 能从绑定实例发现该登录方式及必要公开参数。
2. 当前应用、Account Gateway、New API 和第三方身份提供商之间的回调地址已正确配置。
3. Web、Tauri 桌面或 Android 当前运行时能够完成整个登录流程并安全取得应用会话。
4. 登录取消、超时、重复回调、2FA、禁用用户、注册关闭等异常都有明确结果。
5. 通过该方式登录后，用户信息、默认令牌、工作台和任务归属与账号密码登录一致。

因此，前端不得把“上游声明启用”直接等同于“当前应用可用”。认证能力统一使用：

- `ready`：配置和契约探测通过，可以展示并使用。
- `requires_configuration`：上游已启用，但回调、RP 域、机器人或网关条件未满足；不展示可失败的主按钮，可在后台显示配置原因。
- `temporarily_unavailable`：此前可用，但当前健康检查、限流或依赖异常；用户看到可恢复提示。
- `unsupported`：当前 Adapter 版本不支持该契约；不展示入口，并在后台给出兼容说明。

### 1.3 当前实施状态（2026-08-06）

| 能力域              | 当前实现                                                                                                                                        | 状态               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Account Gateway     | 已建立可配置 New API Adapter、应用会话、影子用户、`integrationEpoch`、账户 API Route 和 Web/Tauri 客户端接入层。                                | 部分完成 (Partial) |
| 实例与远端用户后台  | 已实现多实例配置、探测、激活/退役/删除、远端用户筛选/详情/启停/额度/安全重置、RBAC、审计和现代 Console Shell。                                  | 部分完成 (Partial) |
| 密码认证            | 已实现密码登录、注册、邮箱验证码、Turnstile 参数、2FA pending/verify、找回密码、重置回调和会话撤销。                                            | 部分完成 (Partial) |
| 扩展认证            | Web 已实现 GitHub、Discord、LinuxDO、OIDC、自定义 OAuth 发起/回调、Passkey begin/finish、微信验证码与 Telegram Widget，并以一次性 state/flow 建立应用会话；尚未接真实提供方验证，Tauri/Android 暂不启用扩展登录。 | 部分完成 (Partial) |
| 账户中心            | 已实现总览、API Key、使用日志、钱包/兑换、任务、安全会话页面及标准化客户端；尚未用真实目标 New API 版本做完整回归。                             | 部分完成 (Partial) |
| 默认 Token 与工作台 | 已实现默认 Token provision、`account-managed` 端点、模型目录和第三方本地端点共存；真实上游计费、Token 删除/轮换和多设备恢复仍需联调。           | 部分完成 (Partial) |
| Tauri 安全存储      | 已实现 macOS Keychain、Windows Credential Manager、Linux Secret Service 和 Android Keystore 接入；尚未完成桌面/Android 真机认证与深链回调验收。 | 部分完成 (Partial) |
| 账户任务归属        | 已实现账户主体、凭证引用、任务记录、epoch 隔离和账户任务页骨架；独立任务服务仍是 mock/in-memory，Tauri 新任务尚未接管。                         | 部分完成 (Partial) |
| 生产上线门禁        | durable DB、可信 Gateway/Worker 鉴权、真实图片 Provider、输入/输出资产、重启恢复、Hatchet crash 恢复和真实实例兼容测试尚未完成。                | 部分完成 (Partial) |

实际改动、验证证据和未完成项以 [持续实施报告](../agent-reports/2026-08-06-new-api-user-account-integration-requirements.md) 为准；第 21 节上线门禁仍全部有效。

## 2. 背景与现状基线

### 2.1 当前应用事实

本需求基于 2026-08-06 仓库实现：

- `src/lib/config.ts` 负责加载、规范化并将大量工作台配置持久化到浏览器 `localStorage`。
- `src/lib/provider-model-catalog.ts` 的 `ProviderEndpoint` 当前直接包含 `apiKey` 和 `apiBaseUrl`，适合用户自行管理的本地端点，但不适合承载远端账户会话。
- 用户可配置多个供应商端点、Base URL、API Key 和模型，现有能力必须保持向后兼容。
- 当前后台认证使用 `src/lib/server/auth.ts` 中的 Better Auth、Drizzle 和 SQLite，服务对象是当前应用运营后台账号，不是创作用户账号。
- 当前后台 Shell 位于 `src/components/admin/admin-shell.tsx`，新账户平台后台不得直接延续其布局和交互方式。
- `next.config.ts` 在 Tauri 构建中使用静态导出；桌面和 Android 不能依赖只存在于 Web 服务端的 `/api/*` Route。
- `src/lib/desktop-runtime.ts` 已提供运行时判断、原生命令调用和系统浏览器打开等统一入口，新功能必须继续通过该层接入 Tauri 能力。
- `src/components/public-runtime-config-provider.tsx` 已体现 Web 同源配置与 Tauri 远端公共配置的双路径，可作为 Account Gateway 地址发现方式的参考。

### 2.2 当前任务接管事实

现有服务端任务接管已经具备需求、ADR、API Contract、后台策略配置和 Web PoC，但不具备生产级账户闭环：

- `gpt-image-task-service/src/runtime.ts` 使用进程内 `Map` 保存任务、幂等索引和审计事件，服务重启后丢失。
- 主执行路径仍输出 mock 文本资产，不会调用真实图片供应商。
- 当前应用能封装用户 Key，但任务服务没有真实解密或凭证代理链路。
- 独立任务服务没有可信的内置用户/服务鉴权边界。
- `image.edit` 没有完整上传输入图片资产。
- 提交响应丢失时，客户端不能通过 `clientTaskId` 或 `idempotencyKey` 找回任务。
- `src/lib/taskExecutor.ts` 对 Tauri 的新 managed-task 提交显式跳过。
- 客户端任务关联主要保存在当前浏览器 `localStorage`，不能跨设备恢复。

相关生产缺口以 [服务端生成任务接管生产可用性审查](../agent-reports/2026-08-04-server-generation-task-takeover-audit.md) 为准。本文不重新宣称现有 Phase 0-6 已达到真实生产验收。

### 2.3 New API 调研基线

本需求参考以下基线：

- 官方 API 文档：<https://www.newapi.ai/zh/docs/api>
- 官方仓库：<https://github.com/QuantumNous/new-api/>
- 源码调研 commit：`0cd9dc85e334018d15c5a480e39753d0866e2035`，提交日期 2026-08-06。
- 该版本的 `docs/authentication.md` 使用短期 Access Token、HttpOnly Refresh Cookie、服务端登录 Session 和统一 `AuthBundle`。
- `/api/status` 暴露注册、密码登录、邮箱验证、Turnstile、OAuth、Passkey、币种显示等能力参数。
- 用户、Token、日志、额度、兑换、充值、会话和安全接口均可作为 Headless UI 的数据来源。

New API 官方网页文档、不同发行版和最新源码可能存在 Session、PAT、登出、Token 明文读取等契约差异。实现不得只依赖文档示例或版本字符串，必须进行版本门禁和运行时 contract probe。

## 3. 产品目标与非目标

### 3.1 产品目标

1. 管理员可以在当前应用后台配置并激活一个 New API 服务，不与某个固定部署绑定。
2. 访客可以在当前应用自己的 UI 中完成绑定实例允许的登录、注册、找回密码和二次验证。
3. 登录用户可以查看账户资料、可用额度、累计用量、请求次数、API Key、使用日志、兑换码结果、登录会话和任务。
4. 新注册用户在首次可用会话建立后拥有一个可供工作台使用的默认 API Key，且 provision 幂等、可恢复、可由用户撤销。
5. 登录用户默认获得一个 `account-managed` 工作台端点，模型、费用和日志归属自己的 New API 账户。
6. 用户始终可以继续新增、选择和使用自己的第三方端点与 API Key，不被账户体系锁定。
7. 账户模式下的服务端任务能够在页面关闭、网络切换、移动端后台或客户端重启后继续执行并恢复结果。
8. 新用户后台与账户中心保持工作台的视觉连续性，在桌面、移动、浅色和深色主题下均可用。
9. 所有新增可见文案覆盖 `zh-CN` 和 `en-US`，错误语义由当前应用统一表达，不直接泄漏上游内部错误。

### 3.2 技术目标

1. 通过版本化 Adapter 隔离 New API 契约变化，UI 不直接依赖上游原始字段。
2. 通过 Account Gateway 统一 Web、Tauri 桌面和 Android 的会话、Token、回调和错误处理。
3. 不复制 New API 密码、余额或完整日志到当前应用数据库，只保存业务闭环所需的最小映射和短期缓存。
4. 不在 Web Storage 中持久化上游 Access Token、Refresh Token 或账户托管 API Key。
5. 任务服务以可信用户主体和短期凭证引用执行，不再使用 App password 或可伪造角色请求头作为用户边界。
6. 所有实例切换、凭证轮换、用户禁用和任务重试都有审计记录。
7. 当前本地端点、模型目录、历史记录和用户自定义设置保持兼容。

### 3.3 非目标

- 不把 New API 嵌入当前应用进程，也不复制其数据库作为当前应用主数据库。
- 不复用或 iframe 嵌入 New API 自带 UI。
- 不直接复制 New API 前端源码、视觉资产、组件或整段文案；只参考可观察行为和公开 API 契约重新实现，以保持自身 UI 风格并降低 AGPL 衍生风险。
- 不允许 New API 上游角色自动成为当前应用后台运营角色。
- 不在首版支持多个活动 New API 身份域之间的账号、余额或任务迁移。
- 不把用户第三方端点自动上传到服务端，也不强制第三方端点经过 New API。
- 不以平台公共 API Key 为用户额度不足、Token 失效或 New API 故障的兜底。
- 不在本文内承诺 New API 所有支付渠道和订阅功能首批上线；兑换码、余额和用量是核心范围，在线支付按能力与回调门禁逐步开放。

## 4. 角色、术语与权限边界

### 4.1 角色

| 角色               | 说明                               | 核心权限                                                               |
| ------------------ | ---------------------------------- | ---------------------------------------------------------------------- |
| 访客               | 未登录的工作台使用者               | 使用本地第三方端点；查看登录注册入口；不能访问账户数据和账户托管任务。 |
| New API 用户       | 由活动 New API 实例认证的普通用户  | 管理本人资料、Token、用量、额度、兑换、会话和本人任务。                |
| 当前应用运营管理员 | 由 Better Auth 管理的后台账号      | 配置集成、查看脱敏运营信息、管理远端用户；权限由当前应用 RBAC 决定。   |
| 当前应用 Owner     | 当前应用最高权限后台账号           | 激活/切换实例、维护敏感凭证、执行高风险用户和集成操作。                |
| Account Gateway    | 当前应用账户控制面                 | 适配 New API、管理应用会话、标准化 DTO、代理账户托管请求和任务凭证。   |
| 任务服务           | 独立部署的 durable worker/API 服务 | 接收可信任务主体，执行生成/编辑，保存结果并提供跨设备恢复。            |
| New API 实例       | 外部账户与额度权威服务             | 认证用户、管理 Token、计算额度、记录用量并中转模型请求。               |

### 4.2 关键术语

- **活动身份域**：当前部署唯一允许登录并产生账户托管业务的 New API 实例与 `integrationEpoch` 组合。
- **影子用户**：当前应用保存的最小用户映射，不含密码、余额权威值或完整个人资料。
- **应用会话**：当前应用签发给 Web/Tauri 的不透明会话，用于映射上游 New API Session。
- **账户托管端点**：工作台中的 `account-managed` 虚拟端点，凭证由 Account Gateway 管理。
- **本地第三方端点**：用户在现有设置中自行填写并保存在本机的 Base URL/API Key，来源标识为 `external/local`。
- **默认令牌**：为当前应用工作台选择的 New API Token。它可以是 New API 注册时自动生成并被采用的令牌，也可以是当前应用幂等创建的专用令牌。
- **凭证引用**：任务服务可使用的短期、不透明、可撤销标识，不能等价为长期 API Key 明文。

### 4.3 强制身份隔离规则

1. 影子用户主键必须包含 `integrationId + integrationEpoch + upstreamUserId`，不能只用 New API 数字用户 ID。
2. New API 用户 `role` 只作为上游资料显示或 Adapter 判断，不参与当前应用后台授权。
3. 当前应用管理员访问某个 New API 用户时必须写后台审计，且不能借用该用户的应用会话。
4. 用户端 API 只允许访问当前应用会话映射的上游用户，禁止由客户端提交任意 `upstreamUserId`。
5. 任务归属使用稳定影子用户 ID，不能使用可更改的 username、email 或 display name。

## 5. 范围与优先级

### 5.1 核心交付范围

| 业务域   | 核心能力                                                                   | 首次完整上线要求                          |
| -------- | -------------------------------------------------------------------------- | ----------------------------------------- |
| 集成配置 | 多配置、单活动实例、能力探测、契约探测、激活与退役                         | 必须                                      |
| 登录注册 | 密码、邮箱验证、Turnstile、找回密码、法律条款                              | 必须                                      |
| 扩展认证 | 2FA、Passkey、GitHub、Discord、LinuxDO、OIDC、自定义 OAuth、Telegram、微信 | 对绑定实例中状态为 `ready` 的方式必须支持 |
| 用户资料 | 基本资料、状态、用户组、额度、累计用量、请求次数                           | 必须                                      |
| API Key  | 列表、创建、编辑、删除、按需显示、工作台默认 Key                           | 必须                                      |
| 钱包     | 可用额度、累计用量、额度显示规则、兑换码                                   | 必须                                      |
| 在线充值 | 支付方式发现、金额试算、订单、成功/失败回跳                                | 配置和回调满足时开放                      |
| 使用日志 | 统计、趋势、筛选、分页、请求详情                                           | 必须                                      |
| 账户安全 | 登录会话、退出其他设备、2FA/Passkey、账号绑定                              | 扩展认证上线时同步完成                    |
| 工作台   | `account-managed` 与本地第三方端点共存                                     | 必须                                      |
| 任务服务 | 用户归属、真实执行、持久化、恢复、Tauri、费用归属                          | 必须达到生产门禁后才能宣传“服务端接管”    |
| 新后台   | Console Shell、实例管理、用户管理、审计、任务运营                          | 必须                                      |

### 5.2 阶段不等于降级承诺

后文的 Phase 用于控制依赖和实施顺序。产品对外宣称“完整支持 New API 用户体系”前，所有绑定实例中标记为 `ready` 的认证方式、核心账户页、端点共存和任务归属必须通过验收。不得将尚未实现的登录方式显示为可点击后再让用户失败。

## 6. 目标架构

### 6.1 总体结构

```text
Web 浏览器 ──同源应用会话──┐
                           │
Tauri Desktop / Android ──设备会话── Account Gateway / BFF
                                      │
                                      ├── New API Adapter ── 活动 New API 实例
                                      │        ├── 用户与认证 API
                                      │        ├── Token / 日志 / 钱包 API
                                      │        └── 用户自己的 Relay Token
                                      │
                                      ├── 影子身份 / Session Vault / 审计数据库
                                      │
                                      └── Task Credential Broker / Relay
                                                   │
                                                   └── 独立任务服务与 Worker

工作台本地第三方端点 ── direct / proxy / user-delegated managed-task（继续保留）
```

### 6.2 Account Gateway 职责

Account Gateway 是本需求的必要边界，不应把 New API 原始接口散落在 React 组件或 Tauri 页面中。它负责：

1. 读取活动集成配置和 `integrationEpoch`。
2. 调用 `/api/status` 并形成标准化能力快照。
3. 执行登录、注册、刷新、登出、OAuth/Passkey/2FA 流程适配。
4. 将上游 `AuthBundle` 映射为当前应用会话。
5. 安全保存或引用上游 Refresh Token、Access Token 和工作台默认 API Key。
6. 统一访问用户资料、Token、日志、额度、兑换和支付接口。
7. 向工作台返回不含长期密钥的 `account-managed` 端点摘要和模型目录。
8. 为任务服务签发短期凭证引用，或直接作为用户 Token 注入的受控 relay。
9. 标准化上游错误、限流、版本差异和字段单位。
10. 写入实例切换、登录安全、Token、兑换、后台管理和任务凭证审计。

### 6.3 Web 数据流

1. 浏览器只持有当前应用的 `HttpOnly + Secure + SameSite` 会话 Cookie；CSRF 策略按同源 BFF 设计。
2. Account Gateway 在服务端持有上游 Session 映射。上游 Access Token 不写入浏览器持久存储，Refresh Token 不下发给 JavaScript。
3. Web UI 通过同源 `/api/account/*` facade 访问网关；部署上也可以由同源反向代理直接转发到独立 Account Gateway。
4. Web 页面不能直接以跨域方式依赖 New API Cookie，因为不同实例的域名、`SameSite=Strict` 和 OriginGuard 无法保证一致工作。

### 6.4 Tauri Desktop 与 Android 数据流

1. Tauri 静态包从公共运行时配置获取 Account Gateway 公共地址和集成公开摘要。
2. 设备使用短期 Access Token 加可轮换设备 Refresh Token，Refresh Token 只进入系统安全存储/Keychain/Keystore，不进入 WebView `localStorage`。
3. 所有 Tauri 特有的安全存储、外部浏览器和深链行为通过 `src/lib/desktop-runtime.ts` 对应的 Rust command 封装，不在功能组件直接 import Tauri API。
4. OAuth 推荐采用“浏览器完成 + 一次性设备授权码交换”或受控深链；应用必须验证 state、设备 nonce、PKCE 和过期时间。
5. Tauri 不能调用仅存在于 Next.js Web 服务部署中的 API Route 作为唯一链路。

### 6.5 上游 Session Vault

针对 New API 2026-08 基线的 Access Token + Refresh Cookie 模型，网关必须满足：

- Access Token 仅在网关内存或加密 Session Store 中短期保存。
- Refresh Token/Cookie 值只加密保存于服务端 Session Vault，并使用独立密钥轮换。
- 网关刷新上游会话时携带正确的 Cookie、`X-Auth-Session` 和经配置的可信 Origin。
- 绑定 New API 实例时，管理员必须确认 `SESSION_COOKIE_TRUSTED_URL`、TLS 和网关 Origin 配置满足刷新/登出要求。
- 上游 Session 被撤销、用户禁用或 `auth_version` 变化后，当前应用会话必须在有界时间内失效。

## 7. New API 实例配置与兼容性

### 7.1 配置模型

每个 New API 集成至少包含：

| 字段                 | 说明                                                            | 安全要求                                                           |
| -------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------ |
| `id`、`name`         | 当前应用内部标识和运营名称                                      | 不使用 URL 作为主键                                                |
| `publicBaseUrl`      | 用户回调、法律条款和公开访问地址                                | HTTPS 生产必填；复用公共 URL 安全校验                              |
| `internalBaseUrl`    | 可选的服务端内网访问地址                                        | 仅后台/环境配置；必须受 egress allowlist、DNS 重绑定和私网策略保护 |
| `active`             | 是否为当前活动身份域                                            | 同一部署最多一个                                                   |
| `integrationEpoch`   | 激活或身份语义变化时递增                                        | 写入会话、影子用户和任务                                           |
| `adminCredentialRef` | 可选的 New API 管理凭证引用                                     | 加密保存；只用于明确的远端管理 API                                 |
| `callbackMode`       | `same-origin-gateway`、`headless-bridge`、`disabled`            | 激活扩展登录前必须探测                                             |
| `gatewayOrigin`      | Account Gateway 的外部 Origin                                   | 必须与 New API 可信 Origin/回调配置一致                            |
| `adapterProfile`     | 兼容契约版本                                                    | 由 probe 生成，不允许前端任意指定                                  |
| `timeouts`           | status、auth、data、relay 超时                                  | 使用有界值和安全默认值                                             |
| `capabilitySnapshot` | 最近能力、版本和显示配置                                        | 不包含密钥                                                         |
| `healthState`        | `healthy`、`degraded`、`unreachable`、`incompatible`、`retired` | 记录最近成功和错误摘要                                             |

`internalBaseUrl` 不得成为放宽现有公共 URL 校验的理由。只有受信任管理员和部署环境可以配置内网访问，用户提供的第三方 Base URL 继续使用现有安全策略。

### 7.2 配置生命周期

1. **草稿**：保存非活动配置，不影响现有用户。
2. **验证**：检查 TLS、`/api/status`、响应结构、版本、Cookie、Origin、管理凭证和必要回调。
3. **预览**：后台展示认证方式矩阵、货币/额度格式、注册状态、模型数量和不兼容项。
4. **激活**：Owner 二次确认后成为唯一活动身份域，递增 `integrationEpoch`。
5. **降级**：健康异常时禁止新账户托管提交，但本地第三方端点继续工作。
6. **退役**：停止新会话和新任务，保留只读诊断与历史任务恢复窗口。
7. **删除**：只有无活动会话、无未完成任务、无保留审计依赖时允许；默认优先退役而非删除。

### 7.3 激活和切换规则

- 激活首个实例不修改任何本地第三方端点。
- 从实例 A 切换到实例 B 时必须递增 epoch、撤销当前应用用户会话、停止 A 上的新任务提交，并清除运行时的 `account-managed` 选择。
- 已在 A 上运行的任务继续绑定 A 的集成快照和凭证策略，不能改投 B。
- 余额、Token、日志、上游用户 ID 和角色不自动迁移。
- 用户下次登录 B 后生成新的影子身份；本地历史和工作空间仍保留，但账号归属信息要区分 A/B。
- 切换前后台必须展示活动会话数、未完成任务数、最近健康状态和不可迁移数据清单。

### 7.4 能力发现

Adapter 至少读取并标准化以下 `/api/status` 字段：

- 版本、系统名称、公开服务地址。
- `register_enabled`、`password_login_enabled`、`password_register_enabled`。
- `email_verification`、`turnstile_check`、`turnstile_site_key`。
- GitHub、Discord、LinuxDO、Telegram、微信、OIDC 及自定义 OAuth 提供商信息。
- Passkey RP ID、Origins、显示名称、用户验证和 attachment 偏好。
- 用户协议、隐私政策是否启用。
- `quota_per_unit`、额度显示类型、币种符号和兑换率。
- 在线支付、签到、订阅等可选能力所需的附加状态。

状态字段缺失时不得按最新源码默认乐观开启。Adapter 应按兼容 profile 决定默认值，并把不确定能力标记为 `unsupported` 或 `requires_configuration`。

### 7.5 Contract Probe

每次新增实例、激活、升级发现版本变化或定时健康检查时执行分层探测：

| 探测层      | 内容                                                        | 是否可产生业务数据        |
| ----------- | ----------------------------------------------------------- | ------------------------- |
| L0 连接     | DNS、TLS、重定向、响应大小、`/api/status`                   | 否                        |
| L1 Schema   | status 字段、统一响应 envelope、分页结构、错误结构          | 否                        |
| L2 Auth     | 使用专用测试账户验证登录、refresh、logout、Session mismatch | 是，仅测试账户            |
| L3 User     | `self`、Token 列表、日志、额度、模型接口的只读契约          | 否                        |
| L4 Mutation | Token create/delete、兑换、用户管理等                       | 仅 staging 或显式测试资源 |

生产实例默认自动执行 L0-L1；L2-L4 必须由管理员显式配置测试账号或 staging 环境，避免误创建 Token、兑换额度或修改真实用户。

## 8. 登录、注册与账户安全

### 8.1 登录注册入口

当前路由规划与实现：

- `/account/login`：同一页以 Tab 提供登录与注册。
- `/account/forgot-password`
- `/account/reset-password` 与 `/user/reset`：后者将邮件 query token 换成短期 HttpOnly Cookie 后跳转前者。
- `/oauth/:provider`：Web Account Gateway 的动态 OAuth callback，在 Tauri 静态导出时排除。
- `/account/security/auth-result` 保留为后续 Tauri/Android 外部浏览器返回和设备授权结果页，当前尚未实现。

登录页是实际产品入口，不使用营销 Hero。桌面采用紧凑双区或单列认证面板，移动端全宽；认证方式多时使用清晰的主次分组，不堆叠装饰卡片。

### 8.2 认证方式矩阵

| 方式         | New API 入口                                      | 当前应用要求                                          | 常见门禁                                    |
| ------------ | ------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| 账号密码登录 | `POST /api/user/login`                            | 支持 2FA pending 和统一 AuthBundle                    | 密码登录开关、Turnstile、用户状态           |
| 密码注册     | `POST /api/user/register`                         | 注册后自动登录或等待首次登录，再 provision 默认 Token | 注册开关、密码注册开关、邮箱验证、法律条款  |
| 邮箱验证码   | `GET /api/verification`                           | 倒计时、重发、邮箱变更后失效                          | Turnstile、邮件服务                         |
| 找回密码     | `GET /api/reset_password`、`POST /api/user/reset` | 不泄漏邮箱是否存在；重置成功后撤销旧应用会话          | 邮件服务、限流                              |
| 2FA 登录     | `POST /api/user/login/2fa`                        | 保存短期 `flow_token`，支持 TOTP 和备份码             | flow 过期、重放、尝试次数                   |
| Passkey 登录 | `POST /api/user/passkey/login/begin`、`POST /api/user/passkey/login/finish` | 浏览器能力检测、WebAuthn ceremony、取消恢复 | RP ID、Origin、HTTPS、设备支持 |
| GitHub       | `POST /api/oauth/state`、`GET /api/oauth/github`  | 上游 state + 本应用一次性 flow、回调桥接       | 第三方 redirect URI                         |
| Discord      | `/api/oauth/state`、`GET /api/oauth/discord`      | 同上                                                  | redirect URI 固定关联公开 Origin            |
| LinuxDO      | `/api/oauth/state`、`GET /api/oauth/linuxdo`      | 同上                                                  | client ID 与回调配置                        |
| OIDC         | `/api/oauth/state`、`GET /api/oauth/oidc`         | issuer/authorization endpoint 校验                    | redirect URI、issuer、scope                 |
| 自定义 OAuth | `/api/oauth/state`、`GET /api/oauth/:provider`    | 动态 provider 白名单，禁止任意 URL 注入               | provider 配置和回调 URI                     |
| Telegram     | `GET /api/oauth/telegram/login`                   | 官方 Widget/签名 assertion、重放保护                  | bot name、允许域名、弹窗/外部浏览器         |
| 微信         | `GET /api/oauth/wechat`                           | 二维码/验证码交互、超时和重新获取                     | 公众号配置、二维码、验证码通道              |

### 8.3 密码注册流程

1. UI 从标准化 capabilities 决定用户名、邮箱验证码、Turnstile 和法律同意项。
2. 注册前校验用户名、邮箱、密码、确认密码和验证码，但以上游返回为最终结果。
3. 注册成功后：
    - 若网关仍持有用户刚输入的密码且密码登录可用，执行一次受控自动登录。
    - 若自动登录失败，不回滚已成功注册；显示“账号已创建，请登录”，并在首次成功会话后继续 provision。
    - OAuth/Passkey 首次注册直接沿用其登录成功会话。
4. 建立影子用户后执行默认 Token provision。
5. provision 暂时失败不应把注册显示为失败；账户首页显示可重试状态，本地第三方端点仍可用。

### 8.4 OAuth 与回调策略

New API 当前前端会按页面 Origin 构造部分 OAuth `redirect_uri`，后台配置也围绕 New API `ServerAddress/oauth/:provider` 展示回调。因此实现前必须在 Phase 0 选择并验证一种策略：

#### 方案 A：同源回调网关（推荐首选）

- 将 Account Gateway 的公开 Origin 配置为 OAuth 提供商回调地址。
- Gateway 承载 `/oauth/:provider`，并将必要 API/回调请求受控代理到 New API。
- New API 的 `ServerAddress`、可信 Origin 和提供商 redirect URI 与 Gateway 对齐。
- 适合不使用 New API 自带 UI、但允许调整实例配置的部署。

当前 Web 实现已按方案 A 建立代码闭环：

1. `/api/account/auth/oauth/start` 先向 New API `POST /api/oauth/state` 申请上游 state。
2. Gateway 将 state 对应的认证流程加密保存，绑定 provider、身份域 epoch、返回路径、运行时、过期时间和请求上下文。
3. 提供商回调 `{Gateway Origin}/oauth/{provider}`；Gateway 校验 provider、New API state 与本应用一次性 flow，调用 `GET /api/oauth/:provider` 完成上游认证。
4. 成功后由 Gateway 建立本应用 HttpOnly 会话；上游 token、cookie 与 flow token 不进入 URL 或 Web Storage。

部署配置必须满足：

- New API `ServerAddress` 设为 Account Gateway 的公开 Origin，不是 New API 内网地址。
- 各提供商 redirect URI 配置为 `{Gateway Origin}/oauth/{provider}`，provider 使用当前 Adapter 声明的 slug。
- Gateway Origin 必须是稳定的外部可访问 Origin；生产环境使用 HTTPS。
- LinuxDO 的 `redirect_uri` 处理在 New API 不同版本间存在差异，必须在目标 staging 版本上实测，不能仅根据前端授权 URL 推断已完成。
- 当前 New API 上游回调契约没有接收 PKCE verifier，因此现实现使用 New API state + 本应用加密一次性 flow 的双层校验，不伪造无法被上游验证的 PKCE。若目标版本后续提供 verifier 契约，Adapter 应升级为 state + PKCE。

#### 方案 B：New API Headless Auth Bridge

- 为 New API 增加一次性授权码、PKCE、回调 allowlist 或设备授权交换接口。
- Gateway 只接收一次性 code，不接收可重放的长期 Session 凭证。
- 若修改和部署 New API，必须履行 AGPL 和安全评审要求。

在真实 New API 与提供商未联调前，不能承诺任意外部 New API 实例的 OAuth 均可用。后台必须具体说明缺少的 redirect URI、可信 Origin、Client ID/授权地址或 bridge 版本。

### 8.5 Passkey

- 只有 `passkey_login=true`、当前 Origin 满足 `passkey_rp_id/passkey_origins`、HTTPS 和浏览器能力检查均通过时才显示 Passkey 主入口。
- Web 已实现 `/api/user/passkey/login/begin` 与 `/api/user/passkey/login/finish`、WebAuthn 请求反序列化/断言序列化、一次性 flow 和取消处理；仍需使用真实 RP ID/Origin 和设备验收。
- `passkey_rp_id` 必须匹配 Gateway hostname，`passkey_origins` 必须包含 Gateway Origin；仅上游开启 Passkey 但两者不匹配时，能力保持 `requires_configuration`。
- Tauri WebView Origin 通常与 Web 域不同，不能假设 Web Passkey 配置可直接复用；优先通过外部浏览器完成，或为应用域配置合法 RP Origin。
- Passkey 注册、删除等敏感操作需遵守 New API `X-Security-Proof` 和 2FA 要求。
- 用户取消系统 WebAuthn 对话框属于普通取消，不显示红色全局错误。

### 8.6 2FA

- 密码登录返回 `require_2fa + flow_token` 时，应用会话尚未建立。
- 2FA 页面支持 TOTP 和备份码，并显示 flow 剩余有效期。
- 2FA 设置页支持查看状态、初始化、启用、禁用和重新生成备份码；备份码只展示一次。
- 失败次数、过期和重放按上游结果统一映射，不在前端自行猜测。

### 8.7 微信与 Telegram

- 微信登录按绑定实例返回的二维码和验证码规则展示，不直接复用 New API 页面。
- Telegram 使用绑定实例公开的 bot name 和官方授权 assertion，不接受客户端自行拼装的未签名用户资料。
- Web 已实现微信二维码/验证码 Dialog 与 Telegram 官方 Widget，并分别调用 `GET /api/oauth/wechat` 和 `GET /api/oauth/telegram/login` 完成上游校验；真实公众号、Bot 域名与签名尚未联调。
- 两种方式都必须支持弹窗关闭、外部浏览器返回、超时和重新开始。
- Tauri/Android 当前明确禁用扩展登录，密码登录不受影响。后续必须使用系统浏览器 + 一次性设备授权交接/轮询，不允许将会话 token 或长期 token 放入 deep link。

### 8.8 法律条款与注册同意

- 当 `/api/status` 声明用户协议或隐私政策启用时，登录/注册按上游要求展示勾选项。
- 内容通过 New API 公开接口获取并在当前应用主题化 Dialog/页面内展示；外部链接通过统一 runtime helper 打开。
- 记录用户本次同意的文档版本摘要、时间和上游集成 epoch；不复制整份法律正文进影子用户表。

### 8.9 应用会话

Web 会话要求：

- 当前应用 Cookie 使用 HttpOnly、Secure、SameSite 和合理 Path/Domain。
- Access Token 不写入 Web Storage；跨标签页只广播登录状态和应用 Session 标识。
- refresh 串行化，避免多标签页并发轮换冲突。
- 上游明确返回 Refresh 无效、Session 撤销或用户禁用时才退出；临时网络故障进入 `unknown/degraded`，不能立即清空本地工作。

Tauri 会话要求：

- Refresh Token 或设备凭证进入 Keychain/Keystore。
- 应用锁屏、系统休眠和网络切换后可恢复。
- 用户选择“退出并清除设备凭证”时清除安全存储和内存身份，但不清除本地第三方端点、历史和工作空间。

### 8.10 登录会话管理

账户安全页对接：

- `GET /api/user/sessions`
- `DELETE /api/user/sessions/:sid`
- `POST /api/user/sessions/revoke-others`

列表展示设备、登录方式、IP 粗略信息、创建时间、最近活动和到期时间。撤销当前会话后立即退出；撤销其他会话后刷新列表。最多展示上游支持的 100 条，避免无限列表。

## 9. 默认 API Key 与 Token 管理

### 9.1 名词映射

New API 接口和数据模型使用 `Token`，当前应用面向用户统一称“API Key”。开发文档、日志和 Adapter DTO 可以保留 `tokenId`，UI 不应让普通用户理解两套术语。

### 9.2 Provision 状态机

影子用户保存以下状态之一：

- `uninitialized`
- `checking_upstream`
- `adopted_upstream_default`
- `created_app_default`
- `ready`
- `user_removed`
- `blocked`
- `retryable_error`

状态变化必须使用数据库锁或等价的分布式互斥，避免多标签页、OAuth 回调和首次资料加载同时创建多个 Token。

### 9.3 幂等 provision 算法

1. 若本地已绑定 `defaultUpstreamTokenId`，先读取该 Token 并验证启用、未过期、额度/模型限制可用于工作台。
2. 注册刚完成时，先读取 Token 列表：
    - 若 New API 已自动创建一个可用初始 Token，则采用它。
    - 若存在当前应用保留名称且来源记录吻合的 Token，则采用它。
    - 不因为上游启用了 `GENERATE_DEFAULT_TOKEN` 再重复创建。
3. 若没有可采用 Token，创建名称可配置、默认类似“GPT Image Playground 默认 API Key”的专用 Token。
4. 创建后重新读取列表并绑定上游 Token ID；不要假设创建接口直接返回完整 Key。
5. 通过受控的完整 Key 读取接口取得密钥，只保存到加密 Vault 或安全引用中。
6. 任何一步失败均记录可重试状态；注册和登录仍然成功。
7. 用户主动删除默认 Token 后写入 `user_removed`，后续登录不自动重建。用户在工作台或 API Key 页显式点击“重新创建工作台 API Key”才恢复。

### 9.4 API Key 页面

用户可以：

- 查看名称、状态、创建时间、最近使用、到期时间、剩余额度、已用额度、分组、模型限制和 IP 限制。
- 新建、编辑、禁用/启用、删除 API Key。
- 按需显示或复制完整 Key；显示前执行上游要求的二次验证或 Security Proof，页面失焦/超时后重新遮蔽。
- 选择某个可用 Key 作为工作台默认 Key。
- 重新创建已删除的应用默认 Key。
- 看到删除/轮换对未完成任务和工作台的影响。

完整 Key 不写入 URL、前端日志、分析事件、错误上报、Clipboard 历史或 Web Storage。复制操作使用现有 Web/Tauri 剪贴板封装。

### 9.5 Token 轮换与任务

- 切换工作台默认 Key 只影响新任务。
- 已接受任务绑定提交时的 `upstreamTokenId` 和凭证引用，不在运行中静默换 Key。
- 删除仍被未完成任务引用的 Token 前，UI 必须显示任务数量和可能失败的警告。
- 如果 New API 已删除或禁用 Token，工作台将 `account-managed` 标记为需修复，不自动改用其他 Token，除非用户明确选择。

## 10. 工作台端点与第三方端点共存

### 10.1 端点来源模型

统一端点层需要从“所有端点都带明文 `apiKey`”演进为来源联合类型：

```ts
type ProviderEndpointSource =
    | { kind: 'external-local'; credentialStorage: 'local' }
    | {
          kind: 'account-managed';
          integrationId: string;
          integrationEpoch: number;
          upstreamTokenId: number;
          credentialStorage: 'gateway';
      };
```

`account-managed` 端点在前端只包含展示名称、New API 公共 Base URL 摘要、模型目录、状态和 Token 指纹，不包含完整 API Key。

### 10.2 登录后的默认行为

1. 用户首次登录且没有明确固定的工作台端点时，优先选择可用的 `account-managed` 端点。
2. 用户登录前已固定某个本地第三方端点时，登录不得自动覆盖其选择；可用非阻塞提示告知账户端点已可用。
3. 用户可以在同一个端点选择器中切换账户端点和第三方端点，来源标签清晰但不制造两套设置入口。
4. 用户选择应按任务类型保存，因为图片生成、编辑、图生文和视频可能使用不同端点。
5. 账户端点不可用时，不对正在编辑的任务静默切换供应商；提交前提示用户重试、切换本地端点或稍后处理。

### 10.3 注销与实例切换

- 注销后移除运行时 `account-managed` 端点和模型，但不删除用户本地端点。
- 若最近使用的是账户端点，恢复最近有效的本地第三方端点；没有本地端点时进入现有“需要配置”状态。
- 实例切换同样不修改本地端点，账户端点必须等用户重新登录新实例后生成。
- 历史记录中的端点来源、模型和任务归属保留，不能把旧账户任务伪装成当前活动实例任务。

### 10.4 新增与使用第三方端点

即使用户已经登录，也必须继续支持：

- 新增任意现有协议支持的第三方 Base URL/API Key。
- 使用 direct、proxy 或经过任务服务的 `user-delegated` 模式。
- 刷新第三方模型目录、设置任务默认模型和导入导出本地配置。
- 明确选择“仅本机使用”，不将第三方 Key 上传到账户服务。

账户体系不得增加“只能使用平台端点”“登录后隐藏第三方配置”或“退出前禁止切换”等限制。

### 10.5 模型目录

- `account-managed` 模型从 New API 用户可见模型接口读取，按用户组和 Token 限制过滤，不能只使用全局公开模型表。
- 缓存键至少包含 `integrationEpoch + upstreamUserId + upstreamTokenId + userGroup`。
- 切换 Token、用户组或实例后使相关缓存失效。
- New API 模型映射进入现有统一模型目录时保留来源和上游原始 ID，继续使用现有任务能力筛选。
- 模型目录获取失败时可以短期展示最近缓存，但提交前必须重新确认账户和 Token 状态。

### 10.6 请求执行路径

| 来源                          | 默认执行路径                                     | 凭证位置                    | 说明                                   |
| ----------------------------- | ------------------------------------------------ | --------------------------- | -------------------------------------- |
| `account-managed`             | Account Gateway relay 或 production managed-task | Gateway/Vault               | 不向浏览器返回长期 Key；费用归属用户。 |
| `external-local` direct       | 浏览器或 Tauri Rust proxy                        | 用户本机                    | 保持现有行为和安全限制。               |
| `external-local` proxy        | 当前 Web proxy                                   | 用户请求临时携带/服务端处理 | 保持现有 direct/proxy 分离。           |
| `external-local` managed-task | 任务凭证代理                                     | 短期 user-delegated 引用    | 需完成任务服务生产化。                 |

账户端点故障时不得静默使用平台公共 Token；第三方端点也不得未经用户确认成为账户任务的自动费用兜底。

## 11. 用户账户中心信息架构

### 11.1 入口和导航

登录用户在工作台顶栏或账户菜单看到：

- 头像/显示名/用户名和账户状态。
- 可用额度的简短摘要（额度单位按 New API 配置显示）。
- 当前工作台来源：`账户托管` 或某个第三方端点。
- `账户中心`、`API Key`、`使用日志`、`钱包`、`任务`、`安全`、`退出登录`。

账户中心使用与工作台相同的 `app-theme-scope`、语义 surface、字号和间距。页面以工作流和数据密度为中心，不使用营销式大 Hero、装饰性渐变球或卡片套卡片。

### 11.2 总览页 `/account`

总览页首屏展示：

1. 账户状态：启用/禁用/待验证/集成暂不可用。
2. 可用额度、累计额度、累计用量、请求次数和最近同步时间。
3. 当前默认 API Key 的遮蔽名称、状态和轮换入口。
4. 最近 24 小时或 7 天的用量趋势（上游支持时）。
5. 最近任务：排队、运行、成功、失败数量，以及继续查看入口。
6. 快捷动作：打开工作台、创建 Key、兑换额度、查看日志、管理安全设置。

余额数据必须标记来源和更新时间。上游暂时不可达时显示“最后一次成功同步 + 暂时无法刷新”，不能把缓存值伪装成实时余额。

### 11.3 API Key 页 `/account/api-keys`

见第 9 节。列表必须支持搜索、状态筛选、分页、复制/显示的局部反馈和移动端横向信息折叠。完整 Key 只在明确操作后短暂展示。

### 11.4 使用日志页 `/account/usage`

对接：

- `GET /api/log/self`
- `GET /api/log/self/search`
- `GET /api/log/self/stat`
- 在能力允许时补充 `GET /api/data/self` 的日期聚合。

筛选项至少包括时间范围、模型、Token、请求类型、分组、状态、请求 ID 和上游请求 ID；默认时间范围为最近 7 天，分页上限由网关固定。展示字段包括时间、模型、输入/输出用量、费用/额度变化、状态、错误分类和脱敏 request ID。不得展示完整 API Key、Authorization、Prompt 中疑似密钥或内部渠道配置。

日志详情分两层：

- 普通详情：足以排查用户请求的模型、参数摘要、耗时、状态和额度变化。
- 调试详情：仅用户本人在二次确认后查看，仍不含上游内部密钥、完整渠道 URL 或其他用户信息。

### 11.5 钱包页 `/account/wallet`

钱包页面不把 New API 的 quota 整数直接称为法币余额。必须显示：

- 可用额度（原始额度单位和友好单位）。
- 已使用额度、历史累计获得额度。
- 额度换算规则：`quota_per_unit`、显示币种、汇率或自定义符号。
- 额度更新时间和上游实例名称。
- 兑换码输入框、兑换结果、兑换记录。
- 当支付能力完整且回调门禁通过时才展示充值入口；否则只显示“当前实例未开放在线充值”。

兑换流程：

1. 用户输入兑换码，前端只做格式和长度校验。
2. 网关调用 `POST /api/user/topup`，不在当前应用本地判断码是否有效。
3. 成功后强制刷新 `/self`、钱包摘要和 Token 使用额度。
4. 失败统一显示不可枚举的业务错误；后台审计记录上游细节，用户端不暴露“已使用/不存在/属于其他用户”等差异。
5. 防止重复点击，按用户会话串行化兑换请求。

在线支付（Epay、Stripe、Creem、Waffo 等）必须经过实例 capability 和回调域验证。支付成功/失败页面由 Gateway 生成，不能直接信任 URL query 的金额或成功标志；最终以 New API 订单查询或 webhook 结果为准。

### 11.6 任务页 `/account/tasks`

任务页同时展示：

- 当前用户在活动/历史集成 epoch 下的任务。
- 任务类型、模型、端点来源、提交时间、状态、attempt、费用归属、结果资产和错误摘要。
- 继续等待、取消、重试、导入工作台/历史、复制任务 ID 等动作。
- 跨设备恢复不依赖当前浏览器 `localStorage`；本地记录只作为快速缓存。

任务页必须区分“账户托管任务”和“第三方端点任务”，避免用户误认为所有任务都从钱包扣费。

### 11.7 安全页 `/account/security`

包括：

- 当前登录会话与撤销其他设备。
- 密码重置入口（不在当前应用保存密码）。
- 2FA 状态、设置、禁用、备份码。
- Passkey 列表、注册、删除。
- OAuth/微信/Telegram 绑定状态和解绑。
- 账号删除/注销入口（若实例允许），强制二次确认、未完成任务提示和数据不可恢复说明。

### 11.8 账户中心状态设计

每个页面都必须有：加载 skeleton、空状态、上游暂时不可达、权限不足、数据过期和重试状态。禁止用空数组代替错误，也禁止在网关超时后无限 spinner。

## 12. 新版管理后台

### 12.1 设计原则

当前管理后台的布局和交互不作为新页面模板。新版 Console Shell 必须：

- 与工作台共享主题、字体、语义颜色、密度、按钮和表单组件。
- 采用稳定的侧栏/顶栏信息架构、可折叠导航和面包屑，不使用多层浮动卡片堆叠。
- 重点页面使用列表、筛选栏、详情抽屉、分段面板和确认 Dialog，支持键盘、触摸和窄屏。
- 浅色和深色主题都满足对比度；移动端优先保证筛选、状态和主要动作不溢出。
- 复杂操作必须显示影响范围、所需权限、风险和审计结果。
- 新增文案全部通过 i18n，至少覆盖 `zh-CN`、`en-US`。

新版 Shell 应作为 `/admin` 的统一外壳逐步承载旧页面，避免用户看到完全割裂的两套后台。新 API 集成、远端用户和任务运营页面不得嵌入旧 Shell 的局部风格。

### 12.2 后台信息架构

建议导航：

1. **运营总览**：活动实例健康、在线用户、额度/任务趋势、异常。
2. **账户平台**：集成实例、认证能力、远端用户、用户详情、账户事件。
3. **任务平台**：服务实例、接管策略、队列、任务、失败与成本风险。
4. **内容与公共配置**：沿用现有展示位、专题、公共动作等模块，但使用新版 Shell。
5. **安全与审计**：当前应用后台登录、账户平台、Token/额度/任务敏感操作。

### 12.3 集成实例页

支持：

- 新增/编辑草稿实例。
- 填写公开地址、可选内网地址、管理凭证引用、Gateway Origin、回调模式、超时和健康策略。
- 运行 L0-L1 contract probe，查看版本、认证能力、额度显示、模型数量和失败原因。
- 预览登录入口状态，明确哪些方式 `ready`、`requires_configuration`、`unsupported`。
- 激活、退役、切换和删除（有前置检查）。
- 查看 `integrationEpoch`、活动会话数、未完成任务数和最近审计。
- 轮换管理凭证；旧凭证失效后不影响用户本地第三方端点。

敏感字段只显示状态、指纹和末尾短片段；普通管理员不能读取完整管理 PAT 或 Vault 密钥。

### 12.4 远端用户页

远端用户列表使用 New API 管理接口，支持分页、搜索、状态、用户组、额度区间和最近登录筛选。详情页展示：

- 上游用户 ID、用户名、显示名、邮箱遮蔽、状态、角色（只读显示）、用户组。
- 可用额度、用量、请求次数、Token 数量、最近活动。
- 当前应用影子映射、活动 epoch、任务数量和默认 Token 状态。
- 账户登录方式/绑定概览（不得显示 OAuth access token）。

高风险动作（禁用、删除、修改额度、重置 Passkey、解绑）要求：权限校验、影响预览、二次确认、操作原因和审计 ID。当前应用后台必须调用上游管理 API，不直接写 New API 数据库。

### 12.5 后台权限

建议最小角色：

| 角色      | 集成配置                  | 远端用户查看 | 远端用户修改            | 敏感诊断                           | 任务运营        |
| --------- | ------------------------- | ------------ | ----------------------- | ---------------------------------- | --------------- |
| `viewer`  | 只读摘要                  | 脱敏只读     | 否                      | 否                                 | 脱敏只读        |
| `support` | 只读/健康检查             | 脱敏只读     | 受限（禁用/解绑需授权） | 否                                 | 取消/重试需授权 |
| `admin`   | 新增/编辑草稿、健康、策略 | 脱敏         | 按能力授权              | 否                                 | 配置和运营      |
| `owner`   | 激活/切换/凭证轮换        | 完整审计视图 | 高风险动作              | 可查看完整诊断但不显示长期明文 Key | 全部            |

“完整诊断”也不得包含原始用户 API Key、Refresh Token、密码、下载授权 Token 或 Hatchet payload。当前应用后台角色永远优先于上游角色。

## 13. 任务服务对接与生产化要求

### 13.1 账户模式任务契约

账户托管任务请求至少包含：

```json
{
    "clientTaskId": "stable-client-id",
    "idempotencyKey": "stable-idempotency-key",
    "taskType": "image.generate",
    "accountSubject": {
        "shadowUserId": "app-user-id",
        "integrationId": "integration-id",
        "integrationEpoch": 4,
        "upstreamUserId": 123
    },
    "providerEndpointRef": {
        "source": "account-managed",
        "upstreamTokenId": 456,
        "baseUrlFingerprint": "fingerprint"
    },
    "credentialRef": "one-time-or-short-lived-reference",
    "model": { "rawModelId": "model-id" },
    "prompt": "...",
    "parameters": {},
    "inputAssets": []
}
```

任务服务不得信任客户端直接提交的 `shadowUserId`、角色或额度；Gateway 必须从应用会话解析，并使用服务间签名/mTLS/短期 JWT 传递可信主体。`credentialRef` 必须绑定任务 ID、用户、实例 epoch、Token ID、允许的 endpoint/model、过期时间和最大使用次数。

### 13.2 凭证代理方案

首选 **Gateway Relay**：

1. Worker 向 Gateway 发起经过服务间认证的用户请求。
2. Gateway 从 Vault 读取用户当前任务绑定的 New API Token，在内存中注入 Authorization，向 New API 转发请求或上传资产。
3. Worker 从不持久化长期 API Key，也不把 Key 放进 Hatchet payload、事件、日志或错误响应。
4. Gateway 对每个任务限制请求次数、模型、Base URL、TTL 和响应大小，并写入审计。

若确需 Worker 直连，则必须采用独立 KMS/Secret Broker 或双方可验证的加密信封协议，完成解密、轮换、TTL、撤销、重放和内存清理测试后才可上线。当前 `sealed-box-v1` 形状验证不能视为可执行凭证闭环。

### 13.3 任务归属与费用

- 所有账户任务保存 `shadowUserId`、`upstreamUserId`、`integrationId`、`integrationEpoch`、`upstreamTokenId` 和 endpoint fingerprint。
- 调用 New API 必须使用该用户 Token；用户额度不足、Token 失效、账号禁用时返回可解释失败，不切公共 Key。
- 任务成功后通过 New API 日志/Token usage 反查或显示最终用量；当前应用只缓存用于任务详情的摘要，不自建第二套余额权威。
- 重试是新 attempt，但继承同一用户和 Token 归属；自动重试必须受策略、限额和费用风险开关约束。
- 任务服务不能把“当前登录用户”从请求头字符串中猜出来；服务端签名声明是唯一可信来源。

### 13.4 任务提交与恢复

必须修复当前 PoC 的移动端提交边界：

1. 客户端在发送前持久化 `clientTaskId + idempotencyKey + submitting` 记录。
2. 任务服务先持久化请求和幂等关系，再返回稳定 `managedTaskId`。
3. 若响应丢失，客户端可以按 `clientTaskId` 或等价幂等键查询并找回任务。
4. 幂等请求哈希排除随机加密信封字节，或改用稳定的 credential fingerprint，避免同一业务请求因重新封装而冲突。
5. 任务、事件、幂等索引、资产索引和审计必须落持久存储；进程/容器/Worker 重启后可恢复。
6. 客户端和账户页都支持批量同步、指数退避、最后一次成功状态和缺失任务提示。
7. 远端任务查询以服务端用户索引为准，`localStorage` 只作本地加速缓存。

### 13.5 真实执行与资产

上线前必须完成：

- 至少一个真实图片生成 provider adapter，并通过 staging 费用上限验证。
- `image.edit` 输入资产上传、校验、病毒/类型限制、持久化和过期清理。
- 结果先写任务服务本地文件系统，再生成受控 manifest；不能依赖供应商短期 URL。
- 任务服务 API、Worker、Hatchet durable workflow 和领域状态机使用同一持久任务记录。
- 下载 URL/token 具备绑定任务、用户、过期、一次性/可撤销和权限检查。
- 磁盘容量、结果保留期、清理失败和资产丢失有告警与恢复策略。

### 13.6 取消、重试与费用风险

- 用户点击取消时必须调用远程任务取消接口；仅停止本地轮询不算取消。
- 取消已经进入供应商调用的任务要显示“取消请求已发送”，最终状态以 Worker 确认。
- 用户手动重试调用服务端 `/retry`，产生新 attempt 和审计，不在前端盲目重新提交一份新任务。
- 自动重试默认关闭；后台开启时必须显示可能产生额外供应商费用、额度消耗和重复输出的警告。
- 账户额度不足时不得自动改为本地第三方端点；用户需明确选择另一路径。

### 13.7 Web/Tauri 统一要求

| 场景     | Web                     | Tauri Desktop                      | Android                            |
| -------- | ----------------------- | ---------------------------------- | ---------------------------------- |
| 提交     | 同源 Gateway facade     | 共享 Gateway 或 Rust proxy         | 共享 Gateway 或 Rust proxy         |
| 会话     | HttpOnly Cookie         | Keychain/Keystore 设备会话         | Keystore 设备会话                  |
| 断线恢复 | 页面重新打开批量同步    | 进程重启后同步                     | 后台/息屏/进程回收后同步           |
| 结果保存 | 当前历史/IndexedDB 规则 | 现有文件系统路径封装               | 应用沙盒/历史资产封装              |
| OAuth    | 当前域 callback         | 外部浏览器 + 一次性 code/deep link | 外部浏览器 + 一次性 code/deep link |

在 Web 和 Tauri/Android 任何一端未完成时，不得将账户托管任务标为“全平台可用”。

## 14. 数据模型与一致性

### 14.1 当前应用服务端表

建议使用现有 SQLite/Drizzle 服务端数据库承载最小控制面；账户增长后可迁移到独立 Gateway 数据库，但必须保留版本化迁移。

| 表                        | 关键字段                                                                                 | 是否权威                           |
| ------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------- |
| `new_api_integrations`    | id、name、URLs、状态、epoch、adapter profile、capabilities、凭证引用                     | 当前应用集成配置权威               |
| `new_api_contract_probes` | integration、probe 层级、版本、结果、错误摘要、时间                                      | 兼容性证据                         |
| `account_shadow_users`    | shadow id、integration、epoch、upstream user id、资料快照、provision 状态、默认 token id | 身份映射权威；资料快照非余额权威   |
| `account_sessions`        | session hash、shadow user、runtime、upstream sid、Vault ref、过期、撤销                  | 当前应用会话权威                   |
| `account_token_bindings`  | shadow user、upstream token id、fingerprint、用途、状态、默认标志、Vault ref             | 当前应用绑定权威；Key 本身在 Vault |
| `account_auth_flows`      | flow id、provider、nonce/hash、PKCE、设备、过期、消费状态                                | 一次性认证流程                     |
| `account_task_links`      | task id、shadow user、integration epoch、token id、credential ref、状态                  | 任务归属索引                       |
| `account_cache_metadata`  | 资源类型、上游版本、etag/更新时间、过期时间                                              | 短期缓存元数据                     |
| `account_audit_events`    | actor、action、target、integration、reason、request id、脱敏 metadata                    | 审计权威                           |

### 14.2 不复制的数据

- New API 密码、密码哈希、完整 Refresh Token、长期 Access Token。
- New API 余额/用量作为可修改的本地权威字段。
- 完整上游日志、支付卡信息、OAuth provider access token。
- 用户第三方端点 API Key（除非用户明确选择现有本地配置同步功能，且仍须遵守现有安全规则）。

影子资料、额度摘要和日志缓存都必须带 `fetchedAt`、`sourceVersion`、`staleAt`；过期数据不能被当作实时事实。

### 14.3 迁移与兼容

- 旧 `ProviderEndpoint` 中的本地 `apiKey` 保持原存储和导入导出语义，新增 `source` 默认归一化为 `external-local`。
- 旧当前选择、默认模型、历史任务参数和分享链接不得因为登录功能启用而重置。
- 新增账户字段缺失、未知 enum、坏 JSON、旧 epoch 均归一化为安全默认，并保留可恢复原值。
- 退出账户只清理账户 Session、账户运行时端点和账户缓存，不执行全局“清空所有配置”。
- 删除/切换实例不删除本地历史和第三方端点。

## 15. 标准化内部 API

UI 和 Tauri 客户端只依赖当前应用标准化 API；具体路径可以由 Web facade 或独立 Gateway 实现。

### 15.1 公开/用户 API

| 路径                               | 方法                  | 目的                                              |
| ---------------------------------- | --------------------- | ------------------------------------------------- |
| `/api/account/capabilities`        | GET                   | 活动实例、认证方式、钱包/Token/任务能力和版本摘要 |
| `/api/account/auth/login`          | POST                  | 密码登录，返回应用 AuthState 或 2FA pending       |
| `/api/account/auth/register`       | POST                  | 密码注册、邮箱验证码、法律同意                    |
| `/api/account/auth/refresh`        | POST                  | 刷新当前应用会话/上游 Session                     |
| `/api/account/auth/logout`         | POST                  | 撤销应用与上游会话                                |
| `/api/account/auth/verification`   | POST                  | 发送/验证邮箱验证码的标准化 facade                |
| `/api/account/auth/password-reset/request` | POST           | 发起找回密码邮件流程                              |
| `/api/account/auth/password-reset/confirm` | POST           | 使用短期重置 Cookie 完成密码重置                    |
| `/api/account/auth/oauth/start`    | POST                  | 创建 New API state 与本应用一次性 flow              |
| `/oauth/:provider`                 | GET                   | Web 回调、消费一次性 flow 并建立 HttpOnly 会话 |
| `/api/account/auth/passkey/*`      | POST                  | Passkey 登录 begin/finish ceremony                     |
| `/api/account/auth/wechat`         | POST                  | 微信验证码上游校验与应用会话建立               |
| `/api/account/auth/telegram`       | POST                  | Telegram Widget assertion 上游校验与会话建立       |
| `/api/account/auth/2fa/verify`     | POST                  | 完成密码登录返回的 2FA pending flow                     |
| `/api/account/me`                  | GET/PATCH             | 读取/更新标准化用户资料                           |
| `/api/account/sessions`            | GET/DELETE            | 查看和撤销会话                                    |
| `/api/account/tokens`              | GET/POST/PATCH/DELETE | API Key 生命周期                                  |
| `/api/account/tokens/:id/reveal`   | POST                  | 受保护的完整 Key 读取                             |
| `/api/account/models`              | GET                   | 当前用户可见模型和能力                            |
| `/api/account/usage/logs`          | GET                   | 分页日志与搜索                                    |
| `/api/account/usage/stats`         | GET                   | 统计与趋势                                        |
| `/api/account/wallet`              | GET                   | 额度、显示规则、充值能力                          |
| `/api/account/wallet/redeem`       | POST                  | 兑换码                                            |
| `/api/account/wallet/payments/*`   | GET/POST              | 条件开放的支付/订单流程                           |
| `/api/account/tasks`               | GET                   | 用户任务索引                                      |
| `/api/account/tasks/:id/cancel`    | POST                  | 取消任务                                          |
| `/api/account/tasks/:id/retry`     | POST                  | 手动重试                                          |

### 15.2 管理 API

| 路径                                               | 目的                                  |
| -------------------------------------------------- | ------------------------------------- |
| `/api/admin/account-integrations`                  | 实例配置、probe、激活、退役和凭证轮换 |
| `/api/admin/account-integrations/:id/capabilities` | 查看能力矩阵与兼容证据                |
| `/api/admin/account-users`                         | 远端用户搜索和分页                    |
| `/api/admin/account-users/:id`                     | 用户详情、额度/状态/Token 摘要        |
| `/api/admin/account-users/:id/actions`             | 受授权的禁用、额度、绑定和安全操作    |
| `/api/admin/account-audit`                         | 账户平台审计检索                      |

### 15.3 标准响应和错误

Gateway 对上游响应做以下归一化：

```ts
type AccountError = {
    code:
        | 'integration_unavailable'
        | 'integration_incompatible'
        | 'authentication_required'
        | 'authentication_pending'
        | 'upstream_rate_limited'
        | 'upstream_forbidden'
        | 'quota_insufficient'
        | 'token_unavailable'
        | 'security_step_up_required'
        | 'callback_not_configured'
        | 'task_unavailable';
    retryable: boolean;
    messageKey: string;
    requestId: string;
    details?: Record<string, unknown>;
};
```

`details` 必须经过白名单和敏感字段清理。UI 文案使用 `messageKey` 和 i18n，不能把 New API 的原始英文/堆栈直接显示给用户。

## 16. 安全、隐私与合规

### 16.1 Secret 与存储

- 管理 PAT、用户 Refresh Token、默认 API Key 使用服务端加密 Vault；密钥与数据库分离，支持轮换和旧密钥受控解密窗口。
- Web/Tauri 客户端只持有应用会话或短期设备凭证；不把长期账户 Key 放入 localStorage、IndexedDB、URL、分享链接、截图或分析事件。
- 完整 Key 显示和复制必须有短期 step-up、自动遮蔽、清理剪贴板提示（若平台支持）和审计。
- 任务服务日志、Hatchet payload、审计摘要、错误追踪和后台诊断默认递归脱敏 `token`、`key`、`secret`、`authorization`、`cookie`、`downloadUrl`、`baseUrl` 私密部分。

### 16.2 身份与会话安全

- OAuth state/nonce、PKCE verifier、Passkey challenge、2FA flow、设备 code 使用哈希存储，一次性消费，绑定用户/设备/用途/epoch。
- 登录、注册、找回密码、兑换、Token reveal、支付和管理操作有独立限流；失败提示不能枚举账号、邮箱或兑换码状态。
- CSRF、Origin、SameSite 和 CORS 规则由 Gateway 统一实现；不向任意上游 Origin 盲目转发 Cookie。
- 设备会话支持撤销、过期、旋转、并发刷新串行化和可疑活动审计。

### 16.3 URL、SSRF 与回调安全

- `publicBaseUrl` 复用现有 `validatePublicHttpBaseUrl`、`normalizeOpenAICompatibleBaseUrl` 等安全校验。
- `internalBaseUrl` 必须通过明确 allowlist、解析后 IP 校验、DNS rebinding 防护、重定向限制和连接超时；禁止让普通用户影响内部请求目标。
- OAuth 自定义 provider 的 authorization/token/userinfo endpoint 只允许后台配置且进行协议/域名校验，不能由客户端传入任意 URL。
- 回调只接受已注册 provider、New API state 与本应用一次性 flow 匹配、时间未过期且 flow 未消费的请求；若目标 Adapter 契约提供 PKCE verifier，再增加 PKCE 校验。

### 16.4 任务服务安全

- 任务服务用户 API、管理 API、Worker API 分离鉴权和权限。
- 禁止信任任意 `x-managed-task-admin-role`、`x-user-id` 或可由客户端伪造的 header。
- Gateway 与任务服务使用 mTLS、签名 JWT 或等价的双向服务认证，带 audience、issuer、jti、过期和重放检查。
- 任务服务对用户、IP、端点、队列、磁盘和单任务大小执行真实配额；配置字段必须有运行时 enforcement。
- 自动重试、取消、凭证签发、结果下载和管理员诊断均写审计。

### 16.5 隐私与数据生命周期

- 影子用户只保存完成账户关联、任务归属和审计所需字段。
- 资料快照、日志缓存、任务关联和 Vault 引用设定保留期；用户删除或实例退役后按策略清理/匿名化。
- Prompt、输入图片、结果图片的保存遵循现有历史和任务服务保留策略，不因账户接入自动上传第三方端点数据。
- 账号删除前显示不可恢复数据、未完成任务、钱包/支付记录和上游删除限制；最终删除以 New API 结果为准。

### 16.6 New API AGPL 风险

- 当前应用通过公开 HTTP API 对接，不复制 New API UI 或前端代码。
- 若为了 OAuth/设备授权增加 Headless Auth Bridge 或修改 New API，应单独建立开源合规清单：版本、修改内容、源码发布方式、依赖许可证、商标和部署说明。
- 产品、法务和安全评审通过前，不将 New API 源码直接 vendoring 到当前应用仓库，也不把其品牌 UI 当作当前应用界面。

## 17. 可靠性、性能与可观测性

### 17.1 时延与缓存原则

- `/api/status` 和能力快照允许短期缓存（建议 1-5 分钟），但登录前必须确认关键能力没有被禁用。
- 用户资料/额度页面显示最后成功时间，刷新请求有明确超时（建议 5-10 秒）和一次有限重试。
- 日志、模型列表和任务列表必须分页、限量和异步加载；禁止首屏全量拉取。
- 账户页面不扫描所有图片 Blob、不执行全库哈希、不阻塞工作台首绘。
- Gateway 对每个上游实例设置连接池、并发上限、熔断和半开探测，避免 New API 故障拖垮当前应用。

### 17.2 监控指标

至少记录指标：

- `account.integration.health`、probe 成功率、版本/能力漂移次数。
- 各认证方式开始/成功/取消/失败/超时数量，按 provider 和错误类别聚合。
- Session refresh 成功率、撤销传播延迟、活跃设备数。
- Token provision 成功率、重复创建冲突、用户主动删除后的重建请求。
- 钱包/兑换成功率、上游限流和额度不足数量。
- Account Gateway relay 延迟、失败率、断路器状态和服务间鉴权失败。
- 账户托管任务提交、找回、执行、取消、重试、结果导入、费用归属和凭证拒绝。
- Tauri/Android 后台恢复成功率、深链/设备 code 完成率。

日志关联使用 request ID、shadow user hash、integration ID 和 task ID；不要把 username、email、Token 或完整 URL 作为高基数标签。

### 17.3 目标降级行为

| 故障                       | 账户功能                             | 工作台本地端点         | 账户任务                                     |
| -------------------------- | ------------------------------------ | ---------------------- | -------------------------------------------- |
| New API 暂时不可达         | 显示缓存和重试，禁止敏感写操作       | 正常                   | 新任务默认阻止或按策略提示；不改用公共 Key   |
| Account Gateway 暂时不可达 | 进入离线/重试状态                    | 正常                   | 账户任务不能提交；已有任务由任务服务继续执行 |
| Token 失效/删除            | 引导用户修复或选择其他本人 Key       | 正常                   | 新任务阻止；旧任务按真实上游结果结束         |
| 活动实例切换               | 旧账户会话退出，显示重新登录         | 正常                   | 旧 epoch 任务继续恢复，不接受新任务          |
| 任务服务不可达             | 账户资料和钱包仍可用                 | 正常                   | 按策略 fail-closed/提示，不回落公共 Key      |
| 浏览器存储清理             | 账户可重新登录并从服务端任务列表恢复 | 本地配置按现有能力处理 | 依赖服务端索引恢复                           |

## 18. 分阶段实施计划与门禁

当前阶段完成度如下。这里的“已建立”只表示仓库中存在可验证代码基线，不代表真实部署验收通过：

| 阶段    | 当前进度                                                                                                                 | 状态               |
| ------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Phase 0 | 已核对目标源码契约、实现 Adapter probe 与 Web 同源 callback gateway 代码；尚未选定真实 staging 完成 OAuth、Passkey、邮件回调、支付回跳和版本兼容矩阵。 | 部分完成 (Partial) |
| Phase 1 | Account Gateway、数据表、实例后台、应用会话和现代 Console Shell 已建立。                                                 | 部分完成 (Partial) |
| Phase 2 | 密码、邮箱验证参数、Turnstile、2FA、密码重置与 Web 扩展登录代码已建立；真实提供方、取消/超时/重复回调全矩阵与 Tauri/Android 设备授权尚未验收。 | 部分完成 (Partial) |
| Phase 3 | 默认 Token、账户中心、账户托管端点和第三方端点共存已建立；真实上游端到端计费与异常恢复尚未验收。                         | 部分完成 (Partial) |
| Phase 4 | 账户任务归属和凭证引用骨架已建立；任务服务 durable DB、可信鉴权、真实 Provider、资产与 Worker 恢复未完成。               | 部分完成 (Partial) |
| Phase 5 | Tauri 原生安全存储与桌面静态导出已建立；桌面/Android 实际登录、深链、任务提交和弱网恢复尚未验收。                        | 部分完成 (Partial) |
| Phase 6 | 远端用户后台与高风险操作已建立；真实 New API 管理接口兼容性、支付增强和运营流程尚未验收。                                | 部分完成 (Partial) |
| Phase 7 | 多身份域迁移、企业 SSO 管理、订阅、发票等增强未开始。                                                                    | 未开始             |

### Phase 0：契约与回调可行性验证

交付：

- New API Adapter 接口、标准 DTO、错误码和版本 profile。
- 对基线及至少两个实际发行版执行 L0-L3 probe。
- 明确同源回调网关或 Headless Auth Bridge 方案；验证 OAuth、Passkey、2FA、Refresh Cookie、OriginGuard 和 Tauri 设备授权。
- 形成实例配置字段、数据保留、AGPL 和安全评审记录。

门禁：若无法完成 OAuth/Passkey 的安全桥接，能力必须标为 `requires_configuration/unsupported`，不得以“全部登录方式已支持”进入开发验收。

### Phase 1：Account Gateway 与新版后台基础

交付：

- 独立 Gateway/BFF 服务边界、服务端 Session Vault、影子身份和集成配置表。
- Web/Tauri 运行时配置发现、健康检查、capability snapshot。
- 新版 Console Shell、实例草稿/验证/激活/退役页面。
- Web 应用会话与 Tauri 安全存储骨架。

门禁：现有 Better Auth 后台可用；新 Gateway 故障不影响工作台本地第三方端点；不允许凭证明文落库。

### Phase 2：核心认证与全能力认证适配

交付：

- 密码登录/注册、邮箱验证、Turnstile、找回密码、法律同意。
- 2FA、Passkey、GitHub、Discord、LinuxDO、OIDC、自定义 OAuth、Telegram、微信的动态能力入口和回调桥。
- 登录 Session、refresh、logout、设备会话和错误恢复。

门禁：每个实例能力矩阵中标记为 `ready` 的方式都通过成功、取消、超时、重复回调、禁用用户和 Tauri/Android 运行时测试。

### Phase 3：默认 Token、账户中心与工作台共存

交付：

- Token provision 状态机、API Key 页、Vault 读取、轮换/删除语义。
- 总览、用量日志、钱包/兑换、安全、任务页。
- `account-managed` 端点、模型目录、登录/注销/故障下的本地端点共存。

门禁：注册用户不重复创建默认 Key；用户删除后不被静默重建；第三方端点配置/历史/分享兼容测试通过。

### Phase 4：任务服务账户归属生产化

交付：

- durable DB、真实 Hatchet 主链路、真实图片 provider、输入/输出资产。
- Gateway Relay 或经过审计的 credential broker。
- 用户主体签名、服务间鉴权、任务查询找回、取消/重试、费用归属、审计。
- 账户任务页与工作台结果导入。

门禁：重启、响应丢失、重复提交、Worker crash、429/5xx、额度不足、Token 删除和下载授权演练通过；不能依赖 mock/in-memory 结论。

### Phase 5：跨运行时与移动弱网闭环

交付：

- Tauri Desktop/Android 的账户登录、外部浏览器回调、Keychain/Keystore、任务提交和恢复。
- 后台/息屏/进程回收、网络切换、版本升级和深链错误处理。
- Web/Tauri 统一任务和账户 DTO 的兼容测试。

门禁：Web、Tauri Desktop、Android 在浅色/深色和窄屏下均通过关键用户旅程；静态导出不依赖 Next API Route。

### Phase 6：后台远端用户运营与支付增强

交付：

- 远端用户列表、详情、额度/状态/安全动作、审计和脱敏诊断。
- 兑换以外的在线支付/订单/回跳，按每个实例 capability 开放。
- 账户数据保留、删除、匿名化、备份恢复和运营报表。

门禁：高风险后台动作具备最小权限、二次确认、操作原因和可追溯审计；支付结果不依赖前端伪造成功参数。

### Phase 7：后续增强

多活动身份域、多租户、S3 资产、视频/批量任务和更细粒度计费隔离不属于首版上线门禁，必须另立需求和迁移方案。

## 19. 测试矩阵与可测试验收标准

### 19.1 集成与兼容测试

- New API 基线版本、旧版 Session/PAT 契约和至少一个实际部署版本的 probe。
- 缺失字段、未知字段、旧 envelope、非 JSON 错误、错误分页和版本漂移。
- `/api/status` 每个能力开关组合：注册关闭、密码登录关闭、邮箱验证开启、Turnstile 开启、OAuth 部分开启、Passkey 配置错误。
- `SESSION_COOKIE_SECURE`、`SESSION_COOKIE_TRUSTED_URL`、反向代理和多节点 Session 场景。

### 19.2 认证验收

- 密码注册成功、自动登录失败后的补偿、重复注册、邮箱验证码过期/重发、Turnstile 失败。
- 密码登录错误、用户禁用、2FA pending、错误次数、备份码、flow 重放。
- Passkey begin/finish、取消、Origin/RP ID 不匹配、删除前 step-up。
- GitHub、Discord、LinuxDO、OIDC、自定义 OAuth、Telegram、微信成功、取消、超时、重复回调和 provider 不可用。
- refresh 并发、多标签页、Session mismatch、撤销当前/其他设备、logout 重试。
- Web 和 Tauri/Android 均不把上游长期凭证写入 Web Storage。

### 19.3 Token/账户中心验收

- New API 自动默认 Token 被正确采用，不重复创建。
- 无 Token 时只创建一个应用默认 Token；并发首次登录不会产生重复。
- Token 删除后不自动重建；用户明确重建后恢复工作台。
- API Key reveal 的二次确认、脱敏日志、复制和失焦遮蔽。
- 额度/用量单位、汇率、缓存过期、上游不可达、兑换成功/失败/重复点击。
- 日志分页、筛选、空状态、敏感字段清理和跨 epoch 隔离。
- 用户资料/Token/日志/钱包只能访问本人；客户端伪造用户 ID 被拒绝。

### 19.4 端点共存验收

- 登录不覆盖已有本地端点、Key、模型和任务默认值。
- 注销、实例切换、账户故障只移除账户运行时端点，本地端点仍可提交。
- 账户端点不可用时不静默换公共 Key；用户明确切换第三方端点后行为正确。
- 导入/导出、云同步、旧配置 normalize 和历史任务回放不泄漏账户凭证。

### 19.5 任务服务验收

- 账户任务使用正确 `upstreamUserId + upstreamTokenId`，New API 日志和额度归属正确。
- Gateway/Worker 服务间鉴权失败、伪造角色头、伪造用户主体、过期 credentialRef 全部拒绝。
- 服务重启、Hatchet Worker crash、提交响应丢失、重复 idempotency、客户端重装后均能找回或给出明确不可恢复原因。
- 真实图片生成和编辑输入/结果资产闭环；不再以 mock 文本作为成功证据。
- 取消、手动重试、自动重试费用警告、额度不足和 Token 删除行为符合第 13 节。
- Web、Tauri Desktop、Android 任务状态和结果导入一致。

### 19.6 UI 与无障碍验收

- Web 桌面宽屏、窄屏、移动浏览器；Tauri Desktop；Android 小屏。
- `zh-CN`、`en-US`；浅色、深色；系统字体放大和长用户名/长错误文案。
- 键盘导航、焦点可见、Dialog 返回键、触摸目标尺寸、safe-area 和无 hover 操作。
- 所有按钮使用现有 icon/tooltip 规则；不使用 `window.alert/prompt/confirm`。
- 新后台与工作台共享 Shell/主题；不出现新旧卡片堆叠和文字重叠。

### 19.7 安全与压测验收

- SSRF、DNS rebinding、恶意 redirect、OAuth state 重放、CSRF、Cookie 注入、CORS 越权。
- API Key/Refresh Token/管理 PAT 在数据库、日志、错误、Hatchet payload、截图和诊断中不可见。
- 登录、注册、兑换、Token reveal、任务提交和下载限流。
- 账户高并发刷新、Token provision 竞态、日志分页、任务队列和磁盘容量压力。
- 备份恢复后 session revoke、任务幂等、资产索引和审计一致。

## 20. 风险与对策

| 风险                                    | 等级 | 对策                                                                                     |
| --------------------------------------- | ---- | ---------------------------------------------------------------------------------------- |
| 不同 New API 版本认证契约漂移           | 高   | Adapter profile + L0-L3 probe + 版本门禁；未知契约 fail closed。                         |
| OAuth redirect URI 与网关 Origin 不一致 | 高   | Phase 0 先验证同源 callback 或 Headless Bridge；未满足时显示 requires configuration。    |
| Passkey 在 Tauri Origin 不可用          | 高   | 外部浏览器/设备授权；明确 RP ID/Origin 配置，不伪造 WebAuthn。                           |
| 上游 Refresh Cookie 被错误转发          | 高   | 服务端 Vault、Origin/CSRF 校验、同源代理、禁止浏览器跨域直连。                           |
| 默认 Token 重复创建或被删后循环重建     | 高   | 状态机、事务锁、上游 Token 识别、`user_removed` tombstone。                              |
| 用户误以为账户端点锁定选择              | 中   | 统一端点选择器、来源标签、保留本地端点和明确故障提示。                                   |
| 账户额度不足导致公共 Key 被误扣费       | 高   | 账户任务 fail closed；不提供隐式公共 Key fallback。                                      |
| 任务服务当前 PoC 被误当作生产能力       | 严重 | 以审查报告列出的生产缺口为硬门禁；真实 provider/持久化/可信凭证/跨运行时未完成前不发布。 |
| 管理员越权读取用户数据                  | 高   | 当前应用 RBAC、字段脱敏、最小权限、二次确认和审计。                                      |
| 账户数据和本地历史混淆                  | 中   | 所有账户/任务缓存带 integration epoch 和来源；不覆盖本地配置。                           |
| New API AGPL 合规遗漏                   | 中   | 不复制 UI/源码；任何 bridge/fork 走法务、许可证和源码发布清单。                          |
| 兑换/支付结果伪造                       | 高   | 服务端以 New API 结果为准，webhook/订单查询闭环，前端 query 仅作导航。                   |

## 21. 上线门禁与待决策项

### 21.1 上线硬门禁

以下任意一项未满足，不能将功能标为“已完成”或默认开启：

1. 活动实例的 L0-L3 probe、TLS、Origin、回调和版本 profile 未通过。
2. Web 或 Tauri/Android 任一核心认证路径把长期凭证写入 Web Storage。
3. 用户 Token provision 不能幂等，或账户删除后会自动循环重建。
4. 账户托管端点会覆盖/删除第三方端点，或故障会静默切公共 Key。
5. 任务服务仍为 mock/in-memory、无可信服务鉴权、无持久幂等/恢复或无真实 provider。
6. 任务费用不能归属到正确 New API 用户 Token。
7. 新后台敏感操作没有 RBAC、二次确认和审计。
8. Web/Tauri/Android 或浅色/深色/中英文关键旅程未通过。

### 21.2 需要在 Phase 0 由产品/架构确认的事项

| 事项         | 推荐默认                                                | 未决影响                                       |
| ------------ | ------------------------------------------------------- | ---------------------------------------------- |
| Gateway 部署 | 与 Web 同域反向代理 + 可独立部署服务                    | 决定 Cookie、OAuth callback 和 Tauri 地址      |
| OAuth 桥     | 先做同源 callback gateway，必要时贡献 Headless Bridge   | 决定各实例需要的 New API 配置和合规工作量      |
| 多实例       | P0 单活动身份域，支持保存多个草稿/退役实例              | 决定切换时会话和任务处理                       |
| 管理凭证     | 独立 Owner PAT/服务账号，最小权限                       | New API 若无细粒度 scope，需要限制远端管理动作 |
| 默认 Token   | 注册后优先采用上游初始 Token，否则创建专用 Token        | 影响旧用户首次绑定时的选择体验                 |
| 在线支付     | P0 兑换码，支付按 capability 灰度                       | 决定支付回调、合规与客服流程                   |
| 任务凭证     | Gateway Relay 优先，Worker 直连为后续                   | 决定任务服务网络拓扑和密钥风险                 |
| 账户删除     | 先提供上游删除/注销入口与说明，完整本地清理另立合规任务 | 决定数据保留与客服处理                         |

## 22. 原始需求逐项追踪

| 用户原始设想                 | 本文承接章节          | 验收要点                                            |
| ---------------------------- | --------------------- | --------------------------------------------------- |
| 后台决定绑定哪个 New API     | 7、12                 | 多实例草稿、probe、单活动实例、epoch 切换           |
| 当前应用登录注册界面         | 8、11                 | 自有 UI、统一会话、错误和法律同意                   |
| 支持 New API 多种登录方式    | 7.4、8.2-8.7、19.2    | capability 状态 + 回调/RP/设备测试                  |
| 基本用户信息                 | 11.2、14              | `/self` 标准 DTO、影子资料快照                      |
| 查看使用日志                 | 11.4、15、19.3        | self logs/stat 分页、脱敏、缓存状态                 |
| 钱包余额、用量               | 11.5                  | quota 单位、用量、更新时间、上游权威                |
| 兑换额度                     | 11.5                  | `POST /api/user/topup`、串行、防枚举                |
| 注册自动默认 API Key         | 9                     | 幂等 provision、上游初始 Token 识别、删除 tombstone |
| 工作台默认管理账户端点和 Key | 10                    | `account-managed`、Gateway/Vault、模型目录          |
| 继续使用第三方端点/Key       | 10.2-10.4             | 不覆盖、不删除、不禁用、可明确切换                  |
| 新后台不沿用旧 UI            | 12                    | 新版 Console Shell、共享工作台风格、渐进迁移        |
| 对接服务端任务接管           | 13、18 Phase 4-5      | 用户主体、Token 归属、真实执行、恢复、Tauri         |
| 提升弱网/移动端成功率        | 6.4、13.4、13.7、19.5 | durable 任务、响应丢失找回、后台恢复                |

## 23. New API 接口映射附录

以下映射以调研 commit 为基线，实际实现以 Adapter contract probe 结果为准：

| 领域          | New API 接口/字段                                                                                   | 当前应用用途                                             |
| ------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 能力          | `GET /api/status`                                                                                   | 版本、注册、登录、OAuth、Passkey、额度显示和回调能力发现 |
| 注册          | `POST /api/user/register`                                                                           | 密码注册；是否自动生成上游默认 Token 取决于实例配置      |
| 登录          | `POST /api/user/login`                                                                              | 密码登录和 2FA pending                                   |
| 2FA 登录      | `POST /api/user/login/2fa`                                                                          | 完成二次验证并取得 AuthBundle                            |
| 会话刷新      | `POST /api/user/auth/refresh`                                                                       | 轮换上游 Session，网关映射为应用会话                     |
| 登出          | `POST /api/user/auth/logout`                                                                        | 撤销上游会话和当前应用会话                               |
| 会话管理      | `GET /api/user/sessions`、`DELETE /api/user/sessions/:sid`、`POST /api/user/sessions/revoke-others` | 账户安全页                                               |
| 当前用户      | `GET /api/user/self`、`PUT /api/user/self`                                                          | 用户资料、额度和请求次数                                 |
| 用户模型      | `GET /api/user/models`                                                                              | 当前用户/用户组可见模型                                  |
| Token         | `GET/POST/PUT/DELETE /api/token/*`                                                                  | API Key 列表、创建、编辑、删除                           |
| 完整 Token    | `POST /api/token/:id/key`                                                                           | 受保护的按需显示/复制                                    |
| Token 用量    | `GET /api/usage/token/`                                                                             | 单 Token 用量详情                                        |
| 用户日志      | `GET /api/log/self`、`/self/search`、`/self/stat`                                                   | 使用日志和统计                                           |
| 用户额度日期  | `GET /api/data/self`                                                                                | 日期聚合/趋势（若实例启用）                              |
| 邮箱验证      | `GET /api/verification`                                                                             | 注册/邮箱验证                                            |
| 找回密码      | `GET /api/reset_password`、`POST /api/user/reset`                                                   | 找回密码                                                 |
| OAuth         | `POST /api/oauth/state`、`GET /api/oauth/:provider`                                                 | state、标准 OAuth 回调                                   |
| Telegram/微信 | `/api/oauth/telegram/*`、`/api/oauth/wechat*`                                                       | 非标准登录/绑定                                          |
| Passkey       | `/api/user/passkey/*`                                                                               | 登录、注册、删除和状态                                   |
| 2FA 设置      | `/api/user/2fa/*`                                                                                   | 安全设置                                                 |
| 兑换          | `POST /api/user/topup`、`GET /api/user/topup/self`                                                  | 兑换码和历史                                             |
| 充值能力      | `/api/user/topup/info`、`/api/user/amount`、`/api/user/pay` 及实例启用的支付路径                    | 钱包充值/订单（条件开放）                                |
| 远端用户管理  | `GET/POST/PUT/DELETE /api/user/*`、`/manage`                                                        | 当前应用后台的受控用户管理                               |

### 23.1 版本兼容提醒

- 新版 Session 使用统一 `AuthBundle`、短期 Access Token、HttpOnly Refresh Cookie 和 `X-Auth-Session`；旧版本可能仍返回不同字段或依赖旧 Cookie。
- PAT 可以支持 `Authorization: Bearer <pat>`，但 PAT 不等价浏览器登录 Session，也不能调用需要 Session proof 的安全接口。
- Token 创建接口可能只返回成功而不返回完整 Key；必须通过受保护读取接口或用户主动创建流程取得完整值。
- `GET /api/status` 字段命名和嵌套位置可能在发行版中不同；Adapter 需兼容顶层和 `data` 包装，但未知字段不得乐观开启能力。

## 24. 相关文档与实施依据

- [服务端生成任务接管与独立任务服务需求文档](./SERVER_GENERATION_TASK_ORCHESTRATION_REQUIREMENTS.md)
- [服务端生成任务服务 Phase 0 ADR](./SERVER_GENERATION_TASK_SERVICE_PHASE0_ADR.md)
- [服务端生成任务服务 API Contract](./SERVER_GENERATION_TASK_SERVICE_API_CONTRACT.md)
- [服务端生成任务接管生产可用性审查](../agent-reports/2026-08-04-server-generation-task-takeover-audit.md)
- [New API 官方 API 文档](https://www.newapi.ai/zh/docs/api)
- [New API 官方仓库](https://github.com/QuantumNous/new-api/)

本文的实施顺序、代码模块和发布状态已开始在持续实施报告中逐项回写；任何阶段完成都不能跳过第 21 节上线门禁。
