# GPT Image Playground Agent Guide

This file is the repository-level startup read for AI agents. For the authoritative system architecture, module directory boundaries, and runtime data flows, see `docs/ARCHITECTURE.md`.

## 1. Project boundary

- This repo is a multi-runtime image workbench: Web, Tauri desktop, and Tauri mobile/Android are all in scope.
- Shared features should work across runtimes or fail gracefully.
- Web deployment uses Next.js pages/API routes; the desktop bundle is a static export and cannot depend on Node-only server behavior.

## 2. UI and layout rules

- Every UI change must be checked in both light and dark themes.
- Prefer the existing theme system and semantic surfaces (`app-theme-scope`, `app-panel-card`, `app-panel-subtle`, CSS variables, `ThemeProvider`).
- Avoid hard-coded `bg-white`/`bg-black`/`text-white` styling on conventional panels, cards, badges, or controls; only intentional dark media-preview or canvas overlays are exempt.
- Keep layouts mobile-first and desktop-complete: panels should stack cleanly on small screens and expand into richer layouts on large screens.
- Treat touch/pointer use as first-class. Hover states must stay optional, not required.
- Respect safe-area insets, text truncation, and container bounds. Text must not overflow or overlap adjacent controls.
- Keep the experience utilitarian. Do not introduce landing-page-style hero sections or extra decorative blobs; the first screen should stay the actual tool.
- Reuse the existing component patterns: icon buttons, toggles, selects, sliders, and tooltips. Prefer lucide icons.
- UI changes that add or change user-visible copy must go through the existing i18n system (`src/lib/i18n/*`, app language provider, and translation helpers) and keep every supported language in sync. All `src/{app,components,features}/**/*.tsx` files must pass `i18n-audit.test.ts` with zero untranslated strings; do not introduce non-semantic temporary key prefixes (such as `phase4b.*`). Use `data-i18n-skip` only for intentionally non-translated content such as user data, model names, or technical identifiers.
- API routes and `src/lib/**` modules must return structured error-code contracts (`{ code, params, ... }`) rendered via UI i18n helpers instead of leaking hard-coded localized error strings directly to the frontend.
- Do not use native browser modal controls (`window.alert`, `window.prompt`, `window.confirm`) for product interactions. Use the project Web UI components instead, especially `src/components/ui/dialog.tsx`, feature dialogs, and notice-style components, so theming, accessibility, history behavior, and mobile layouts stay consistent.

## 3. Web vs Tauri rules

- If a feature needs clipboard, external links, local files, native updates, desktop proxying, or other desktop-only capability, it must also have a Tauri path.
- Use `src/lib/desktop-runtime.ts` (`isTauriDesktop`, `invokeDesktopCommand`, `invokeDesktopStreamingCommand`, `openExternalUrl`, `convertDesktopFileSrc`) instead of importing `@tauri-apps/*` directly in feature or component code; ESLint `no-restricted-imports` enforces this boundary outside `src/lib/desktop-runtime.ts` and test mocks.
- Follow Tauri IPC and WebView security redlines:
  - Never accept arbitrary frontend-supplied file paths in Tauri IPC commands; persist explicitly user-authorized storage directories on the Rust side and enforce `canonicalize()` prefix guards plus image extension allowlists.
  - Never disable WebView CSP (`"csp": null` in `src-tauri/tauri.conf.json`) or allow wildcard URL opening (`"url": "*"` in capabilities); restrict external opening to `https://` and `http://`.
  - Never call `tokio::runtime::Handle::block_on` inside Rust `async` Tauri commands.
- Keep Web storage stateless on the server: Web does not expose server-side local disk (`fs`) image storage (Web uses IndexedDB + S3); local filesystem image storage is desktop-only behind the hardened Tauri sandbox.
- If Web uses an API route, keep the Web path working and add the corresponding Tauri/Rust implementation when the desktop client needs the same behavior.
- Desktop-only logic belongs in `src-tauri/src/proxy/*` or nearby Rust command code, not in shared browser modules.
- New top-level routes must still make sense in the static desktop export; confirm whether the desktop bundle can actually reach them before relying on them.

## 4. Data, config, and safety rules

