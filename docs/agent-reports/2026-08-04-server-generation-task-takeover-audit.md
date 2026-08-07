# 服务端生成任务接管与独立任务服务全面审查报告

| 字段           | 内容                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 日期           | 2026-08-04                                                                                                                                                                                                                                                                                                                                                                                               |
| 审查任务状态   | 已完成 (Completed)                                                                                                                                                                                                                                                                                                                                                                                       |
| 被审查功能状态 | 部分完成 (Partial)                                                                                                                                                                                                                                                                                                                                                                                       |
| 相关请求       | 全面审查《服务端生成任务接管与独立任务服务需求文档》，确认是否已经实施以及实施阶段。                                                                                                                                                                                                                                                                                                                     |
| 规范源文档     | [服务端生成任务接管与独立任务服务需求文档](../requirements/SERVER_GENERATION_TASK_ORCHESTRATION_REQUIREMENTS.md)                                                                                                                                                                                                                                                                                         |
| 相关文档       | [Phase 0 ADR](../requirements/SERVER_GENERATION_TASK_SERVICE_PHASE0_ADR.md)、[API contract](../requirements/SERVER_GENERATION_TASK_SERVICE_API_CONTRACT.md)、[原实施报告](./2026-06-10-server-generation-task-orchestration-requirements.md)、[根目录可见副本](../服务端生成任务接管与独立任务服务需求文档（Hatchet实施计划，2026-06-11）.md)、[任务服务 README](../../gpt-image-task-service/README.md) |
| 审查范围       | 需求质量、Phase 0-7 状态、P0 总体验收、当前 App Web/Tauri 接入、独立任务服务运行时、Hatchet 接入、持久化、资产、凭证、安全、容量、部署与验证证据。                                                                                                                                                                                                                                                       |
| 本次仓库改动   | 仅新增本审查报告；未修复代码、未改写原需求状态。                                                                                                                                                                                                                                                                                                                                                         |
| 提交状态       | 未提交；审查基线为 `master` / `345458a`，工作树中已有其他未提交改动，本次未覆盖或回退。                                                                                                                                                                                                                                                                                                                  |

## 1. 审查结论

原需求的架构方向是正确的：把长耗时生成从移动浏览器的页面和单次 HTTP 请求生命周期中移出，交给独立、持久、可恢复的任务服务，是解决“息屏或切后台后生成中断”的根本方案。仓库也确实在 2026-06-11 连续实施了 Phase 0-6，并形成了独立项目、HTTP contract、管理后台、Web 提交与恢复、mock 故障演练等较完整成果。

但当前实现的准确定位应当是：

> **一套较完整的服务端任务接管架构与协议 PoC，而不是已经可以生产承接真实图片生成的独立任务服务。**

原需求和原报告把 Phase 0-6 全部标记为 `Accepted` / `Completed`，这可以解释为“各阶段为验证方案而设定的 mock PoC 任务已完成”，不能解释为第 18 节所描述的 P0 产品能力已经整体交付。决定性缺口包括：主 HTTP 服务仍运行内存 mock runtime、Hatchet 未接入主执行链路、没有真实供应商 adapter、任务重启即丢、执行凭证无法被任务服务解密使用、`image.edit` 没有真实输入资产上传、服务无内置鉴权、Tauri 未接入，以及若提交响应丢失则客户端无法可靠找回远程任务。

因此本次重新基线如下：

- 审查工作：`已完成 (Completed)`。
- 被审查功能：`部分完成 (Partial)`。
- 工程成熟度：**架构/协议 PoC，尚未达到真实灰度或生产可用阶段**。
- 对用户最初移动端问题的解决程度：**只在 Web mock happy path 中证明了恢复交互，尚未证明真实生成在息屏、后台、网络切换及服务重启条件下可靠完成。**

## 2. 审查范围与证据基线

### 2.1 已核查内容

