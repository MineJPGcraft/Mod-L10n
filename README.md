# Mod-L10n · Minecraft 模组自动汉化与资源广场

**Mod-L10n** 是一个面向 Minecraft 玩家的模组自动本地化平台与公开汉化资源广场。

玩家只需上传任意 Fabric / NeoForge / Forge / Quilt 模组 `.jar` 文件，系统即可自动安全解包、抽取语言文件，结合 **Minecraft 官方及社区标准译名词库** 由 AI 工作流自动汉化并进行代码级占位符强校验，最终动态打包成可直接拖入 `resourcepacks/` 加载的简体中文资源包（`.zip`），同时自动沉淀至公开资源广场供社区搜索、中英对照预览与秒级复用下载。

---

## 核心特性

- **两层智能去重 & 浏览器端秒传**
  - **第一层（SHA-256 秒传）**：上传前浏览器使用 Web Crypto API 计算 `.jar` 的 SHA-256，命中已有成品时直接返回下载链接，连文件上传都无需触发。
  - **第二层（元数据复用）**：即使文件被重新打包，解包后若命中相同的 `(loader, mod_id, mod_version, mc_version)` 也会自动复用已有成品，避免重复消耗 Token。
  - **并发去重锁**：同一时刻多人上传同一个新模组会自动合并到同一个后台任务，不重复执行翻译。
- **隔离的异步任务流水线（零 Redis 运维）**
  - 基于现有 **PostgreSQL + `pg-boss`** 实现 4 条资源画像隔离的队列：`mod.parse`（解析查重）、`mod.translate.fast`（常规极速翻译）、`mod.translate.agent`（低并发异常包兜底探索）、`system.cleanup`（定时巡检清理）。
  - 支持 **Checkpoint 阶段性落库**：按分片持久化已翻译内容，任务因上游 API 波动或容器重启重试时可断点续传。
- **AI 翻译 + 代码级强校验双保险**
  - 使用 **Vercel AI SDK `ToolLoopAgent`**，在每批翻译前于代码层预查 PostgreSQL 全文 + `pgvector` 混合术语库，同时维护 **Mod 级临时术语表** 保持同一模组译名一致。
  - 逐条校验 JSON Key 完整性及 `%s`、`%1$s`、`§` 颜色码、`${var}`、`$(macro)`、`\n`、富文本标签多重集合；仅对未通过校验的少数词条进行定向重试。
  - 常规解析器无法处理的嵌套 JAR（Jar-in-Jar）、损坏 JSON 或非标准目录模组，自动分流至**隔离临时目录的高级探索模式**（可外接独立沙箱容器）。
- **全版本 Minecraft 资源包兼容**
  - 自动兼容 `.json`（1.13+）与老版本 `.lang`（1.7–1.12.2）。
  - 动态生成 `pack.mcmeta`：**Minecraft `1.21.9+` 与 `26.x`** 自动写入 `min_format` / `max_format`，旧版本自动映射对应 `pack_format`。
- **Cloudflare R2 分层存储与冷包秒级重打包**
  - 浏览器通过预签名 URL 直传/直下 R2，大文件不经过应用服务器带宽。
  - R2 按 `tmp/`（临时上传包）、`langs/`（极小体积的成品双语 JSON，长期保留）、`packs/`（打包好的 `.zip` 资源包，冷数据可淘汰）分层存储；用户下载已淘汰的冷包时，后端自动从 `langs/` 秒级重打包回写并返回下载链接。
- **MCJPG 通行证（Casdoor OIDC）登录 & 多维限速**
  - 内置 Better Auth `genericOAuth`（开启 PKCE）对接 Casdoor OIDC，支持按用户限制并发任务数、每日任务配额与单文件体积上限；Worker 进程内配合滑窗 RPM/TPM 限速器保护上游 LLM API。

---

## 系统架构

