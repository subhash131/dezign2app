import React from "react";
import { Handle, Position, Connection, useReactFlow } from "@xyflow/react";
import type { LangGraphCanvasNode } from "@workspace/canvas";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
  CANVAS_HANDLE_TOP_OFFSET_CLASS,
  CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import {
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
  HANDLE_TOOL_IN,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  HANDLE_STATE_IN,
  HANDLE_STATE_OUT,
  HANDLE_TRANSFORMER_IN,
  HANDLE_TRANSFORMER_OUT,
} from "../../constants";

interface NodeHandlesProps {
  missingIn?: boolean;
  missingOut?: boolean;
}

export const NodeHandles: React.FC<NodeHandlesProps> = ({
  missingIn = false,
  missingOut = false,
}) => {
  const { getNodes } = useReactFlow<LangGraphCanvasNode>();
  return (
    <>
      {/* Target Handles for LLM, Tools, Middleware */}
      <Handle
        type="target"
        position={Position.Top}
        id={HANDLE_LLM_IN}
        style={{ left: "16.6%" }}
        isValidConnection={(connection: Connection) =>
          connection.sourceHandle === HANDLE_LLM_OUT ||
          Boolean(connection.source?.startsWith("llm_"))
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_TOP_OFFSET_CLASS,
          "!bg-sky-500 !border-2 !border-background hover:!scale-125 transition-transform",
        )}
        title="Connect LLM (llm_out)"
      />
      <Handle
        type="target"
        position={Position.Top}
        id={HANDLE_TOOL_IN}
        style={{ left: "50%" }}
        isValidConnection={(connection: Connection) => {
          if (!connection.source) return false;
          const srcNode = getNodes().find((n) => n.id === connection.source);
          if (srcNode) {
            return srcNode.type === LANGGRAPH_CANVAS_NODE_TOOL_REF;
          }
          return Boolean(connection.source.startsWith("tool_ref_"));
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_TOP_OFFSET_CLASS,
          "!bg-emerald-500 !border-2 !border-background hover:!scale-125 transition-transform",
        )}
        title="Connect Tool Ref Node (tool_out)"
      />
      <Handle
        type="target"
        position={Position.Top}
        id={HANDLE_MIDDLEWARE_IN}
        style={{ left: "83.3%" }}
        isValidConnection={(connection: Connection) => {
          if (!connection.source) return false;
          const srcNode = getNodes().find((n) => n.id === connection.source);
          if (srcNode) {
            return srcNode.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF;
          }
          return Boolean(connection.source.startsWith("mw_ref_"));
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_TOP_OFFSET_CLASS,
          "!bg-purple-500 !border-2 !border-background hover:!scale-125 transition-transform",
        )}
        title="Connect Middleware Ref Node (middleware_out)"
      />

      {/* Target Handle for Transformer / Transformer Ref */}
      <Handle
        type="target"
        position={Position.Bottom}
        id={HANDLE_TRANSFORMER_IN}
        style={{ left: "30%" }}
        isValidConnection={(connection: Connection) =>
          connection.sourceHandle === HANDLE_TRANSFORMER_OUT ||
          Boolean(connection.source?.startsWith("transformer_")) ||
          Boolean(connection.source?.startsWith("transformer_ref_"))
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-purple-500 !border-2 !border-background hover:!scale-125 transition-transform",
        )}
        title="Connect Transformer Node (transformer_in)"
      />

      {/* Target Handle for State Reducer Ref (mutations) */}
      <Handle
        type="target"
        position={Position.Bottom}
        id={HANDLE_STATE_IN}
        style={{ left: "70%" }}
        isValidConnection={(connection: Connection) =>
          connection.sourceHandle === HANDLE_STATE_OUT ||
          Boolean(connection.source?.startsWith("state_ref_")) ||
          Boolean(connection.source?.startsWith("reducer_ref_"))
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-amber-500 !border-2 !border-background hover:!scale-125 transition-transform",
        )}
        title="Connect State Reducer Ref (state_in)"
      />

      {/* Execution Flow Handles */}
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!border-2 !border-background hover:!scale-125 transition-transform",
          missingIn ? "!bg-destructive animate-pulse" : "!bg-foreground",
        )}
        title={missingIn ? "Missing incoming flow from START" : "Input Flow"}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="out"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!border-2 !border-background hover:!scale-125 transition-transform",
          missingOut ? "!bg-destructive animate-pulse" : "!bg-foreground",
        )}
        title={missingOut ? "Missing outgoing flow to END" : "Output Flow"}
      />
    </>
  );
};
