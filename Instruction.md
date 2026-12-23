模组自动翻译设计
1. 项目性质
本项目旨在通过玩家自主上传模组文件，后端自动抽取模组内的语言文件，通过 AI 工作流实现语言文件的汉化并自动打包为可被 Minecraft 加载的资源包文件供玩家下载使用；同时向外提供一个公开的资源广场供挑选已经完成的翻译成果

2. 实现原理
① 玩家上传模组 ② 后端解析 Mod 信息，如果命中已经提交的任务我们就直接返回之前的任务成果 ③ 确认需要新建任务后进入翻译阶段

翻译阶段：
① 使用固定流程对 Mod 文件的语言文件抽离，使用 Agent 参考 Minecraft 标准译名进行翻译，随后打包为资源包提供下载，完成本次任务，后端对本次任务的 Mod 元数据及生成的语言文件进行存档以便资源广场和之后提交的重复任务复用

对于无法通过固定工作流解析的文件进入高级 Agent 模式，由 Agent 自主探索完成

3. 基础设施
① 复用我们现有的 Postgres 数据库，R2 OSS 存储打包好的资源包和成品语言文件（需要定期清理机制），复用 MCJPG 通行证登录

② 需要实现一个完整的后台异步 Agent 任务，可以独立不互相干扰的运行多个任务

③ 完善的队列与限速机制：避免过多任务同时运行拖慢服务器，做好排队机制

④ Agent 与知识库：最好能用现成的框架比如 Vercel AI SDK，同时在翻译任务中向 LLM 提供 MC 标准译名的标准规范进行参考

（有待补充）

结合你要复用现有 **PostgreSQL**、**Cloudflare R2** 和 **MCJPG 通行证（Casdoor）** 的前提，再加上设计稿里倾向用 **Vercel AI SDK**，最省运维、类型也最统一的选择是 **全栈 TypeScript Monorepo（Next.js Web + 独立 Node Worker）**——不需要额外引入 Redis、独立向量库或重型编排平台。

### 推荐技术栈一览

| 层级 | 推荐选型（截至 2026 年 12 月参考版本） | 选型理由 & 贴合点 |
| --- | --- | --- |
| **前端 & 资源广场** | **Next.js `16.5.2` (Active LTS)** + React + **Tailwind CSS `v4.3`**（搭配 shadcn/ui 等组件库） | 公开资源广场需要 SSR/SEO 方便玩家搜模组名直达；Next.js 16 LTS 支持周期已延至 2028 年底（注意 16 版中原本的 `middleware` 命名已改为 `proxy`） |
| **认证对接** | **Better Auth `v1.7.31`**（`genericOAuth` 插件） | 内置 OIDC `discoveryUrl` 与默认开启的 PKCE，直接接入支持 OIDC 的 **Casdoor**（MCJPG 通行证）；自带 Drizzle 适配器，会话直接存进现有 Postgres |
| **后端 API** | Next.js Route Handlers（若需拆分独立轻量接口可配 **Hono `5.x`**） | 初期少一层网关部署；如果后续要把查重、广场查询等轻量接口放到 Cloudflare Workers，Hono `5.0.5` 这类 Web 标准框架会更容易迁移 |
| **数据库 & 术语检索** | 现有 **PostgreSQL（13+）** + **Drizzle ORM `0.45.4`** + **pgvector `0.8.7`** | 稳定分支先用 `0.45.4`（`v1.0.0-rc.6` 仍在预发布且含破坏性变更）；用 Postgres 全文检索 + pgvector 混合检索做 MC 标准译名库，免去单独维护向量库 |
| **队列 & 并发限速** | **pg-boss `12.43.0`**（需 Node `22.12+` 或 Bun） | 基于 Postgres `SKIP LOCKED` 实现，省掉部署 Redis；支持在 Drizzle 事务内原子入队，自带并发控制、限流、重试、死信队列与 Cron 定时任务 |
| **对象存储** | **Cloudflare R2** + S3 兼容 SDK + **Object Lifecycles** | 大体积 `.jar` 上传与资源包下载建议走预签名直传/直下，避免压垮应用服务器带宽；用 R2 对象生命周期规则按前缀定时过期清理临时文件与未完成分片上传 |
| **解包 & 打包** | **`fflate`（≥ `0.8.4`）**（或流式 ZIP 解析库） | 负责解压 `.jar` 提取语言文件与打包 `.zip` 资源包；务必避开 `<=0.8.3` 的 ZIP64 循环 DoS 漏洞（CVE-2026-142183） |
| **AI Agent 工作流** | **Vercel AI SDK `7.1`（`ai@7.1.15`）** + 轻量文件 Agent（兜底） | 固定流程用 `ToolLoopAgent` 控步数、查术语表与校验 JSON；固定流程失败的异常包再进独立隔离目录交给上轮提到的 Pi SDK 等轻量内核自主探索 |
| **部署架构** | Docker Compose（**Web 容器与 Worker 容器分离**） | 前台只做查广场、鉴权与派发任务；Worker 单独限制 CPU、内存和并发任务数，减少重任务拖慢主站的概率 |

