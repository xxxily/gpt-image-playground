# GPT Image Playground 用户手册

这套文档从用户使用角度组织，不按源码模块组织。你可以把 GPT Image Playground 理解为一个 AI 图像生产工作台：先接入你信任的模型供应商，再围绕提示词、源图片、生成结果和历史资产持续迭代。

> 开发者与架构读者可优先查阅 [架构总览（ARCHITECTURE.md）](./ARCHITECTURE.md) 与 [v3.0 大版本升级总纲](./requirements/V3_UPGRADE_MASTER_PLAN.md)。

![工作台总览](./images/overview-workbench.png)

## 先看它是否适合你

- 你不想被单一服务商锁死，希望 OpenAI 官方、Gemini、Seedream、SenseNova、第三方中转或团队网关都能按任务切换。
- 你希望应用可以自己部署，API Key、端点、历史图片和同步空间都掌握在自己手里。
- 你需要的不只是“生成一张图”，而是提示词模板、参考图编辑、蒙版、批量规划、历史复用、费用估算和下载整理这些日常生产能力。
- 你会在电脑和手机之间切换，希望移动端也能看结果、改提示词、继续编辑和恢复配置。
- 你想把一套提示词、模型和可选配置分享给别人，或者在新设备上恢复自己的工作台状态。

## 推荐阅读顺序

1. [快速开始](./getting-started.md)：第一次使用时，从配置 API 到生成第一张图。
2. [工作台界面说明](./workspace.md)：理解主界面的几个区域和常用交互。
3. [生成与编辑图片](./generation-editing.md)：掌握文生图、参考图编辑、蒙版和高级参数。
4. [提示词工作流](./prompt-workflow.md)：用模板、历史和润色提高产出效率。
5. [历史与资产管理](./history-and-assets.md)：复用、下载、筛选和继续编辑历史结果。
6. [供应商与系统设置](./providers-and-settings.md)：配置多端点、自定义模型、存储和运行参数。
7. [分享与云同步](./sharing-and-sync.md)：把工作流分享出去，或在多设备间恢复配置和历史。
8. [安装、部署与桌面端](./desktop-and-deployment.md)：本地运行、自托管、Vercel 和桌面端。
9. [展示内容与后台管理使用手册](./展示内容与后台管理使用手册.md)：管理展示位、展示组、展示素材和分享 Profile。
10. [需求与规划文档](./requirements/README.md)：产品需求、技术调研和阶段规划（v3.0 大版本升级请直达 [v3.0 升级总纲与分阶段实施路线图](./requirements/V3_UPGRADE_MASTER_PLAN.md)）。
11. [社区定向推广资料](./community-outreach/README.md)：查看社区需求挖掘结果、候选回复和可复用推广流程。
12. [Agent 任务报告](./agent-reports/README.md)：查看 agent 任务执行记录、验证结果、遗留风险和后续建议。

## 按场景阅读

- 想马上生成图片：读 [快速开始](./getting-started.md) 和 [生成与编辑图片](./generation-editing.md)，先跑通第一张图。
- 想做商品图、封面和营销图：读 [提示词工作流](./prompt-workflow.md)，重点看模板库、历史和一键润色。
- 想把一张图反复改到满意：读 [生成与编辑图片](./generation-editing.md)，重点看参考图编辑、源图顺序和蒙版。
- 想管理大量结果：读 [历史与资产管理](./history-and-assets.md)，重点看预览、下载、多选、费用和继续编辑。
- 想接入第三方中转或多个账号：读 [供应商与系统设置](./providers-and-settings.md)，重点看命名端点和模型列表管理。
- 想把配置带到另一台电脑：读 [分享与云同步](./sharing-and-sync.md)，按可信程度选择普通分享、密码加密分享或 S3 同步。
- 想自己部署长期使用：读 [安装、部署与桌面端](./desktop-and-deployment.md)，选择本地、Vercel、自托管服务器或桌面应用。
- 想管理展示位、展示素材和分享展示内容：读 [展示内容与后台管理使用手册](./展示内容与后台管理使用手册.md)。
- 想查看后续能力规划或技术方案：读 [需求与规划文档](./requirements/README.md)。
- 想快速掌握多运行时系统架构、安全防线、模块目录边界与单一模型注册中心：读 [架构总览（ARCHITECTURE.md）](./ARCHITECTURE.md)。
- 想了解 v3.0 大版本升级总纲、安全加固、架构重构与新一代模型规划：读 [v3.0 大版本升级总纲](./requirements/V3_UPGRADE_MASTER_PLAN.md) 及 [v3.0 审查与规划任务报告](./agent-reports/2026-12-27-v3-upgrade-review-and-plan.md)。
- 想按“不打扰社区”的原则做定向推广：读 [社区定向推广资料](./community-outreach/README.md)。
- 想复盘 agent 实际完成范围、验证情况或继续接力任务：读 [Agent 任务报告](./agent-reports/README.md)。

## 常用截图

| 功能                | 截图                                                  |
| ------------------- | ----------------------------------------------------- |
| 主工作台            | ![主工作台](./images/overview-workbench.png)          |
| 提示词模板库        | ![提示词模板库](./images/prompt-template-library.png) |
| 高级选项            | ![高级选项](./images/advanced-options.png)            |
| 参考图编辑          | ![参考图编辑](./images/edit-source-image.png)         |
| 蒙版编辑器          | ![蒙版编辑器](./images/mask-editor.png)               |
| Seedream 供应商参数 | ![Seedream 供应商参数](./images/seedream-options.png) |
| 供应商设置          | ![供应商设置](./images/settings-providers.png)        |
| 分享链接            | ![分享链接](./images/share-dialog.png)                |
| 云同步              | ![云同步](./images/settings-cloud-sync.png)           |
| 历史全屏预览        | ![历史全屏预览](./images/history-preview.png)         |
