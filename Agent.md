# Agent.md · Mod-L10n 工程架构与协作手册

本文档面向参与 **Mod-L10n（MCJPG 模组自动汉化与资源广场）** 开发与维护的 AI Agent 和人类工程师，沉淀项目的核心设计不变量、代码地图、状态机与限额契约、版本陷阱以及变更验证清单。修改代码前请务必通读本手册。

---

## 1. 项目定位与核心不变量（Invariants）

以下 8 条约束是本系统的架构红线，任何重构或新增功能都不得破坏：

1. **单仓双进程严格解耦**
   - `apps/web` 只负责 SSR 资源广场、鉴权、查重、限额查询、预签名签发、多模组合并打包、进度查询与向 `pg-boss` **派发** `mod.parse` 任务；**禁止**在 Web 进程内启动 `boss.work()` 消费重任务或直接执行 AI 翻译。
   - `apps/worker` 是唯一执行解包、非模组拦截、内置中文提取、LLM 调用、兜底探索、资源包打包与 Cron 清理的进程。
2. **`packages/core` 必须保持纯函数零副作用（但仅限 Node 服务端）**
   - `packages/core` 严禁引入 `@mod-l10n/db`、`@mod-l10n/storage`、网络请求或环境变量读取。所有 Mod 解析、分类校验、内置中文检测、语言文件解析、提示词防注入、占位符校验、分片和 `.zip` 打包逻辑都必须是可脱离数据库/网络独立单测的纯函数。
   - **重要边界**：`packages/core/src/hash.ts` 依赖 `node:crypto`，因此浏览器端 Client Component 严禁导入 `@mod-l10n/core`；浏览器端需要复用的纯逻辑（如多模组合并兼容性分析 `analyzeClientMergeCompatibility`、UTC+8 限额工具）必须放在 `@mod-l10n/shared`。
3. **不可信二进制与文本输入安全基线**
   - **压缩包安全**：玩家上传的文件必须经过 [archive.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/archive.ts) 的 `safeSelectiveUnzip`（使用 **`fflate >= 0.8.4`**，规避 CVE-2026-142183），校验路径穿越（`..`、绝对路径、盘符、空字符）与 Zip Bomb（条目数、单文件上限、总解压体积、高压缩膨胀比，以及解压后实际字节数二次校验）。
   - **非模组拦截（绝不误入探索模式）**：所有上传包必须通过 [metadata.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/metadata.ts) 的 `classifyModArchive()` 判定。整合包（`modrinth.index.json` / CurseForge `manifest.json` + `overrides/`）、服务端插件（`plugin.yml` 等）、资源包/数据包（仅含 `pack.mcmeta` 无 `.class`/模组元数据）、光影包（`shaders/`）、普通 Java 依赖库 `.jar` 及无关 `.zip` 均在 `mod.parse` 直接以 `NOT_A_MOD_ARCHIVE` 失败终止，**严禁**降级到 `agent_fallback` 消耗 Token。无任何语言文件/嵌套 JAR/非标准本地化资源的纯前置库模组也直接以 `NO_LANG_FILES` 终止。
   - **提示词注入防护（双层）**：
     - 模组内词条属于不可信外部文本：常规翻译流程（`ToolLoopAgent`）**禁止**赋予文件系统写权限或外网访问权限；高级探索模式（`agent-fallback.ts`）必须在独立 `fs.mkdtemp` 临时目录中运行、结束后强制删除目录，并在调用外部沙箱命令时通过 `buildSanitizedSandboxEnv()` 剥离全部宿主机敏感环境变量（`DATABASE_URL`、`R2_SECRET_ACCESS_KEY`、`BETTER_AUTH_SECRET`、`CASDOOR_CLIENT_SECRET` 等）。
     - 用户上传时可选填写的自定义翻译说明（`userNotes` → `translation_tasks.user_prompt`）必须在 Web 入口与 Worker 翻译前**双次经过** [prompt-guard.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/prompt-guard.ts) 的 `sanitizeUserTranslationNotes()`（NFKC 规范化、剥离控制/双向字符/代码块围栏/尖括号、限制 300 字与 6 行、拦截中英文指令覆写/角色劫持/工具名注入），且只能以低权限纯数据块 `<untrusted_user_translation_notes>` 放进用户消息中，**绝不拼入 System Prompt**。
