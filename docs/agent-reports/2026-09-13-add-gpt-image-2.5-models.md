# 新增 OpenAI Compatible 预置图像生成模型 gpt-image-2.5-flare 与 gpt-image-2.5-sunburst

| 字段     | 内容                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 日期     | 2026-09-13                                                                                                                                     |
| 状态     | 已完成 (Completed)                                                                                                                             |
| 相关请求 | 在 OpenAI Compatible 预置模型中添加 `gpt-image-2.5-flare` 和 `gpt-image-2.5-sunburst`，确保高级选项与 `gpt-image-2` 保持一致。                 |
| 相关文档 | [实施计划](../../.gemini/antigravity/brain/a6b7520c-368f-41e5-8955-61b1bc4e94b6/implementation_plan.md)、[CHANGELOG.md](../../CHANGELOG.md)     |
| 改动范围 | 模型注册表、参考图限制逻辑、API 费率计算、前端编辑表单 Tooltip、历史面板费用说明、Tauri 桌面端 Rust 代理、单元测试、更新日志。                |
| 提交状态 | 未提交 (工作区待提交)                                                                                                                          |

## 范围核对

| 请求目标                                                    | 实际结果                                                                                                                        | 证据                                                                                         | 状态               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------ |
| 添加 `gpt-image-2.5-flare` 和 `gpt-image-2.5-sunburst`      | 在 `src/lib/model-registry.ts` 的 `OpenAIImageModel` 及 `IMAGE_MODELS` 中添加定义，置于列表顶部。                               | `src/lib/model-registry.ts`、`src/lib/model-registry.test.ts`                               | 已完成 (Completed) |
| 高级选项与 `gpt-image-2` 一致                               | 配置 `supportsStreaming`、`supportsEditing`、`supportsMask`、`supportsCustomSize`、`supportsQuality`、`supportsOutputFormat` 等。 | `src/lib/model-registry.ts`                                                                 | 已完成 (Completed) |
| 编辑模式参考图上限与 `gpt-image-2` 一致 (16 张)              | 在 Web 端约束与 Tauri Rust 代理中均扩展支持两款新模型最大 16 张参考图。                                                         | `src/lib/image-reference-limits.ts`、`src-tauri/src/proxy/openai.rs`、`openai_streaming.rs`   | 已完成 (Completed) |
| API 成本估算继承与展示                                      | 在 `src/lib/cost-utils.ts` 中配置等同于 `gpt-image-2` 的 Token 单价，并在历史费用说明中列出。                                    | `src/lib/cost-utils.ts`、`src/lib/cost-utils.test.ts`、`src/components/history-panel.tsx`     | 已完成 (Completed) |
| 跨运行时支持 (Web + Tauri)                                  | Rust 代理中的 `reference_image_limit` 和流式校验均通过 `matches!` 支持两款新模型。                                              | `src-tauri/src/proxy/openai.rs`、`src-tauri/src/proxy/openai_streaming.rs`                   | 已完成 (Completed) |
| 文档与日志记录                                              | 更新 `CHANGELOG.md` 未发布条目，并产出规范任务报告。                                                                            | `CHANGELOG.md`、`docs/agent-reports/2026-09-13-add-gpt-image-2.5-models.md`                 | 已完成 (Completed) |

## 问题与解决

| 问题                                                                                                  | 解决办法                                                                                                                                                                                              | 剩余风险                                                      |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 用户提到了“图生文模型”，但给出的模型标识符均属于“图片生成与编辑（文生图/图生图/蒙版编辑）”的预置模型 | 在实施规划阶段明确向用户指出当前代码库中“图生文（vision-text）”与“图片生成（Image Models）”的模块分工，将两款模型作为图片生成与编辑的 OpenAI Compatible 预置模型添加，并在报告中完整留痕。        | 无。后续若需在视觉 LLM 图生文中使用，可另行增补。             |
| Tauri Rust 端非流式与流式代理写死了对 `gpt-image-2` 的 16 张参考图判断                                | 使用 Rust `matches!(request.model.as_str(), "gpt-image-2" \| "gpt-image-2.5-flare" \| "gpt-image-2.5-sunburst")` 统一判断，并补充 Rust 单元测试。                                                 | 无。                                                          |

## 验证

| 检查项               | 命令或场景                                                                                                                                              | 结果                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 核心单元测试         | `node /opt/homebrew/bin/pnpm test src/lib/model-registry.test.ts src/lib/image-reference-limits.test.ts src/lib/cost-utils.test.ts`                   | 3/3 文件通过，18 个用例全部 PASS |
| 关联模块回归测试     | `node /opt/homebrew/bin/pnpm test src/lib/model-registry.test.ts src/lib/image-reference-limits.test.ts src/lib/cost-utils.test.ts src/lib/provider-model-catalog.test.ts src/lib/provider-model-binding.test.ts src/lib/size-utils.test.ts src/lib/scenario-image-sizes.test.ts` | 7/7 文件通过，118 个用例全部 PASS |
| 全局类型检查         | `node /opt/homebrew/bin/pnpm typecheck`                                                                                                                 | 通过，无任何类型错误 |
| Tauri Rust 代理测试  | `cargo test --manifest-path src-tauri/Cargo.toml`                                                                                                       | 86/86 个用例全部 PASS |
| ESLint 代码规范检查  | `node /opt/homebrew/bin/pnpm eslint <changed-files>`                                                                                                    | 0 警告，0 错误       |

## 后续建议

1. 当 OpenAI 官方披露 `gpt-image-2.5-flare` 和 `gpt-image-2.5-sunburst` 的独立定价值时，可在 `src/lib/cost-utils.ts` 中微调实际 Token 费率。
2. 保持与云端发现功能（Model Discovery）的兼容，如供应商返回自定义模型标签，可继续支持在模型管理器中覆盖。
