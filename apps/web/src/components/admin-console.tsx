"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Ban,
  BookOpen,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  FolderSearch,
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
  UserRound,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  GLOSSARY_DOMAINS,
  LOADER_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  TERMINAL_TASK_STATUSES,
  type GlossaryDomain,
  type ModLoader,
  type TaskStatus,
} from "@mod-l10n/shared";
import { formatDateTimeCN } from "@/lib/datetime";
import { Pagination } from "./pagination";

type AdminTab = "artifacts" | "tasks" | "glossary" | "users";
type UserModalTab = "tasks" | "artifacts";

const ARTIFACT_PAGE_SIZE = 20;
const TASK_PAGE_SIZE = 20;
const GLOSSARY_PAGE_SIZE = 30;
const USER_PAGE_SIZE = 20;
const MODAL_PAGE_SIZE = 10;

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

interface ArtifactCreator {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  banned: boolean;
  taskId: string;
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
  reuseCount?: number;
  creator: ArtifactCreator | null;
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
  submitterId: string | null;
  submitterName: string | null;
  submitterEmail: string | null;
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
  reusedTaskCount?: number;
  artifactCount: number;
  totalTokens?: number;
  createdAt: string;
}

interface UserFilterRef {
  id: string;
  label: string;
}

interface ReindexReport {
  scannedArtifacts: number;
  normalizedVersions: number;
  alignedDisplayNames: number;
  backfilledCreators: number;
  deduplicatedGroups: number;
  deduplicatedReplicas: number;
  verifiedR2Bundles: number;
  syncedEntryCounts: number;
  missingLangFiles: number;
  invalidatedPackCaches: number;
  indexesEnsured: number;
  durationMs: number;
}

const DOMAIN_LABELS: Record<GlossaryDomain, string> = {
  vanilla: "原版物品/方块",
  mod_common: "模组通用术语",
  ui: "界面与提示",
  advancement: "进度与成就",
  enchantment: "附魔",
  biome: "群系与维度",
};

const TABS: Array<{ id: AdminTab; label: string; icon: typeof Package }> = [
  { id: "artifacts", label: "成品管理", icon: Package },
  { id: "tasks", label: "任务调度", icon: ListChecks },
  { id: "glossary", label: "标准译名库", icon: BookOpen },
  { id: "users", label: "用户权限", icon: Users },
];