4. **有效内置中文直提（零 AI 消耗）**
   - [metadata.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/metadata.ts) 的 `evaluateExistingTargetTranslation()` 会在解包阶段检测模组内是否已包含有效的 `zh_cn.json` / `zh_CN.lang`（对照 `en_us` 可翻译词条覆盖率 ≥ 80% 且有效中文汉字占比 ≥ 50%，同时支持无 `en_us` 的原生中文模组，排除空文件、残缺草稿和直接复制英文的伪中文文件）。
   - 命中有效内置中文时，`mod.parse` 直接以 `mode: "builtin_extract"` 调用 `finalizeTranslationArtifact()` 提取原版中文并打包发布、`tokenUsed = 0`、**不消耗每日词条额度**，并向用户展示「已提取内置中文」提示。
5. **代码级翻译校验不可省略**
   - 绝对不要仅依赖 Prompt 保证翻译格式正确。所有 AI 翻译输出（包括常规流程与高级探索模式回收的文件）都必须通过 [placeholders.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/placeholders.ts) 的 `validateTranslationBatch()` 强校验：Key 集合严格一致 + 所有占位符/颜色码/转义符/富文本标签多重集合一致。
   - 校验失败时**只定向重试失败的少数 Key**（最多 2 轮），绝不重翻整批；仍失败则回退保留英文原文并记录 `qualityWarnings`，绝不生成损坏游戏显示的词条。
