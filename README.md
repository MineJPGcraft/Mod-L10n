# Mod-L10n · Minecraft 模组自动汉化与资源广场

基于全栈 TypeScript Monorepo 构建的 Minecraft 模组自动本地化平台：玩家上传模组 `.jar` 文件后，后台自动安全解包、抽取语言文件、结合 Minecraft 标准译名词库由 AI 汉化并强校验占位符，最后动态打包为即拖即用的资源包 `.zip` 并自动发布至公开资源广场。

## 核心架构

```text
apps/
  web/         Next.js 16 (SSR 资源广场、预签名直传、SSE 实时进度、Better Auth + Casdoor OIDC)
  worker/      独立 Node 异步进程 (pg-boss 4 队列隔离、worker_threads、Cron 巡检清理、优雅停机)
packages/
  shared/      共享 Zod Schema、状态机枚举、错误码与环境变量校验
  core/        纯函数领域层 (fflate 安全解包防 Zip Bomb、多加载器元数据、占位符强校验、动态 pack.mcmeta)
  db/          PostgreSQL + Drizzle ORM 0.45 + pgvector >= 0.8.7 混合术语检索与两层去重表结构
  storage/     Cloudflare R2 (S3 兼容) 预签名直传/直下与 tmp/ langs/ packs/ 分层存储
  translator/  Vercel AI SDK 7.1 ToolLoopAgent、滑窗 RPM/TPM 限速器、隔离沙箱兜底探索模式
```

## 生产环境一键上线（GitHub Actions + GHCR）

推送到 `main` 分支或打 `v*.*.*` 标签后，GitHub Actions（`.github/workflows/docker-publish.yml`）会自动完成类型检查、单元测试，并构建推送两个镜像至 GitHub Container Registry：

- `ghcr.io/minejpgcraft/mod-l10n-web:latest`
- `ghcr.io/minejpgcraft/mod-l10n-worker:latest`

在服务器上只需准备 `docker-compose.yml` 和 `.env`：

1. 下载或复制 `docker-compose.yml` 与 `.env.example` 为 `.env`，填入现有 PostgreSQL、Cloudflare R2、Casdoor OIDC 与 LLM API 配置。
2. （如仓库或镜像包设为私有，先执行一次 `echo <PAT> | docker login ghcr.io -u <GITHUB_USER> --password-stdin`；若公开包则免登录。）
3. 首次上线运行数据库迁移与 MC 标准译名库初始化：
   ```bash
   docker compose pull
   docker compose --profile init run --rm db-init
   ```
4. 启动 Web 与 Worker 服务：
   ```bash
   docker compose up -d
   ```
5. 后续版本更新只需：
   ```bash
   docker compose pull && docker compose up -d
   ```

> 如需在本地从源码直接构建镜像运行：
> ```bash
> docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
> ```

## 本地开发

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed

# 分别启动前台与后台
npm run dev:web
npm run dev:worker
```

## 测试与校验

```bash
npm run typecheck
npm test
npm run build
```