export function AdminConsole() {
  const userModalRef = useRef<HTMLDialogElement>(null);
  const userModalTitleId = useId();
  const reindexModalRef = useRef<HTMLDialogElement>(null);
  const reindexModalTitleId = useId();
  const retranslateModalRef = useRef<HTMLDialogElement>(null);
  const retranslateModalTitleId = useId();

  const [activeTab, setActiveTab] = useState<AdminTab>("artifacts");
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string; taskId?: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingTab, setLoadingTab] = useState(false);

  // Manual Reindex Modal State
  const [reindexDeduplicate, setReindexDeduplicate] = useState(true);
  const [reindexVerifyR2, setReindexVerifyR2] = useState(true);
  const [reindexInvalidatePacks, setReindexInvalidatePacks] = useState(true);
  const [reindexReport, setReindexReport] = useState<ReindexReport | null>(null);
  const [reindexError, setReindexError] = useState<string | null>(null);

  // Admin Manual Retranslate Modal State
  const [retranslateTarget, setRetranslateTarget] = useState<AdminArtifactItem | null>(null);
  const [retranslateNotes, setRetranslateNotes] = useState("");
  const [retranslateError, setRetranslateError] = useState<string | null>(null);

  // Tab 1: Artifacts
  const [artifacts, setArtifacts] = useState<AdminArtifactItem[]>([]);
  const [artifactTotal, setArtifactTotal] = useState(0);
  const [artifactPage, setArtifactPage] = useState(1);
  const [artifactQ, setArtifactQ] = useState("");
  const [artifactVis, setArtifactVis] = useState<"all" | "public" | "hidden">("all");
  const [artifactUserFilter, setArtifactUserFilter] = useState<UserFilterRef | null>(null);

  // Tab 2: Tasks
  const [tasks, setTasks] = useState<AdminTaskItem[]>([]);
  const [taskTotal, setTaskTotal] = useState(0);
  const [taskPage, setTaskPage] = useState(1);
  const [taskStatus, setTaskStatus] = useState("all");
  const [taskQ, setTaskQ] = useState("");
  const [taskUserFilter, setTaskUserFilter] = useState<UserFilterRef | null>(null);

  // Tab 3: Glossary
  const [glossary, setGlossary] = useState<AdminGlossaryItem[]>([]);
  const [glossaryTotal, setGlossaryTotal] = useState(0);
  const [glossaryPage, setGlossaryPage] = useState(1);
  const [glossaryQ, setGlossaryQ] = useState("");
  const [glossaryDomain, setGlossaryDomain] = useState("all");
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newDomain, setNewDomain] = useState<GlossaryDomain>("mod_common");
  const [newContext, setNewContext] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [bulkDomain, setBulkDomain] = useState<GlossaryDomain>("mod_common");

  // Tab 4: Users
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [currentAdminId, setCurrentAdminId] = useState("");
  const [userQ, setUserQ] = useState("");

  // User Detail Inspection Modal
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(null);
  const [inspectedUser, setInspectedUser] = useState<AdminUserItem | null>(null);
  const [modalTab, setModalTab] = useState<UserModalTab>("tasks");
  const [modalLoading, setModalLoading] = useState(false);
  const [modalTasks, setModalTasks] = useState<AdminTaskItem[]>([]);
  const [modalTaskTotal, setModalTaskTotal] = useState(0);
  const [modalTaskPage, setModalTaskPage] = useState(1);
  const [modalArtifacts, setModalArtifacts] = useState<AdminArtifactItem[]>([]);
  const [modalArtifactTotal, setModalArtifactTotal] = useState(0);
  const [modalArtifactPage, setModalArtifactPage] = useState(1);

  const flash = (kind: "ok" | "err", text: string, taskId?: string) => {
    setNotice({ kind, text, taskId });
  };

  const switchTab = (next: AdminTab) => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      !prefersReduced &&
      typeof document !== "undefined" &&
      "startViewTransition" in document &&
      typeof document.startViewTransition === "function"
    ) {
      document.startViewTransition(() => setActiveTab(next));
    } else {
      setActiveTab(next);
    }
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
      const qs = new URLSearchParams({
        q: artifactQ,
        visibility: artifactVis,
        limit: String(ARTIFACT_PAGE_SIZE),
        offset: String((artifactPage - 1) * ARTIFACT_PAGE_SIZE),
      });
      if (artifactUserFilter) {
        qs.set("userId", artifactUserFilter.id);
      }
      const res = await fetch(`/api/admin/artifacts?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setArtifacts(data.items ?? []);
        setArtifactTotal(data.total ?? 0);
      }
    } finally {
      setLoadingTab(false);
    }
  }, [artifactQ, artifactVis, artifactPage, artifactUserFilter]);

  const loadTasks = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({
        status: taskStatus,
        q: taskQ,
        limit: String(TASK_PAGE_SIZE),
        offset: String((taskPage - 1) * TASK_PAGE_SIZE),
      });
      if (taskUserFilter) {
        qs.set("userId", taskUserFilter.id);
      }
      const res = await fetch(`/api/admin/tasks?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setTasks(data.items ?? []);
        setTaskTotal(data.total ?? 0);
      }
    } finally {
      setLoadingTab(false);
    }
  }, [taskStatus, taskQ, taskPage, taskUserFilter]);

  const loadGlossary = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({
        q: glossaryQ,
        domain: glossaryDomain,
        limit: String(GLOSSARY_PAGE_SIZE),
        offset: String((glossaryPage - 1) * GLOSSARY_PAGE_SIZE),
      });
      const res = await fetch(`/api/admin/glossary?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setGlossary(data.items ?? []);
        setGlossaryTotal(data.total ?? 0);
      }
    } finally {
      setLoadingTab(false);
    }
  }, [glossaryQ, glossaryDomain, glossaryPage]);

  const loadUsers = useCallback(async () => {
    setLoadingTab(true);
    try {
      const qs = new URLSearchParams({
        q: userQ,
        limit: String(USER_PAGE_SIZE),
        offset: String((userPage - 1) * USER_PAGE_SIZE),
      });
      const res = await fetch(`/api/admin/users?${qs}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.items ?? []);
        setUserTotal(data.total ?? 0);
        setCurrentAdminId(data.currentAdminId ?? "");
      }
    } finally {
      setLoadingTab(false);
    }
  }, [userQ, userPage]);

  const loadInspectedUserProfile = useCallback(async (uid: string) => {
    const res = await fetch(`/api/admin/users/${uid}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setInspectedUser(data.user ?? null);
      if (data.currentAdminId) {
        setCurrentAdminId(data.currentAdminId);
      }
    }
  }, []);

  const loadInspectedUserContent = useCallback(
    async (uid: string, tab: UserModalTab, tPage: number, aPage: number) => {
      setModalLoading(true);
      try {
        if (tab === "tasks") {
          const qs = new URLSearchParams({
            userId: uid,
            limit: String(MODAL_PAGE_SIZE),
            offset: String((tPage - 1) * MODAL_PAGE_SIZE),
          });
          const res = await fetch(`/api/admin/tasks?${qs}`, { cache: "no-store" });
          if (res.ok) {
            const data = await res.json();
            setModalTasks(data.items ?? []);
            setModalTaskTotal(data.total ?? 0);
          }
        } else {
          const qs = new URLSearchParams({
            userId: uid,
            limit: String(MODAL_PAGE_SIZE),
            offset: String((aPage - 1) * MODAL_PAGE_SIZE),
          });
          const res = await fetch(`/api/admin/artifacts?${qs}`, { cache: "no-store" });
          if (res.ok) {
            const data = await res.json();
            setModalArtifacts(data.items ?? []);
            setModalArtifactTotal(data.total ?? 0);
          }
        }
      } finally {
        setModalLoading(false);
      }
    },
    [],
  );

  const openUserModal = (uid: string, initialTab: UserModalTab = "tasks") => {
    setInspectedUserId(uid);
    setInspectedUser(null);
    setModalTab(initialTab);
    setModalTaskPage(1);
    setModalArtifactPage(1);
    setModalTasks([]);
    setModalArtifacts([]);
    userModalRef.current?.showModal();
  };

  const closeUserModal = () => {
    userModalRef.current?.close();
    setInspectedUserId(null);
  };

  const refreshAllVisible = async () => {
    const jobs: Array<Promise<unknown>> = [loadOverview()];
    if (activeTab === "artifacts") jobs.push(loadArtifacts());
    else if (activeTab === "tasks") jobs.push(loadTasks());
    else if (activeTab === "glossary") jobs.push(loadGlossary());
    else if (activeTab === "users") jobs.push(loadUsers());

    if (inspectedUserId) {
      jobs.push(loadInspectedUserProfile(inspectedUserId));
      jobs.push(
        loadInspectedUserContent(
          inspectedUserId,
          modalTab,
          modalTaskPage,
          modalArtifactPage,
        ),
      );
    }
    await Promise.all(jobs);
  };

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab === "artifacts") void loadArtifacts();
    else if (activeTab === "tasks") void loadTasks();
    else if (activeTab === "glossary") void loadGlossary();
    else if (activeTab === "users") void loadUsers();
  }, [activeTab, loadArtifacts, loadTasks, loadGlossary, loadUsers]);

  useEffect(() => {
    if (!inspectedUserId) return;
    void loadInspectedUserProfile(inspectedUserId);
  }, [inspectedUserId, loadInspectedUserProfile]);

  useEffect(() => {
    if (!inspectedUserId) return;
    void loadInspectedUserContent(
      inspectedUserId,
      modalTab,
      modalTaskPage,
      modalArtifactPage,
    );
  }, [
    inspectedUserId,
    modalTab,
    modalTaskPage,
    modalArtifactPage,
    loadInspectedUserContent,
  ]);

  const jumpToUserArtifacts = (u: { id: string; name: string; email: string }) => {
    setArtifactUserFilter({ id: u.id, label: `${u.name} (${u.email})` });
    setArtifactPage(1);
    closeUserModal();
    switchTab("artifacts");
  };

  const jumpToUserTasks = (u: { id: string; name: string; email: string }) => {
    setTaskUserFilter({ id: u.id, label: `${u.name} (${u.email})` });
    setTaskPage(1);
    closeUserModal();
    switchTab("tasks");
  };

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

  const openReindexModal = () => {
    setReindexError(null);
    reindexModalRef.current?.showModal();
  };

  const runManualReindex = async () => {
    setBusyId("reindex");
    setReindexError(null);
    try {
      const res = await fetch("/api/admin/artifacts/reindex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deduplicateByModVersion: reindexDeduplicate,
          verifyR2Bundles: reindexVerifyR2,
          invalidatePackCache: reindexInvalidatePacks,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "重新索引失败");
      setReindexReport((body.report as ReindexReport) ?? null);
      flash("ok", body.message ?? "已完成全部成品重新索引");
      await refreshAllVisible();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "重新索引失败";
      setReindexError(msg);
      flash("err", msg);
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
      await refreshAllVisible();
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
      flash("ok", `已重新打包并刷新缓存：${body.fileName}`);
      await refreshAllVisible();
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "重打包失败");
    } finally {
      setBusyId(null);
    }
  };

  const openRetranslateModal = (item: AdminArtifactItem) => {
    setRetranslateTarget(item);
    setRetranslateNotes("");
    setRetranslateError(null);
    retranslateModalRef.current?.showModal();
  };

  const confirmRetranslateArtifact = async () => {
    if (!retranslateTarget) return;
    setBusyId(`retranslate:${retranslateTarget.artifactId}`);
    setRetranslateError(null);
    try {
      const res = await fetch(`/api/admin/artifacts/${retranslateTarget.artifactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "retranslate",
          userNotes: retranslateNotes.trim() || undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "触发重新翻译失败");
      retranslateModalRef.current?.close();
      flash(
        "ok",
        body.message ?? `已派发「${retranslateTarget.displayName}」重新翻译任务`,
        typeof body.taskId === "string" ? body.taskId : undefined,
      );
      await refreshAllVisible();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "触发重新翻译失败";
      setRetranslateError(msg);
      flash("err", msg);
    } finally {
      setBusyId(null);
    }
  };

  const deleteArtifact = async (item: AdminArtifactItem) => {
    if (!window.confirm(`确定彻底删除 ${item.displayName} v${item.modVersion} 的翻译成品与存储文件吗？`)) {
      return;
    }
    setBusyId(`del:${item.artifactId}`);
    try {
      const res = await fetch(`/api/admin/artifacts/${item.artifactId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("删除成品失败");
      flash("ok", `已删除成品 ${item.displayName}`);
      await refreshAllVisible();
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
          ? "已强制终止任务并释放锁"
          : action === "retry_agent"
            ? "已切换高级探索模式并重新入队"
            : "已重新入队解析与翻译",
      );
      await refreshAllVisible();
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
      await refreshAllVisible();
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
      flash("ok", "术语已保存至词库");
      await refreshAllVisible();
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
      flash("ok", `批量导入完成，共写入/更新 ${body.imported} 条术语`);
      await refreshAllVisible();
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
      await refreshAllVisible();
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  };

  const updateUser = async (
    u: Pick<AdminUserItem, "id" | "name">,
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
      await refreshAllVisible();
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "更新失败");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            广场成品
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">
            {overview?.artifacts.total ?? "—"}
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            {overview?.artifacts.publicCount ?? 0} 公开 · {overview?.artifacts.hiddenCount ?? 0} 隐藏
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            翻译任务
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">
            {overview?.tasks.total ?? "—"}
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            {overview?.tasks.active ?? 0} 进行中 · {overview?.tasks.failed ?? 0} 失败
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            词库 / 用户
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">
            {overview?.glossary.total.toLocaleString() ?? "—"}
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
            {overview?.users.total ?? 0} 用户 · {overview?.tasks.totalTokens.toLocaleString() ?? 0} Tokens
          </p>
        </div>

        <div className="surface-card flex flex-col justify-between gap-2 rounded-2xl p-4">
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            索引与存储运维
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={busyId === "reindex"}
              onClick={openReindexModal}
              className="btn-primary min-h-9 w-full whitespace-nowrap px-3 py-1.5 text-xs"
            >
              {busyId === "reindex" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>重新索引成品</span>
            </button>
            <button
              type="button"
              disabled={busyId === "cleanup"}
              onClick={triggerCleanup}
              className="btn-secondary min-h-9 w-full whitespace-nowrap px-3 py-1.5 text-xs"
            >
              {busyId === "cleanup" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>触发清理巡检</span>
            </button>
          </div>
        </div>
      </section>

      {/* Live Notice */}
      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium"
          style={{
            borderColor: notice.kind === "err" ? "var(--danger)" : "var(--success)",
            color: notice.kind === "err" ? "var(--danger)" : "var(--success)",
            backgroundColor:
              notice.kind === "err"
                ? "color-mix(in oklab, var(--danger) 8%, transparent)"
                : "color-mix(in oklab, var(--success) 8%, transparent)",
          }}
        >
          <span className="flex flex-wrap items-center gap-2">
            {notice.kind === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
            {notice.taskId && (
              <Link
                href={`/tasks/${notice.taskId}`}
                className="font-semibold underline"
                style={{ color: "inherit" }}
              >
                查看翻译进度 →
              </Link>
            )}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Single-Row Scrollable Tablist */}
      <div role="tablist" aria-label="管理模块切换" className="tab-strip">
        {TABS.map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              id={`admin-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={(e) => {
                switchTab(id);
                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className="tab-item"
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Artifacts */}
      {activeTab === "artifacts" && (
        <section
          key="panel-artifacts"
          role="tabpanel"
          aria-labelledby="admin-tab-artifacts"
          className="tab-panel-animate space-y-4"
        >
          {artifactUserFilter && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm"
              style={{
                borderColor: "var(--brand)",
                backgroundColor: "color-mix(in oklab, var(--brand) 8%, var(--surface-card))",
              }}
            >
              <span className="flex items-center gap-2 font-medium">
                <UserRound className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
                <span>当前仅查看用户「{artifactUserFilter.label}」首次贡献的成品</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openUserModal(artifactUserFilter.id, "artifacts")}
                  className="cursor-pointer text-xs font-semibold underline"
                  style={{ color: "var(--brand)" }}
                >
                  打开用户管理
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArtifactUserFilter(null);
                    setArtifactPage(1);
                  }}
                  className="btn-secondary min-h-8 px-2.5 py-0.5 text-xs"
                >
                  清除筛选
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="search"
              value={artifactQ}
              onChange={(e) => {
                setArtifactQ(e.target.value);
                setArtifactPage(1);
              }}
              placeholder="搜索模组名 / ModID / MC 版本 / 提交用户…"
              aria-label="搜索成品"
              className="field-input flex-1 rounded-xl px-3.5 py-2"
            />
            <select
              value={artifactVis}
              onChange={(e) => {
                setArtifactVis(e.target.value as "all" | "public" | "hidden");
                setArtifactPage(1);
              }}
              aria-label="筛选可见性"
              className="field-input rounded-xl sm:w-40"
            >
              <option value="all">全部状态</option>
              <option value="public">仅公开</option>
              <option value="hidden">仅隐藏</option>
            </select>
            <button
              type="button"
              disabled={busyId === "reindex"}
              onClick={openReindexModal}
              className="btn-secondary shrink-0 text-xs sm:text-sm"
            >
              {busyId === "reindex" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Database className="h-4 w-4" aria-hidden="true" />
              )}
              <span>重新索引全部成品</span>
            </button>
          </div>

          <div className="space-y-3">
            {loadingTab ? (
              <div className="py-12 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
              </div>
            ) : artifacts.length === 0 ? (
              <p className="surface-card rounded-2xl py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                暂无成品记录
              </p>
            ) : (
              artifacts.map((item) => (
                <div
                  key={item.artifactId}
                  className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className="rounded-md px-2 py-0.5 font-semibold"
                        style={{
                          backgroundColor: item.isPublic
                            ? "color-mix(in oklab, var(--success) 12%, transparent)"
                            : "color-mix(in oklab, var(--warning) 14%, transparent)",
                          color: item.isPublic ? "var(--success)" : "var(--warning)",
                        }}
                      >
                        {item.isPublic ? "广场公开" : "已隐藏"}
                      </span>
                      <span style={{ color: "var(--text-secondary)" }}>
                        {LOADER_LABELS[item.loader]} · MC {item.mcVersion}
                      </span>
                      <span style={{ color: "var(--text-muted)" }}>
                        {item.entryCount} 条 · {item.downloadCount} 下载
                        {typeof item.reuseCount === "number" && item.reuseCount > 0
                          ? ` · 复用 ${item.reuseCount} 次`
                          : ""}{" "}
                        · {item.packCached ? "ZIP已缓存" : "按需重打"} ·{" "}
                        <time dateTime={item.createdAt}>
                          {formatDateTimeCN(item.createdAt, { includeYear: true })}
                        </time>
                      </span>
                    </div>

                    <p className="truncate font-bold">
                      <Link
                        href={`/artifacts/${item.artifactId}`}
                        className="no-underline hover:underline"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {item.displayName} v{item.modVersion}
                      </Link>
                      <span
                        className="ms-2 font-mono text-xs font-normal"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {item.modId}
                      </span>
                    </p>

                    {/* Clickable First Contributor Link (Provenance) */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {item.creator ? (
                        <button
                          type="button"
                          onClick={() => openUserModal(item.creator!.id, "artifacts")}
                          className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 font-medium transition-colors hover:border-[var(--brand)]"
                          style={{
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--surface-elevated)",
                            color: "var(--text-primary)",
                          }}
                          title="点击查看并管理该首次贡献者的任务与成品"
                        >
                          <UserRound className="h-3.5 w-3.5" style={{ color: "var(--brand)" }} aria-hidden="true" />
                          <span style={{ color: "var(--text-muted)" }}>首次贡献：</span>
                          <span>{item.creator.name}</span>
                          <span className="font-mono" style={{ color: "var(--text-muted)" }}>
                            ({item.creator.email})
                          </span>
                          {item.creator.banned && (
                            <span
                              className="rounded px-1.5 py-0.2 text-[11px] font-semibold"
                              style={{
                                backgroundColor: "color-mix(in oklab, var(--danger) 14%, transparent)",
                                color: "var(--danger)",
                              }}
                            >
                              已封禁
                            </span>
                          )}
                        </button>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>首次贡献者：匿名 / 系统</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.artifactId}
                      onClick={() => toggleArtifactVisibility(item)}
                      className="btn-secondary min-h-9 px-3 text-xs"
                    >
                      {item.isPublic ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>下架</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>公开</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `retranslate:${item.artifactId}`}
                      onClick={() => openRetranslateModal(item)}
                      className="btn-secondary min-h-9 px-3 text-xs"
                      style={{ borderColor: "var(--brand)", color: "var(--brand)" }}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>重新翻译</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `rebuild:${item.artifactId}`}
                      onClick={() => rebuildArtifactPack(item)}
                      className="btn-secondary min-h-9 px-3 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>重建 ZIP</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `del:${item.artifactId}`}
                      onClick={() => deleteArtifact(item)}
                      className="btn-secondary min-h-9 px-3 text-xs"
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

          <Pagination
            page={artifactPage}
            pageSize={ARTIFACT_PAGE_SIZE}
            total={artifactTotal}
            onPageChange={setArtifactPage}
            ariaLabel="成品列表分页"
          />
        </section>
      )}

      {/* Tab 2: Tasks */}
      {activeTab === "tasks" && (
        <section
          key="panel-tasks"
          role="tabpanel"
          aria-labelledby="admin-tab-tasks"
          className="tab-panel-animate space-y-4"
        >
          {taskUserFilter && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm"
              style={{
                borderColor: "var(--brand)",
                backgroundColor: "color-mix(in oklab, var(--brand) 8%, var(--surface-card))",
              }}
            >
              <span className="flex items-center gap-2 font-medium">
                <UserRound className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
                <span>当前仅查看用户「{taskUserFilter.label}」提交的任务</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openUserModal(taskUserFilter.id, "tasks")}
                  className="cursor-pointer text-xs font-semibold underline"
                  style={{ color: "var(--brand)" }}
                >
                  打开用户管理
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTaskUserFilter(null);
                    setTaskPage(1);
                  }}
                  className="btn-secondary min-h-8 px-2.5 py-0.5 text-xs"
                >
                  清除筛选
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="search"
              value={taskQ}
              onChange={(e) => {
                setTaskQ(e.target.value);
                setTaskPage(1);
              }}
              placeholder="搜索文件名 / ModID / SHA-256 / 用户名…"
              aria-label="搜索任务"
              className="field-input flex-1 rounded-xl px-3.5 py-2"
            />
            <div className="flex gap-2">
              <select
                value={taskStatus}
                onChange={(e) => {
                  setTaskStatus(e.target.value);
                  setTaskPage(1);
                }}
                aria-label="筛选任务状态"
                className="field-input flex-1 rounded-xl sm:w-44"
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
                className="btn-secondary px-3.5 text-sm"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>刷新</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {loadingTab ? (
              <div className="py-12 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
              </div>
            ) : tasks.length === 0 ? (
              <p className="surface-card rounded-2xl py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                暂无任务记录
              </p>
            ) : (
              tasks.map((t) => {
                const isActive = !TERMINAL_TASK_STATUSES.includes(t.status);
                const isSuccess = t.status === "completed" || t.status === "reused_artifact";
                const statusColor =
                  t.status === "failed"
                    ? "var(--danger)"
                    : t.status === "cancelled"
                      ? "var(--text-muted)"
                      : isSuccess
                        ? "var(--success)"
                        : "var(--brand)";

                return (
                  <div
                    key={t.id}
                    className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-full px-2.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor: `color-mix(in oklab, ${statusColor} 12%, transparent)`,
                            color: statusColor,
                          }}
                        >
                          {TASK_STATUS_LABELS[t.status] ?? t.status}
                        </span>
                        <span style={{ color: "var(--text-muted)" }}>
                          模式：
                          {t.mode === "builtin_extract"
                            ? "内置中文提取"
                            : t.mode === "agent_fallback"
                              ? "探索模式"
                              : "常规翻译"}{" "}
                          · 进度 {t.progressDone}/{t.progressTotal} ·{" "}
                          {t.tokenUsed.toLocaleString()} Tokens ·{" "}
                          <time dateTime={t.createdAt}>
                            {formatDateTimeCN(t.createdAt, { includeYear: true })}
                          </time>
                        </span>
                      </div>
                      <p className="truncate font-bold">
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
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {t.submitterId ? (
                          <button
                            type="button"
                            onClick={() => openUserModal(t.submitterId!, "tasks")}
                            className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 font-medium transition-colors hover:border-[var(--brand)]"
                            style={{
                              borderColor: "var(--border-subtle)",
                              backgroundColor: "var(--surface-elevated)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <UserRound className="h-3.5 w-3.5" style={{ color: "var(--brand)" }} aria-hidden="true" />
                            <span>{t.submitter}</span>
                          </button>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>提交者：{t.submitter}</span>
                        )}
                      </div>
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
                            className="btn-secondary min-h-9 px-3 text-xs"
                            style={{ borderColor: "var(--brand)", color: "var(--brand)" }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>重试</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `retry_agent:${t.id}`}
                            onClick={() => actOnTask(t.id, "retry_agent")}
                            className="btn-secondary min-h-9 px-3 text-xs"
                          >
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>探索重试</span>
                          </button>
                        </>
                      )}
                      {isActive && (
                        <button
                          type="button"
                          disabled={busyId === `cancel:${t.id}`}
                          onClick={() => actOnTask(t.id, "cancel")}
                          className="btn-secondary min-h-9 px-3 text-xs"
                          style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>中止</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `deltask:${t.id}`}
                        onClick={() => deleteTask(t.id)}
                        className="btn-secondary min-h-9 px-3 text-xs"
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

          <Pagination
            page={taskPage}
            pageSize={TASK_PAGE_SIZE}
            total={taskTotal}
            onPageChange={setTaskPage}
            ariaLabel="任务列表分页"
          />
        </section>
      )}

      {/* Tab 3: Glossary */}
      {activeTab === "glossary" && (
        <section
          key="panel-glossary"
          role="tabpanel"
          aria-labelledby="admin-tab-glossary"
          className="tab-panel-animate space-y-6"
        >
          <div
            className="surface-elevated rounded-xl px-4 py-3 text-xs leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            内置标准译名词库节选并改编自{" "}
            <a
              href="https://zh.minecraft.wiki/w/Minecraft_Wiki:%E8%AF%91%E5%90%8D%E6%A0%87%E5%87%86%E5%8C%96?variant=zh-cn"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: "var(--brand)" }}
            >
              中文 Minecraft Wiki《译名标准化》
            </a>
            （Minecraft Wiki 社区贡献者），采用{" "}
            <a
              href="https://creativecommons.org/licenses/by-nc-sa/3.0/deed.zh-hans"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2"
              style={{ color: "var(--brand)" }}
            >
              CC BY-NC-SA 3.0
            </a>{" "}
            协议授权，请保持署名、非商业性使用与相同方式共享。
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <form onSubmit={handleAddGlossary} className="surface-card space-y-3 rounded-2xl p-5">
              <h2 className="flex items-center gap-1.5 text-base font-bold">
                <Plus className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
                <span>新增或覆盖术语</span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  placeholder="英文原文（如 Soul Lantern）"
                  aria-label="英文原文"
                  className="field-input rounded-xl px-3 py-2"
                />
                <input
                  type="text"
                  required
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  placeholder="简体中文译名（如 灵魂灯笼）"
                  aria-label="简体中文译名"
                  className="field-input rounded-xl px-3 py-2"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value as GlossaryDomain)}
                  aria-label="术语领域"
                  className="field-input w-full rounded-xl"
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
                  className="field-input rounded-xl px-3 py-2"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === "add-glossary"}
                className="btn-primary text-sm"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>保存术语</span>
              </button>
            </form>

            <form
              onSubmit={handleBulkImportGlossary}
              className="surface-card space-y-3 rounded-2xl p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-base font-bold">
                  <Upload className="h-4 w-4" style={{ color: "var(--brand)" }} aria-hidden="true" />
                  <span>批量导入（JSON 或 English=中文）</span>
                </h2>
                <select
                  value={bulkDomain}
                  onChange={(e) => setBulkDomain(e.target.value as GlossaryDomain)}
                  aria-label="批量导入领域"
                  className="field-input min-h-9 w-40 rounded-lg text-xs"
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
                placeholder={
                  '每行一条，例如：\nCopper Block=铜块\nDeepslate Ore=深板岩矿石\n或粘贴 {"Copper Block": "铜块"}'
                }
                aria-label="批量术语内容"
                className="field-input w-full rounded-xl p-3 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={busyId === "bulk-glossary"}
                className="btn-primary text-sm"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>执行导入</span>
              </button>
            </form>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="search"
              value={glossaryQ}
              onChange={(e) => {
                setGlossaryQ(e.target.value);
                setGlossaryPage(1);
              }}
              placeholder="搜索英文或中文术语…"
              aria-label="搜索术语"
              className="field-input flex-1 rounded-xl px-3.5 py-2"
            />
            <select
              value={glossaryDomain}
              onChange={(e) => {
                setGlossaryDomain(e.target.value);
                setGlossaryPage(1);
              }}
              aria-label="筛选术语领域"
              className="field-input rounded-xl sm:w-44"
            >
              <option value="all">全部领域</option>
              {GLOSSARY_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {DOMAIN_LABELS[d]}
                </option>
              ))}
            </select>
          </div>

          <div tabIndex={0} role="region" aria-label="标准译名词库列表" className="table-wrapper">
            <table
              className="bilingual-table text-sm"
              style={
                {
                  "--label-2": '"简体中文译名"',
                  "--label-3": '"领域"',
                  "--label-4": '"操作"',
                } as React.CSSProperties
              }
            >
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
                          className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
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

          <Pagination
            page={glossaryPage}
            pageSize={GLOSSARY_PAGE_SIZE}
            total={glossaryTotal}
            onPageChange={setGlossaryPage}
            ariaLabel="术语词库分页"
          />
        </section>
      )}

      {/* Tab 4: Users */}
      {activeTab === "users" && (
        <section
          key="panel-users"
          role="tabpanel"
          aria-labelledby="admin-tab-users"
          className="tab-panel-animate space-y-4"
        >
          <input
            type="search"
            value={userQ}
            onChange={(e) => {
              setUserQ(e.target.value);
              setUserPage(1);
            }}
            placeholder="搜索用户名或邮箱…"
            aria-label="搜索用户"
            className="field-input w-full rounded-xl px-3.5 py-2 sm:max-w-md"
          />

          <div className="space-y-3">
            {loadingTab ? (
              <div className="py-12 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
              </div>
            ) : users.length === 0 ? (
              <p className="surface-card rounded-2xl py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                暂无用户记录
              </p>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentAdminId;
                return (
                  <div
                    key={u.id}
                    className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-md px-2 py-0.5 font-semibold"
                          style={{
                            backgroundColor:
                              u.role === "admin"
                                ? "color-mix(in oklab, var(--brand) 12%, transparent)"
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
                              backgroundColor: "color-mix(in oklab, var(--danger) 12%, transparent)",
                              color: "var(--danger)",
                            }}
                          >
                            已封禁{u.banReason ? `：${u.banReason}` : ""}
                          </span>
                        )}
                        <span style={{ color: "var(--text-muted)" }}>
                          首次贡献成品：{u.artifactCount ?? 0} 个 · 任务记录：{u.taskCount} 次
                          {typeof u.reusedTaskCount === "number" && u.reusedTaskCount > 0
                            ? `（含复用 ${u.reusedTaskCount}）`
                            : ""}{" "}
                          · 注册于{" "}
                          <time dateTime={u.createdAt}>
                            {formatDateTimeCN(u.createdAt, { includeYear: true })}
                          </time>
                        </span>
                      </div>
                      <p className="truncate font-bold">
                        {u.name}
                        <span
                          className="ms-2 font-mono text-xs font-normal"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {u.email}
                        </span>
                        {isSelf && (
                          <span className="ms-2 text-xs" style={{ color: "var(--brand)" }}>
                            (当前账号)
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openUserModal(u.id, "tasks")}
                        className="btn-secondary min-h-9 px-3 text-xs"
                        style={{ borderColor: "var(--brand)", color: "var(--brand)" }}
                      >
                        <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>任务与成品</span>
                      </button>

                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === `user:${u.id}`}
                            onClick={() =>
                              updateUser(u, { role: u.role === "admin" ? "user" : "admin" })
                            }
                            className="btn-secondary min-h-9 px-3 text-xs"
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
                                const reason =
                                  window.prompt("请输入封禁原因（可选）：", "恶意刷任务") ?? "";
                                void updateUser(u, { banned: true, banReason: reason || null });
                              }
                            }}
                            className="btn-secondary min-h-9 px-3 text-xs"
                            style={{
                              borderColor: u.banned ? "var(--success)" : "var(--danger)",
                              color: u.banned ? "var(--success)" : "var(--danger)",
                            }}
                          >
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{u.banned ? "解除封禁" : "封禁上传"}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <Pagination
            page={userPage}
            pageSize={USER_PAGE_SIZE}
            total={userTotal}
            onPageChange={setUserPage}
            ariaLabel="用户列表分页"
          />
        </section>
      )}

      {/* User Inspection & Management Modal (<dialog>) */}
      <dialog
        ref={userModalRef}
        aria-labelledby={userModalTitleId}
        onClose={() => setInspectedUserId(null)}
        className="modal-dialog modal-dialog-wide"
      >
        <div className="space-y-5 p-5 sm:p-6">
          {/* Modal Header */}
          <div
            className="flex items-start justify-between gap-3 border-b pb-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 id={userModalTitleId} className="truncate text-lg font-bold sm:text-xl">
                  {inspectedUser ? inspectedUser.name : "加载用户信息…"}
                </h1>
                {inspectedUser && (
                  <span
                    className="rounded-md px-2 py-0.5 text-xs font-semibold"
                    style={{
                      backgroundColor:
                        inspectedUser.role === "admin"
                          ? "color-mix(in oklab, var(--brand) 12%, transparent)"
                          : "var(--surface-elevated)",
                      color:
                        inspectedUser.role === "admin"
                          ? "var(--brand)"
                          : "var(--text-muted)",
                    }}
                  >
                    {inspectedUser.role === "admin" ? "管理员" : "普通用户"}
                  </span>
                )}
                {inspectedUser?.banned && (
                  <span
                    className="rounded-md px-2 py-0.5 text-xs font-semibold"
                    style={{
                      backgroundColor: "color-mix(in oklab, var(--danger) 12%, transparent)",
                      color: "var(--danger)",
                    }}
                  >
                    已封禁{inspectedUser.banReason ? `：${inspectedUser.banReason}` : ""}
                  </span>
                )}
              </div>
              {inspectedUser && (
                <p className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                  <span className="font-mono">{inspectedUser.email}</span> · 首次贡献成品{" "}
                  {inspectedUser.artifactCount} · 任务 {inspectedUser.taskCount}
                  {typeof inspectedUser.reusedTaskCount === "number" &&
                  inspectedUser.reusedTaskCount > 0
                    ? `（复用 ${inspectedUser.reusedTaskCount}）`
                    : ""}{" "}
                  · {(inspectedUser.totalTokens ?? 0).toLocaleString()} Tokens
                </p>
              )}
            </div>

            <button
              type="button"
              autoFocus
              onClick={closeUserModal}
              aria-label="关闭用户管理窗口"
              className="inline-flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            >
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          </div>

          {/* Quick User Moderation Bar */}
          {inspectedUser && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => jumpToUserTasks(inspectedUser)}
                  className="btn-secondary min-h-9 px-3 text-xs"
                >
                  <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>在任务调度中筛选</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToUserArtifacts(inspectedUser)}
                  className="btn-secondary min-h-9 px-3 text-xs"
                >
                  <Package className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>在成品管理中筛选</span>
                </button>
              </div>

              {inspectedUser.id !== currentAdminId && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === `user:${inspectedUser.id}`}
                    onClick={() =>
                      updateUser(inspectedUser, {
                        role: inspectedUser.role === "admin" ? "user" : "admin",
                      })
                    }
                    className="btn-secondary min-h-9 px-3 text-xs"
                  >
                    {inspectedUser.role === "admin" ? (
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
                    disabled={busyId === `user:${inspectedUser.id}`}
                    onClick={() => {
                      if (inspectedUser.banned) {
                        void updateUser(inspectedUser, { banned: false, banReason: null });
                      } else {
                        const reason =
                          window.prompt("请输入封禁原因（可选）：", "恶意刷任务") ?? "";
                        void updateUser(inspectedUser, {
                          banned: true,
                          banReason: reason || null,
                        });
                      }
                    }}
                    className="btn-secondary min-h-9 px-3 text-xs"
                    style={{
                      borderColor: inspectedUser.banned ? "var(--success)" : "var(--danger)",
                      color: inspectedUser.banned ? "var(--success)" : "var(--danger)",
                    }}
                  >
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{inspectedUser.banned ? "解除封禁" : "封禁上传"}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Inner Sub-tabs: Tasks vs Artifacts */}
          <div role="tablist" aria-label="用户关联内容" className="tab-strip">
            <button
              type="button"
              role="tab"
              aria-selected={modalTab === "tasks"}
              onClick={() => setModalTab("tasks")}
              className="tab-item text-sm"
            >
              <ListChecks className="h-4 w-4" aria-hidden="true" />
              <span>提交的任务 ({inspectedUser?.taskCount ?? modalTaskTotal})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modalTab === "artifacts"}
              onClick={() => setModalTab("artifacts")}
              className="tab-item text-sm"
            >
              <Package className="h-4 w-4" aria-hidden="true" />
              <span>首次贡献成品 ({inspectedUser?.artifactCount ?? modalArtifactTotal})</span>
            </button>
          </div>

          {/* Modal Tab Content */}
          {modalLoading ? (
            <div className="py-10 text-center">
              <Loader2 className="mx-auto h-6 w-6 animate-spin" style={{ color: "var(--brand)" }} />
            </div>
          ) : modalTab === "tasks" ? (
            <div key="modal-tasks" className="tab-panel-animate space-y-3">
              {modalTasks.length === 0 ? (
                <p className="py-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                  该用户暂未提交任何任务
                </p>
              ) : (
                <div className="max-h-80 space-y-2.5 overflow-y-auto pe-1" style={{ overscrollBehavior: "contain" }}>
                  {modalTasks.map((t) => {
                    const isActive = !TERMINAL_TASK_STATUSES.includes(t.status);
                    const isSuccess = t.status === "completed" || t.status === "reused_artifact";
                    const statusColor =
                      t.status === "failed"
                        ? "var(--danger)"
                        : t.status === "cancelled"
                          ? "var(--text-muted)"
                          : isSuccess
                            ? "var(--success)"
                            : "var(--brand)";

                    return (
                      <div
                        key={t.id}
                        className="surface-elevated flex flex-col gap-2.5 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className="rounded-full px-2 py-0.5 font-semibold"
                              style={{
                                backgroundColor: `color-mix(in oklab, ${statusColor} 12%, transparent)`,
                                color: statusColor,
                              }}
                            >
                              {TASK_STATUS_LABELS[t.status] ?? t.status}
                            </span>
                            <span style={{ color: "var(--text-muted)" }}>
                              {t.progressDone}/{t.progressTotal} · {t.tokenUsed.toLocaleString()} Tokens ·{" "}
                              <time dateTime={t.createdAt}>
                                {formatDateTimeCN(t.createdAt)}
                              </time>
                            </span>
                          </div>
                          <p className="truncate text-sm font-semibold">
                            <Link
                              href={`/tasks/${t.id}`}
                              onClick={closeUserModal}
                              className="no-underline hover:underline"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {t.modInfo
                                ? `${t.modInfo.displayName} v${t.modInfo.modVersion}`
                                : t.fileName}
                            </Link>
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap gap-1.5">
                          {t.hasTmpFile && t.status === "failed" && (
                            <button
                              type="button"
                              disabled={busyId === `retry:${t.id}`}
                              onClick={() => actOnTask(t.id, "retry")}
                              className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                              style={{ borderColor: "var(--brand)", color: "var(--brand)" }}
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>重试</span>
                            </button>
                          )}
                          {isActive && (
                            <button
                              type="button"
                              disabled={busyId === `cancel:${t.id}`}
                              onClick={() => actOnTask(t.id, "cancel")}
                              className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                              style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>中止</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === `deltask:${t.id}`}
                            onClick={() => deleteTask(t.id)}
                            className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                            style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>删除</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <Pagination
                page={modalTaskPage}
                pageSize={MODAL_PAGE_SIZE}
                total={modalTaskTotal}
                onPageChange={setModalTaskPage}
                ariaLabel="该用户任务分页"
              />
            </div>
          ) : (
            <div key="modal-artifacts" className="tab-panel-animate space-y-3">
              {modalArtifacts.length === 0 ? (
                <p className="py-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                  该用户暂无关联的汉化成品
                </p>
              ) : (
                <div className="max-h-80 space-y-2.5 overflow-y-auto pe-1" style={{ overscrollBehavior: "contain" }}>
                  {modalArtifacts.map((item) => (
                    <div
                      key={item.artifactId}
                      className="surface-elevated flex flex-col gap-2.5 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className="rounded-md px-2 py-0.5 font-semibold"
                            style={{
                              backgroundColor: item.isPublic
                                ? "color-mix(in oklab, var(--success) 12%, transparent)"
                                : "color-mix(in oklab, var(--warning) 14%, transparent)",
                              color: item.isPublic ? "var(--success)" : "var(--warning)",
                            }}
                          >
                            {item.isPublic ? "公开" : "隐藏"}
                          </span>
                          <span style={{ color: "var(--text-muted)" }}>
                            {LOADER_LABELS[item.loader]} · MC {item.mcVersion} · {item.entryCount} 条
                          </span>
                        </div>
                        <p className="truncate text-sm font-semibold">
                          <Link
                            href={`/artifacts/${item.artifactId}`}
                            onClick={closeUserModal}
                            className="no-underline hover:underline"
                            style={{ color: "var(--text-primary)" }}
                          >
                            {item.displayName} v{item.modVersion}
                          </Link>
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === item.artifactId}
                          onClick={() => toggleArtifactVisibility(item)}
                          className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                        >
                          {item.isPublic ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>下架</span>
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>公开</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `retranslate:${item.artifactId}`}
                          onClick={() => openRetranslateModal(item)}
                          className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                          style={{ borderColor: "var(--brand)", color: "var(--brand)" }}
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>重翻</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `rebuild:${item.artifactId}`}
                          onClick={() => rebuildArtifactPack(item)}
                          className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>重建</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `del:${item.artifactId}`}
                          onClick={() => deleteArtifact(item)}
                          className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
                          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>删除</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <Pagination
                page={modalArtifactPage}
                pageSize={MODAL_PAGE_SIZE}
                total={modalArtifactTotal}
                onPageChange={setModalArtifactPage}
                ariaLabel="该用户成品分页"
              />
            </div>
          )}
        </div>
      </dialog>
      {/* Manual Reindex All Artifacts Modal (<dialog>) */}
      <dialog
        ref={reindexModalRef}
        aria-labelledby={reindexModalTitleId}
        className="modal-dialog modal-dialog-wide"
      >
        <div className="space-y-5 p-5 sm:p-6">
          <div
            className="flex items-start justify-between gap-3 border-b pb-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div>
              <h2 id={reindexModalTitleId} className="text-lg font-bold sm:text-xl">
                重新索引全部已翻译成品
              </h2>
              <p className="mt-1 text-xs leading-relaxed sm:text-sm" style={{ color: "var(--text-muted)" }}>
                版本升级后运行一次即可补建数据库复用索引、规范化模组名称与版本号、对齐同模组版本历史副本并刷新旧版缓存，使旧成品立即支持新规则复用与广场归类。
              </p>
            </div>
            <button
              type="button"
              onClick={() => reindexModalRef.current?.close()}
              aria-label="关闭重索引弹窗"
              className="inline-flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            >
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          </div>

          <fieldset className="space-y-3" disabled={busyId === "reindex"}>
            <legend className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              执行选项
            </legend>

            <label className="surface-elevated flex cursor-pointer items-start gap-3 rounded-xl p-3">
              <input
                type="checkbox"
                checked={reindexDeduplicate}
                onChange={(e) => setReindexDeduplicate(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="space-y-0.5 text-xs sm:text-sm">
                <span className="block font-semibold" style={{ color: "var(--text-primary)" }}>
                  对齐同模组版本的历史重复成品
                </span>
                <span className="block" style={{ color: "var(--text-muted)" }}>
                  将跨加载器/跨游戏版本的相同模组版本对齐至最优译文并隐藏广场多余副本，同时保留每个历史 JAR 的 SHA-256 秒传复用记录。
                </span>
              </span>
            </label>

            <label className="surface-elevated flex cursor-pointer items-start gap-3 rounded-xl p-3">
              <input
                type="checkbox"
                checked={reindexVerifyR2}
                onChange={(e) => setReindexVerifyR2(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="space-y-0.5 text-xs sm:text-sm">
                <span className="block font-semibold" style={{ color: "var(--text-primary)" }}>
                  校验 R2 永久词条包并同步词条数与格式
                </span>
                <span className="block" style={{ color: "var(--text-muted)" }}>
                  读取 R2 中的结构化词条文件，修正词条统计数、语言格式（.json / .lang）与原始版本范围。
                </span>
              </span>
            </label>

            <label className="surface-elevated flex cursor-pointer items-start gap-3 rounded-xl p-3">
              <input
                type="checkbox"
                checked={reindexInvalidatePacks}
                onChange={(e) => setReindexInvalidatePacks(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="space-y-0.5 text-xs sm:text-sm">
                <span className="block font-semibold" style={{ color: "var(--text-primary)" }}>
                  清空旧版 ZIP 资源包缓存
                </span>
                <span className="block" style={{ color: "var(--text-muted)" }}>
                  推荐在资源包打包规范升级后开启：清空旧缓存后，下次下载自动按最新 pack.mcmeta 与署名规则毫秒级重建。
                </span>
              </span>
            </label>
          </fieldset>

          {reindexError && (
            <div
              role="alert"
              className="rounded-xl border px-3.5 py-2.5 text-xs font-medium sm:text-sm"
              style={{
                borderColor: "var(--danger)",
                color: "var(--danger)",
                backgroundColor: "color-mix(in oklab, var(--danger) 8%, transparent)",
              }}
            >
              {reindexError}
            </div>
          )}

          {reindexReport && (
            <div
              role="status"
              className="space-y-2.5 rounded-xl border p-4"
              style={{
                borderColor: "var(--success)",
                backgroundColor: "color-mix(in oklab, var(--success) 7%, var(--surface-card))",
              }}
            >
              <p className="flex items-center gap-1.5 text-sm font-bold" style={{ color: "var(--success)" }}>
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>重索引已完成（耗时 {reindexReport.durationMs.toLocaleString()} ms）</span>
              </p>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                <div>
                  <dt style={{ color: "var(--text-muted)" }}>扫描成品</dt>
                  <dd className="font-bold tabular-nums">{reindexReport.scannedArtifacts}</dd>
                </div>
                <div>
                  <dt style={{ color: "var(--text-muted)" }}>规范化与溯源</dt>
                  <dd className="font-bold tabular-nums">
                    更新 {reindexReport.normalizedVersions} · 回填贡献人{" "}
                    {reindexReport.backfilledCreators}
                  </dd>
                </div>
                <div>
                  <dt style={{ color: "var(--text-muted)" }}>重复版本对齐</dt>
                  <dd className="font-bold tabular-nums">
                    {reindexReport.deduplicatedGroups} 组 / {reindexReport.deduplicatedReplicas} 副本
                  </dd>
                </div>
                <div>
                  <dt style={{ color: "var(--text-muted)" }}>校验 R2 词条</dt>
                  <dd className="font-bold tabular-nums">
                    {reindexReport.verifiedR2Bundles}（校正 {reindexReport.syncedEntryCounts}）
                  </dd>
                </div>
                <div>
                  <dt style={{ color: "var(--text-muted)" }}>失效旧 ZIP 缓存</dt>
                  <dd className="font-bold tabular-nums">{reindexReport.invalidatedPackCaches}</dd>
                </div>
                <div>
                  <dt style={{ color: "var(--text-muted)" }}>数据库索引</dt>
                  <dd className="font-bold tabular-nums">
                    已核验 {reindexReport.indexesEnsured} 项
                    {reindexReport.missingLangFiles > 0
                      ? ` · 缺失 ${reindexReport.missingLangFiles}`
                      : ""}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busyId === "reindex"}
              onClick={() => reindexModalRef.current?.close()}
              className="btn-secondary text-sm"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={busyId === "reindex"}
              onClick={runManualReindex}
              className="btn-primary text-sm"
            >
              {busyId === "reindex" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>正在重新索引…</span>
                </>
              ) : (
                <>
                  <Database className="h-4 w-4" aria-hidden="true" />
                  <span>开始重新索引</span>
                </>
              )}
            </button>
          </div>
        </div>
      </dialog>
      {/* Admin Manual Retranslate Artifact Modal (<dialog>) */}
      <dialog
        ref={retranslateModalRef}
        aria-labelledby={retranslateModalTitleId}
        onClose={() => setRetranslateTarget(null)}
        className="modal-dialog"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div
            className="flex items-start justify-between gap-3 border-b pb-3.5"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="min-w-0">
              <h2 id={retranslateModalTitleId} className="text-lg font-bold">
                手动触发重新翻译
              </h2>
              {retranslateTarget && (
                <p className="mt-0.5 truncate text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
                  {retranslateTarget.displayName} v{retranslateTarget.modVersion}（
                  {retranslateTarget.entryCount.toLocaleString()} 条词条）
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => retranslateModalRef.current?.close()}
              aria-label="关闭重翻窗口"
              className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--surface-elevated)",
                color: "var(--text-primary)",
              }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="text-xs leading-relaxed sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            将直接读取 R2 中持久化的英文原文，使用最新标准词库与 AI 模型重新翻译并
            <strong>原地更新当前成品</strong>（保留下载量、复用链接与首次贡献者溯源，无需重新上传 JAR）。
          </p>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-retranslate-notes"
              className="block text-xs font-semibold"
              style={{ color: "var(--text-muted)" }}
            >
              补充翻译说明（可选，最多 400 字）
            </label>
            <textarea
              id="admin-retranslate-notes"
              rows={3}
              maxLength={400}
              value={retranslateNotes}
              onChange={(e) => setRetranslateNotes(e.target.value)}
              placeholder="例如：这是工业科技类模组，请采用社区习惯译名，保留专有缩写…"
              className="field-input w-full rounded-xl px-3 py-2 text-sm"
            />
          </div>

          {retranslateError && (
            <div
              role="alert"
              className="rounded-xl border px-3 py-2 text-xs font-medium"
              style={{
                borderColor: "var(--danger)",
                color: "var(--danger)",
                backgroundColor: "color-mix(in oklab, var(--danger) 8%, transparent)",
              }}
            >
              {retranslateError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={Boolean(
                retranslateTarget && busyId === `retranslate:${retranslateTarget.artifactId}`,
              )}
              onClick={() => retranslateModalRef.current?.close()}
              className="btn-secondary text-sm"
            >
              取消
            </button>
            <button
              type="button"
              disabled={Boolean(
                !retranslateTarget || busyId === `retranslate:${retranslateTarget.artifactId}`,
              )}
              onClick={confirmRetranslateArtifact}
              className="btn-primary text-sm"
            >
              {retranslateTarget && busyId === `retranslate:${retranslateTarget.artifactId}` ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>正在派发…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>立即重新翻译</span>
                </>
              )}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