6. **两层去重（跨加载器/MC 版本/格式复用）+ 活跃任务并发锁 + 实时协作取消**
   - 层 1：`mod_versions.source_sha256` UNIQUE 约束，供 `/api/tasks/prepare` 实现浏览器端 SHA-256 秒传（不消耗限额）。
   - 层 2：`mod_versions` 表达式索引 `mod_versions_lower_mod_id_ver_only_idx (lower(mod_id), lower(btrim(mod_version)))`，供 `mod.parse` 在解包后按「同 ModID + 同模组版本 + 同目标语言」**跨加载器、跨 Minecraft 版本及跨 `.lang`/`.json` 格式**复用已有成品（同格式直接复用；跨 `.lang` ↔ `.json` 时通过 `evaluateCrossFormatKeyCompatibility()` 核对 R2 词条包 Key 覆盖率 ≥ 85% 才复用，防止异质大版本误撞车）。
   - 并发锁：`translation_tasks` 上的部分唯一索引 `translation_tasks_active_sha256_uidx`（覆盖所有 `ACTIVE_TASK_STATUSES`，不含 `cancelled`）。
   - 实时取消：用户调用 `POST /api/tasks/[id]/cancel` 将任务置为 `cancelled`；Worker 通过 [cancellation.ts](file:///d:/Data/Repositories/Mod-L10n/apps/worker/src/jobs/cancellation.ts) 的 `createTaskCancellationMonitor()`（1200ms 轮询数据库）将 `AbortSignal` 透传至 `LlmRateLimiter.schedule()`、`ToolLoopAgent.generate()` 及外部沙箱子进程，所有状态回写均带 `WHERE status <> 'cancelled'` 防止覆盖终态，并自动清理 `tmp/` 与 checkpoint。
7. **R2 分层存储与冷包秒级重打包**
   - `tmp/<taskId>.jar`：短期临时文件，任务完成/取消/不可重试失败/Cron 巡检时清理。
   - `langs/<artifactId>/<targetLang>.json`：永久留存结构化 `StoredLangBundle`（同时保存 `sourceNamespaces` 和 `namespaces`），支撑广场双语对照预览、冷包重打包以及多模组合并打包（`POST /api/artifacts/merge`）。
   - `packs/<artifactId>.zip`：可淘汰的默认下载缓存；当下载接口 [download/route.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/app/api/artifacts/%5Bid%5D/download/route.ts) 未指定 `mcVersion`（或与默认格式等价）时直接复用 `packs/` 缓存（过期则自动重建）；当用户指定不同目标 `?mcVersion=...` 时，由 `resolveArtifactPackDownload()` 直接从永久 `langs/` 毫秒级打包对应 MC 版本的 `pack.mcmeta` 与语言文件流式返回。
8. **访客隐私隔离、防 CDN 误缓存与东八区时间统一**
   - 未登录访客**严禁**查询或访问任何已登录用户的任务记录（`/tasks` 显示登录引导，`/api/tasks`、`/api/tasks/[id]`、`/api/tasks/[id]/stream`、`/api/quota` 均返回 `401`）；他人已结束/失败/取消的任务仅本人或管理员可见。
   - [proxy.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/proxy.ts) 对所有动态页面与 API 统一输出 `Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0`、`CDN-Cache-Control: no-store`、`Cloudflare-CDN-Cache-Control: no-store` 和 `Vary: Cookie`，防止 Cloudflare/反代缓存导致跨会话数据泄漏。
   - 全站时间展示统一使用 [datetime.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/lib/datetime.ts) 的 `formatDateTimeCN()`（锁定 `timeZone: "Asia/Shanghai"`、`hour12: false`），每日限额统计统一使用 `getStartOfDayUtc8()`（UTC+8 00:00 重置），且容器默认注入 `TZ=Asia/Shanghai`。

---

## 2. 代码地图

| 模块 | 关键文件 | 核心职责 |
| --- | --- | --- |
| `@mod-l10n/shared` | `packages/shared/src/{enums,schemas,env}.ts` | 枚举（`MOD_LOADERS`, `TASK_STATUSES` 含 `cancelled`, `TASK_MODES` 含 `builtin_extract`, `QUEUE_NAMES`, `ERROR_CODES`, `NON_RETRYABLE_ERROR_CODES`）、API 与队列 Zod 契约、惰性解析 `getEnv()`（含 `USER_DAILY_ENTRY_LIMIT`） |
| `@mod-l10n/shared` | `packages/shared/src/{quota,merge-compat,mod-group}.ts` | UTC+8 每日重置窗口计算 `getStartOfDayUtc8()` / `getNextResetAtUtc8()`、`UserQuotaSummary`；浏览器安全的多模组合并兼容性分析 `analyzeClientMergeCompatibility()`；模组名聚合键与路由编解码 `normalizeModGroupKey()` / `buildModGroupHref()` / `decodeModGroupSlug()` |
| `@mod-l10n/core` | `packages/core/src/archive.ts` | `safeSelectiveUnzip`、`assertSafeEntryPath`、`ArchiveSecurityError` |
| `@mod-l10n/core` | `packages/core/src/metadata.ts` | `parseModArchive`（多加载器元数据与 `MANIFEST.MF`：`parseJarManifestHeaders` 自动解析 Forge/NeoForge `${file.jarVersion}` / `@VERSION@` 到 `Implementation-Version`，并提供 `isReliableModVersion` 防止占位符版本误触发层 2 去重）、`classifyModArchive`（非模组 6 类精准拦截）、`evaluateExistingTargetTranslation`（有效内置中文检测）、自动判定 `needsAgentFallback`（覆盖 Fabric `META-INF/jars/` 与 Forge/NeoForge `META-INF/jarjar/`） |
| `@mod-l10n/core` | `packages/core/src/prompt-guard.ts` | `sanitizeUserTranslationNotes`（防提示词注入校验与清洗）、`formatUserNotesDataBlock` |
| `@mod-l10n/core` | `packages/core/src/lang.ts` | `.json`（兼容 UTF-8 BOM、JSONC `//` 与 `/* */` 注释及尾逗号，且不破坏字符串内 URL）与老版 `.lang` (`key=value`，兼容 `\uXXXX` Unicode 转义) 双向解析与序列化 |
| `@mod-l10n/core` | `packages/core/src/placeholders.ts` | 占位符/颜色码/富文本标签抽取、`shouldSkipTranslation`、`validateTranslationBatch` |
| `@mod-l10n/core` | `packages/core/src/chunker.ts` | `buildTranslationChunks`（按 Key 两段前缀聚类 + 条数与字符数双上限切块） |
| `@mod-l10n/core` | `packages/core/src/pack.ts` | `resolvePackFormat`（含 MC 26.1=84 / 26.2=88 / 26.3=97 / 26.4=104 与 `unknown` 按 `.lang` 兜底 1.12.2）、`resolvePackFormatRange`（解析版本范围生成 1.20.2–1.21.8 `supported_formats` 及跨 1.21.9 双协议字段、`max_format: [999, 0]`）、`resolveLangFileName`（1.7–1.10 `zh_CN.lang` / 1.11–1.12.2 小写 `zh_cn.lang` + 小写 namespace / 1.13+ `zh_cn.json`）、`buildResourcePackZip`、`analyzeMergeCompatibility`、`buildMergedResourcePackZip` |
| `@mod-l10n/db` | `packages/db/src/schema.ts` & `drizzle/0000_init.sql` | Better Auth 4 表 + 6 张业务表（含 `translation_tasks.user_prompt`）、全文/三元组/HNSW 向量索引、部分唯一索引 |
| `@mod-l10n/db` | `packages/db/src/glossary.ts` & `seed.ts` | `searchGlossaryHybrid`（精确匹配 + FTS/ILIKE + `pgvector` 余弦检索）与 MC 标准译名种子脚本 |
| `@mod-l10n/storage` | `packages/storage/src/{client,keys}.ts` | `R2StorageClient`、预签名 PUT/GET、对象读写与按时间清理前缀 |
| `@mod-l10n/translator` | `packages/translator/src/rate-limiter.ts` | `LlmRateLimiter`（`p-limit` 并发 + 滑窗 RPM/TPM 预算 + `AbortSignal` 取消支持）、`TaskCancelledError` |
| `@mod-l10n/translator` | `packages/translator/src/fast-pipeline.ts` | `runFastTranslationPipeline`（Vercel AI SDK `ToolLoopAgent`、`lookupGlossary`/`validateBatch`、`modGlossary` 一致性锚点、低权限用户补充说明隔离、实时取消与 Checkpoint 回调） |
| `@mod-l10n/translator` | `packages/translator/src/agent-fallback.ts` | `runAgentFallbackPipeline`（隔离目录、敏感环境变量清洗、外部沙箱命令钩子 + 内置只读探索 Agent + 嵌套 JAR 展开 + `AbortSignal` 中止） |
| `@mod-l10n/worker` | `apps/worker/src/index.ts` & `jobs/*.ts` | 4 条 `pg-boss` 队列调度、`cancellation.ts` 实时取消监控、`parse.ts`（非模组拦截 / 内置中文直提 / 每日词条限额校验）、`parse-worker-thread.ts`（>4MB 卸载 SHA-256）、`finalize-artifact.ts` 公共落库、优雅停机 |
| `@mod-l10n/web` | `apps/web/src/proxy.ts` & `src/lib/*` | Next.js 16 Proxy 安全头/防缓存/SSE 透传、Better Auth Casdoor OIDC（含每次登录自动同步姓名/邮箱/头像）、管理员守卫 `requireAdmin()` / `getCurrentUserWithRole()`、`quota.ts` 三维度配额统计、`datetime.ts` 东八区格式化、`ensureArtifactPackDownloadUrl` |
| `@mod-l10n/web` | `apps/web/src/app/**` & `src/components/*` | 资源广场 SSR（按模组名聚合分页 + `/mods/[...slug]` 按模组版本下载并自选目标游戏资源包版本 + `/artifacts/[id]` 单版本词条预览）、上传工作台（自定义翻译说明 + `QuotaPanel` 三合一额度提示）、任务列表与详情（实时取消、删除个人记录与 30 分钟无复用撤回窗口、内置中文提示）、全局多模组合并托盘（`PackBuilderContext`/`PackBuilderTray` + 兼容提示）、`/admin` 管理控制台（基于 `created_by_user_id` 绑定首次贡献人溯源、成品原地手动重翻 `action: "retranslate"`、一键重新索引与贡献人回填 `POST /api/admin/artifacts/reindex`）及 MCJPG 社区品牌文案与 `/logo.png` |

---

## 3. 核心状态机、队列与限额设计

### 任务状态流转 (`TaskStatus`)

```text
awaiting_upload ──(POST /api/tasks/[id]/confirm)──► queued_parse
                                                        │
                                                 (mod.parse Worker)
                                                        ▼
                                                     parsing
        ┌───────────────────┬───────────────────────────┼───────────────────────────┐
  (命中去重)         (有效内置中文)               (常规/异常分流)             (非模组/无词条/
        ▼                   ▼                           ▼                     超限额/安全错误)
 reused_artifact   mode=builtin_extract          queued_translate                 failed
                            │                           │
                            │             (fast 或 agent_fallback Worker)
                            │                           ▼
                            │                      translating  ──(用户实时取消)──► cancelled
                            │                           │ (每片写 translation_checkpoints)
                            └───────────────────────────▼
                                                    packaging
                                                        │ (上传 langs/ & packs/ + 清理 tmp/)
                                                        ▼
                                                    completed
```

> 任一活跃状态（`awaiting_upload` / `queued_parse` / `parsing` / `queued_translate` / `translating` / `packaging`）均可通过 `POST /api/tasks/[id]/cancel` 实时转入 `cancelled` 终态。

### `pg-boss` 队列隔离策略

| 队列名 | 默认并发环境变量 | 重试策略 | 说明 |
| --- | --- | --- | --- |
| `mod.parse` | `WORKER_PARSE_CONCURRENCY=4` | `retryLimit: 2`（指数退避） | 捕获 `NON_RETRYABLE_ERROR_CODES`（坏包、非模组 `NOT_A_MOD_ARCHIVE`、无语言文件 `NO_LANG_FILES`、Zip Bomb、路径穿越、超体积、超任务/词条限额、缺失上传、已取消）后直接落终态 `failed` 并清理 `tmp/` 且不抛出异常，避免死循环重试 |
| `mod.translate.fast` | `WORKER_FAST_CONCURRENCY=2` | `retryLimit: 3`（指数退避） | 共享进程内 `LlmRateLimiter`，重试时读取 `translation_checkpoints` 跳过已完成分片，支持实时取消 |
| `mod.translate.agent` | `WORKER_AGENT_CONCURRENCY=1` | `retryLimit: 1` | 仅限**确认是合法模组**且存在嵌套 JAR / 非标准本地化路径 / 损坏语言文件等可探索内容时触发；严格低并发 + `AGENT_FALLBACK_TIMEOUT_MS` 硬超时保护 |
| `system.cleanup` | `1`（Cron `0 3 * * *`） | — | 清理超期 `tmp/`、回收僵尸活跃任务、淘汰长期未下载的 `packs/`（置 `pack_r2_key = null`） |

### 三维度用户限额与计量规则（UTC+8 每日 00:00 重置）

| 限额项 | 环境变量（默认值） | 校验位置 | 计量口径 |
| --- | --- | --- | --- |
| **并发任务限额** | `USER_MAX_CONCURRENT_TASKS`（`3`） | `/api/tasks/prepare` | 当前用户处于 `ACTIVE_TASK_STATUSES` 的任务数 |
| **每日任务限额** | `USER_DAILY_TASK_LIMIT`（`20`） | `/api/tasks/prepare` | 仅统计今日 UTC+8 `00:00` 起**实际完成**（`status = 'completed'`）且非内置直提（`mode <> 'builtin_extract'`）的 AI 翻译任务（含已删除任务留存在 `user_daily_quota_ledger` 中的计数）；提交新任务时额外校验「今日已完成 + 当前进行中 ≥ 每日上限」即拒绝新提交，若进行中任务失败或取消则自动释放任务名额 |
| **每日词条限额** | `USER_DAILY_ENTRY_LIMIT`（`10000`） | `/api/tasks/prepare`（预检是否已耗尽） + `mod.parse`（解包获知实际词条数后二次校验） | 统计今日 UTC+8 `00:00` 起所有**实际已由 AI 翻译的词条数**（`SUM(progress_done)` + `user_daily_quota_ledger.deleted_translated_entries`），排除 `reused_artifact` 与 `mode = 'builtin_extract'`；**中途取消或删除任务前已经翻译的词条（含取消瞬间刚完成的分片）仍会计入词条限额以防刷量** |

三项限额通过 `GET /api/quota` 与 [quota-panel.tsx](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/components/quota-panel.tsx) 在 `/upload` 和 `/tasks` 统一展示。

---

## 4. 关键框架与平台版本要点（避坑指南）

1. **Next.js `16.5.3`（Turbopack + Standalone）**
   - Next.js 16 将旧版 `middleware.ts` 更名为 [src/proxy.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/proxy.ts)，导出函数名必须是 `proxy`，不要新建 `middleware.ts`。
   - App Router 页面与 API Route 的 `params` 与 `searchParams` 均为 `Promise`，必须 `await`。
   - Server Component **禁止**向 `"use client"` 组件传递函数 Props（例如 `<Pagination>` 在 SSR 下传可序列化的 `basePath` + `query`，仅在 CSR 下传 `onPageChange`）。
   - [next.config.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/next.config.ts) 配置了 `output: "standalone"` 和 `serverExternalPackages: ["pg", "pg-boss", "pino"]`。Monorepo 下构建产物启动入口位于 `apps/web/server.js`。
   - `docker-compose.yml` 统一使用 `PORT`（默认 `3000`）控制宿主机映射、容器监听与动态健康检查（不再使用 `WEB_PORT`）；`web` 容器开启了 `read_only: true`，必须保留 `/app/apps/web/.next/cache` 的 `tmpfs` 挂载。
2. **Better Auth `v1.7.31`（Casdoor OIDC + 登录自动同步）**
   - 服务端在 [auth.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/lib/auth.ts) 中使用 `genericOAuth` 注册 `providerId: "mcjpg-casdoor"`（带 `discoveryUrl`、`pkce: true`、`overrideUserInfo: true`、`mapProfileToUser`）以及 `account: { updateAccountOnSignIn: true }`，确保每次 SSO 登录按 `(providerId, accountId=sub)` 关联并自动同步最新 `name`、`email`、`image`、`emailVerified`，同时保持 `user.id` 永不变更。
   - **重要**：Better Auth `v1.7` 中客户端**不存在** `genericOAuthClient`，应直接调用 `authClient.signIn.social({ provider: "mcjpg-casdoor", callbackURL })`（见 [auth-client.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/lib/auth-client.ts)）。
3. **Vercel AI SDK `7.1`（`ai@7.1.18` + `@ai-sdk/openai@4.x`）**
   - 使用 `ToolLoopAgent`、`stepCountIs(5)` 和 `tool({ description, inputSchema, execute })`（注意是 `inputSchema` 而非旧版 `parameters`），并透传 `abortSignal` 支持实时取消。
   - Token 消耗字段使用 `res.totalUsage?.inputTokens` / `outputTokens` / `totalTokens`（兼容 `res.usage`）。
4. **Drizzle ORM `0.45.4` + `pgvector >= 0.8.7`**
   - 表索引定义使用新数组语法 `(table) => [index(...), uniqueIndex(...)]`。
   - 生产初始化直接执行 [0000_init.sql](file:///d:/Data/Repositories/Mod-L10n/packages/db/drizzle/0000_init.sql)（通过 `packages/db/src/migrate.ts`）；**如果修改了 `packages/db/src/schema.ts`，务必同步追加幂等 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 到 `0000_init.sql`**，确保 `db-init` 容器可反复安全执行。
   - `glossary_terms.embedding` 使用 `vector(1536)` 与 HNSW 余弦索引；若切换不同维度的 Embedding 模型，需同步调整 Schema 与 SQL 迁移中的维度。
5. **前端样式、动效与无障碍标准（Modern Web Guidance）**
   - 主题系统基于 `<meta name="color-scheme" content="light dark">` + 内联防 FOUC `<script>` + `:root { color-scheme: light dark }` + `:has(> head > meta[name="color-scheme"][content="dark|light"])` + `light-dark()`（带 `@media (prefers-color-scheme: dark)` 回退），色彩使用中性 Slate 表面 + 区分品牌蓝与成功/警告/危险语义色（`color-mix(in oklab, ...)`）。
   - 面向普通用户的页面文案应简洁直观，避免暴露内部工程术语（如队列名、SHA-256 细节、Token 技术指标等仅留在 `/admin`）。
   - 关键原生 UI 契约：搜索表单用 `<search>`；移动端导航抽屉用 `<dialog class="nav-drawer">` + CSS `scroll-snap` 滑动关闭；弹窗用 `<dialog class="modal-dialog">` + `overscroll-behavior: contain`；下拉框 `select.field-input` 使用 `appearance: none` + 右内边距 SVG 箭头回退并在 `@supports (appearance: base-select)` 渐进增强；页面与标签切换遵循 `@view-transition { navigation: auto }` + `template.tsx` + `prefers-reduced-motion`；进度与额度条使用原生 `<progress class="l10n-progress">` 配合 `--progress-bar-fill` 自定义属性与分离的 `-webkit-` / `-moz-` 伪元素规则。
6. **Cloudflare R2 + AWS SDK v3 预签名上传与回退**
   - `@aws-sdk/client-s3 >= 3.729` 默认启用 `requestChecksumCalculation: "WHEN_SUPPORTED"`，会在预签名 PUT URL 中注入 `x-amz-checksum-crc32=AAAAAA==` 导致浏览器直传 Cloudflare R2 失败。因此 [packages/storage/src/client.ts](file:///d:/Data/Repositories/Mod-L10n/packages/storage/src/client.ts) 必须保留 `requestChecksumCalculation: "WHEN_REQUIRED"` 与 `responseChecksumValidation: "WHEN_REQUIRED"`，且预签名 PUT 不签 `ContentLength`。
   - 前端上传优先走预签名直传 R2，失败时自动无缝降级为同源中转 `PUT /api/tasks/[id]/upload`；且 `/api/tasks/prepare` 命中历史 `awaiting_upload` 任务时会重新签发 `uploadUrl` 或自动确认入队，绝不直接跳转死任务。
7. **包管理与跨平台构建注意事项**
   - 根目录使用 `npm` workspaces（`"workspaces": ["apps/*", "packages/*"]`）且同时保留 `pnpm-workspace.yaml`，内部包依赖统一写 `"*"` 以同时兼容 `npm` 与 `pnpm`。
   - Windows 本地若遇到 PowerShell 策略拦截 `npm.ps1`，直接运行 `npm.cmd` / `npx.cmd`。
   - `Dockerfile.web` 与 `Dockerfile.worker` 在 Linux 容器内执行 `npm install --no-audit --no-fund`（而非直接依赖 Windows 生成的 lockfile + `--ignore-scripts`），确保 `@tailwindcss/oxide`、`lightningcss`、`@next/swc` 等对应架构（`linux/amd64` & `linux/arm64`）的原生 optionalDependencies 正确安装，并默认设置 `ENV TZ=Asia/Shanghai`。
   - `.github/workflows/docker-publish.yml` 使用 `docker/setup-qemu-action@v3` + `platforms: linux/amd64,linux/arm64` 构建双架构镜像（兼容公开和私有仓库）。
   - `Dockerfile.worker` 通过 `./node_modules/.bin/tsx apps/worker/src/index.ts` 启动，避免直接运行 `node dist/index.js` 时引用 `@mod-l10n/*` TS 源码入口出现无扩展名 ESM 解析问题。

---

## 5. 开发与变更检查清单

每次改动提交前，请按以下顺序确认：

1. **环境变量同步**：新增或修改配置项时，同步更新 `packages/shared/src/env.ts`、`.env.example`、`README.md` 与 `docker-compose.yml`（如有必要）。注意 `getEnv()` 在构建期会被 Next.js 评估，所有变量都必须提供安全默认值或惰性校验，不能导致无 `.env` 时 `npm run build` 失败。
2. **数据库迁移同步**：修改 `packages/db/src/schema.ts` 时，务必同步更新 `packages/db/drizzle/0000_init.sql` 并保持幂等，提醒部署时执行 `docker compose --profile init run --rm db-init`。
3. **领域逻辑单元测试**：修改 `packages/core`（解包安全策略、非模组分类、内置中文检测、提示词防注入、Mod 元数据、占位符正则、分片、MC 版本 `pack_format` 与合并打包）或 `packages/translator`（限速、取消、环境变量清洗）时，必须在对应 `*.test.ts` 中补充回归测试。
4. **完整校验三连**：
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

---

## 6. 预留扩展点（后续演进建议）

- **大规模标准术语库导入与向量化**：可在 `packages/db/src/` 新增 CLI 导入脚本，解析 CFPAOrg 或 Mojang 官方 `zh_cn.json` / `en_us.json` 对照表，批量生成 `EMBEDDING_MODEL` 向量写入 `glossary_terms.embedding`（注意遵守 CC BY-NC-SA 4.0 署名与非商业限制）。
- **独立沙箱容器（Pi SDK）集成**：`packages/translator/src/agent-fallback.ts` 已预留 `AGENT_SANDBOX_COMMAND` 钩子；后续可封装无外网的独立容器或 `@earendil-works/pi-coding-agent`（使用 `SessionManager.inMemory()` 并显式 `dispose()`），只挂载当前 `.jar` 与 `out/` 目录执行探索。
- **多 Worker 全球限速**：若 `worker` 横向扩展到多副本且共用同一个上游 API Key，可将 `LlmRateLimiter` 的滑窗计数下沉到 PostgreSQL 令牌桶表（或在各副本间按比例切分 `LLM_RPM_LIMIT` / `LLM_TPM_LIMIT`）。
- **多目标语言与社区校对**：数据库 `translation_artifacts` 与 `translation_tasks` 已按 `target_lang` 建联合唯一索引，后续扩展繁体中文（`zh_tw`）或其他语言、以及允许用户在线提交校对建议并生成新版本资源包，均无需破坏现有表结构。