---

### 落地时最容易踩坑的 4 个细节

* **不可信输入隔离与安全基线**：玩家上传的 `.jar` 属于不可信文件，解压前先校验文件大小与解压膨胀比（防 Zip Bomb）；一旦触发高级 Agent 探索模式，最好把执行目录放进无敏感环境变量、限网限权的临时沙箱容器里。数据库侧若启用向量检索，请确保 **pgvector ≥ `0.8.7`**（修复了 IVFFlat 索引构建的缓冲区溢出漏洞 CVE-2026-103484）。
* **多版本 Mod 与资源包格式兼容**：元数据提取需同时覆盖 Fabric（`fabric.mod.json`）、NeoForge（`META-INF/neoforge.mods.toml`）以及旧版 Forge 的元数据路径；生成资源包 `pack.mcmeta` 时，注意 Minecraft 自 **1.21.9** 起已改用 `min_format` / `max_format` 字段（后续 26.x 版本继续沿用），后端应根据 Mod 对应的目标游戏版本动态写入格式号，同时兼容旧版 `.lang` 和现代 `.json` 语言文件。
* **两层去重与 R2 前缀分层清理**：入队前先算文件 **SHA-256** 做精准文件去重，再建 `modid + mod_version + mc_version + loader` 的索引支持元数据复用。R2 桶建议按 `tmp/`（临时上传包）、`packs/`（打包好的 `.zip` 资源包）、`langs/`（成品语言 JSON）分前缀存放，只给 `tmp/` 和长期未下载的 `packs/` 配 Lifecycle 自动过期规则；体积很小的成品语言 JSON 可以长期留存，供广场展示和秒级重打包。
* **MC 标准译名库的数据许可**：如果打算导入社区开源仓库（如 **CFPAOrg/Minecraft-Mod-Language-Package**）作为标准译名与参考语料，留意其简体中文内容采用 **CC BY-NC-SA 4.0** 协议——只要项目保持非商业用途并做好署名与相同方式共享通常问题不大，若未来计划商业化或闭源就需要单独核查授权或换用其他来源。

---

在 Node.js（建议 **Node `22.12+` LTS**）下，最稳妥的设计思路是 **“单仓分进程”**：把对外 HTTP/SSR 服务（`web`）和重 IO/AI 异步任务（`worker`）拆成两个独立的 Node 进程，通过 **PostgreSQL（数据 + `pg-boss` 队列）** 和 **Cloudflare R2（文件）** 解耦，中间共享同一套 TypeScript 类型、校验逻辑和数据库 Schema。

这样既避免重任务阻塞主站事件循环，也方便以后把 Worker 单独扩容或迁到算力更强的机器上。

---

## 1. 架构拓扑与 Monorepo 目录划分

```text
浏览器 ──(预签名 URL 直传 .jar)────────────────────► Cloudflare R2 (tmp/)
  │                                                      │
  ▼                                                      ▼
[apps/web] (Next.js 16.5.2 + Better Auth/Casdoor)   [apps/worker] (纯 Node 进程)
  ├─ 资源广场 SSR / 搜索 / 任务进度 (SSE 或轮询)      ├─ pg-boss 消费者 (解析 / 翻译 / 探索 / 清理)
  ├─ 校验 SHA-256 & 查重                              ├─ fflate 解包 & 占位符校验 & 动态打包
  └─ 事务写入 task + boss.send() ──► [PostgreSQL] ◄──┼─ Vercel AI SDK ToolLoopAgent (常规翻译)
                                      (业务表 + 队列  └─ 隔离沙箱 / Pi SDK (异常包兜底探索)
                                       + pgvector)
                                                         │
                                     (成品 lang JSON & .zip 资源包)
                                                         ▼
                                                Cloudflare R2 (langs/ & packs/)

```

