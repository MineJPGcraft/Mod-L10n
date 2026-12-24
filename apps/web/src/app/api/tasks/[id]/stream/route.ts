import { NextResponse } from "next/server";
import {
  ACTIVE_TASK_STATUSES,
  ERROR_CODES,
  TERMINAL_TASK_STATUSES,
} from "@mod-l10n/shared";
import { getCurrentUserWithRole } from "@/lib/admin";
import { getTaskOwnershipInfo, getTaskSnapshot } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: taskId } = await context.params;
  const [ownership, currentUser] = await Promise.all([
    getTaskOwnershipInfo(taskId).catch(() => null),
    getCurrentUserWithRole().catch(() => null),
  ]);

  if (!ownership) {
    return NextResponse.json({ message: "任务不存在" }, { status: 404 });
  }

  const isOwner = Boolean(currentUser && ownership.userId && currentUser.id === ownership.userId);
  const isAdmin = Boolean(currentUser && currentUser.role === "admin" && !currentUser.banned);
  const isActive = ACTIVE_TASK_STATUSES.includes(ownership.status);

  if (ownership.userId && !currentUser) {
    return NextResponse.json(
      { errorCode: ERROR_CODES.UNAUTHORIZED, message: "请先登录后查看此任务" },
      { status: 401, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
    );
  }

  if (ownership.userId && !isOwner && !isAdmin && !isActive) {
    return NextResponse.json(
      { errorCode: ERROR_CODES.FORBIDDEN, message: "无权查看他人的历史翻译任务" },
      { status: 403, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
    );
  }

  const stripPrivateNotes = Boolean(ownership.userId && !isOwner && !isAdmin);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      let lastSerialized = "";
      let ticksSinceHeartbeat = 0;

      const send = (chunk: string) => {
        if (!closed) {
          controller.enqueue(encoder.encode(chunk));
        }
      };

      const close = () => {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      };

      request.signal.addEventListener("abort", close);

      while (!closed && !request.signal.aborted) {
        try {
          const snapshot = await getTaskSnapshot(taskId);
          if (!snapshot) {
            send(`event: error\ndata: ${JSON.stringify({ message: "任务不存在" })}\n\n`);
            close();
            break;
          }

          const safeSnapshot = stripPrivateNotes
            ? { ...snapshot, userNotes: null }
            : snapshot;
          const serialized = JSON.stringify(safeSnapshot);
          if (serialized !== lastSerialized) {
            lastSerialized = serialized;
            ticksSinceHeartbeat = 0;
            send(`event: progress\ndata: ${serialized}\n\n`);
          } else {
            ticksSinceHeartbeat += 1;
            // Send SSE comment heartbeat every ~15s to keep Cloudflare/Nginx proxies alive
            if (ticksSinceHeartbeat >= 10) {
              ticksSinceHeartbeat = 0;
              send(": heartbeat\n\n");
            }
          }

          if (TERMINAL_TASK_STATUSES.includes(snapshot.status)) {
            send(`event: done\ndata: ${serialized}\n\n`);
            close();
            break;
          }
        } catch (err) {
          send(
            `event: error\ndata: ${JSON.stringify({
              message: err instanceof Error ? err.message : "读取任务状态失败",
            })}\n\n`,
          );
          close();
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-cache, no-store, no-transform",
      "CDN-Cache-Control": "no-store",
      "Cloudflare-CDN-Cache-Control": "no-store",
      Vary: "Cookie",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
