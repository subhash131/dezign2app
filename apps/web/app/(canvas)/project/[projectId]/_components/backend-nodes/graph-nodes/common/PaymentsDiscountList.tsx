import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Check, Plus, Settings, Tag, Trash } from "lucide-react";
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
  getPaymentsDiscountOutHandle,
  type PaymentsDiscountConfig,
  type PaymentsPlanConfig,
} from "@workspace/canvas";
import { LocalInput } from "./LocalInput";
import { generateId } from "./utils";

function formatDiscountValue(item: PaymentsDiscountConfig): string {
  if (item.type === "fixed") {
    const cents = item.amount ?? 1000;
    const dollars = cents / 100;
    const formatted = Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
    return `${item.currency && item.currency !== "USD" ? `${item.currency} ` : "$"}${formatted}`;
  }
  return `${item.percentage ?? 20}%`;
}

interface PaymentsDiscountRowProps {
  nodeId: string;
  item: PaymentsDiscountConfig;
  plans: PaymentsPlanConfig[];
  isEditing: boolean;
  setEditingId: (id: string | null) => void;
  editingCode: string;
  setEditingCode: (code: string) => void;
  editingType: "percentage" | "fixed";
  setEditingType: (type: "percentage" | "fixed") => void;
  editingValue: string;
  setEditingValue: (val: string) => void;
  handleUpdate: (
    id: string,
    code: string,
    type: "percentage" | "fixed",
    rawValue: string,
  ) => void;
  handleDelete: (id: string) => void;
}

const PaymentsDiscountRow = ({
  nodeId,
  item,
  plans,
  isEditing,
  setEditingId,
  editingCode,
  setEditingCode,
  editingType,
  setEditingType,
  editingValue,
  setEditingValue,
  handleUpdate,
  handleDelete,
}: PaymentsDiscountRowProps) => {
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const edges = useBackendCanvasStore((s) => s.edges);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const handleId = getPaymentsDiscountOutHandle(item.id);
  const isWired = edges.some(
    (e) =>
      (e.source === nodeId && e.sourceHandle === handleId) ||
      (e.target === nodeId && e.targetHandle === handleId),
  );

  const isNewEmpty = !item.code;
  const linkedPlans = (item.appliesToProducts || [])
    .map((pid) => plans.find((p) => p.id === pid))
    .filter((p): p is PaymentsPlanConfig => Boolean(p));
  const scopeLabel =
    linkedPlans.length === 0
      ? "All products"
      : `${linkedPlans.length} ${linkedPlans.length === 1 ? "product" : "products"}`;
  const scopeTitle =
    linkedPlans.length === 0
      ? "Applies to all products"
      : `Applies to: ${linkedPlans.map((p) => p.name).join(", ")}`;

  const commitEdit = () => {
    const trimmed = editingCode.trim().toUpperCase();
    if (!trimmed && isNewEmpty) {
      handleDelete(item.id);
    } else if (trimmed) {
      handleUpdate(item.id, trimmed, editingType, editingValue);
      if (isNewEmpty) {
        setActiveConfigItem({
          type: "paymentsDiscount",
          id: item.id,
          nodeId,
        });
      }
    }
    setEditingId(null);
  };

  return (
    <div
      className="flex flex-col border-b last:border-b-0 text-xs relative group/row hover:bg-secondary/20 nodrag"
      onBlur={(e) => {
        const related =
          e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
        if (related?.closest('[role="combobox"]')) return;
        if (related?.closest('[role="listbox"]')) return;
        if (related?.closest("[data-radix-popper-content-wrapper]")) return;

        if (!e.currentTarget.contains(related) && isEditing) {
          commitEdit();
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
          isWired && "!bg-emerald-500",
        )}
        style={{ top: "15px" }}
        title={`Connect promo "${item.code || "discount"}" (${formatDiscountValue(item)}) to a WebPage action or checkout endpoint`}
      />

      <div className="flex flex-col px-3 py-1.5 nodrag">
        {isEditing ? (
          <div className="flex items-center gap-1 nodrag">
            <Select
              value={editingType}
              onValueChange={(v) => setEditingType(v as "percentage" | "fixed")}
            >
              <SelectTrigger className="h-6 w-[56px] text-[10px] px-1.5 py-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="percentage" className="text-xs">
                  %
                </SelectItem>
                <SelectItem value="fixed" className="text-xs">
                  $
                </SelectItem>
              </SelectContent>
            </Select>
            <LocalInput
              value={editingCode}
              debounceMs={0}
              onChange={(e) => setEditingCode(e.target.value.toUpperCase())}
              className="h-6 text-xs font-mono flex-1 min-w-0 nodrag"
              placeholder="LAUNCH20"
              autoFocus
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitEdit();
                }
                if (e.key === "Escape") {
                  if (isNewEmpty) handleDelete(item.id);
                  setEditingId(null);
                }
              }}
            />
            <LocalInput
              value={editingValue}
              debounceMs={0}
              onChange={(e) => setEditingValue(e.target.value)}
              className="h-6 w-[48px] text-xs font-mono shrink-0 nodrag"
              placeholder={editingType === "percentage" ? "20" : "10"}
              title={
                editingType === "percentage"
                  ? "Discount percentage (e.g. 20)"
                  : "Fixed discount in USD (e.g. 10)"
              }
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitEdit();
                }
                if (e.key === "Escape") {
                  if (isNewEmpty) handleDelete(item.id);
                  setEditingId(null);
                }
              }}
            />
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={commitEdit}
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
                setEditingCode(item.code || "");
                setEditingType(item.type || "percentage");
                setEditingValue(
                  item.type === "fixed"
                    ? String((item.amount ?? 1000) / 100)
                    : String(item.percentage ?? 20),
                );
              }}
            >
              <div className="flex items-center gap-1.5 overflow-hidden min-w-0">
                <Tag className="w-3 h-3 text-emerald-500 shrink-0" />
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-mono">
                  {formatDiscountValue(item)}
                </span>
                <span className="font-medium font-mono truncate">
                  {item.code || "CODE"}
                </span>
                <span
                  className="text-[10px] text-muted-foreground/80 truncate"
                  title={scopeTitle}
                >
                  ({scopeLabel})
                </span>
                {isWired && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                    title="Connected to a checkout flow"
                  />
                )}
              </div>

              <div className="flex items-center gap-1 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
                <div
                  className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveConfigItem({
                      type: "paymentsDiscount",
                      id: item.id,
                      nodeId,
                    });
                  }}
                  title="Configure discount & applicable products"
                >
                  <Settings size={14} />
                </div>
                <div
                  className="p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteDialogOpen(true);
                  }}
                  title="Delete Discount"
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
              Delete Discount &quot;{item.code || "Untitled"}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-400 text-xs leading-relaxed">
              Are you sure you want to delete this promo code? Its discount rules, product mappings, and canvas output handle will be removed.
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
              Delete Discount
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