建议用 **pnpm workspaces**（需要构建缓存再加 Turborepo）组织目录：

```text
mod-translator/
├── apps/
│   ├── web/                  # Next.js：资源广场、上传引导、任务详情、MCJPG 通行证登录
│   └── worker/               # 独立 Node 进程：pg-boss Worker、任务调度、Cron 清理、优雅停机
├── packages/
│   ├── db/                   # Drizzle Schema、迁移脚本、pgvector 检索封装、连接池
│   ├── core/                 # 纯函数领域层：SHA-256、Mod 元数据提取、.lang/.json 解析、占位符保护、pack.mcmeta 生成
│   ├── storage/              # R2 S3 客户端、预签名上传/下载 URL 生成、前缀常量
│   ├── translator/           # AI 引擎：术语检索 Tool、Vercel AI SDK 常规流程、兜底 Agent 适配器
│   └── shared/               # 前后端共享 Zod Schema、任务状态枚举、错误码、环境变量校验
└── docker-compose.yml        # web + worker（+ 可选 sandbox 容器）

```

**边界原则**：`packages/core` 尽量写成无 DB/无网络副作用的纯函数包，这样无论是做单元测试、后续拆 CLI 工具，还是给高级 Agent 当脚本调用，都能直接复用。

---

## 2. 数据库模型与两层去重（Postgres + Drizzle `0.45.4`）

不需要上 Redis 或独立向量库，核心用 5 组表覆盖业务、去重、广场与术语库：

| 表名 | 关键字段与约束 | 作用说明 |
| --- | --- | --- |
| **`mods` / `mod_versions`** | `id`, `mod_id`, `loader` (`fabric`/`neoforge`/`forge`), `mod_version`, `mc_version`, `display_name`, `source_sha256`（UNIQUE）, `meta_json` | 模组档案库；对 `(loader, mod_id, mod_version, mc_version)` 建复合索引，支撑第二层复用 |
| **`translation_artifacts`** | `id`, `mod_version_id`, `target_lang` (`zh_cn`), `lang_r2_key`（长期保留）, `pack_r2_key`（可为空/过期重建）, `entry_count`, `glossary_version`, `quality_status`, `is_public` | 翻译成品与资源广场数据；`packs/` 过期后可按 `lang_r2_key` 秒级重新打包 |
| **`translation_tasks`** | `id`, `user_id`, `upload_sha256`, `tmp_r2_key`, `mod_version_id`, `artifact_id`, `status`, `mode` (`fast`/`agent_fallback`), `progress_done`, `progress_total`, `token_used`, `error_code`, `error_detail`, `attempt` | 单次用户提交的任务记录；维护状态机、进度、Token 消耗与失败排查 |
| **`glossary_terms`** | `id`, `source_text`, `target_text`, `context`, `domain` (`vanilla`/`mod_common`/`ui`), `embedding vector(...)` | MC 标准译名库；配全文/三元组索引 + `pgvector >= 0.8.7`（HNSW/IVFFlat）做混合检索 |
| **Auth 表（Better Auth）** | Better Auth Drizzle 适配器生成的用户/会话/账户表 | 对接 MCJPG 通行证（Casdoor OIDC），并给上传/建任务挂用户限额 |

**两层去重流程**：

1. **上传前秒传（SHA-256）**：前端先在浏览器用 Web Crypto 算 `.jar` 的 SHA-256，调 `POST /api/tasks/prepare`；如果命中 `mod_versions.source_sha256` 且已有成品 `translation_artifacts`，直接关联返回成品下载链接，连 R2 上传都可以跳过。
2. **解包后元数据复用**：文件哈希没命中（比如重打包或小改包）但解析出相同的 `(loader, mod_id, mod_version, mc_version)` 且已有可用成品时，直接标记 `reused_artifact` 并结束任务，避免重复烧 Token。
3. **并发去重锁**：同一时刻两个玩家上传同一个未完成的 Mod，可以通过 Postgres 唯一部分索引（例如对未完成状态的 `upload_sha256` 建索引）或 `pg-boss` 的去重键合并任务，防止重复跑两遍 Agent。