| 类别       | 核查内容                                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 需求与决策 | 规范源需求、根目录副本、Phase 0 ADR、API contract、第 17 节阶段清单、第 18-20 节验收/测试/风险。                                                      |
| 历史实施   | 原任务报告、Phase 0-6 提交记录、CHANGELOG、Phase 1 PoC 记录。                                                                                         |
| 独立服务   | `gpt-image-task-service/src/index.ts`、`server.ts`、`runtime.ts`、`assets.ts`、Hatchet adapter、测试、smoke、Phase 6 drill、Dockerfile、README。      |
| 当前 App   | managed-task 配置/策略、admin facade、提交/query/result routes、执行凭证封装、客户端 pending record、任务执行器、工作台恢复、取消与重试、Tauri 分支。 |
| 部署       | 根 `package.json`、`.env.example`、`docker-compose.yml`、`.github/`、`.deploy/`、`scripts/`，以及当前工作树中的独立部署手册。                         |
| 验证       | 相关 App 单测、独立任务服务单测/build/smoke/Phase 6 drill、全项目 typecheck。                                                                         |

### 2.2 历史实施提交确实存在

| 阶段    | 主要提交                                    |
| ------- | ------------------------------------------- |
| Phase 0 | `daf67e6 docs: accept managed task phase 0` |
| Phase 1 | `79ad90c` 至 `1dca4c7`                      |
| Phase 2 | `ca245dd`、`6640bfb`                        |
| Phase 3 | `14f97ee`、`1dea62f`                        |
| Phase 4 | `f3ad7d4`、`c7eb838`                        |
| Phase 5 | `fc07225`、`67dbda7`                        |
| Phase 6 | `6dbb069`、`8b77bef`                        |

这些记录证明方案不是“只写了需求、完全未实施”；问题在于历史阶段状态把“PoC 子任务通过”和“P0 产品验收通过”混为了一体。

## 3. 需求文档质量审查

### 3.1 做得较好的部分

| 维度         | 评价                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| 问题定义     | 准确识别了页面生命周期、移动端后台、弱网络和同步请求是失败根源，而不是试图用前端 keep-alive 规避操作系统限制。 |
| 系统边界     | 明确任务服务独立部署，当前 App 只负责配置、策略、提交、同步和结果回灌，方向合理。                              |
| 运行模式     | 将 `direct`、`proxy`、`managed-task` 分开，保留旧路径和 fallback，迁移风险可控。                               |
| 安全意识     | 覆盖临时凭证、SSRF、脱敏、审计、下载 URL、角色可见性及自动重试费用风险。                                       |
| API contract | 任务状态、幂等、批量查询、结果 manifest、取消/重试和资产上传边界定义较完整。                                   |
| 分阶段实施   | Phase 0-7 的依赖关系和预期产物清晰，适合作为开发路线图。                                                       |

### 3.2 文档自身的问题

| 严重度 | 问题                                                                                                           | 影响                                                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 高     | frontmatter 仍为 `status: draft-requirement`，正文却把 Phase 0-6 全部标为 `Accepted`。                         | 文档生命周期语义矛盾，读者无法判断它是草案、PoC 计划还是已交付规格。                    |
| 高     | 第 17 节的阶段验收与第 18 节 P0 总体验收没有建立清晰的“PoC/生产”分层。                                         | mock runtime、mock provider、进程内 crash 模拟也被用于支撑“P0 已验收”，导致状态被高估。 |
| 高     | 第 18 节要求“独立任务服务基于 Hatchet 实现”“关闭页面后继续执行”“Web 和 Tauri 都验证”，与当前代码事实直接冲突。 | `Accepted` 状态不能作为上线依据。                                                       |
| 中     | API contract 定义了 `POST /v1/assets/uploads`，但阶段回写没有把输入资产上传作为 Phase 2/4 的硬门禁。           | `image.edit` 只传元数据也能被错误标为已完成。                                           |
| 中     | 没有明确规定“服务接受任务但客户端未收到响应”时的恢复协议，例如按 `clientTaskId` / `idempotencyKey` 查询。      | 移动端最关键的提交边界仍存在不可恢复窗口。                                              |
| 中     | “持久化”的验收缺少明确重启测试：API 进程重启、worker 重启、Hatchet/control plane 重启、资产索引重建。          | 进程内 Map 也能在 mock 演练中被描述为“任务不丢”。                                       |
| 中     | 容量配置没有逐项要求执行证据；保存配置和真正限流/超时/熔断被混在同一阶段。                                     | 后台看起来可配，运行时实际上可能不执行。                                                |
| 低     | 规范源与 `docs/` 根目录副本仅有标题、frontmatter、链接路径差异，但需要人工保持同步。                           | 后续更新容易漂移；规范源应保持唯一 canonical。                                          |

