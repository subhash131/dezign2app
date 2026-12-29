import React from "react";
import { Resizable } from "re-resizable";
import { Button } from "@workspace/ui/components/button";
import {
  Brain,
  Cpu,
  GitBranch,
  Wrench,
  Shield,
  Bot,
  CheckCircle2,
  Radio,
  HelpCircle,
  Link2,
  GitMerge,
  RotateCcw,
  Shuffle,
  Braces,
  PanelLeft,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useSidebarStore } from "@/lib/stores/sidebarStore";
import type { LangGraphCanvasNodeAddType } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT_REF,
  LANGGRAPH_CANVAS_NODE_END,
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  LANGGRAPH_CANVAS_NODE_MEMORY,
  LANGGRAPH_CANVAS_NODE_MEMORY_REF,
  LANGGRAPH_CANVAS_NODE_OUTPUT,
  LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF,
  LANGGRAPH_CANVAS_NODE_TYPES,
  LANGGRAPH_CANVAS_NODE_TYPES_REF,
  STEP_TYPE_ROUTER,
} from "../constants";

export type ToolPaletteItem = {
  type: LangGraphCanvasNodeAddType;
  label: string;
  desc: string;
  icon: typeof Brain;
};

export const TOOL_PALETTE_ITEMS: ToolPaletteItem[] = [
  {
    type: LANGGRAPH_CANVAS_NODE_NODE,
    label: "Agent Node",
    desc: "LangGraph node with optional LLM, tools, middleware & memory",
    icon: Bot,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_AGENT_REF,
    label: "Agent Node Ref",
    desc: "Loop back to a previous node in circular graphs without crossing wires",
    icon: RotateCcw,
  },
  {
    type: STEP_TYPE_ROUTER,
    label: "Conditional Router",
    desc: "Routes execution dynamically based on comparison rules",
    icon: GitBranch,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_END,
    label: "END Node",
    desc: "Terminal graph node representing __end__ execution",
    icon: CheckCircle2,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_LLM,
    label: "LLM config",
    desc: "Configure an LLM provider (configure once)",
    icon: Cpu,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_LLM_REF,
    label: "LLM Ref",
    desc: "Reference an existing LLM configuration across nodes",
    icon: Brain,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_TOOL,
    label: "Tool",
    desc: "Configure an executable tool for LLMs",
    icon: Wrench,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
    label: "Tool Ref",
    desc: "Reference one or more Tools to attach to an Agent Node",
    icon: Link2,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_TRANSFORMER,
    label: "Transformer",
    desc: "Compute node for data transformation & custom TypeScript logic",
    icon: Shuffle,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF,
    label: "Transformer Ref",
    desc: "Reference an existing Transformer across multiple agent nodes",
    icon: Link2,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    label: "Middleware",
    desc: "Interceptors for Human-in-the-loop, rate limit & tracing",
    icon: Shield,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    label: "Middleware Ref",
    desc: "Reference an existing Middleware configuration across nodes",
    icon: Link2,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_OUTPUT,
    label: "Output Channel",
    desc: "Emit SSE, WebSocket, Event, or Webhook output",
    icon: Radio,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF,
    label: "State Reducer Ref",
    desc: "Attach to node to mutate state channels (append, overwrite, set)",
    icon: GitMerge,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_TYPES,
    label: "Types / Schemas",
    desc: "Define custom TypeScript interfaces, types & schemas",
    icon: Braces,
  },
  {
    type: LANGGRAPH_CANVAS_NODE_TYPES_REF,
    label: "Types Ref",
    desc: "Reference existing Types & Schemas across nodes",
    icon: Link2,
  },
];

interface ToolsSidebarProps {
  onAddStep: (type: LangGraphCanvasNodeAddType, label: string) => void;
  isOpen?: boolean;
  onToggle?: () => void;
  hidden?: boolean;
}