---

## 3. 队列拆分、并发隔离与限速设计（`pg-boss`）

单靠一个大队列很容易出现“一个卡死的异常包占满全部 Worker 槽位，拖慢普通小模组”。建议在 `pg-boss`（`12.43.0`）里按资源画像拆成 4 条队列：

| 队列名 | 典型耗时 | 建议并发策略 | 核心职责 |
| --- | --- | --- | --- |
| **`mod.parse`** | 1~5 秒 | 中高并发（按 CPU 核数） | 从 R2 拉取 `.jar`、安全解压、提取元数据、做第二层去重、分流至翻译或兜底队列 |
| **`mod.translate.fast`** | 10~90 秒 | 中低并发（受 LLM RPM/TPM 约束） | 常规 JSON/`.lang` 批量翻译、术语查询、占位符校验、打包与存档 |
| **`mod.translate.agent`** | 1~10 分钟 | **极低并发（1~2）** + 严格超时 | 固定解析器失败或格式异常的包，进独立沙箱/临时目录跑高级 Agent 探索 |
| **`system.cleanup`** | 数秒 | 单并发 Cron 调度 | 清理超时未完成的 `tmp/` 对象、清理失联的 `processing` 僵尸任务、按热度淘汰过期 `packs/` |

**多维限速建议**（避免单一维度漏防）：

* **用户侧（Web 层）**：按 `user_id` 限制每日新建任务数、同时进行中的任务数（如每人同时最多 2~3 个排队中/运行中），以及上传文件大小上限（如 100 MB）。
* **LLM 调用侧（Worker 进程内）**：`pg-boss` 控制的是“同时跑几个 Mod”，还要在 `packages/translator` 里包一层令牌桶 / 并发限制器（如 `p-limit` + 简易滑窗 TPM/RPM 计数器），避免一个包含 5,000 条词条的大模组并发打爆上游 API 速率限制。
* **重试与死信**：对上游 429/5xx 网络抖动做指数退避重试；对明确的解析损坏/超限/Zip Bomb 直接标记不可重试终态并落库 `error_code`，别让坏包反复进队列。

---

## 4. 核心流水线模块拆解

### 4.1 安全解包与 Mod 元数据解析（`packages/core`）

玩家上传的 `.jar` 属于不可信二进制输入，在调用 `fflate`（≥ `0.8.4`）解压时要加上硬护栏：

* **防御 Zip Bomb**：在流式/预读条目元数据时校验单文件大小、总解压字节数、条目总数以及膨胀压缩比（例如超过 100:1 或总解压超过阈值直接中止），并校验条目路径禁止 `../` 路径穿越。
* **多加载器元数据兼容**：按优先级扫描 `META-INF/neoforge.mods.toml`、`META-INF/mods.toml`（Forge）、`fabric.mod.json`、`quilt.mod.json`，提取 `mod_id`、版本号、声明的 MC 版本范围和图标；找不到元数据则降级记为未知模组或转入探索模式。
* **语言文件归一化**：同时识别 `assets/<namespace>/lang/*.json`（现代版本）与 `*.lang`（老版本 `key=value` 格式）。优先找 `en_us` 作为源语言；若存在嵌套 JAR（如 `META-INF/jars/` 里的 Fabric Jar-in-Jar），可以先记录清单，按需递归或交由高级模式决定是否展开。
* **注意主线程阻塞**：大包解压和哈希计算如果 CPU 耗时较长，可放进 Node 的 `worker_threads` 执行，防止卡住 `pg-boss` 心跳续租。

### 4.2 占位符保护与翻译校验器

大模型最常犯的错不是翻译生硬，而是改坏格式化占位符、颜色码或吞掉 JSON Key。**不要只靠 Prompt 约束，要用代码做前后双重卡口**：

