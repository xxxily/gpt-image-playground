# 图片结果本地落地与桌面打开

| 字段     | 内容                                                                                      |
| -------- | ----------------------------------------------------------------------------------------- |
| 日期     | 2026-09-03                                                                                |
| 状态     | 部分完成 (Partial)                                                                        |
| 相关请求 | 云端返回图片未能本地落地；要求本地预存落地，并把桌面历史卡片“下载”改为“打开”并复制图片文件 |
| 相关文档 | [history-and-assets.md](../../history-and-assets.md)、[CHANGELOG.md](../../../CHANGELOG.md) |
| 改动范围 | 图片任务执行器、Tauri 桌面命令、历史卡片 UI、i18n、文档                                   |
| 提交状态 | 已提交到 `HuaHua/local-image-persistence-open-folder`；PR：https://github.com/xxxily/gpt-image-playground/pull/2 |

## 范围核对

| 请求目标                             | 实际结果                                                                                                                         | 证据                                                                                                  | 状态             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------- |
| 云端 URL 结果本地落地                 | `processImagesForTask` 识别远程 HTTP(S) 结果，Web 走 `/api/image-proxy`，Tauri 走 `proxy_remote_image_with_type`，随后写入本地存储 | `src/lib/taskExecutor.ts`；Web/Tauri 回归测试新增                                                     | 已完成 (Completed) |
| 避免云端失效后预览变灰                | 新生成结果进入文件系统或 IndexedDB；保存失败时任务报错，不创建 remote-only 历史                                                    | `src/lib/taskExecutor.ts`；`src/lib/taskExecutor.test.ts`                                            | 已完成 (Completed) |
| 桌面“下载”改为“打开”                  | 历史卡片桌面端显示“打开”，使用 Tauri opener 在文件管理器中选中图片；Web 保留“下载”降级                                            | `src/components/history/history-image-card.tsx`；`src/components/history-panel.tsx`                  | 已完成 (Completed) |
| 打开时直接复制图片文件                | 新增 `reveal_local_image`：Windows 使用 `clipboard-win` 写入 `CF_HDROP` 文件列表；打开目录前完成复制                              | `src-tauri/src/proxy/commands.rs`                                                                    | 已完成 (Completed) |
| 旧记录可恢复                          | 桌面端打开旧记录时会把该条记录内缺失本地的结果补存，再统一更新为文件系统引用                                                      | `src/features/workbench/page/workbench-page.tsx`                                                    | 已完成 (Completed) |
| 双语文案                              | 新增打开/复制/降级提示的简体中文与英文资源                                                                                         | `src/lib/i18n/messages.ts`                                                                            | 已完成 (Completed) |
| 浅色/深色与移动/桌面 UI 验收           | 未执行浏览器截图验收；改动沿用既有 Button/icon 类名与语义色，但未做视觉回归                                                        | 本报告验证表                                                                                           | 未完成 (Pending) |
| 桌面原生粘贴验收                      | 未运行 Tauri 应用实际粘贴验证；Rust clippy/test 通过，`CF_HDROP` 写入代码已编译                                                     | 本报告验证表                                                                                           | 未完成 (Pending) |

## 问题与解决

| 问题                                                                 | 解决办法                                                                                       | 剩余风险                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 供应商只返回 URL 时，旧逻辑直接把 URL 写入历史                        | 在历史落库前下载字节流，按存储模式写入桌面文件系统或 IndexedDB，并把 `path` 替换为本地引用       | 上游 URL 在取回前失效时任务仍会失败，但不会再留下不可用历史      |
| Web 浏览器无法打开系统目录                                            | Web 按钮降级为下载；桌面端才启用 opener 和文件剪贴板                                            | Web 与桌面交互语义不完全一致，但符合平台能力边界                |
| Windows 文件剪贴板与官方 clipboard-manager 的图像位图语义不同          | 引入 Windows 专用 `clipboard-win` 写入文件列表，粘贴时保留文件本体                              | macOS/Linux 只打开目录，`copied=false`，需后续平台实现          |
| IndexedDB 多图记录只升级首图会让其余图片引用错乱                      | 打开时遍历该条记录并补齐全部缺失本地文件，再统一更新条目存储模式                                | 多张大图补存耗时与磁盘占用由用户显式触发                        |
| pnpm 安全策略默认阻止 `better-sqlite3` install script                 | 临时允许构建并用内置 Python 重建本机绑定；不把 pnpm 生成文件提交到仓库                         | 其他机器仍需按包管理器策略处理原生依赖                          |

## 验证

| 检查项                         | 命令或场景                                                            | 结果                                                                                             |
| ------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| TypeScript 类型检查             | `pnpm exec tsc -p tsconfig.typecheck.json --noEmit --pretty false`     | 通过                                                                                            |
| 图片任务回归测试                | `pnpm exec vitest run src/lib/taskExecutor.test.ts`                    | 通过，7/7                                                                                       |
| ESLint                          | `pnpm exec eslint src`                                                 | 通过，0 errors；4 个既有 warnings                                                               |
| Rust clippy                     | `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | 通过                                                                                            |
| Rust 单元测试                   | `cargo test --manifest-path src-tauri/Cargo.toml`                      | 通过，83/83                                                                                     |
| 前端全量测试                    | `pnpm exec vitest run`                                                 | 1130/1137 通过；3 个既有 Showcase 测试文件在 Windows 临时目录清理时 `EPERM`，连带 7 项失败        |
| Next 生产构建                   | `pnpm exec next build`                                                 | 通过；63 个静态/动态路由生成成功                                                                |
| 代码差异清理                    | `git diff --check`、`git status --short`                               | 通过；已回滚 Rust fmt 带来的无关格式化，未提交 pnpm 临时锁文件                                   |
| 浏览器浅色/深色与移动/桌面截图   | 未执行                                                                 | 需后续验收                                                                                       |
| Tauri 打开/复制原生行为         | 未执行                                                                 | 需在 Windows 安装包或 `pnpm tauri:dev` 场景验收                                                                   |

## 后续建议

- 在 Tauri 桌面端验证“打开”按钮：Explorer 是否选中文件、系统剪贴板粘贴是否得到图片文件。
- 对 IndexedDB 旧记录执行一次“打开”，确认补存后的刷新预览、删除和云同步行为。
- 补充历史卡片浅色/深色和窄屏 UI 截图回归。
- 如需 macOS/Linux 也复制文件，评估平台文件剪贴板方案，并保持非 Windows 打开能力可用。
