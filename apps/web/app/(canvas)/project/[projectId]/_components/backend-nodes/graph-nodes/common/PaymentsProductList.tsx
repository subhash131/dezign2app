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
  getPaymentsProductOutHandle,
  type PaymentsPlanConfig,
} from "@workspace/canvas";
import { LocalInput } from "./LocalInput";
import { generateId } from "./utils";

type IntervalType = PaymentsPlanConfig["interval"];

const INTERVAL_BADGE_MAP: Record<IntervalType, string> = {
  monthly: "MO",
  quarterly: "QTR",
  semiannual: "6M",
  yearly: "YR",
  once: "ONCE",
};

interface PaymentsProductRowProps {
  nodeId: string;
  item: PaymentsPlanConfig;
  isEditing: boolean;
  setEditingId: (id: string | null) => void;
  editingName: string;
  setEditingName: (name: string) => void;
  editingPrice: string;
  setEditingPrice: (price: string) => void;
  editingInterval: IntervalType;
  setEditingInterval: (interval: IntervalType) => void;
  handleUpdate: (
    id: string,
    name: string,
    price: string,
    interval: IntervalType,
  ) => void;
  handleDelete: (id: string) => void;
}

const PaymentsProductRow = ({
  nodeId,
  item,
  isEditing,
  setEditingId,
  editingName,
  setEditingName,
  editingPrice,
  setEditingPrice,
  editingInterval,
  setEditingInterval,
  handleUpdate,
  handleDelete,
}: PaymentsProductRowProps) => {
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const edges = useBackendCanvasStore((s) => s.edges);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const handleId = getPaymentsProductOutHandle(item.id);
  const isWired = edges.some(
    (e) =>
      (e.source === nodeId && e.sourceHandle === handleId) ||
      (e.target === nodeId && e.targetHandle === handleId),
  );

  const intervalLabel = INTERVAL_BADGE_MAP[item.interval] || "MO";
  const isNewEmpty = !item.name;

  const commitEdit = () => {
    const trimmed = editingName.trim();
    if (!trimmed && isNewEmpty) {
      handleDelete(item.id);
    } else if (trimmed) {
      handleUpdate(item.id, trimmed, editingPrice.trim() || "$0", editingInterval);
      if (isNewEmpty) {
        setActiveConfigItem({
          type: "paymentsProduct",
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
        title={`Connect "${item.name || "product"}" (${item.price}) to a WebPage action, Endpoint, or Worker`}
      />

      <div className="flex flex-col px-3 py-1.5 nodrag">
        {isEditing ? (
          <div className="flex items-center gap-1 nodrag">
            <Select
              value={editingInterval}
              onValueChange={(v) => setEditingInterval(v as IntervalType)}
            >
              <SelectTrigger className="h-6 w-[64px] text-[10px] px-1.5 py-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="monthly" className="text-xs">
                  Monthly
                </SelectItem>
                <SelectItem value="quarterly" className="text-xs">
                  Quarterly
                </SelectItem>
                <SelectItem value="semiannual" className="text-xs">
                  6 Mo
                </SelectItem>
                <SelectItem value="yearly" className="text-xs">
                  Yearly
                </SelectItem>
                <SelectItem value="once" className="text-xs">
                  Once
                </SelectItem>
              </SelectContent>
            </Select>
            <LocalInput
              value={editingName}
              debounceMs={0}
              onChange={(e) => setEditingName(e.target.value)}
              className="h-6 text-xs font-medium flex-1 min-w-0 nodrag"
              placeholder="e.g. Pro Plan"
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
              value={editingPrice}
              debounceMs={0}
              onChange={(e) => setEditingPrice(e.target.value)}
              className="h-6 w-[54px] text-xs font-mono shrink-0 nodrag"
              placeholder="$29"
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
                setEditingName(item.name || "");
                setEditingPrice(item.price || "$0");
                setEditingInterval(item.interval || "monthly");
              }}
            >
              <div className="flex items-center gap-1.5 overflow-hidden min-w-0">
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {intervalLabel}
                </span>
                <span className="font-medium truncate">
                  {item.name || "Untitled Product"}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0">
                  {item.price}
                </span>
                {isWired && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                    title="Connected to a downstream consumer"
                  />
                )}
              </div>

              <div className="flex items-center gap-1 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
                <div
                  className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveConfigItem({
                      type: "paymentsProduct",
                      id: item.id,
                      nodeId,
                    });
                  }}
                  title="Configure product & Creem ID"
                >
                  <Settings size={14} />
                </div>
                <div
                  className="p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteDialogOpen(true);
                  }}
                  title="Delete Product"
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
              Delete Product &quot;{item.name || "Untitled"}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-zinc-400 text-xs leading-relaxed">
              Are you sure you want to delete this payment product? Its pricing tier, Creem product mapping, and canvas output handle will be removed.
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
              Delete Product
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

/**
 * Node-embedded list of Creem products/plans on PaymentsNode,
 * mirroring EmailTemplateList on EmailNode.
 */
export const PaymentsProductList = ({
  nodeId,
  title = "Products",
}: {
  nodeId: string;
  title?: string;
}) => {
  const node = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === nodeId));
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);

  const items: PaymentsPlanConfig[] = node?.data?.plans || [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingPrice, setEditingPrice] = useState("$29");
  const [editingInterval, setEditingInterval] = useState<IntervalType>("monthly");

  const updatePlans = (nextPlans: PaymentsPlanConfig[]) => {
    if (!node) return;
    updateNode(nodeId, {
      data: {
        ...node.data,
        plans: nextPlans,
      },
    });
  };

  const handleAdd = () => {
    const newId = `plan-${generateId()}`;
    const newPlan: PaymentsPlanConfig = {
      id: newId,
      name: "",
      price: "$29",
      billingType: "recurring",
      interval: "monthly",
    };
    updatePlans([...items, newPlan]);
    setEditingId(newId);
    setEditingName("");
    setEditingPrice("$29");
    setEditingInterval("monthly");
  };

  const handleUpdate = (
    id: string,
    name: string,
    price: string,
    interval: IntervalType,
  ) => {
    updatePlans(
      items.map((plan) =>
        plan.id === id
          ? {
              ...plan,
              name,
              price,
              interval,
              billingType: interval === "once" ? "onetime" : "recurring",
            }
          : plan,
      ),
    );
  };

  const handleDelete = (id: string) => {
    const handleId = getPaymentsProductOutHandle(id);
    edges
      .filter((e) => e.source === nodeId && e.sourceHandle === handleId)
      .forEach((e) => deleteEdge(e.id));
    if (!node) return;
    const nextDiscounts = node.data?.discounts?.map((disc) =>
      disc.appliesToProducts?.includes(id)
        ? {
            ...disc,
            appliesToProducts: disc.appliesToProducts.filter((pid) => pid !== id),
          }
        : disc,
    );
    updateNode(nodeId, {
      data: {
        ...node.data,
        plans: items.filter((plan) => plan.id !== id),
        ...(nextDiscounts ? { discounts: nextDiscounts } : {}),
      },
    });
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
          title="Add Product"
        >
          <Plus size={12} />
        </button>
      </div>
      <div className="flex flex-col">
        {items.length === 0 ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground/70 italic">
            No products. Hover header and click + to add.
          </div>
        ) : (
          items.map((item) => (
            <PaymentsProductRow
              key={item.id}
              nodeId={nodeId}
              item={item}
              isEditing={editingId === item.id}
              setEditingId={setEditingId}
              editingName={editingName}
              setEditingName={setEditingName}
              editingPrice={editingPrice}
              setEditingPrice={setEditingPrice}
              editingInterval={editingInterval}
              setEditingInterval={setEditingInterval}
              handleUpdate={handleUpdate}
              handleDelete={handleDelete}
            />
          ))
        )}
      </div>
    </>
  );
};
