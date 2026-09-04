# 历史缩略图悬浮缩放过渡修复

| 字段 | 内容 |
| --- | --- |
| 日期 | 2026-09-04 |
| 状态 | 已完成 (Completed) |
| 相关请求 | 当前已生成图像在底部历史区悬浮预览时，图片会放大但没有过渡动画，需要添加动效。 |
| 相关文档 | `README.md`、`docs/workspace.md` |
| 改动范围 | `src/components/history/history-image-card.tsx` 的缩略图 CSS 过渡属性 |
| 提交状态 | 未提交 |

## 范围核对

| 请求目标 | 实际结果 | 证据 | 状态 |
| --- | --- | --- | --- |
| 悬浮放大具备平滑过渡 | 将缩略图过渡属性从 `opacity,transform` 扩展为 `opacity,transform,scale`，适配 Tailwind v4 将 `scale-*` 编译为独立 CSS `scale` 属性的行为。 | 编译后 CSS 包含 `transition-property:opacity,transform,scale`。 | 已完成 (Completed) |
| 保持减弱动效降级 | 未额外加入重复的 `motion-reduce` 覆盖，继续沿用全局 `prefers-reduced-motion: reduce` 下的 0.01ms 过渡降级。 | 浏览器运行在减弱动效模式时，计算样式显示属性仍包含三项，时长为 `1e-05s`。 | 已完成 (Completed) |
| 不改变布局与交互 | 仅修改过渡属性类名，未修改尺寸、触摸行为、历史卡片选择、下载或预览逻辑。 | Diff 只包含一处类名字符串。 | 已完成 (Completed) |

## 问题与解决

| 问题 | 解决办法 | 剩余风险 |
| --- | --- | --- |
| Tailwind v4 的 `scale-[1.02]` 编译为独立 `scale` 属性，而旧过渡属性只覆盖 `transform`，导致缩放瞬时跳变。 | 在过渡属性中显式加入 `scale`。 | 无已知行为风险。 |
| `pnpm exec tsc` 触发依赖状态检查，并因构建脚本未批准导致本机依赖环境缺少 `better-sqlite3` bindings。 | 通过 `pnpm approve-builds --all` 和 `pnpm rebuild better-sqlite3 unrs-resolver` 修复本机环境；随后清理临时生成的 pnpm 配置/锁文件。 | 本仓库仍保留 `package-lock.json`；如后续切换为 pnpm，需要先确认锁文件策略。 |

## 验证

| 检查项 | 命令或场景 | 结果 |
| --- | --- | --- |
| 类型检查 | `node node_modules\typescript\bin\tsc -p tsconfig.typecheck.json --noEmit --pretty false` | 通过 |
| ESLint | `node node_modules\eslint\bin\eslint.js src\components\history\history-image-card.tsx` | 通过 |
| 生产构建 | `node node_modules\next\dist\bin\next build` | 通过 |
| 编译 CSS | 在 `.next/static/chunks/*.css` 中检查 `transition-property:opacity,transform,scale` | 通过 |
| 浏览器桌面浅色 | 本地 `http://localhost:3007`，1280px，读取第一张历史缩略图计算样式 | 属性为 `opacity, transform, scale` |
| 浏览器桌面深色 | 切换到深色主题后读取计算样式 | 属性一致 |
| 减弱动效 | 浏览器报告 `prefers-reduced-motion: reduce` 为 true | 过渡时长自动降至 0.01ms |
| 移动端视口 | 未执行独立移动端视口验证；本次改动为 CSS 过渡属性，无布局或响应式尺寸变化。 | 跳过 |

## 后续建议

- 如后续在 Tailwind v4 中继续使用独立 `scale`、`translate` 或 `rotate` 动效，应确认过渡属性显式覆盖对应 CSS 属性。
- 若计划正式从 npm 迁移到 pnpm，应补充并提交锁文件和构建脚本策略，避免本机安装状态与仓库声明不一致。