/**
 * Node-embedded list of Creem promo/discount codes on PaymentsNode
 * (each discount can apply to all or a selected subset of products).
 */
export const PaymentsDiscountList = ({
  nodeId,
  title = "Discounts",
}: {
  nodeId: string;
  title?: string;
}) => {
  const node = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === nodeId));
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);

  const items: PaymentsDiscountConfig[] = node?.data?.discounts || [];
  const plans: PaymentsPlanConfig[] = node?.data?.plans || [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCode, setEditingCode] = useState("");
  const [editingType, setEditingType] = useState<"percentage" | "fixed">("percentage");
  const [editingValue, setEditingValue] = useState("20");

  const updateDiscounts = (nextDiscounts: PaymentsDiscountConfig[]) => {
    if (!node) return;
    updateNode(nodeId, {
      data: {
        ...node.data,
        discounts: nextDiscounts,
      },
    });
  };

  const handleAdd = () => {
    if (!node) return;
    const newId = `disc-${generateId()}`;
    const newDiscount: PaymentsDiscountConfig = {
      id: newId,
      name: "",
      code: "",
      type: "percentage",
      percentage: 20,
      duration: "once",
      appliesToProducts: [],
    };
    updateNode(nodeId, {
      data: {
        ...node.data,
        capabilities: {
          ...node.data?.capabilities,
          discounts: true,
        },
        discounts: [...items, newDiscount],
      },
    });
    setEditingId(newId);
    setEditingCode("");
    setEditingType("percentage");
    setEditingValue("20");
  };

  const handleUpdate = (
    id: string,
    code: string,
    type: "percentage" | "fixed",
    rawValue: string,
  ) => {
    const num = Math.max(0, Number(rawValue) || 0);
    updateDiscounts(
      items.map((disc) =>
        disc.id === id
          ? {
              ...disc,
              name: disc.name || code,
              code,
              type,
              ...(type === "percentage"
                ? { percentage: Math.min(100, Math.round(num || 20)) }
                : { amount: Math.round((num || 10) * 100), currency: disc.currency || "USD" }),
            }
          : disc,
      ),
    );
  };

  const handleDelete = (id: string) => {
    const handleId = getPaymentsDiscountOutHandle(id);
    edges
      .filter((e) => e.source === nodeId && e.sourceHandle === handleId)
      .forEach((e) => deleteEdge(e.id));
    updateDiscounts(items.filter((disc) => disc.id !== id));
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group nodrag">
        <span>{title}</span>
        <button
          type="button"
          className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer transition-colors"
          onClick={(e) => {
            e.stopPropagation();
            handleAdd();
          }}
          title="Add Discount"
        >
          <Plus size={12} />
        </button>
      </div>
      <div className="flex flex-col">
        {items.length === 0 ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground/70 italic">
            No discounts. Click + to add promo code.
          </div>
        ) : (
          items.map((item) => (
            <PaymentsDiscountRow
              key={item.id}
              nodeId={nodeId}
              item={item}
              plans={plans}
              isEditing={editingId === item.id}
              setEditingId={setEditingId}
              editingCode={editingCode}
              setEditingCode={setEditingCode}
              editingType={editingType}
              setEditingType={setEditingType}
              editingValue={editingValue}
              setEditingValue={setEditingValue}
              handleUpdate={handleUpdate}
              handleDelete={handleDelete}
            />
          ))
        )}
      </div>
    </>
  );
};