export function ToolsSidebar({
  onAddStep,
  isOpen: propIsOpen,
  onToggle: propOnToggle,
  hidden = false,
}: ToolsSidebarProps) {
  const storeToolsOpen = useSidebarStore((s) => s.langGraphToolsOpen);
  const storeToggleTools = useSidebarStore((s) => s.toggleLangGraphTools);
  const toolsWidth = useSidebarStore((s) => s.langGraphToolsWidth);
  const setToolsWidth = useSidebarStore((s) => s.setLangGraphToolsWidth);

  const isOpen = propIsOpen !== undefined ? propIsOpen : storeToolsOpen;
  const onToggle = propOnToggle || storeToggleTools;
  const [isResizing, setIsResizing] = React.useState(false);

  if (hidden) {
    return null;
  }

  return (
    <>
      {/* Floating Trigger when Tools Sidebar is collapsed */}
      <button
        type="button"
        onClick={onToggle}
        className={`pointer-events-auto absolute top-3 left-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sidebar/95 backdrop-blur-md border border-sidebar-border shadow-lg text-xs font-semibold text-sidebar-foreground hover:bg-sidebar-accent select-none group transition-all duration-300 ease-in-out ${
          isOpen
            ? "opacity-0 -translate-x-4 pointer-events-none scale-95"
            : "opacity-100 translate-x-0 pointer-events-auto scale-100"
        }`}
        title="Open Tools Sidebar"
      >
        <PanelLeft className="w-4 h-4 text-primary group-hover:scale-110 transition-transform" />
        <span className="font-semibold text-[11px]">Tools</span>
        <ChevronRight className="w-3.5 h-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
      </button>

      {/* Collapsable & Resizable Tools Sidebar */}
      <Resizable
        size={{ width: isOpen ? toolsWidth : 0, height: "100%" }}
        minWidth={isOpen ? 170 : 0}
        maxWidth={380}
        enable={{ right: isOpen }}
        onResizeStart={() => setIsResizing(true)}
        onResizeStop={(_e, _direction, _ref, d) => {
          setIsResizing(false);
          setToolsWidth(toolsWidth + d.width);
        }}
        handleClasses={{
          right:
            "w-1.5 bg-border hover:bg-primary cursor-col-resize transition-colors z-30 hover:w-2",
        }}
        className={`h-full pointer-events-auto shrink-0 flex flex-col bg-card border-r border-border shadow-xl z-20 select-none font-sans overflow-hidden ${
          isResizing
            ? ""
            : "transition-[width,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
        } ${isOpen ? "opacity-100" : "opacity-0 pointer-events-none border-r-0"}`}
      >
        <div className="h-10 px-3 border-b border-border flex items-center justify-between shrink-0 bg-muted/20">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 truncate">
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Tools Sidebar</span>
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-accent rounded shrink-0"
            onClick={onToggle}
            title="Collapse Tools Sidebar"
            aria-label="Collapse Tools Sidebar"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 hide-scrollbar">
          <div className="flex flex-col gap-2">
            {TOOL_PALETTE_ITEMS.map((item) => (
              <button
                key={item.type}
                onClick={() => onAddStep(item.type, item.label)}
                className="flex items-start gap-2.5 p-2.5 rounded-xl bg-secondary/30 hover:bg-secondary border border-border/50 text-left transition-all duration-150 group"
              >
                <div className="p-2 rounded-lg bg-secondary text-foreground group-hover:bg-primary group-hover:text-primary-foreground transition-colors shrink-0">
                  <item.icon className="w-4 h-4" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-bold text-foreground transition-colors truncate">
                    {item.label}
                  </span>
                  <span className="text-[10px] text-muted-foreground line-clamp-1">
                    {item.desc}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-auto pt-3 border-t border-border/40 text-[10px] text-muted-foreground flex items-center gap-1.5 px-1">
            <HelpCircle className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <span>Click Node to add a node to the canvas</span>
          </div>
        </div>
      </Resizable>
    </>
  );
}