```text
浏览器 ──(SHA-256 秒传检测 / 预签名 PUT 直传 .jar)──────► Cloudflare R2 (tmp/)
  │                                                           │
  ▼                                                           ▼
[apps/web] Next.js 16 (SSR + API + Better Auth)       [apps/worker] 独立 Node 进程
  ├─ 公开资源广场 SSR / 搜索 / 词条中英对照预览          ├─ pg-boss 4 队列隔离消费
  ├─ 上传预检、配额限流与预签名签发                      ├─ fflate 安全解包 & worker_threads
  ├─ SSE 实时任务进度流 (/api/tasks/[id]/stream)         ├─ Vercel AI SDK ToolLoopAgent 常规翻译
  └─ 入队 mod.parse ──────────► [PostgreSQL] ◄───────────┼─ 隔离目录 / 沙箱高级探索兜底
                                (业务表 + pg-boss        └─ 每日 03:00 Cron 巡检清理
                                 + pgvector 术语库)           │
                                                              ▼ (成品双语 JSON & .zip 资源包)
                                                       Cloudflare R2 (langs/ & packs/)
```

### Monorepo 目录结构

```text
Mod-L10n/
├── apps/
│   ├── web/                  # Next.js 16 前台与 API：资源广场、上传工作台、SSE 进度、Casdoor 登录
│   └── worker/               # 独立 Node Worker：pg-boss 消费者、解析/翻译/探索/清理任务、优雅停机
├── packages/
│   ├── shared/               # 共享 Zod Schema、任务状态机枚举、错误码、环境变量校验
│   ├── core/                 # 纯函数领域层：SHA-256、安全解包、多加载器元数据、占位符校验、打包
│   ├── db/                   # Drizzle ORM Schema、SQL 迁移、pgvector 混合术语检索与标准译名种子
│   ├── storage/              # Cloudflare R2 S3 客户端、预签名 URL、前缀常量与批量清理
│   └── translator/           # Vercel AI SDK 翻译管线、滑窗 RPM/TPM 限速器、隔离探索适配器
├── .github/workflows/        # CI 验证与 GHCR Docker 镜像自动构建发布工作流
├── Dockerfile.web            # Web 容器多阶段构建
├── Dockerfile.worker         # Worker 容器多阶段构建（含迁移与种子脚本）
├── docker-compose.yml        # 生产直拉 GHCR 镜像编排（含一次性 db-init 与可选 local-db）
└── docker-compose.build.yml  # 本地源码构建覆写配置
```

---

## 技术栈一览

| 层级 | 技术选型 | 说明 |
| --- | --- | --- |
| **Web 与资源广场** | Next.js `16.5` + React `19` + Tailwind CSS `v4.3` | SSR/SEO 广场、App Router、`proxy.ts` 安全头与 SSE 透传 |
| **认证对接** | Better Auth `v1.7` (`genericOAuth` + PKCE) | 对接 Casdoor OIDC（MCJPG 通行证），会话存 Postgres |
| **数据库与术语检索** | PostgreSQL `13+` + Drizzle ORM `0.45` + `pgvector >= 0.8.7` | 业务数据、两层去重、全文/三元组 + 向量混合检索 |
| **异步队列与定时任务** | `pg-boss` `12.43` | 基于 Postgres `SKIP LOCKED`，零 Redis 依赖 |
| **对象存储** | Cloudflare R2 (`@aws-sdk/client-s3`) | 预签名直传/直下、`tmp/` `langs/` `packs/` 分层管理 |
| **解包与打包** | `fflate >= 0.8.4` + `smol-toml` | 安全解压（规避 CVE-2026-142183）与动态资源包打包 |
| **AI 工作流** | Vercel AI SDK `7.1` (`ToolLoopAgent`) + `@ai-sdk/openai` | 兼容 OpenAI / DeepSeek / OpenRouter / Gemini 兼容端点 |
| **日志与测试** | `pino` + `vitest` | 结构化 JSON 任务日志与领域层单元测试 |

---

## 部署前基础设施准备

在上线前，请准备好以下 4 项基础设施（均可复用已有服务）：

### 1. PostgreSQL 数据库（13+）