- Follow Semver-tiered storage and config compatibility (see `docs/requirements/COMPATIBILITY_SUNSET_POLICY.md`):
  - Within Patch/Minor releases (`3.x.y`), treat persisted config, `localStorage`, IndexedDB, and SQLite data as backward compatible and normalize unknown values to safe defaults.
  - For Major Clean-Break upgrades (such as `v3.0`), do not retain cross-generation dual-writes, legacy field/key fallbacks, or deprecated auth shims in active runtime paths. When an older schema version is detected on startup, offer a one-click JSON export backup followed by clean v3 initialization.
- Register every persisted `localStorage`/`sessionStorage` key and IndexedDB table in `src/lib/storage-registry.ts` (`STORAGE_REGISTRY`) and keep automated drift tests (`src/lib/storage-registry.test.ts`) green.
- Declare built-in model metadata, capabilities, reference limits, size policies, pricing, and discovery rules exclusively in the cross-runtime single source of truth `shared/model-specs.json` (consumed via `src/lib/models/` in TypeScript and `include_str!` in Rust); never scatter per-model hard-coded branches across UI components, API routes, and Rust proxy modules.
- Route all server-side outbound HTTP requests through the unified safe fetch gateway (`src/lib/server/upstream-fetch.ts` `safeServerFetch`, alongside `normalizeOpenAICompatibleBaseUrl`, `validatePublicHttpBaseUrl`, and `getClientDirectLinkRestriction`) with DNS resolution checks, IP pinning, full IPv4/IPv6 private/reserved blocklists, per-hop redirect validation, and response byte caps.
- Do not weaken URL safety checks. Public Base URLs must not silently expand to localhost, private IPs, or other unsafe targets, and client-supplied custom `baseUrl` values must never fall back to server `process.env.*_API_KEY` credentials.
- Preserve share, sync, HKDF domain-separated encryption, and secret-masking behavior. Do not expose raw secrets, API keys, or session tokens in UI, audit logs, exports, or server logs.

## 5. Performance and structural bounds

- Keep history, sync, restore, and image lookup paths bounded and asynchronous.
- Do not add Blob-byte scans, full DB scans, or expensive hashing on hot paths, especially on mobile.
- Preserve existing concurrency caps, timeouts, lazy loading, and bounded LRU object-URL/rate-limit eviction patterns (`blobUrlStore` LRU + bounded fallback concurrency, `rateLimitStore` TTL/capacity eviction).
- Do not add blocking work to first paint, drag/drop handling, or large image preview flows.
- Respect modular boundaries and file-size ceilings enforced by `eslint.config.mjs`: keep regular components ≤ 400 lines and containers/controllers ≤ 600 lines (`max-lines: 600` on `src/**/*.{ts,tsx}` excluding locales and tests), preserve unidirectional imports (`src/components/**` must never import `@/features/workbench/page/*`), and keep all 6 React 19 `react-hooks/*` ESLint rules enabled without global overrides.

## 6. Runtime-specific product rules

- If a change touches image generation, image editing, prompt polishing, history, sync, or sharing, verify the flow in both the Web path and the Tauri path.
- Desktop-specific features such as system-browser opening, local image access, updater behavior, proxying, and promo/service fetching must degrade cleanly on Web.
- Keep the current separation between direct/client mode and proxy/server mode intact; do not collapse them into one path.
- Isolate unfinished experimental protocols or subsystems behind default-off Feature Flags (e.g., `MANAGED_TASKS_ENABLED=false`); never register unimplemented placeholder adapters in active type trees or default UI.

## 7. Documentation rules

- When a feature, workflow, setting, requirement, or behavior changes, update the matching documentation in the same change. Prefer the existing surfaces (`README.md`, `docs/ARCHITECTURE.md`, `docs/*`, `docs/requirements/*`, `CHANGELOG.md`, or `RELEASE_PROCESS.md`) instead of creating one-off notes.
- Keep documented UI labels, screenshots, configuration examples, Web/Tauri differences, and known limitations aligned with the shipped behavior. If a code change intentionally needs no docs update, make that explicit in the handoff.
- Create or update a persistent task report under `docs/agent-reports/` for major features, architectural refactors, security hardening, or release-impacting changes. Use the report to preserve what was requested, what was actually completed, what was skipped, verification evidence, known risks, and follow-up recommendations. Routine small bug fixes, copy adjustments, or single-point tweaks do not require a dedicated report and should be documented clearly in the commit/PR description and final handoff.
- If the task is a continuation of an existing requirement or report, update the existing report instead of creating a disconnected duplicate. Cross-link the related requirement document, implementation plan, changelog, or release note when one exists.

