# Windows 本地发行包编译

| 字段     | 内容                                                       |
| -------- | ---------------------------------------------------------- |
| 日期     | 2026-09-04                                                 |
| 状态     | 受阻 (Blocked)                                             |
| 相关请求 | 使用当前修改做本地 Windows 编译，产物遵循 GitHub Release 命名 |
| 相关文档 | [RELEASE_PROCESS.md](../../RELEASE_PROCESS.md)、[2026-09-03-local-image-persistence-open-folder.md](./2026-09-03-local-image-persistence-open-folder.md) |
| 改动范围 | 未修改业务代码；生成本地发行产物和本报告                      |
| 提交状态 | 本报告随 `HuaHua/local-image-persistence-open-folder` 提交；PR：https://github.com/xxxily/gpt-image-playground/pull/2；本地构建产物不入库 |

## 范围核对

| 请求产物                                                | 实际结果                 | 本地路径                                                                                                                     | 状态              |
| ------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `GPT.Image.Playground_2.15.12_x64-setup.exe`            | 已编译并按资产名复制      | `release-artifacts/windows/2.15.12/GPT.Image.Playground_2.15.12_x64-setup.exe`                                                | 已完成 (Completed) |
| `GPT.Image.Playground_2.15.12_x64-setup.exe.sig`        | 未生成                    | 缺失                                                                                                                          | 受阻 (Blocked)     |
| `GPT.Image.Playground_2.15.12_x64_en-US.msi`            | 已编译并按资产名复制      | `release-artifacts/windows/2.15.12/GPT.Image.Playground_2.15.12_x64_en-US.msi`                                                | 已完成 (Completed) |
| `GPT.Image.Playground_2.15.12_x64_en-US.msi.sig`        | 未生成                    | 缺失                                                                                                                          | 受阻 (Blocked)     |

## 编译过程

1. 校验 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 的版本均为 `2.15.12`。
2. 先尝试 pnpm 安装，但仓库没有 pnpm 锁文件，依赖解析出 `@tauri-apps/plugin-updater@2.11.0`，与 Cargo 锁定的 `tauri-plugin-updater@2.10.1` 不匹配。
3. 为保证与 GitHub Release 构建一致，改用仓库锁文件执行 `npm ci --prefer-offline`。
4. 使用 Tauri CLI 执行 `build --verbose --ci --config src-tauri/tauri.updater.conf.json --config <本地临时覆盖> --bundles nsis,msi`。
5. 本地临时覆盖将 `bundle.createUpdaterArtifacts` 设为 `false`，避免在没有正确私钥时失败或伪造签名。
6. Tauri 原始输出位于 `src-tauri/target/release/bundle/nsis/` 和 `src-tauri/target/release/bundle/msi/`，已复制为 GitHub 资产命名。

## 产物校验

| 文件                                          | 字节数    | SHA256                                                             | PE/MZ 头 | 版本     |
| --------------------------------------------- | --------- | ------------------------------------------------------------------ | -------- | -------- |
| `GPT.Image.Playground_2.15.12_x64-setup.exe`  | 7,868,209 | `5a8731d9f8d043ade43489b3de98f61dff034a7d0ab135f195d4bed1b2db6ef6` | 存在      | 2.15.12  |
| `GPT.Image.Playground_2.15.12_x64_en-US.msi`  | 9,601,024 | `b1210ac89e9abbb9cfcd1e06e7dbef6c3e38d537ecdc778c91ea130521cf6b1c` | 存在      | 2.15.12  |

Windows Authenticode 状态为 `NotSigned`。这与 GitHub 上当前发行包一致：它们没有使用付费代码签名证书，只有 Tauri updater 使用的 minisign `.sig`。

## 签名受阻原因

- `src-tauri/tauri.conf.json` 内置 updater 公钥。
- Release workflow 要求 `TAURI_SIGNING_PRIVATE_KEY`，可选 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。
- 本机未找到 `~/.tauri/gpt-image-playground-updater.key`。
- Process、User、Machine 作用域均未配置 `TAURI_SIGNING_PRIVATE_KEY`。
- 不应使用新生成密钥签名：其公钥与当前客户端内置公钥不匹配，更新器会拒绝该签名。

## 附带检查

| 检查项                  | 命令                          | 结果                                    |
| ----------------------- | ----------------------------- | --------------------------------------- |
| 跟踪文件 secret 扫描      | `npm run secret-scan`          | 通过，未发现疑似 secret                   |
| 环境文件纳入检查           | `npm run release:env-check`    | 通过；`.env.example` 与 `.env.production` 为 tracked 预期状态 |

## 后续操作

提供与内置公钥匹配的私钥路径后，无需重新编译，可直接对两个已编译产物补签：

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY_PATH = "<私钥路径>"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<如已设置密码则填入，否则置空>"

.\node_modules\.bin\tauri.cmd signer sign `
  --private-key-path "$env:TAURI_SIGNING_PRIVATE_KEY_PATH" `
  "release-artifacts/windows/2.15.12/GPT.Image.Playground_2.15.12_x64-setup.exe"

.\node_modules\.bin\tauri.cmd signer sign `
  --private-key-path "$env:TAURI_SIGNING_PRIVATE_KEY_PATH" `
  "release-artifacts/windows/2.15.12/GPT.Image.Playground_2.15.12_x64_en-US.msi"
```

不要把私钥内容粘贴到聊天、日志或仓库；只提供路径或在本机环境变量中配置。