需要开启 `pgcrypto`、`vector`（**要求 `pgvector >= 0.8.7`**，修复了 IVFFlat 索引缓冲区溢出漏洞 CVE-2026-103484）和 `pg_trgm` 扩展。项目自带的 `db-init` 迁移脚本会自动执行 `CREATE EXTENSION IF NOT EXISTS`，但数据库账号需具备建扩展权限（或由管理员预先创建）。

### 2. Cloudflare R2 对象存储

1. 在 Cloudflare 控制台创建一个 R2 存储桶（例如 `mod-l10n`），并创建具备该桶读写权限的 **R2 API Token**（获取 `Access Key ID`、`Secret Access Key` 和 S3 端点 `https://<account-id>.r2.cloudflarestorage.com`）。
2. **配置 R2 CORS 策略（必须）**：因为浏览器会使用预签名 `PUT` 直传 `.jar` 到 R2，请在桶设置 → **CORS Policy** 中添加（将 `AllowedOrigins` 替换为你的正式域名）：
   ```json
   [
     {
       "AllowedOrigins": ["https://l10n.example.com", "http://localhost:3000"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["Content-Type", "Content-Length"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. **配置 R2 Object Lifecycle 规则（推荐）**：
   - 规则 1（临时上传清理）：前缀 `tmp/` → 对象创建 **2 天**后自动过期删除，同时开启**中止未完成的分片上传（1 天）**。
   - 规则 2（冷资源包清理，可选）：前缀 `packs/` → 对象创建 **60 天**后自动删除（`langs/` **不要设置过期**，用户再次下载时后端会自动从 `langs/` 秒级重打包）。

### 3. MCJPG 通行证（Casdoor OIDC）

1. 在 Casdoor 控制台新建应用（Application），获取 `Client ID` 和 `Client Secret`。
2. 配置回调地址（Redirect URL）：
   ```text
   https://<你的域名>/api/auth/callback/mcjpg-casdoor
   ```
   本地开发时额外添加 `http://localhost:3000/api/auth/callback/mcjpg-casdoor`。
3. 确认 OIDC 发现地址，通常为 `https://<casdoor-host>/.well-known/openid-configuration`。
4. 如果初期仅内测不想接 Casdoor，可在 `.env` 中留空 `CASDOOR_*` 并设置 `ALLOW_ANONYMOUS_UPLOAD=true`。

### 4. LLM API（OpenAI 兼容接口）

支持任何兼容 OpenAI Chat Completions 的服务商（OpenAI、DeepSeek、OpenRouter、自建网关等），配置 `LLM_BASE_URL`、`LLM_API_KEY` 和 `LLM_MODEL` 即可。

---

## 环境变量说明