1. **翻译前预处理**：识别并标记 Minecraft 常见控制符与占位符——如 `%s`、`%d`、`%1$s`、`§[0-9a-fk-or]`、`${var}`、`\n`、转义符以及部分模组自带的富文本标签（`<color=...>`、`$(item)` 等）。如果原词条只是纯占位符、符号或数字，直接跳过翻译原样保留。
2. **智能分片（Chunking）**：按 **条目数 + 估算 Token 双重上限** 切块（例如每批 50~100 条或约 2K~3K 源字符），尽量把前缀相同的 Key（如 `item.modid.*`、`block.modid.*`、`advancements.*`）分在同一批，能明显提升同一模组内译名一致性。
3. **翻译后强校验**：
* 输出 Key 集合必须与本批输入 Key 集合严格一致；
* 每条译文提取出的占位符/颜色码多重集合必须与原文一致；
* 只把**未通过校验的那几条 Key**打包进定向重试（通常 1~2 次），不要因为 1 条坏了就重翻整批 100 条；多次仍失败则回退保留英文并记入质检警告字段。



### 4.3 两阶段 Agent 编排（`packages/translator`）

* **阶段 A：固定工作流（`Vercel AI SDK` `ai@7.1.15` `ToolLoopAgent`）**
* 每批词条启动前，先在 **代码层预查一轮 `glossary_terms`**（精确匹配 + 词根/向量检索 Top-K 术语），直接注入 System/Context——这样比让模型每批都自己多调一次 Tool 更省 Token 也更稳。
* 把 `lookupGlossary`（按需补查冷门术语）和 `validateBatch`（校验本批输出 JSON 与占位符）作为 `tool()` 暴露给 `ToolLoopAgent`，配合小步数上限 `stopWhen: isStepCount(5)` 控制死循环风险。
* 顺带维护一份 **Mod 级临时术语表**（首轮提取出的高频专有名词/物品名），让后续分片翻译同一模组时保持前后统一。


* **阶段 B：高级探索模式（隔离沙箱 + 轻量文件 Agent）**
* 仅在 `mod.parse` 找不到标准语言文件、JSON 残缺无法修复、或存在非标准本地化目录（如脚本/Patchouli 手册）时触发。
* 给每个任务创建独立临时目录（`fs.mkdtemp`），并在执行环境里剥离数据库密码、R2 密钥、Casdoor 密钥等全部宿主机敏感环境变量——**生产环境建议通过独立无外网、低权限的临时容器或沙箱运行**（只挂载当前任务 `.jar` 和一个 `out/` 目录，通过代理端点或独立受限 API Key 调 LLM）。
* 如果采用 **Pi SDK**（`@earendil-works/pi-coding-agent`），记得显式使用内存会话 `createAgentSession({ sessionManager: SessionManager.inMemory() })`、结束后调用 `dispose()`，并隔离 `~/.pi/agent/auth.json` 默认读取行为。
* Agent 最终只需要往 `out/` 写入标准映射后的语言文件，**回收后必须再走一遍 4.2 的强校验器**，合格才打包入库。



### 4.4 动态打包与 `pack.mcmeta`

打包成玩家拖进 `resourcepacks/` 就能直接用的 `.zip`：

* 写入 `assets/<namespace>/lang/zh_cn.json`（老版本对应 `zh_cn.lang`），以及可选的 `pack.png`（复用提取的模组图标或默认项目图标）。
* 动态生成 `pack.mcmeta`：根据解析出的 `mc_version` 判断版本区间——**Minecraft `1.21.9` 及以上版本**按 `min_format` / `max_format` 字段写入，旧版本则回退写入对应的 `pack_format`（同时保留清晰的 `description` 标注模组名、版本号与机翻提示）。

---

## 5. R2 存储布局、进度同步与清理

* **R2 前缀分层**：
* `tmp/<taskId>.jar`：玩家上传的原始模组，配置 R2 Object Lifecycle（如 1~2 天自动过期，同时覆盖未完成分片上传）。
* `langs/<artifactId>/zh_cn.json`：成品语言 JSON，体积通常只有几十 KB，**长期保留**；既是资源广场预览/比对的数据源，也能在 `packs/` 被淘汰后秒级重打包。
* `packs/<artifactId>.zip`：打包好的资源包，可配置 Lifecycle（例如 30~90 天无需求后清理）或由 `system.cleanup` 按下载时间清理；用户点下载时若发现对象缺失，后端可实时或快速触发重打包重建。


