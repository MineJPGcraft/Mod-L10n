# Agent.md · Mod-L10n 工程架构与协作手册

本文档面向参与 **Mod-L10n** 开发与维护的 AI Agent 和人类工程师，沉淀项目的核心设计不变量、代码地图、状态机契约、版本陷阱以及变更验证清单。修改代码前请务必通读本手册。

---

## 1. 项目定位与核心不变量（Invariants）

以下 6 条约束是本系统的架构红线，任何重构或新增功能都不得破坏：

1. **单仓双进程严格解耦**
   - `apps/web` 只负责 SSR 资源广场、鉴权、查重、预签名签发、进度查询与向 `pg-boss` **派发** `mod.parse` 任务；**禁止**在 Web 进程内启动 `boss.work()` 消费重任务或直接执行 AI 翻译。
   - `apps/worker` 是唯一执行解包、LLM 调用、兜底探索、资源包打包与 Cron 清理的进程。
2. **`packages/core` 必须保持纯函数零副作用**
   - `packages/core` 严禁引入 `@mod-l10n/db`、`@mod-l10n/storage`、网络请求或环境变量读取。所有 Mod 解析、语言文件解析、占位符校验、分片和 `.zip` 打包逻辑都必须是可脱离数据库/网络独立单测的纯函数。
3. **不可信二进制与文本输入安全基线**
   - 玩家上传的 `.jar` 必须经过 [archive.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/archive.ts) 的 `safeSelectiveUnzip`：使用 **`fflate >= 0.8.4`**（规避 CVE-2026-142183），同时校验路径穿越（`..`、绝对路径、盘符、空字符）与 Zip Bomb（条目数、单文件上限、总解压体积、高压缩膨胀比，以及解压后实际字节数二次校验）。
   - 模组内的词条属于不可信外部文本，存在提示词注入风险：常规翻译流程（`ToolLoopAgent`）**禁止**赋予文件系统写权限或外网访问权限；高级探索模式（`agent-fallback.ts`）必须在独立 `fs.mkdtemp` 临时目录中运行、结束后强制删除目录，并在调用外部沙箱命令时通过 `buildSanitizedSandboxEnv()` 剥离全部宿主机敏感环境变量（`DATABASE_URL`、`R2_SECRET_ACCESS_KEY`、`BETTER_AUTH_SECRET`、`CASDOOR_CLIENT_SECRET` 等）。