完整模板见 [.env.example](file:///d:/Data/Repositories/Mod-L10n/.env.example)。

| 变量名 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `IMAGE_OWNER` | 否 | `minejpgcraft` | GHCR 镜像命名空间（小写 GitHub 组织/用户名） |
| `IMAGE_TAG` | 否 | `latest` | 部署镜像标签（如 `latest`、`1.0.0`、`sha-xxxxxxx`） |
| `PORT` | 否 | `3000` | Web 服务监听与宿主机映射端口 |
| `APP_URL` / `NEXT_PUBLIC_APP_URL` | **是** | `http://localhost:3000` | 站点对外完整 URL（影响 OAuth 回调地址） |
| `DATABASE_URL` | **是** | — | PostgreSQL 连接串 |
| `DATABASE_POOL_MAX` | 否 | `20` | 单进程数据库连接池最大连接数 |
| `BETTER_AUTH_SECRET` | **是** | — | Better Auth 会话签名密钥（至少 32 位随机字符） |
| `BETTER_AUTH_URL` | 否 | 同 `APP_URL` | Better Auth 基准 URL |
| `CASDOOR_DISCOVERY_URL` | 条件 | `""` | Casdoor OIDC Discovery URL |
| `CASDOOR_CLIENT_ID` | 条件 | `""` | Casdoor 应用 Client ID |
| `CASDOOR_CLIENT_SECRET` | 条件 | `""` | Casdoor 应用 Client Secret |
| `ALLOW_ANONYMOUS_UPLOAD` | 否 | `false` | 设为 `true` 允许未登录用户上传翻译任务 |
| `ADMIN_EMAILS` | 否 | `""` | 逗号分隔的初始管理员邮箱，登录后自动授予管理员角色（访问 `/admin`） |
| `R2_ENDPOINT` | **是** | — | R2 S3 兼容 Endpoint URL |
| `R2_REGION` | 否 | `auto` | R2 区域标识（通常为 `auto`） |
| `R2_BUCKET` | **是** | `mod-l10n` | R2 存储桶名称 |
| `R2_ACCESS_KEY_ID` | **是** | — | R2 Access Key ID |
| `R2_SECRET_ACCESS_KEY` | **是** | — | R2 Secret Access Key |
| `R2_PRESIGN_UPLOAD_TTL` | 否 | `900` | 预签名上传 URL 有效期（秒） |
| `R2_PRESIGN_DOWNLOAD_TTL` | 否 | `600` | 预签名下载 URL 有效期（秒） |
| `LLM_API_KEY` | **是** | — | 上游 LLM API Key |
| `LLM_BASE_URL` | 否 | `https://api.openai.com/v1` | OpenAI 兼容 API Base URL |
| `LLM_MODEL` | 否 | `gpt-4.1-mini` | 翻译与探索使用的模型名称 |
| `MAX_UPLOAD_SIZE_MB` | 否 | `100` | 单次上传 `.jar` 体积上限（MB） |
| `USER_MAX_CONCURRENT_TASKS` | 否 | `3` | 单用户同时进行中任务上限 |
| `USER_DAILY_TASK_LIMIT` | 否 | `20` | 单用户每日（UTC+8）新建任务上限 |
| `USER_DAILY_ENTRY_LIMIT` | 否 | `10000` | 单用户每日（UTC+8）AI 可翻译词条数量上限 |
| `LLM_MAX_CONCURRENCY` | 否 | `4` | Worker 进程内并发调用 LLM 上限 |
| `LLM_RPM_LIMIT` | 否 | `60` | Worker 进程内 LLM 每分钟请求数上限 |
| `LLM_TPM_LIMIT` | 否 | `120000` | Worker 进程内 LLM 每分钟 Token 预算 |
| `WORKER_PARSE_CONCURRENCY` | 否 | `4` | `mod.parse` 队列并发度 |
| `WORKER_FAST_CONCURRENCY` | 否 | `2` | `mod.translate.fast` 队列并发度 |
| `WORKER_AGENT_CONCURRENCY` | 否 | `1` | `mod.translate.agent` 队列并发度（建议保持 1~2） |
| `AGENT_SANDBOX_COMMAND` | 否 | `""` | 可选：外部隔离沙箱探索命令（接收 `--input` 和 `--output`） |
| `AGENT_FALLBACK_TIMEOUT_MS` | 否 | `600000` | 高级探索模式单任务超时（毫秒） |
| `CLEANUP_TMP_HOURS` | 否 | `24` | Cron 清理 R2 `tmp/` 的超期小时数 |
| `CLEANUP_STALE_TASK_MINUTES` | 否 | `60` | Cron 回收僵尸任务的无响应分钟数 |
| `CLEANUP_PACK_INACTIVE_DAYS` | 否 | `60` | Cron 淘汰冷 `packs/` 缓存的未下载天数 |

---

## 生产部署流程（推荐：GHCR 预构建镜像 + Docker Compose）

### 第一步：自动构建镜像

每次向 `main` 分支推送代码、发布 `v*.*.*` 标签或在 GitHub Actions 页面手动点击 **Run workflow** 时，[.github/workflows/docker-publish.yml](file:///d:/Data/Repositories/Mod-L10n/.github/workflows/docker-publish.yml) 会自动执行类型检查与单元测试，然后并行构建并推送支持 **`linux/amd64` 与 `linux/arm64` 双架构**的以下两个镜像（x86_64 与 ARM64 服务器均自动匹配）：

- `ghcr.io/minejpgcraft/mod-l10n-web:latest`
- `ghcr.io/minejpgcraft/mod-l10n-worker:latest`

> **权限说明**：如果仓库为私有（Private），首次部署前请在 GitHub 生成具有 `read:packages` 权限的 PAT，并在服务器执行一次登录（或在 GitHub Package 设置中将镜像改为 Public）：
> ```bash
> echo "<YOUR_GITHUB_PAT>" | docker login ghcr.io -u <YOUR_GITHUB_USERNAME> --password-stdin
> ```

### 第二步：准备服务器配置文件

在部署目录只需放置 `docker-compose.yml` 和 `.env`（无需克隆整个源码仓库）：

```bash
mkdir -p /opt/mod-l10n && cd /opt/mod-l10n
# 下载或上传 docker-compose.yml 与 .env.example
cp .env.example .env
# 编辑 .env 填入真实数据库连接、R2、Casdoor 与 LLM API Key
nano .env
```

### 第三步：拉取镜像、初始化数据库并启动上线

```bash
# 1. 拉取最新预构建镜像
docker compose pull

# 2. 首次上线（或升级 Schema 后）运行建表迁移与 MC 标准译名库初始化
docker compose --profile init run --rm db-init

# 3. 后台启动 Web 与 Worker 容器
docker compose up -d

# 4. 查看运行状态与健康检查
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
```

> 如果服务器本地还没有 PostgreSQL，可以直接启用内置的 `pgvector:pg17` profile：
> ```bash
> docker compose --profile local-db up -d postgres
> docker compose --profile init run --rm db-init
> docker compose up -d
> ```

### 第四步：配置反向代理（Nginx / Caddy）

由于任务进度页使用 **SSE（Server-Sent Events）** 实时推送，反向代理必须对 `/api/tasks/*/stream` 关闭响应缓冲并调大读超时。Nginx 示例：

```nginx
server {
    listen 443 ssl http2;
    server_name l10n.example.com;

    location /api/tasks/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 600s;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### 日常运维与升级

```bash
# 拉取新版本镜像并滚动重启
docker compose pull && docker compose up -d

# 查看 Web / Worker 实时日志（Worker 输出 pino 结构化 JSON）
docker compose logs -f web
docker compose logs -f worker

# 按需横向扩展 Worker 副本（注意按副本数合理调低单副本 LLM_RPM_LIMIT / LLM_TPM_LIMIT）
docker compose up -d --scale worker=2
```

### 备选：本地源码直接构建镜像

如果你修改了源码希望本地直接构建 Docker 镜像测试：

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

---

## 本地开发指南

要求 **Node.js `>= 22.12`** 与 **PostgreSQL `13+`（带 `pgvector >= 0.8.7`）**。

```bash
# 1. 复制环境变量并配置本地数据库、R2（或本地 MinIO）、LLM Key
cp .env.example .env

# 2. 安装 Monorepo 全部依赖
npm install

# 3. 初始化数据库表与标准译名种子
npm run db:migrate
npm run db:seed

# 4. 分别在两个终端启动 Web 与 Worker
npm run dev:web
npm run dev:worker
```

### 常用开发命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev:web` | 启动 Next.js 开发服务器（Turbopack，端口 3000） |
| `npm run dev:worker` | 启动热重载 Worker 进程（`tsx watch`） |
| `npm run typecheck` | 全量 7 个工作区包严格 TypeScript 类型检查 |
| `npm test` | 运行 Vitest 单元测试 |
| `npm run build` | 依次构建 `@mod-l10n/web` 与 `@mod-l10n/worker` |
| `npm run db:migrate` | 执行数据库扩展与表结构迁移 |
| `npm run db:seed` | 幂等导入内置 Minecraft 标准简体中文译名库 |

---

## 核心 API 速查

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/health` | 健康检查（含 PostgreSQL 连通性检测） |
| `GET/POST /api/auth/[...all]` | Better Auth / Casdoor OIDC 认证端点 |
| `POST /api/tasks/prepare` | 浏览器提交文件名、体积与 SHA-256：执行秒传查重、并发合并、配额校验或签发 R2 预签名 PUT URL |
| `POST /api/tasks/[id]/confirm` | 确认 R2 上传完成后将任务推入 `mod.parse` 队列 |
| `GET /api/tasks` | 查询当前用户（或最近）任务列表 |
| `GET /api/tasks/[id]` | 获取单任务状态、进度与 Token 统计快照 |
| `GET /api/tasks/[id]/stream` | SSE 实时任务进度流（带心跳，终态自动关闭） |
| `GET /api/plaza` | 公开资源广场分页搜索（`q`、`loader`、`mcVersion`、`page`） |
| `GET /api/artifacts/[id]/download` | 获取资源包下载链接（`mode=redirect\|json`）；冷包自动从 `langs/` 秒级重建 |
| `GET /api/artifacts/[id]/preview` | 预览并筛选成品双语词条对照（`q`、`limit`、`offset`） |
| `GET/POST /api/admin/overview` | 管理员概览指标与手动触发 `system.cleanup` 清理巡检 |
| `GET/PATCH/DELETE /api/admin/artifacts` | 管理员上下架成品、强制重建资源包 ZIP、删除成品与 R2 文件 |
| `GET/POST/DELETE /api/admin/tasks` | 管理员查看全站任务、一键重试/切高级模式重试、强制终止释放锁 |
| `GET/POST/PATCH/DELETE /api/admin/glossary` | 管理员增删改查 MC 标准译名库（支持 JSON / `en=zh` 批量导入） |
| `GET/PATCH /api/admin/users` | 管理员授权/取消管理员、封禁/解封滥用账号 |

---

## 常见问题排查（FAQ）

1. **上传 `.jar` 提示 `R2 直传失败` 或浏览器报 CORS 错误**：请检查 R2 存储桶的 CORS 策略是否包含当前站点的完整 Origin 以及 `PUT` 方法和 `Content-Type` 请求头。
2. **SSE 进度条长时间卡住不动，刷新页面才更新**：检查 Nginx / Cloudflare / CDN 是否缓冲了 `/api/tasks/*/stream`，确认已关闭 `proxy_buffering` 且未剥离 `X-Accel-Buffering: no`。
3. **`db-init` 报错 `extension "vector" is not available`**：PostgreSQL 实例未安装 `pgvector`，请安装 `pgvector >= 0.8.7` 或改用 `pgvector/pgvector:pg17` 镜像。
4. **未配置 Casdoor 时提示“请先登录”**：开发或匿名部署请在 `.env` 中设置 `ALLOW_ANONYMOUS_UPLOAD=true`。

---

## 术语库许可、署名与免责声明

- 本项目为非官方 Minecraft 社区工具，由 **MCJPG 服务器交流组织**（[mcjpg.org](https://mcjpg.org)）维护，与 Mojang AB / Microsoft 无关。
- **中文 Minecraft Wiki 署名（CC BY-NC-SA 3.0）**：
  - 本项目内置的 Minecraft 简体中文标准译名词库（`packages/db/src/seed.ts`）及 AI 翻译参考规范节选并改编自 **[中文 Minecraft Wiki《译名标准化》](https://zh.minecraft.wiki/w/Minecraft_Wiki:%E8%AF%91%E5%90%8D%E6%A0%87%E5%87%86%E5%8C%96?variant=zh-cn)**（作者：Minecraft Wiki 社区贡献者）。
  - 相关译名词库与衍生内容依据 **[知识共享 署名-非商业性使用-相同方式共享 3.0（CC BY-NC-SA 3.0）](https://creativecommons.org/licenses/by-nc-sa/3.0/deed.zh-hans)** 协议发布：请遵守署名、非商业性使用及相同方式共享要求。生成的每个 `.zip` 资源包内亦自动附带 `CREDITS.txt` 署名说明。
- 如果未来向 `glossary_terms` 批量导入其他社区开源译名库（如 **CFPAOrg/Minecraft-Mod-Language-Package**），请同步遵守其 **CC BY-NC-SA 4.0** 协议要求（署名、非商业用途、相同方式共享）。