## 4. Phase 0-7 实施复核

下面的状态是本次按“代码实际能力”重新评定，不改写原需求文件中的历史状态。

| 阶段                            | 原状态      | 审查状态             | 实际完成情况                                                                                             | 主要缺口                                                                                                              |
| ------------------------------- | ----------- | -------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Phase 0：需求冻结与 ADR         | Accepted    | 已完成 (Completed)   | 需求、ADR、API contract、Hatchet 选型、状态与安全边界均存在。                                            | 文档状态语义需重新基线；部分 contract 尚未实现。                                                                      |
| Phase 1：服务骨架与 Hatchet PoC | Accepted    | 已完成但仅限 PoC     | 独立 Node 项目、mock 生命周期、Hatchet live adapter 和历史 live 验证入口存在。                           | Hatchet adapter 未接入主 HTTP 服务；当前主进程仍使用 `ManagedTaskRuntime`。                                           |
| Phase 2：领域 API 与资产        | Accepted    | 部分完成 (Partial)   | 提交、按 taskId 查询、批量查询、取消、重试、result manifest、文本资产写盘等 API 存在。                   | 任务/幂等/审计/资产 token 索引不持久；无真实 provider；无输入资产上传；无清理任务、容量检查和索引恢复。               |
| Phase 3：后台配置与策略         | Accepted    | 部分完成 (Partial)   | SQLite 配置、服务和策略 CRUD、resolver、管理 UI、手工健康检查及 fallback 逻辑存在。                      | 多个配额/超时字段仅保存未执行；健康检查 interval 未见调度；无真实断路器。                                             |
| Phase 4：用户提交、恢复与导入   | Accepted    | 部分完成 (Partial)   | Web facade、提交后 localStorage pending record、批量查询、前台/网络恢复、manifest 导入的 mock 路径存在。 | 只有收到 `managedTaskId` 后才落 pending；响应丢失无法找回；`image.edit` 无文件上传；取消/重试不联动远程；Tauri 跳过。 |
| Phase 5：安全与审计             | Accepted    | 部分完成 (Partial)   | App 侧 AES-GCM envelope、URL 安全、响应脱敏、摘要/完整诊断分层、费用警告和内存审计存在。                 | 任务服务不能解密 envelope；无内置鉴权；owner 只信任可伪造 header；审计不持久；真实 provider 密钥路径未验证。          |
| Phase 6：验收与故障演练         | Accepted    | 部分完成 (Partial)   | mock 100 任务、mock 429/5xx、进程内 worker crash、App fallback 测试可运行。                              | 未演练真实 provider、真实服务重启、磁盘故障、Hatchet 主链路、真实移动端息屏、Tauri 或生产部署。                       |
| Phase 7：后续增强               | Not Started | 未开始 (Not Started) | 文档保留 S3、视频、批量、多实例/多租户方向。                                                             | 尚无对应生产实现；且部分原本被归入 Phase 7 的“持久化 hardening”实际上是 P0 核心前置条件。                             |

## 5. P0 总体验收逐条复核

