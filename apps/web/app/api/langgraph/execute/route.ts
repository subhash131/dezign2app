import { NextRequest, NextResponse } from "next/server";
import {
  executeServerLangGraph,
  clearServerThread,
  type ServerExecutionParams,
  type ServerExecutionStreamEvent,
} from "@/lib/simulation/serverLangGraphRunner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (
      body &&
      typeof body === "object" &&
      "action" in body &&
      body.action === "clear" &&
      "threadId" in body &&
      typeof body.threadId === "string"
    ) {
      await clearServerThread(
        body.threadId,
        body.memoryConfig,
        body.checkpointerConnection,
      );
      return NextResponse.json({ success: true, message: `Cleared server thread ${body.threadId}` });
    }

    if (!body || typeof body !== "object" || !("nodes" in body) || !Array.isArray(body.nodes)) {
      return NextResponse.json(
        { error: "Invalid request payload: 'nodes' array is required." },
        { status: 400 },
      );
    }

    const baseParams: ServerExecutionParams = {
      nodes: body.nodes,
      edges: Array.isArray(body.edges) ? body.edges : [],
      stateChannels: Array.isArray(body.stateChannels) ? body.stateChannels : [],
      inputChannels: Array.isArray(body.inputChannels) ? body.inputChannels : [],
      memoryConfig: body.memoryConfig,
      checkpointerConnection: body.checkpointerConnection,
      inputValues: body.inputValues && typeof body.inputValues === "object" ? body.inputValues : {},
      threadId: typeof body.threadId === "string" ? body.threadId : "default",
      provider: body.provider,
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
      modelName: typeof body.modelName === "string" ? body.modelName : undefined,
      stream: typeof body.stream === "boolean" ? body.stream : undefined,
    };

    if (body.stream === true) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let closed = false;
          const safeClose = () => {
            if (!closed) {
              closed = true;
              try {
                controller.close();
              } catch {
                // controller already closed
              }
            }
          };

          req.signal?.addEventListener("abort", safeClose, { once: true });

          const sendEvent = (event: ServerExecutionStreamEvent) => {
            if (closed || req.signal?.aborted) return;
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            } catch {
              closed = true;
            }
          };

          try {
            await executeServerLangGraph({
              ...baseParams,
              stream: true,
              onStreamEvent: sendEvent,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            sendEvent({
              type: "error",
              error: `Server LangGraph Execution Error: ${message}`,
            });
          } finally {
            safeClose();
          }
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const result = await executeServerLangGraph(baseParams);

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        finalState: {},
        trace: [],
        totalDurationMs: 0,
        visitedNodes: [],
        error: `Server LangGraph Execution Error: ${message}`,
      },
      { status: 500 },
    );
  }
}
