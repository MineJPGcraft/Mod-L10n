import { TERMINAL_TASK_STATUSES } from "@mod-l10n/shared";
import { getTaskSnapshot } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: taskId } = await context.params;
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

          const serialized = JSON.stringify(snapshot);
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
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