| P0 标准                                       | 复核结果 | 证据与说明                                                                                                                |
| --------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| 独立服务基于 Hatchet 实现并独立部署           | 部分完成 | 独立项目和 Hatchet PoC 存在；`index.ts` 启动的主服务却仍是内存 `ManagedTaskRuntime`，Hatchet 仅在独立 probe/live 命令中。 |
| 后台保存 URL、鉴权、健康配置并读 capabilities | 基本完成 | 当前 App 数据模型、API、UI 和手工连接检查存在。默认部署链路未包含任务服务。                                               |
| 按端点/Base URL 开启图片任务接管              | 基本完成 | resolver 和策略模型存在；Web facade 可命中 managed-task。                                                                 |
| 未接管端点保持 direct/proxy                   | 已完成   | resolver 未命中或 fallback 时继续旧路径，相关单测通过。                                                                   |
| 用户/管理员 Key 可临时委托并供执行            | 未完成   | App 能加密封装 Key；任务服务只检查 envelope/过期，不解密，也没有真实 provider adapter 使用它。                            |
| 提交后获得稳定 ID，关页后继续执行             | 部分完成 | mock 进程活着时成立；服务重启丢任务，提交响应丢失时客户端也没有 ID。                                                      |
| 重开页面/网络恢复后批量同步                   | 部分完成 | 已持有 pending record 的 Web 任务可以同步；丢失提交响应、localStorage 丢失或 Tauri 不成立。                               |
| 完成后读取 manifest 并导入工作台/历史         | 部分完成 | mock 文本资产路径与导入代码存在；尚无真实图片 provider 闭环。                                                             |
| 结果资产存任务服务本地文件系统                | 部分完成 | 文件会写到任务服务目录；索引/token 在内存，重启后无法恢复下载，默认目录还是临时目录。                                     |
| 手动/自动重试及费用警告                       | 部分完成 | 服务 API 与后台费用提示存在；用户 UI 重试没有调用远程 `/retry`。                                                          |
| 管理员摘要、超管诊断和审计                    | 部分完成 | 字段脱敏存在；任务服务无认证，`x-managed-task-admin-role: owner` 可伪造，审计只在内存。                                   |
| 服务不可用按 fallback 且不拖垮旧业务          | 基本完成 | App facade 有短超时和 fallback 测试；未发现真正跨请求断路器。                                                             |
| URL、密钥、审计、限流、幂等、状态机测试       | 部分完成 | mock 测试覆盖较好；用户/IP/队列配额、持久幂等、真实 credential/provider 未覆盖。                                          |
| Web 和 Tauri 都验证                           | 未完成   | `taskExecutor.ts` 明确跳过 Tauri 新 managed-task 提交，工作台恢复也跳过 Tauri。                                           |

结论：第 18 节的 P0 标准没有“同时满足”，因此不应保持整体 `Accepted`。

## 6. 主要发现

### 6.1 严重 (Critical)

#### C-1 主任务服务仍是 mock/in-memory，不会执行真实生成

- `gpt-image-task-service/src/index.ts` 只调用 `createTaskServiceServer({ baseUrl })`。
- `server.ts` 默认构造 `ManagedTaskRuntime`。
- `runtime.ts` 的执行过程写明 `Mock provider processing`，成功输出是 `${taskId}.mock.txt`，MIME 为 `text/plain`，`providerUsage.mock = true`。
- Hatchet 代码只被 `hatchet:*` 命令使用，主 HTTP runtime 没有引用 Hatchet worker/task。

影响：即使当前 App 配置成功，用户也得不到真实供应商图片，无法解决线上移动端生成失败。

#### C-2 任务不具备持久性，服务重启即丢失

- 任务、幂等索引、审计、端点 backoff 全部是 `Map`/数组。
- 本地资产文件虽写磁盘，但 `LocalFileAssetStore.assets` 和下载 token 仍在内存。
- health 响应也明确写着 `Phase 1 uses an in-memory task store`。

影响：API 进程或容器重启后，进行中与已完成任务、幂等关系、manifest 与下载授权均无法恢复，直接违背“客户端离开后服务端可靠接管”的核心承诺。

#### C-3 执行凭证不能被真实 worker 使用

- 当前 App 用自身 secret 将 `{ apiKey, expiresAt }` AES-256-GCM 封装成 `sealed-box-v1`。
- 独立任务服务没有相同 secret、解密函数或一次性 credential broker，只检查 `keyEnvelope` 是否存在和 `expiresAt` 是否有效。

影响：真实 provider adapter 即使补上，也拿不到调用供应商所需的 API Key；当前安全闭环只是数据形状验证，不是可执行凭证委托。

### 6.2 高 (High)

#### H-1 `image.edit` 未上传真实输入资产

客户端只生成 `client-file:<clientTaskId>:<index>` 的 `uploadRef` 和文件元数据。任务服务没有实现 contract 中的 `POST /v1/assets/uploads`，也没有读取这些引用或文件内容；只检查存在 `kind: image`。

影响：图片编辑能力在实际运行中不可用，Phase 2/4 对 `image.edit` 的验收仅验证了 schema。

