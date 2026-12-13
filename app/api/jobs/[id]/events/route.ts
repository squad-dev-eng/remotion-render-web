import { NextResponse, type NextRequest } from 'next/server';
import { getJob, subscribeJob } from '@/lib/job-store';
import type { JobRecord } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context {
  params: { id: string };
}

export async function GET(request: NextRequest, { params }: Context): Promise<Response | NextResponse> {
  const job = getJob(params.id);
  if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

  const encoder = new TextEncoder();
  let closed = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let unsubscribe: (() => void) | undefined;

  const MAX_LIVE_LOG_LINES = 80;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (next: JobRecord): void => {
        if (closed) return;
        // Streaming every line at four updates per second wastes bandwidth.
        // The client fetches the full record when the job reaches a final state.
        const payload =
          next.logs.length > MAX_LIVE_LOG_LINES
            ? { ...next, logs: next.logs.slice(-MAX_LIVE_LOG_LINES) }
            : next;
        try {
          controller.enqueue(encoder.encode(`event: job\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      send(job);
      unsubscribe = subscribeJob(params.id, send);

      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': keep-alive\n\n'));
        } catch {
          closed = true;
        }
      }, 15_000);

      const close = (): void => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe?.();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      request.signal.addEventListener('abort', close);
    },
    cancel() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