4. **代码级翻译校验不可省略**
   - 绝对不要仅依赖 Prompt 保证翻译格式正确。所有翻译输出（包括常规流程与高级探索模式回收的文件）都必须通过 [placeholders.ts](file:///d:/Data/Repositories/Mod-L10n/packages/core/src/placeholders.ts) 的 `validateTranslationBatch()` 强校验：Key 集合严格一致 + 所有占位符/颜色码/转义符/富文本标签多重集合一致。
   - 校验失败时**只定向重试失败的少数 Key**（最多 2 轮），绝不重翻整批；仍失败则回退保留英文原文并记录 `qualityWarnings`，绝不生成损坏游戏显示的词条。
5. **两层去重 + 活跃任务并发锁**
   - 层 1：`mod_versions.source_sha256` UNIQUE 约束，供 `/api/tasks/prepare` 实现浏览器端 SHA-256 秒传。
   - 层 2：`mod_versions` 复合索引 `(loader, mod_id, mod_version, mc_version)`，供 `mod.parse` 在解包后复用元数据相同的已有成品。
   - 并发锁：`translation_tasks` 上的部分唯一索引 `translation_tasks_active_sha256_uidx`（覆盖所有活跃状态），避免同一文件被并发翻译多次。
6. **R2 分层存储与冷包秒级重打包**
   - `tmp/<taskId>.jar`：短期临时文件，任务完成/不可重试失败/Cron 巡检时清理。
   - `langs/<artifactId>/<targetLang>.json`：永久留存结构化 `StoredLangBundle`（同时保存 `sourceNamespaces` 和 `namespaces`），支撑广场双语对照预览与冷包重打包。
   - `packs/<artifactId>.zip`：可淘汰的下载缓存；当下载接口 [download/route.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/app/api/artifacts/%5Bid%5D/download/route.ts) 发现 `packR2Key` 为空或对象已过期时，自动调用 `ensureArtifactPackDownloadUrl()` 从 `langs/` 实时重打包回传。

---

## 2. 代码地图

| 模块 | 关键文件 | 核心职责 |
| --- | --- | --- |
| `@mod-l10n/shared` | `packages/shared/src/{enums,schemas,env}.ts` | 枚举（`MOD_LOADERS`, `TASK_STATUSES`, `QUEUE_NAMES`, `ERROR_CODES`, `NON_RETRYABLE_ERROR_CODES`）、API 与队列 Zod 契约、惰性解析 `getEnv()` |
| `@mod-l10n/core` | `packages/core/src/archive.ts` | `safeSelectiveUnzip`、`assertSafeEntryPath`、`ArchiveSecurityError` |
| `@mod-l10n/core` | `packages/core/src/metadata.ts` | `parseModArchive`（按 `neoforge.mods.toml` → `mods.toml` → `fabric.mod.json` → `quilt.mod.json` → `mcmod.info` 优先级解析）、图标与语言文件提取、自动判断是否需要 `needsAgentFallback` |
| `@mod-l10n/core` | `packages/core/src/lang.ts` | `.json`（兼容 UTF-8 BOM 与尾逗号）与老版 `.lang` (`key=value`) 双向解析与序列化 |
| `@mod-l10n/core` | `packages/core/src/placeholders.ts` | 占位符/颜色码/富文本标签抽取、`shouldSkipTranslation`、`validateTranslationBatch` |
| `@mod-l10n/core` | `packages/core/src/chunker.ts` | `buildTranslationChunks`（按 Key 两段前缀聚类 + 条数与字符数双上限切块） |
| `@mod-l10n/core` | `packages/core/src/pack.ts` | `resolvePackFormat`、`generatePackMcmeta`（MC 1.21.9+ / 26.x 用 `min_format`/`max_format`，旧版用 `pack_format`）、`buildResourcePackZip` |
| `@mod-l10n/db` | `packages/db/src/schema.ts` & `drizzle/0000_init.sql` | Better Auth 4 表 + 6 张业务表、全文/三元组/HNSW 向量索引、部分唯一索引 |
| `@mod-l10n/db` | `packages/db/src/glossary.ts` & `seed.ts` | `searchGlossaryHybrid`（精确匹配 + FTS/ILIKE + `pgvector` 余弦检索）与 MC 标准译名种子脚本 |
| `@mod-l10n/storage` | `packages/storage/src/{client,keys}.ts` | `R2StorageClient`、预签名 PUT/GET、对象读写与按时间清理前缀 |
| `@mod-l10n/translator` | `packages/translator/src/rate-limiter.ts` | `LlmRateLimiter`（`p-limit` 并发 + 滑窗 RPM/TPM 预算） |
| `@mod-l10n/translator` | `packages/translator/src/fast-pipeline.ts` | `runFastTranslationPipeline`（Vercel AI SDK `ToolLoopAgent`、`lookupGlossary`/`validateBatch` 工具、`modGlossary` 一致性锚点、Checkpoint 回调） |
| `@mod-l10n/translator` | `packages/translator/src/agent-fallback.ts` | `runAgentFallbackPipeline`（隔离目录、敏感环境变量清洗、外部沙箱命令钩子 + 内置只读探索 Agent + 嵌套 JAR 展开） |
| `@mod-l10n/worker` | `apps/worker/src/index.ts` & `jobs/*.ts` | 4 条 `pg-boss` 队列调度、`parse-worker-thread.ts`（>4MB 卸载 SHA-256 到 `worker_threads`）、`finalize-artifact.ts` 公共落库、优雅停机 |
| `@mod-l10n/web` | `apps/web/src/proxy.ts` & `src/lib/*` | Next.js 16 Proxy 安全头与 SSE 防缓冲、Better Auth Casdoor OIDC、管理员权限守卫 `requireAdmin()` / `getCurrentUserWithRole()`（支持 `ADMIN_EMAILS` 自动提权与封禁校验）、轻量 `PgBoss` 生产者、`ensureArtifactPackDownloadUrl` |
| `@mod-l10n/web` | `apps/web/src/app/**` & `src/components/*` | 资源广场 SSR、上传工作台、SSE 进度监控、响应式双语对照表、`/admin` 管理控制台（成品/任务/术语库/用户权限）与全套 API Route Handlers |

---

## 3. 核心状态机与队列设计

### 任务状态流转 (`TaskStatus`)

```text
awaiting_upload ──(POST /api/tasks/[id]/confirm)──► queued_parse
                                                        │
                                                 (mod.parse Worker)
                                                        ▼
                                                     parsing
                                       ┌────────────────┼────────────────┐
                            (命中去重) │      (常规/异常分流)             │ (不可重试安全错误)
                                       ▼                ▼                ▼
                              reused_artifact    queued_translate     failed
                                                        │
                                         (fast 或 agent_fallback Worker)
                                                        ▼
                                                   translating
                                                        │ (每片写 translation_checkpoints)
                                                        ▼
                                                    packaging
                                                        │ (上传 langs/ & packs/ + 清理 tmp/)
                                                        ▼
                                                    completed
```

### `pg-boss` 队列隔离策略

| 队列名 | 默认并发环境变量 | 重试策略 | 说明 |
| --- | --- | --- | --- |
| `mod.parse` | `WORKER_PARSE_CONCURRENCY=4` | `retryLimit: 2`（指数退避） | 捕获 `NON_RETRYABLE_ERROR_CODES`（坏包、Zip Bomb、路径穿越、超限、缺失上传）后直接落终态 `failed` 且不抛出异常，避免坏包死循环重试 |
| `mod.translate.fast` | `WORKER_FAST_CONCURRENCY=2` | `retryLimit: 3`（指数退避） | 共享进程内 `LlmRateLimiter`，重试时读取 `translation_checkpoints` 跳过已完成分片 |
| `mod.translate.agent` | `WORKER_AGENT_CONCURRENCY=1` | `retryLimit: 1` | 严格低并发 + `AGENT_FALLBACK_TIMEOUT_MS` 硬超时保护 |
| `system.cleanup` | `1`（Cron `0 3 * * *`） | — | 清理超期 `tmp/`、回收僵尸活跃任务、淘汰长期未下载的 `packs/`（置 `pack_r2_key = null`） |

---

## 4. 关键框架与平台版本要点（避坑指南）

1. **Next.js `16.5.3`（Turbopack + Standalone）**
   - Next.js 16 将旧版 `middleware.ts` 更名为 [src/proxy.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/proxy.ts)，导出函数名必须是 `proxy`，不要新建 `middleware.ts`。
   - App Router 页面与 API Route 的 `params` 与 `searchParams` 均为 `Promise`，必须 `await`。
   - [next.config.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/next.config.ts) 配置了 `output: "standalone"` 和 `serverExternalPackages: ["pg", "pg-boss", "pino"]`。Monorepo 下构建产物启动入口位于 `apps/web/server.js`。
   - `docker-compose.yml` 为 `web` 容器开启了 `read_only: true`，因此必须保留 `/app/apps/web/.next/cache` 的 `tmpfs` 挂载，否则运行时写入缓存会报 `EROFS`。
2. **Better Auth `v1.7.31`（Casdoor OIDC）**
   - 服务端使用 `better-auth/plugins` 中的 `genericOAuth` 注册 `providerId: "mcjpg-casdoor"`（带 `discoveryUrl` 与 `pkce: true`）。
   - **重要**：在 Better Auth `v1.7` 中，`genericOAuth` 注册的 provider 会直接挂载到核心 social endpoints，客户端**不再存在** `genericOAuthClient`，应直接调用 `authClient.signIn.social({ provider: "mcjpg-casdoor", callbackURL })`（见 [auth-client.ts](file:///d:/Data/Repositories/Mod-L10n/apps/web/src/lib/auth-client.ts)）。
3. **Vercel AI SDK `7.1`（`ai@7.1.18` + `@ai-sdk/openai@4.x`）**
   - 使用 `ToolLoopAgent`、`stepCountIs(5)` 和 `tool({ description, inputSchema, execute })`（注意是 `inputSchema` 而非旧版 `parameters`）。
   - Token 消耗字段使用 `res.totalUsage?.inputTokens` / `outputTokens` / `totalTokens`（兼容 `res.usage`）。
4. **Drizzle ORM `0.45.4` + `pgvector >= 0.8.7`**
   - 表索引定义使用新数组语法 `(table) => [index(...), uniqueIndex(...)]`。
   - 目前生产初始化直接执行 [0000_init.sql](file:///d:/Data/Repositories/Mod-L10n/packages/db/drizzle/0000_init.sql)（通过 `packages/db/src/migrate.ts`）；**如果修改了 `packages/db/src/schema.ts`，务必同步更新迁移 SQL**，确保 `db-init` 容器保持幂等。
   - `glossary_terms.embedding` 使用 `vector(1536)` 与 HNSW 余弦索引；若切换不同维度的 Embedding 模型，需同步调整 Schema 与 SQL 迁移中的维度。
5. **前端样式与无障碍标准（Modern Web Guidance）**
   - 主题系统基于 `<meta name="color-scheme" content="light dark">` + 内联防 FOUC `<script>` + `:root { color-scheme: light dark }` + `:has(> head > meta[name="color-scheme"][content="dark|light"])` + `light-dark()`（带 `@media (prefers-color-scheme: dark)` 回退）。切回与 OS 一致的模式时会删除 `localStorage["color-scheme"]`，不要改成永远写入 `.dark` class。
   - 搜索表单使用 `<search>`，移动端菜单使用原生 `popover="auto"`，词条对照表使用语义化 `<table>` + `tabindex="0" role="region"` + `@container (width < 640px)` 堆叠布局，动态反馈使用 `role="status"` / `role="alert"` 与原生 `<progress>`。
6. **Cloudflare R2 + AWS SDK v3 预签名上传与回退**
   - `@aws-sdk/client-s3 >= 3.729` 默认启用 `requestChecksumCalculation: "WHEN_SUPPORTED"`，会在预签名 PUT URL 中注入 `x-amz-checksum-crc32=AAAAAA==` 导致浏览器直传 Cloudflare R2 失败。因此 [packages/storage/src/client.ts](file:///d:/Data/Repositories/Mod-L10n/packages/storage/src/client.ts) 必须保留 `requestChecksumCalculation: "WHEN_REQUIRED"` 与 `responseChecksumValidation: "WHEN_REQUIRED"`，且预签名 PUT 不签 `ContentLength`。
   - 前端上传优先走预签名直传 R2，失败时自动无缝降级为同源中转 `PUT /api/tasks/[id]/upload`；且 `/api/tasks/prepare` 命中历史 `awaiting_upload` 任务时会重新签发 `uploadUrl` 或自动确认入队，绝不直接跳转死任务。
7. **包管理与跨平台构建注意事项**
   - 根目录使用 `npm` workspaces（`"workspaces": ["apps/*", "packages/*"]`）且同时保留 `pnpm-workspace.yaml`，内部包依赖统一写 `"*"` 以同时兼容 `npm` 与 `pnpm`。
   - Windows 本地若遇到 PowerShell 策略拦截 `npm.ps1`，直接运行 `npm.cmd` / `npx.cmd`。
   - `Dockerfile.web` 与 `Dockerfile.worker` 在 Linux 容器内执行 `npm install --no-audit --no-fund`（而非直接依赖 Windows 生成的 lockfile + `--ignore-scripts`），确保 `@tailwindcss/oxide`、`lightningcss`、`@next/swc` 等对应架构（`linux/amd64` & `linux/arm64`）的原生 optionalDependencies 正确安装。
   - `.github/workflows/docker-publish.yml` 使用 `docker/setup-qemu-action@v3` + `platforms: linux/amd64,linux/arm64` 构建双架构镜像（兼容公开和私有仓库）；如果仓库为公开仓库且希望进一步缩短 ARM64 构建耗时，可升级为 `ubuntu-latest` + `ubuntu-24.04-arm` 原生并行构建并合并 manifest。
   - `Dockerfile.worker` 通过 `./node_modules/.bin/tsx apps/worker/src/index.ts` 启动，避免直接运行 `node dist/index.js` 时引用 `@mod-l10n/*` TS 源码入口出现无扩展名 ESM 解析问题。

---

## 5. 开发与变更检查清单

每次改动提交前，请按以下顺序确认：

1. **环境变量同步**：新增或修改配置项时，同步更新 `packages/shared/src/env.ts`、`.env.example` 与 `README.md`。注意 `getEnv()` 在构建期会被 Next.js 评估，所有变量都必须提供安全默认值或惰性校验，不能导致无 `.env` 时 `npm run build` 失败。
2. **领域逻辑单元测试**：修改 `packages/core`（解包安全策略、Mod 元数据、占位符正则、分片、MC 版本 `pack_format` 映射）或 `packages/translator`（限速、环境变量清洗）时，必须在对应 `*.test.ts` 中补充回归测试。
3. **完整校验三连**：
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