#### H-2 提交响应丢失时无法恢复任务

本地 pending record 是在 `/v1/tasks` 返回 `managedTaskId` 后才写入 localStorage。若任务服务已经接受请求，但移动浏览器在收到响应前息屏、切后台或断网，客户端没有远程 ID。当前服务也没有按 `clientTaskId` 或 `idempotencyKey` 查询的接口。

此外，App 每次提交都会重新随机加密同一 Key，而任务服务的请求幂等 hash 包含 `keyEnvelope` 的 hash；相同 idempotency key 的重新提交可能因 envelope 改变而返回 `idempotency_conflict`。

影响：恰好在最需要防护的移动端提交边界，仍可能产生“服务端在跑但用户找不到”或无法安全重提的问题。

#### H-3 任务服务没有内置鉴权与可信角色边界

所有任务和管理接口都未验证 `Authorization`。完整诊断只检查客户端可自行设置的 `x-managed-task-admin-role: owner`；队列、任务摘要、审计和 retry policy 也可直接访问或修改。

影响：如果错误暴露公网，攻击者可提交任务、读取诊断、修改重试策略、模拟 worker crash。依赖外部网关可以作为部署方案，但不能支撑需求中“任务服务安全已完成”的结论，且默认部署没有强制网关。

#### H-4 Web 用户取消/重试没有控制远程任务

`useTaskManager.cancelTask` 只 abort 本地轮询；远程任务会继续执行并可能产生费用。`retryTask` 只是用原本地参数重新排队，也没有调用任务服务 `/retry`。

影响：UI 状态与远程执行状态不一致，取消不能止损，手动重试的 attempt/审计语义也与 contract 不一致。

#### H-5 Tauri 桌面/移动没有实施 managed-task 新提交和恢复

`executeManagedTaskMode` 对 Tauri 新任务直接 `handled: false`；工作台 pending sync/restore 也在 Tauri 下直接返回。

影响：需求第 13 节和第 18 节要求的跨运行时验收未完成，Android/Tauri 移动端仍受旧 direct/proxy 生命周期约束。

### 6.3 中 (Medium)

#### M-1 多个策略字段只有配置，没有执行

`maxSubmittedTasksPerUserPerHour`、`maxQueuedTasksPerUser`、`timeoutSeconds` 仅出现在配置类型、schema、后台 UI 和持久化代码中；未发现提交路径强制执行。`healthCheckIntervalSeconds` 被保存，但未发现周期调度。当前端点 backoff 是 mock retry 退避，不是完整的闭合/半开断路器。

影响：管理员看到的容量治理能力高于实际运行能力，无法阻止滥用、成本失控或任务堆积。

#### M-2 Phase 6 演练不能证明生产可靠性

当前 100 任务、429/5xx、worker crash 均在同一进程的 mock runtime 内完成；`simulateWorkerCrash` 并未真正杀死承载任务记录的 API 进程。真实 Hatchet live 验证是独立命令，未与领域 HTTP runtime 和资产/凭证链路结合。

影响：测试通过只能证明状态机与 mock 限流逻辑自洽，不能证明真实基础设施故障时任务不丢、不重复付费调用。

#### M-3 独立服务未进入默认部署和配置链路

标准 `docker-compose.yml`、`.env.example`、根 `package.json`、`.github/`、`.deploy/`、`scripts/` 未发现任务服务或 managed-task 环境变量接入。当前工作树中的 `docs/gpt-image-task-service-deployment.md` 也尚未被 Git 跟踪，`gpt-image-task-service/README.md` 和原报告存在未提交修改。

影响：仓库 HEAD 没有一条可复现的默认部署路径；当前未提交手册虽然诚实说明限制，但不能视为正式交付。

#### M-4 本地客户端关联只存在 localStorage

pending record 有 200 条上限，只绑定当前浏览器 profile；没有服务端用户任务中心或跨设备恢复。

影响：清理浏览器数据、换设备、隐私模式或存储失败后无法找回任务。P0 单实例并不等于可以忽略稳定用户关联。

### 6.4 低 (Low)

#### L-1 版本和能力摘要仍标为 Phase 1

