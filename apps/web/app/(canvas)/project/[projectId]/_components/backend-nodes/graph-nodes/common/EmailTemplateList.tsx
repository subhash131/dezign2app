import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Plus, Trash, Check, Settings } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  extractEmailTemplateVariables,
  getEmailTemplateOutHandle,
  type EmailTemplateConfig,
} from "@workspace/canvas";
import { LocalInput } from "./LocalInput";
import { generateId } from "./utils";

interface EmailTemplateRowProps {
  nodeId: string;
  item: EmailTemplateConfig;
  isEditing: boolean;
  setEditingId: (id: string | null) => void;
  editingName: string;
  setEditingName: (name: string) => void;
  editingMode: "html" | "react";
  setEditingMode: (mode: "html" | "react") => void;
  handleUpdate: (id: string, name: string, mode: "html" | "react") => void;
  handleDelete: (id: string) => void;
}

const EmailTemplateRow = ({
  nodeId,
  item,
  isEditing,
  setEditingId,
  editingName,
  setEditingName,
  editingMode,
  setEditingMode,
  handleUpdate,
  handleDelete,
}: EmailTemplateRowProps) => {
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const edges = useBackendCanvasStore((s) => s.edges);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const handleId = getEmailTemplateOutHandle(item.id);
  const isWired = edges.some(
    (e) =>
      (e.source === nodeId && e.sourceHandle === handleId) ||
      (e.target === nodeId && e.targetHandle === handleId),
  );

  const templateVars = extractEmailTemplateVariables(item);
  const signatureArgs = templateVars.map((v) => v.name).join(", ");
  const modeLabel = (item.mode || "html").toUpperCase();

  return (
    <div
      className="flex flex-col border-b last:border-b-0 text-xs relative group/row hover:bg-secondary/20 nodrag"
      onBlur={(e) => {
        const related =
          e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
        if (related?.closest('[role="combobox"]')) return;
        if (related?.closest('[role="listbox"]')) return;
        if (related?.closest("[data-radix-popper-content-wrapper]")) return;

        if (!e.currentTarget.contains(related)) {
          if (isEditing) {
            const trimmed = editingName.trim();
            if (!trimmed && !item.name) {
              handleDelete(item.id);
            } else if (trimmed) {
              const wasEmpty = !item.name;
              handleUpdate(item.id, trimmed, editingMode);
              if (wasEmpty) {
                setActiveConfigItem({
                  type: "emailTemplate",
                  id: item.id,
                  nodeId,
                });
              }
            }
            setEditingId(null);
          }
        }
      }}
    >
      <Handle
        type="source"
        position={Position.Right}
        id={handleId}
        className={cn(
          CANVAS_ROW_HANDLE_CLASS,
          CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
          "border-2 border-background transition-all hover:scale-125",
          isWired && "!bg-sky-500",
        )}
        style={{ top: "15px" }}
        title={`Connect "${item.name || "template"}(${signatureArgs})" to an endpoint, worker, agent, or action that invokes it`}
      />

      <div className="flex flex-col px-3 py-1.5 nodrag">
        {isEditing ? (
          <div className="flex items-center gap-1 nodrag">
            <Select
              value={editingMode}
              onValueChange={(v) => setEditingMode(v as "html" | "react")}
            >
              <SelectTrigger className="h-6 w-[66px] text-[10px] px-1.5 py-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="html" className="text-xs">
                  HTML
                </SelectItem>
                <SelectItem value="react" className="text-xs">
                  React
                </SelectItem>
              </SelectContent>
            </Select>
            <LocalInput
              value={editingName}
              debounceMs={0}
              onChange={(e) => setEditingName(e.target.value)}
              className="h-6 text-xs font-mono flex-1 nodrag"
              placeholder="e.g. welcome"
              autoFocus
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === "Enter") {
                  const trimmed = e.currentTarget.value.trim();
                  if (!trimmed) {
                    handleDelete(item.id);
                  } else {
                    const wasEmpty = !item.name;
                    handleUpdate(item.id, trimmed, editingMode);
                    if (wasEmpty) {
                      setActiveConfigItem({
                        type: "emailTemplate",
                        id: item.id,
                        nodeId,
                      });
                    }
                  }
                  setEditingId(null);
                }
                if (e.key === "Escape") {
                  if (!item.name) handleDelete(item.id);
                  setEditingId(null);
                }
              }}
            />
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => {
                const trimmed = editingName.trim();
                if (!trimmed) {
                  handleDelete(item.id);
                } else {
                  const wasEmpty = !item.name;
                  handleUpdate(item.id, trimmed, editingMode);
                  if (wasEmpty) {
                    setActiveConfigItem({
                      type: "emailTemplate",
                      id: item.id,
                      nodeId,
                    });
                  }
                }
                setEditingId(null);
              }}
            >
              <Check size={14} />
            </Button>
          </div>
        ) : (
          <div className="flex flex-col w-full gap-1">
            <div
              className="flex items-center justify-between w-full cursor-pointer gap-1"
              onClick={() => {
                setEditingId(item.id);
                setEditingName(item.name || "");
                setEditingMode(item.mode || "html");
              }}
            >
              <div className="flex items-center gap-1.5 overflow-hidden min-w-0">
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 bg-secondary text-secondary-foreground">
                  {modeLabel}
                </span>
                <span className="font-medium font-mono truncate">
                  {item.name || "untitled"}
                </span>
                <span
                  className="text-[10px] font-mono text-muted-foreground/75 truncate"
                  title={
                    signatureArgs
                      ? `Input variables: ${signatureArgs}`
                      : "No input variables configured"
                  }
                >
                  ({signatureArgs})
                </span>
                {isWired && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"
                    title="Connected to an invoking step"
                  />
                )}
              </div>

              <div className="flex items-center gap-1 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
                <div
                  className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveConfigItem({
                      type: "emailTemplate",
                      id: item.id,
                      nodeId,
                    });
                  }}
                  title="Configure template & input variables"
                >
                  <Settings size={14} />
                </div>
                <div
                  className="p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteDialogOpen(true);
                  }}
                  title="Delete Template"
                >
                  <Trash size={14} />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent
          onClick={(e) => e.stopPropagation()}
          className="bg-[#111216] border-zinc-800 text-zinc-100 max-w-md shadow-2xl ring-1 ring-white/10"
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="text-zinc-100 font-semibold">
              Delete Email Template &quot;{item.name || "untitled"}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-400 text-xs leading-relaxed">
              Are you sure you want to delete this template? Its input variables, subject, body, and canvas output handle will be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={(e) => {
                e.stopPropagation();
                setDeleteDialogOpen(false);
              }}
              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700 hover:text-zinc-100"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.stopPropagation();
                setDeleteDialogOpen(false);
                handleDelete(item.id);
              }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground font-semibold"
            >
              Delete Template
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export const EmailTemplateList = ({
  nodeId,
  title = "Email Templates",
}: {
  nodeId: string;
  title?: string;
}) => {
  const node = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === nodeId));
  const updateNode = useBackendCanvasStore((s) => s.updateNode);

  const items: EmailTemplateConfig[] = node?.data?.templates || [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingMode, setEditingMode] = useState<"html" | "react">("html");

  const updateTemplates = (nextTemplates: EmailTemplateConfig[]) => {
    if (!node) return;
    updateNode(nodeId, {
      data: {
        ...node.data,
        templates: nextTemplates,
      },
    });
  };

  const handleAdd = () => {
    const newId = `tpl-${generateId()}`;
    const defaultMode: "html" | "react" = node?.data?.capabilities?.reactEmail
      ? "react"
      : "html";
    const newTemplate: EmailTemplateConfig = {
      id: newId,
      name: "",
      to: "{{email}}",
      subject: "Subject line",
      mode: defaultMode,
      html: "<p>Hello {{name}},</p>",
      text: "Hello {{name}},",
      variables: [
        { name: "email", type: "string", required: true },
        { name: "name", type: "string", required: true },
      ],
    };
    updateTemplates([...items, newTemplate]);
    setEditingId(newId);
    setEditingName("");
    setEditingMode(defaultMode);
  };

  const handleUpdate = (id: string, name: string, mode: "html" | "react") => {
    const sanitized = name.trim().replace(/\s+/g, "_");
    updateTemplates(
      items.map((tpl) =>
        tpl.id === id
          ? {
              ...tpl,
              name: sanitized,
              mode,
            }
          : tpl,
      ),
    );
  };

  const handleDelete = (id: string) => {
    updateTemplates(items.filter((tpl) => tpl.id !== id));
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group">
        {title}
        <div
          className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all"
          onClick={handleAdd}
          title="Add Email Template"
        >
          <Plus size={12} />
        </div>
      </div>
      <div className="flex flex-col">
        {items.length === 0 ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground/70 italic">
            No templates. Hover header and click + to add.
          </div>
        ) : (
          items.map((item) => (
            <EmailTemplateRow
              key={item.id}
              nodeId={nodeId}
              item={item}
              isEditing={editingId === item.id}
              setEditingId={setEditingId}
              editingName={editingName}
              setEditingName={setEditingName}
              editingMode={editingMode}
              setEditingMode={setEditingMode}
              handleUpdate={handleUpdate}
              handleDelete={handleDelete}
            />
          ))
        )}
      </div>
    </>
  );
};