## 8. Verification rules

- For UI work, verify light/dark themes and mobile/desktop layouts.
- For UI text changes, verify that the new or changed copy is covered by the i18n resources for every supported language and does not rely on hard-coded visible strings.
- For cross-runtime logic, add or update tests for both branches when behavior differs by runtime.
- For sync/history changes, verify the mobile-safe lookup and restore behavior does not regress.
- Keep all automated quality and zero-vulnerability audit gates green across all three runtimes: `npm run typecheck`, `npm run lint`, `npm test` (including `i18n-audit.test.ts` and `storage-registry.test.ts`), `npm run secret-scan`, `npm run audit:prod`, `npm --prefix gpt-image-task-service run typecheck`, `npm --prefix gpt-image-task-service test`, `npm --prefix gpt-image-task-service audit --omit=dev --audit-level=high`, `npm run rust:test`, `npm run rust:clippy`, and `npm run rust:audit`.
- Prefer existing test helpers and existing abstractions over new one-off code.

## 9. Execution workflow rules

- Before changing code, inspect the current git status and recent context. If the user asks to checkpoint existing work first, commit that baseline before starting the new task.
- Break multi-part requests into explicit behavioral targets, then map each target to the owning modules, persisted data, UI surfaces, and documentation that may be affected.
- Before claiming completion, re-check the original user request and any referenced requirement documents against the final diff. Treat each requested behavior, acceptance criterion, runtime branch, documentation update, and verification item as either completed, partially completed, blocked, or not applicable.
- Reproduce or simulate the reported behavior when practical before and after the fix. For client-persisted state bugs, verify the actual storage state and the refreshed UI state, not only the in-memory interaction path.
- Keep the final diff scoped to the requested behavior. Review the diff before handoff for unrelated churn, accidental formatting-only edits, hard-coded visible copy, and missed runtime branches.
- For persisted data changes within Patch/Minor scope, include normalization or migration behavior and tests for legacy values, invalid values, and user-customized values that must be preserved; for Major Clean-Break schema upgrades, test legacy-schema detection, backup export, and clean initialization instead.
- For external navigation, iframe, clipboard, local-file, or desktop-sensitive behavior, route through the shared runtime helpers and verify that Web and Tauri expectations remain separated.
- After browser or dev-server verification, close any agent-started browser sessions and stop any agent-started dev servers unless the user explicitly asks to keep them running.
- In the handoff, report the commit status, verification commands, browser scenarios checked, and any checks that were intentionally skipped or not applicable.

## 10. Completion reporting rules

- Do not summarize a non-trivial task only as "done", "completed", or similar. The final handoff must include enough detail for the user or a later agent to audit the actual scope delivered without asking follow-up questions.
- Write the final handoff and persistent report in the user's primary language, unless the user explicitly requests another language. Translate section headings, table labels, and explanatory prose; preserve code identifiers, file paths, commands, API names, and exact requirement names when translating them would reduce clarity.
- Use a table or another clearly scannable structure for multi-part tasks. At minimum, cover: requested target, actual result, changed files or modules, verification status, unresolved gaps, problems encountered, solution applied, and recommended next steps.
- Mark the overall status honestly as `Completed`, `Partial`, or `Blocked`, or as a localized label paired with the canonical status such as `已完成 (Completed)`. Use `Partial` when any requested item or requirement acceptance criterion remains unfinished, even if other parts were completed. Use `Blocked` only when progress cannot continue without missing input, unavailable systems, or another external dependency.
- Every final handoff for a repository-changing task must mention the commit status, verification commands run, browser/device/theme scenarios checked when relevant, checks that were skipped with concrete reasons, and the persistent report path under `docs/agent-reports/` when required by §7 (or note that a report was omitted for a routine small fix).
- The persistent report must follow the structure documented in `docs/agent-reports/README.md`. It must avoid raw secrets, tokens, private URLs with credentials, and unrelated local-machine details.