* **预签名直传/直下**：上传和下载都由 `web` 签发短期有效的 R2 预签名 URL，大文件不经过 Node 应用服务器内存和带宽。
* **进度推送**：任务耗时在几十秒到几分钟，Node 端没必要为了进度条专门引 WebSocket 集群——初期用 **轻量轮询（每 2~3 秒）** 或基于 Postgres 的 **SSE（`ReadableStream`）** 读 `translation_tasks` 进度字段就够用；如果走 Cloudflare 代理，记得给 SSE 接口加上禁止缓冲的响应头并设合理心跳，防止连接超时中断。

---

## 6. Worker 核心骨架示例

下面是一段串起 `PgBoss` 调度、防雪崩并发、错误边界与优雅停机的最小参考骨架（具体 `pg-boss` v12 与 `ai@7.1` 的细粒度选项字段以你安装版本的 TS 类型定义为准）：

```ts
// apps/worker/src/index.ts
import { PgBoss } from 'pg-boss';
import { runParseJob } from './jobs/parse';
import { runFastTranslateJob } from './jobs/translate-fast';
import { runAgentFallbackJob } from './jobs/translate-agent';
import { runCleanupJob } from './jobs/cleanup';

const boss = new PgBoss({
  connectionString: process.env.DATABASE_URL!,
});

boss.on('error', (err) => {
  console.error('[pg-boss] error:', err);
});

async function main() {
  await boss.start();

  // 确保队列存在并按需配置重试/超时等策略（具体选项参照 pg-boss 12.x 类型定义）
  for (const name of ['mod.parse', 'mod.translate.fast', 'mod.translate.agent', 'system.cleanup']) {
    await boss.createQueue(name);
  }

  await boss.work('mod.parse', { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      await runParseJob(boss, job.data);
    }
  });

  await boss.work('mod.translate.fast', { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      await runFastTranslateJob(boss, job.data);
    }
  });

  // 高级探索模式保持低并发，避免压垮宿主机 CPU/内存
  await boss.work('mod.translate.agent', { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) {
      await runAgentFallbackJob(boss, job.data);
    }
  });

  await boss.work('system.cleanup', { batchSize: 1 }, async () => {
    await runCleanupJob();
  });

  await boss.schedule('system.cleanup', '0 3 * * *'); // 每天 03:00 兜底巡检

  const shutdown = async (signal: string) => {
    console.log(`[worker] received ${signal}, draining active jobs...`);
    await boss.stop({ graceful: true, timeout: 30_000 });
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[worker] fatal:', err);
  process.exit(1);
});

```

单任务执行体内部建议遵循“阶段性落库（Checkpoint）”模式：每完成一个分片就把进度和已翻结果写入临时表或内存/本地缓存并更新 `progress_done`，这样即便容器被重启或 LLM 中途报 502，重试时也不用从头烧一遍 Token。

---

## 7. 运行时与部署注意事项

* **容器资源隔离**：在 `docker-compose.yml` 里给 `web` 和 `worker` 分别设 `cpus` 与 `mem_limit`（比如 Worker 限制内存和开启 `read_only` 根文件系统，只挂载独立可写的 `/tmp`），并为 Node 显式设置 `--max-old-space-size`，减少大包解压导致 OOM 连带拖死主站的概率。
* **多 Worker 与锁**：由于 `pg-boss` 基于 Postgres `SKIP LOCKED`，后期任务量上来后直接把 `worker` 容器扩到多副本即可横向分担，不需要改业务代码；唯一要注意的是**LLM 全球限速**：多副本场景下可以把“按 RPM/TPM 计数”收口到 Postgres 简单令牌桶表，或者按副本均分预算。
* **结构化日志与成本记账**：用 `pino` 给每次任务绑定 `taskId` 和 `jobId` 输出 JSON 日志，并在 `translation_tasks` 里累计记录模型名、输入/输出 Token 数和耗时，方便后面评估哪个模型性价比高、排查异常模组为什么反复触发兜底 Agent。
* **提示词注入防护**：模组里的文本（尤其是描述、书本、物品名）本质上是外部不可信文本。固定流程严格把源文本放在数据字段里、不给 `ToolLoopAgent` 任何文件/网络写权限；高级模式则靠沙箱容器做物理边界隔离。

