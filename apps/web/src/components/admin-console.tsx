"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Ban,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  ListChecks,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldOff,
  Sparkles,
  Trash2,
  Upload,
  Users,
  XCircle,
} from "lucide-react";
import {
  GLOSSARY_DOMAINS,
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type GlossaryDomain,
  type ModLoader,
  type TaskStatus,
} from "@mod-l10n/shared";

type AdminTab = "artifacts" | "tasks" | "glossary" | "users";

interface OverviewData {
  artifacts: {
    total: number;
    publicCount: number;
    hiddenCount: number;
    totalEntries: number;
    totalDownloads: number;
  };
  tasks: {
    total: number;
    active: number;
    completed: number;
    reused: number;
    failed: number;
    totalTokens: number;
  };
  glossary: { total: number };
  users: { total: number; admins: number; banned: number };
}

interface AdminArtifactItem {
  artifactId: string;
  modId: string;
  displayName: string;
  loader: ModLoader;
  modVersion: string;
  mcVersion: string;
  entryCount: number;
  qualityStatus: string;
  isPublic: boolean;
  packCached: boolean;
  downloadCount: number;
  createdAt: string;
}

interface AdminTaskItem {
  id: string;
  status: TaskStatus;
  mode: string;
  fileName: string;
  hasTmpFile: boolean;
  progressDone: number;
  progressTotal: number;
  tokenUsed: number;
  modelName: string | null;
  errorCode: string | null;
  errorDetail: string | null;
  attempt: number;
  artifactId: string | null;
  submitter: string;
  modInfo: {
    modId: string;
    displayName: string;
    loader: ModLoader;
    modVersion: string;
    mcVersion: string;
  } | null;
  createdAt: string;
}

interface AdminGlossaryItem {
  id: string;
  sourceText: string;
  targetText: string;
  domain: GlossaryDomain;
  context: string | null;
}

interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  banned: boolean;
  banReason: string | null;
  taskCount: number;
  createdAt: string;
}

const DOMAIN_LABELS: Record<GlossaryDomain, string> = {
  vanilla: "原版物品/方块",
  mod_common: "模组通用术语",
  ui: "界面与提示",
  advancement: "进度与成就",
  enchantment: "附魔",
  biome: "群系与维度",
};