任务服务 package、health、capabilities 仍使用 `0.1.0-phase1`，而需求报告声称 Phase 0-6 完成。

影响：运维和兼容性判断容易混乱。

#### L-2 原报告与当前实现说明存在状态冲突

原报告写 `Completed`，当前未提交部署手册却明确声明“不是真实生图服务、重启丢失、无内置鉴权”。

影响：验收与部署文档给出不同成熟度结论，需要统一基线。

## 7. 实际成熟度与建议基线

建议把能力拆成四层，不再用单一 `Accepted` 覆盖所有语义：

| 层级           | 当前状态   | 说明                                                                          |
| -------------- | ---------- | ----------------------------------------------------------------------------- |
| 架构与协议     | 已完成     | 需求、ADR、contract、运行模式和边界设计较完整。                               |
| 交互与集成 PoC | 大部分完成 | Web 管理配置、mock 提交/恢复/导入和 fallback 已有。                           |
| 真实执行 Beta  | 未完成     | 缺真实 provider、credential 解密/代理、输入资产、Hatchet 主链路和持久数据库。 |
| 生产可靠性     | 未完成     | 缺重启恢复、鉴权、配额/超时/熔断、默认部署、监控告警和真实移动端/Tauri 验收。 |

建议将原阶段状态解释或回写为：

- Phase 0：`Accepted`。
- Phase 1：`Accepted (PoC)`。
- Phase 2-6：`Partial`，直至各自生产验收条件补齐。
- Phase 7：`Not Started`。

## 8. 推荐生产化路线

### P0：先修复“能真实可靠接管”

1. 将任务、幂等、状态事件、审计、credential 引用和资产索引落到持久数据库；加入 API/worker/容器重启恢复测试。
2. 把 Hatchet 接入领域 HTTP 主链路，API 创建任务后提交 durable workflow，worker 独立进程执行；移除主路径的 in-process mock worker。
3. 建立可执行的临时凭证方案：共享加密协议、KMS/secret broker 或一次性 credential exchange，并明确 worker 解密、TTL、轮换和审计。
4. 至少实现一个真实图片供应商 adapter，贯通 `image.generate`；随后实现输入资产上传与 `image.edit`。
5. 在客户端提交前先持久化 `clientTaskId + idempotencyKey + submitting` 记录，并增加按 `clientTaskId` / `idempotencyKey` 查回任务的服务 API；幂等等价比较应排除随机 envelope 密文。

### P1：补齐用户控制与跨运行时

1. 增加当前 App 的 cancel/retry facade，并让 UI 对 managed task 调用远程 `/cancel`、`/retry`。
2. 为 Tauri desktop/mobile 增加不依赖 Next API route 的安全直连或 Rust proxy 路径，并验证 Android 息屏、后台、网络切换、进程被系统回收后的恢复。
3. 将客户端关联从仅 localStorage 提升为服务端用户任务索引；localStorage 只作快速缓存。

### P2：上线安全与运维

1. 任务服务内置服务间认证与可信角色声明；管理端点与用户端点分权，禁止信任任意 header。
2. 实际执行用户/IP/端点配额、队列上限、任务超时、磁盘容量阈值和断路器。
3. 纳入正式 compose/Helm/systemd/CI 部署链路，提供 migrations、健康/就绪检查、备份恢复和版本兼容策略。
4. 使用真实 staging provider 做费用受控的断线、重启、429/5xx、资产写失败和重复提交演练。

## 9. 范围核对

| 请求目标         | 实际结果                                                                     | 状态               |
| ---------------- | ---------------------------------------------------------------------------- | ------------------ |
| 全面审查需求内容 | 已核查需求目标、架构、API、阶段清单、验收、测试和风险，并记录文档质量问题。  | 已完成 (Completed) |
| 检查是否实施     | 已确认 Phase 0-6 有真实提交和代码，不是仅文档；同时确认主能力仍为 mock PoC。 | 已完成 (Completed) |
| 判断实施阶段     | 已逐 Phase 重新评定，并给出 P0 总体验收逐条复核。                            | 已完成 (Completed) |
| 输出独立审查文档 | 已新增本报告。                                                               | 已完成 (Completed) |
| 修复发现的问题   | 用户本次只要求审查，未修改实现或原需求状态。                                 | 不适用 (N/A)       |