export function AdminConsole() {
  const [activeTab, setActiveTab] = useState<AdminTab>("artifacts");
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Tab states
  const [artifacts, setArtifacts] = useState<AdminArtifactItem[]>([]);
  const [artifactQ, setArtifactQ] = useState("");
  const [artifactVis, setArtifactVis] = useState<"all" | "public" | "hidden">("all");

  const [tasks, setTasks] = useState<AdminTaskItem[]>([]);
  const [taskStatus, setTaskStatus] = useState("all");
  const [taskQ, setTaskQ] = useState("");

  const [glossary, setGlossary] = useState<AdminGlossaryItem[]>([]);
  const [glossaryQ, setGlossaryQ] = useState("");
  const [glossaryDomain, setGlossaryDomain] = useState("all");
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newDomain, setNewDomain] = useState<GlossaryDomain>("mod_common");
  const [newContext, setNewContext] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [bulkDomain, setBulkDomain] = useState<GlossaryDomain>("mod_common");

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [currentAdminId, setCurrentAdminId] = useState("");
  const [userQ, setUserQ] = useState("");

  const [loadingTab, setLoadingTab] = useState(false);

  const flash = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
  };

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/admin/overview", { cache: "no-store" });
    if (res.ok) {
      setOverview((await res.json()) as OverviewData);
    }
  }, []);

  const loadArtifacts = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({ q: artifactQ, visibility: artifactVis });
      const res = await fetch(`/api/admin/artifacts?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setArtifacts(data.items ?? []);
      }
    } finally {
      setLoadingTab(false);
    }
  }, [artifactQ, artifactVis]);

  const loadTasks = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({ status: taskStatus, q: taskQ });
      const res = await fetch(`/api/admin/tasks?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setTasks(data.items ?? []);
      }
    } finally {
      setLoadingTab(false);
    }
  }, [taskStatus, taskQ]);

  const loadGlossary = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({ q: glossaryQ, domain: glossaryDomain });
      const res = await fetch(`/api/admin/glossary?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setGlossary(data.items ?? []);
      }
    } finally {
      setLoadingTab(false);
    }
  }, [glossaryQ, glossaryDomain]);

  const loadUsers = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({ q: userQ });
      const res = await fetch(`/api/admin/users?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.items ?? []);
        setCurrentAdminId(data.currentAdminId ?? "");
      }
    } finally {
      setLoadingTab(false);
    }
  }, [userQ]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab === "artifacts") void loadArtifacts();
    else if (activeTab === "tasks") void loadTasks();
    else if (activeTab === "glossary") void loadGlossary();
    else if (activeTab === "users") void loadUsers();
  }, [activeTab, loadArtifacts, loadTasks, loadGlossary, loadUsers]);

  const triggerCleanup = async () => {
    setBusyId("cleanup");
    try {
      const res = await fetch("/api/admin/overview", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "派发失败");
      flash("ok", body.message ?? "已触发清理巡检任务");
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  };

  const toggleArtifactVisibility = async (item: AdminArtifactItem) => {
    setBusyId(item.artifactId);
    try {
      const res = await fetch(`/api/admin/artifacts/${item.artifactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: !item.isPublic }),
      });
      if (!res.ok) throw new Error("更新可见状态失败");
      flash("ok", `已将 ${item.displayName} 设为${!item.isPublic ? "广场公开" : "隐藏下架"}`);
      await Promise.all([loadArtifacts(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  };

  const rebuildArtifactPack = async (item: AdminArtifactItem) => {
    setBusyId(`rebuild:${item.artifactId}`);
    try {
      const res = await fetch(`/api/admin/artifacts/${item.artifactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rebuild_pack" }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "重打包失败");
      flash("ok", `已重新打包并刷新 R2 缓存：${body.fileName}`);
      await loadArtifacts();
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "重打包失败");
    } finally {
      setBusyId(null);
    }
  };

  const deleteArtifact = async (item: AdminArtifactItem) => {
    if (!window.confirm(`确定彻底删除 ${item.displayName} v${item.modVersion} 的翻译成品与 R2 文件吗？`)) {
      return;
    }
    setBusyId(`del:${item.artifactId}`);
    try {
      const res = await fetch(`/api/admin/artifacts/${item.artifactId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("删除成品失败");
      flash("ok", `已删除成品 ${item.displayName}`);
      await Promise.all([loadArtifacts(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  };

  const actOnTask = async (taskId: string, action: "retry" | "retry_agent" | "cancel") => {
    setBusyId(`${action}:${taskId}`);
    try {
      const res = await fetch(`/api/admin/tasks/${taskId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "操作失败");
      flash(
        "ok",
        action === "cancel"
          ? "已强制终止任务并释放并发锁"
          : action === "retry_agent"
            ? "已切换高级 Agent 探索模式并重新入队"
            : "已重新入队解析与翻译",
      );
      await Promise.all([loadTasks(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  };

  const deleteTask = async (taskId: string) => {
    if (!window.confirm("确定删除该任务记录？")) return;
    setBusyId(`deltask:${taskId}`);
    try {
      const res = await fetch(`/api/admin/tasks/${taskId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("删除失败");
      flash("ok", "已删除任务记录");
      await Promise.all([loadTasks(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleAddGlossary = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSource.trim() || !newTarget.trim()) return;
    setBusyId("add-glossary");
    try {
      const res = await fetch("/api/admin/glossary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceText: newSource,
          targetText: newTarget,
          domain: newDomain,
          context: newContext || null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "添加术语失败");
      setNewSource("");
      setNewTarget("");
      setNewContext("");
      flash("ok", "术语已保存至 MC 标准词库");
      await Promise.all([loadGlossary(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "添加失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkImportGlossary = async (e: FormEvent) => {
    e.preventDefault();
    if (!bulkText.trim()) return;
    setBusyId("bulk-glossary");
    try {
      const res = await fetch("/api/admin/glossary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: bulkDomain,
          rawText: bulkText,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "批量导入失败");
      setBulkText("");
      flash("ok", `批量导入完成，共写入/更新 ${body.imported} 条标准术语`);
      await Promise.all([loadGlossary(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "批量导入失败");
    } finally {
      setBusyId(null);
    }
  };

  const deleteGlossaryTerm = async (id: string) => {
    setBusyId(`delterm:${id}`);
    try {
      const res = await fetch(`/api/admin/glossary/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("删除术语失败");
      flash("ok", "已删除术语");
      await Promise.all([loadGlossary(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  };

  const updateUser = async (
    u: AdminUserItem,
    patch: { role?: "user" | "admin"; banned?: boolean; banReason?: string | null },
  ) => {
    setBusyId(`user:${u.id}`);
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "更新用户状态失败");
      flash("ok", `已更新用户 ${u.name} 的权限/状态`);
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "更新失败");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          className="rounded-2xl border p-4"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
        >
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            广场成品（公开 / 隐藏）
          </p>
          <p className="mt-1 text-2xl font-bold">
            {overview?.artifacts.total ?? "—"}
            <span className="ms-2 text-xs font-normal" style={{ color: "var(--text-muted)" }}>
              ({overview?.artifacts.publicCount ?? 0} 公开 / {overview?.artifacts.hiddenCount ?? 0} 隐藏)
            </span>
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            累计下载 {overview?.artifacts.totalDownloads.toLocaleString() ?? 0} 次
          </p>
        </div>

        <div
          className="rounded-2xl border p-4"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
        >
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            翻译任务（活跃 / 失败）
          </p>
          <p className="mt-1 text-2xl font-bold">
            {overview?.tasks.total ?? "—"}
            <span className="ms-2 text-xs font-normal" style={{ color: "var(--text-muted)" }}>
              ({overview?.tasks.active ?? 0} 进行中 / {overview?.tasks.failed ?? 0} 失败)
            </span>
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            累计消耗 {overview?.tasks.totalTokens.toLocaleString() ?? 0} Tokens
          </p>
        </div>

        <div
          className="rounded-2xl border p-4"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
        >
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            MC 标准译名库 / 用户
          </p>
          <p className="mt-1 text-2xl font-bold">
            {overview?.glossary.total.toLocaleString() ?? "—"}
            <span className="ms-2 text-xs font-normal" style={{ color: "var(--text-muted)" }}>
              条术语 · {overview?.users.total ?? 0} 用户
            </span>
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            管理员 {overview?.users.admins ?? 0} · 封禁 {overview?.users.banned ?? 0}
          </p>
        </div>

        <div
          className="flex flex-col justify-between rounded-2xl border p-4"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
        >
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            系统运维快捷操作
          </p>
          <button
            type="button"
            disabled={busyId === "cleanup"}
            onClick={triggerCleanup}
            className="mt-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold disabled:opacity-60"
            style={{ backgroundColor: "var(--brand)", color: "var(--brand-on)" }}
          >
            {busyId === "cleanup" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            )}
            <span>立即触发清理巡检</span>
          </button>
        </div>
      </section>

      {/* Live Notice */}
      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium"
          style={{
            borderColor: notice.kind === "err" ? "var(--danger)" : "var(--brand)",
            color: notice.kind === "err" ? "var(--danger)" : "var(--brand)",
            backgroundColor:
              notice.kind === "err"
                ? "color-mix(in srgb, var(--danger) 8%, transparent)"
                : "color-mix(in srgb, var(--brand) 8%, transparent)",
          }}
        >
          <span className="flex items-center gap-2">
            {notice.kind === "ok" ? (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <XCircle className="h-4 w-4" aria-hidden="true" />
            )}
            {notice.text}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline"
          >
            关闭
          </button>
        </div>
      )}

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="管理模块切换"
        className="flex flex-wrap gap-2 border-b pb-3"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        {(
          [
            { id: "artifacts", label: "成品广场管理", icon: Package },
            { id: "tasks", label: "翻译任务调度", icon: ListChecks },
            { id: "glossary", label: "MC 标准译名库", icon: BookOpen },
            { id: "users", label: "用户与权限", icon: Users },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(id)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors"
              style={{
                borderColor: selected ? "var(--brand)" : "var(--border-subtle)",
                backgroundColor: selected ? "var(--brand)" : "var(--surface-card)",
                color: selected ? "var(--brand-on)" : "var(--text-primary)",
              }}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Artifacts Moderation */}
      {activeTab === "artifacts" && (
        <section role="tabpanel" className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <input
              type="search"
              value={artifactQ}
              onChange={(e) => setArtifactQ(e.target.value)}
              placeholder="搜索模组名 / ModID / MC 版本…"
              aria-label="搜索成品"
              className="min-w-60 flex-1 rounded-xl border px-3.5 py-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-card)",
              }}
            />
            <select
              value={artifactVis}
              onChange={(e) => setArtifactVis(e.target.value as "all" | "public" | "hidden")}
              aria-label="筛选可见性"
              className="rounded-xl border px-3.5 py-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-card)",
              }}
            >
              <option value="all">全部状态</option>
              <option value="public">仅公开</option>
              <option value="hidden">仅隐藏</option>
            </select>
          </div>

          <div className="space-y-2.5">
            {loadingTab ? (
              <div className="py-10 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
              </div>
            ) : artifacts.length === 0 ? (
              <p className="py-10 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                暂无成品记录
              </p>
            ) : (
              artifacts.map((item) => (
                <div
                  key={item.artifactId}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--surface-card)",
                  }}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className="rounded-md px-2 py-0.5 font-semibold"
                        style={{
                          backgroundColor: item.isPublic
                            ? "color-mix(in srgb, var(--brand) 14%, transparent)"
                            : "color-mix(in srgb, var(--warning) 18%, transparent)",
                          color: item.isPublic ? "var(--brand)" : "var(--warning)",
                        }}
                      >
                        {item.isPublic ? "广场公开" : "已隐藏"}
                      </span>
                      <span>{LOADER_LABELS[item.loader]}</span>
                      <span>MC {item.mcVersion}</span>
                      <span>{item.entryCount} 词条</span>
                      <span>{item.downloadCount} 下载</span>
                      <span style={{ color: "var(--text-muted)" }}>
                        {item.packCached ? "ZIP已缓存" : "ZIP待按需重打"}
                      </span>
                    </div>
                    <p className="font-bold">
                      <Link
                        href={`/artifacts/${item.artifactId}`}
                        className="no-underline hover:underline"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {item.displayName} v{item.modVersion}
                      </Link>
                      <span className="ms-2 font-mono text-xs font-normal" style={{ color: "var(--text-muted)" }}>
                        ({item.modId})
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.artifactId}
                      onClick={() => toggleArtifactVisibility(item)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      {item.isPublic ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>下架隐藏</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>恢复公开</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `rebuild:${item.artifactId}`}
                      onClick={() => rebuildArtifactPack(item)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>重建 ZIP</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `del:${item.artifactId}`}
                      onClick={() => deleteArtifact(item)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                      style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>删除</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Tab 2: Tasks Ops */}
      {activeTab === "tasks" && (
        <section role="tabpanel" className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <input
              type="search"
              value={taskQ}
              onChange={(e) => setTaskQ(e.target.value)}
              placeholder="搜索文件名 / ModID / SHA-256…"
              aria-label="搜索任务"
              className="min-w-60 flex-1 rounded-xl border px-3.5 py-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-card)",
              }}
            />
            <select
              value={taskStatus}
              onChange={(e) => setTaskStatus(e.target.value)}
              aria-label="筛选任务状态"
              className="rounded-xl border px-3.5 py-2"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-card)",
              }}
            >
              <option value="all">全部状态</option>
              {TASK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {TASK_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadTasks()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>刷新</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {loadingTab ? (
              <div className="py-10 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
              </div>
            ) : tasks.length === 0 ? (
              <p className="py-10 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                暂无任务记录
              </p>
            ) : (
              tasks.map((t) => {
                const isActive = !["completed", "reused_artifact", "failed"].includes(t.status);
                return (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border p-4"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-card)",
                    }}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-full px-2.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor:
                              t.status === "failed"
                                ? "color-mix(in srgb, var(--danger) 14%, transparent)"
                                : "color-mix(in srgb, var(--brand) 14%, transparent)",
                            color: t.status === "failed" ? "var(--danger)" : "var(--brand)",
                          }}
                        >
                          {TASK_STATUS_LABELS[t.status] ?? t.status}
                        </span>
                        <span>模式：{t.mode}</span>
                        <span>进度：{t.progressDone}/{t.progressTotal}</span>
                        <span>Tokens：{t.tokenUsed.toLocaleString()}</span>
                        <span>提交者：{t.submitter}</span>
                      </div>
                      <p className="font-bold">
                        <Link
                          href={`/tasks/${t.id}`}
                          className="no-underline hover:underline"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {t.modInfo
                            ? `${t.modInfo.displayName} v${t.modInfo.modVersion}`
                            : t.fileName}
                        </Link>
                      </p>
                      {t.errorDetail && (
                        <p className="text-xs" style={{ color: "var(--danger)" }}>
                          [{t.errorCode}] {t.errorDetail}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {t.hasTmpFile && t.status === "failed" && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === `retry:${t.id}`}
                            onClick={() => actOnTask(t.id, "retry")}
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                            style={{ borderColor: "var(--brand)", color: "var(--brand)" }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>重试</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `retry_agent:${t.id}`}
                            onClick={() => actOnTask(t.id, "retry_agent")}
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>高级探索重试</span>
                          </button>
                        </>
                      )}
                      {isActive && (
                        <button
                          type="button"
                          disabled={busyId === `cancel:${t.id}`}
                          onClick={() => actOnTask(t.id, "cancel")}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                          style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>强制中止</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `deltask:${t.id}`}
                        onClick={() => deleteTask(t.id)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                        style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>删除</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Tab 3: Glossary Manager */}
      {activeTab === "glossary" && (
        <section role="tabpanel" className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Single Term Form */}
            <form
              onSubmit={handleAddGlossary}
              className="space-y-3 rounded-2xl border p-5"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
            >
              <h2 className="flex items-center gap-1.5 text-base font-bold">
                <Plus className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
                新增 / 覆盖标准术语
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  placeholder="英文原文（如 Soul Lantern）"
                  aria-label="英文原文"
                  className="rounded-xl border px-3 py-2"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-elevated)" }}
                />
                <input
                  type="text"
                  required
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  placeholder="简体中文标准译名（如 灵魂灯笼）"
                  aria-label="简体中文译名"
                  className="rounded-xl border px-3 py-2"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-elevated)" }}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value as GlossaryDomain)}
                  aria-label="术语领域"
                  className="rounded-xl border px-3 py-2"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-elevated)" }}
                >
                  {GLOSSARY_DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      {DOMAIN_LABELS[d]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newContext}
                  onChange={(e) => setNewContext(e.target.value)}
                  placeholder="备注/语境（可选）"
                  aria-label="术语语境备注"
                  className="rounded-xl border px-3 py-2"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-elevated)" }}
                />
              </div>
              <button
                type="submit"
                disabled={busyId === "add-glossary"}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold"
                style={{ backgroundColor: "var(--brand)", color: "var(--brand-on)" }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>保存术语</span>
              </button>
            </form>

            {/* Bulk Import Form */}
            <form
              onSubmit={handleBulkImportGlossary}
              className="space-y-3 rounded-2xl border p-5"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-base font-bold">
                  <Upload className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
                  批量导入术语（JSON 或 English=中文）
                </h2>
                <select
                  value={bulkDomain}
                  onChange={(e) => setBulkDomain(e.target.value as GlossaryDomain)}
                  aria-label="批量导入领域"
                  className="rounded-lg border px-2.5 py-1 text-xs"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-elevated)" }}
                >
                  {GLOSSARY_DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      {DOMAIN_LABELS[d]}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={4}
                required
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'每行一条，例如：\nCopper Block=铜块\nDeepslate Ore=深板岩矿石\n或直接粘贴 {"Copper Block": "铜块"}'}
                aria-label="批量术语内容"
                className="w-full rounded-xl border p-3 font-mono text-xs"
                style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-elevated)" }}
              />
              <button
                type="submit"
                disabled={busyId === "bulk-glossary"}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold"
                style={{ backgroundColor: "var(--brand)", color: "var(--brand-on)" }}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>执行批量导入</span>
              </button>
            </form>
          </div>

          <div className="flex flex-wrap gap-3">
            <input
              type="search"
              value={glossaryQ}
              onChange={(e) => setGlossaryQ(e.target.value)}
              placeholder="搜索英文或中文术语…"
              aria-label="搜索术语"
              className="min-w-60 flex-1 rounded-xl border px-3.5 py-2"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
            />
            <select
              value={glossaryDomain}
              onChange={(e) => setGlossaryDomain(e.target.value)}
              aria-label="筛选术语领域"
              className="rounded-xl border px-3.5 py-2"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
            >
              <option value="all">全部领域</option>
              {GLOSSARY_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {DOMAIN_LABELS[d]}
                </option>
              ))}
            </select>
          </div>

          <div className="table-wrapper">
            <table className="bilingual-table text-sm">
              <caption className="visually-hidden">Minecraft 标准译名词库列表</caption>
              <thead>
                <tr>
                  <th scope="col">英文原文</th>
                  <th scope="col">简体中文译名</th>
                  <th scope="col">领域</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {loadingTab ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin" style={{ color: "var(--brand)" }} />
                    </td>
                  </tr>
                ) : glossary.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center" style={{ color: "var(--text-muted)" }}>
                      暂无匹配术语
                    </td>
                  </tr>
                ) : (
                  glossary.map((term) => (
                    <tr key={term.id}>
                      <th scope="row" lang="en">
                        {term.sourceText}
                      </th>
                      <td className="font-medium">{term.targetText}</td>
                      <td>
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {DOMAIN_LABELS[term.domain] ?? term.domain}
                          {term.context ? ` · ${term.context}` : ""}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={busyId === `delterm:${term.id}`}
                          onClick={() => deleteGlossaryTerm(term.id)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold"
                          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>删除</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab 4: Users & Ban Management */}
      {activeTab === "users" && (
        <section role="tabpanel" className="space-y-4">
          <input
            type="search"
            value={userQ}
            onChange={(e) => setUserQ(e.target.value)}
            placeholder="搜索用户名或邮箱…"
            aria-label="搜索用户"
            className="w-full max-w-md rounded-xl border px-3.5 py-2"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface-card)" }}
          />

          <div className="space-y-2.5">
            {loadingTab ? (
              <div className="py-10 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
              </div>
            ) : users.length === 0 ? (
              <p className="py-10 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                暂无用户记录
              </p>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentAdminId;
                return (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4"
                    style={{
                      borderColor: "var(--border-subtle)",
                      backgroundColor: "var(--surface-card)",
                    }}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-md px-2 py-0.5 font-semibold"
                          style={{
                            backgroundColor:
                              u.role === "admin"
                                ? "color-mix(in srgb, var(--brand) 14%, transparent)"
                                : "var(--surface-elevated)",
                            color: u.role === "admin" ? "var(--brand)" : "var(--text-muted)",
                          }}
                        >
                          {u.role === "admin" ? "管理员" : "普通用户"}
                        </span>
                        {u.banned && (
                          <span
                            className="rounded-md px-2 py-0.5 font-semibold"
                            style={{
                              backgroundColor: "color-mix(in srgb, var(--danger) 14%, transparent)",
                              color: "var(--danger)",
                            }}
                          >
                            已封禁{u.banReason ? `：${u.banReason}` : ""}
                          </span>
                        )}
                        <span style={{ color: "var(--text-muted)" }}>
                          提交任务：{u.taskCount} 次
                        </span>
                      </div>
                      <p className="font-bold">
                        {u.name}
                        <span className="ms-2 font-mono text-xs font-normal" style={{ color: "var(--text-muted)" }}>
                          {u.email}
                        </span>
                        {isSelf && (
                          <span className="ms-2 text-xs" style={{ color: "var(--brand)" }}>
                            (当前账号)
                          </span>
                        )}
                      </p>
                    </div>

                    {!isSelf && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === `user:${u.id}`}
                          onClick={() =>
                            updateUser(u, { role: u.role === "admin" ? "user" : "admin" })
                          }
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          {u.role === "admin" ? (
                            <>
                              <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>取消管理员</span>
                            </>
                          ) : (
                            <>
                              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>设为管理员</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={busyId === `user:${u.id}`}
                          onClick={() => {
                            if (u.banned) {
                              void updateUser(u, { banned: false, banReason: null });
                            } else {
                              const reason = window.prompt("请输入封禁原因（可选）：", "恶意刷任务") ?? "";
                              void updateUser(u, { banned: true, banReason: reason || null });
                            }
                          }}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                          style={{
                            borderColor: u.banned ? "var(--brand)" : "var(--danger)",
                            color: u.banned ? "var(--brand)" : "var(--danger)",
                          }}
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{u.banned ? "解除封禁" : "封禁上传"}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
    </div>
  );
}