## 10. 验证记录

| 检查项                         | 命令或场景                                                                                                                                                                                                                                          | 结果                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 当前 App managed-task 相关单测 | `rtk npm test -- src/lib/managed-task-config.test.ts src/lib/managed-task-client.test.ts src/lib/managed-task-records.test.ts src/lib/server/managed-task-admin.test.ts src/lib/server/managed-task-execution.test.ts src/lib/taskExecutor.test.ts` | 通过：6 个文件、24 项测试。                                                                                               |
| 独立任务服务测试               | `rtk npm test --prefix gpt-image-task-service`                                                                                                                                                                                                      | 通过：22 项测试；均基于 mock runtime/Hatchet mock input。                                                                 |
| 独立任务服务构建               | `rtk npm run build --prefix gpt-image-task-service`                                                                                                                                                                                                 | 通过。                                                                                                                    |
| 独立任务服务 smoke             | `rtk npm run smoke --prefix gpt-image-task-service`                                                                                                                                                                                                 | 通过：mock task `succeeded`、1 个输出。                                                                                   |
| Phase 6 drill                  | `rtk npm run phase6:drill --prefix gpt-image-task-service`                                                                                                                                                                                          | 通过：100 mock 任务、mock worker crash、mock 429/5xx retry。                                                              |
| 全项目类型检查                 | `rtk npm run typecheck`                                                                                                                                                                                                                             | 通过。                                                                                                                    |
| 默认部署接入搜索               | 在 `.env.example`、`docker-compose.yml`、根 `package.json`、`.github/`、`.deploy/`、`scripts/` 搜索 `MANAGED_TASK` / `TASK_SERVICE` / `gpt-image-task-service`                                                                                      | 未发现接入。                                                                                                              |
| 浏览器/设备/主题               | 本次未启动浏览器或设备测试。                                                                                                                                                                                                                        | 跳过：本次只新增审查文档，没有修改 UI；历史报告中的 mock 浏览器证据不能替代真实移动端生产验收。                           |
| 真实 Hatchet live              | 本次未运行。                                                                                                                                                                                                                                        | 跳过：当前环境未确认 `HATCHET_CLIENT_TOKEN`；且 live adapter 不在主 HTTP 执行链路，运行它也不能补齐本审查指出的集成缺口。 |
| 真实供应商生成                 | 未执行。                                                                                                                                                                                                                                            | 不可执行：当前任务服务没有真实 provider adapter。                                                                         |

## 11. 问题与处理

| 问题                                | 本次处理                                                                  | 剩余风险                                                      |
| ----------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 原状态与代码成熟度不一致            | 以代码、测试、部署入口和 contract 为证据重新评定，不直接沿用 `Accepted`。 | 原需求和原报告仍保留历史状态，后续应单独批准后再回写。        |
| 工作树已有大量用户改动              | 本次仅新增独立报告，不回退、不格式化、不覆盖其他文件。                    | 当前未提交部署手册和 README/report 修改仍由原工作负责者处理。 |
| mock 测试全部通过但不能证明生产可靠 | 在验证记录中明确区分“测试通过”和“验收满足”。                              | 需要真实持久化、provider、Hatchet 主链路和移动端设备验收。    |

## 12. 后续建议

- 先把本报告作为新的审查基线，由维护者决定是否把规范源第 17 节 Phase 2-6 改为 `Partial`，并把 `status: draft-requirement` 更新为明确的 `accepted-design` 或类似状态。
- 不建议直接在现有 mock runtime 上对外开放任务接管开关；在完成持久化、真实 provider、凭证执行、输入资产、鉴权和提交查回前，应保持实验性或隐藏状态。
- 下一份实施计划应围绕“真实执行 Beta”建立新的验收门禁，而不是继续扩展 Phase 7 的视频、批量、多租户或 S3 功能。
- 移动端验收必须包含：提交响应前息屏、提交响应后息屏、后台超过系统冻结时间、网络 Wi-Fi/蜂窝切换、浏览器进程被回收、任务服务/API/worker 分别重启、回到页面后的状态与结果恢复。
