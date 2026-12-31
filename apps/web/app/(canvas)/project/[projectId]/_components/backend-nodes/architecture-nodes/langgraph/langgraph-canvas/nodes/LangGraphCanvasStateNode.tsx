import React, { useState, useMemo } from "react";
import { NodeProps, useReactFlow } from "@xyflow/react";
import {
  Database,
  Plus,
  Trash2,
  Pencil,
  Check,
  MoreVertical,
  Copy,
  Settings2,
  Lock,
  Braces,
  Zap,
} from "lucide-react";
import {
  type StateGlobalNode,
  type LangGraphStateChannel,
  type LangGraphCanvasNode,
  isLangGraphChannelType,
  DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "../../../common";
import { Badge } from "@workspace/ui/components/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
  getSuggestedReducerCodeForChannelType,
  resolveChannelReducerInfo,
  collectLangGraphAvailableTypes,
  resolveChannelTypeSchema,
} from "../components/inspector/state-inspector/constants";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";
import { buildReducerFileContent } from "@/lib/utils/tsDiagnosticsService";
import { useNodeCodeDiagnostics } from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/hooks/useTypeScriptDiagnostics";

export const LangGraphCanvasStateNode = ({
  id,
  data,
  selected,
}: NodeProps<StateGlobalNode>) => {
  const openInspector = useStudioInspector();
  const { getNodes } = useReactFlow<LangGraphCanvasNode>();
  const allNodes = getNodes();
  const backendNodes = useBackendCanvasStore((s) => s.nodes);
  const availableCustomTypes = useMemo(
    () => collectLangGraphAvailableTypes(allNodes, backendNodes),
    [allNodes, backendNodes],
  );

  const channels: LangGraphStateChannel[] =
    data.stateChannels && data.stateChannels.length > 0
      ? data.stateChannels
      : [
          {
            key: "messages",
            type: "messages",
            reducer: "add_messages",
            defaultValue: [],
            packageImports: DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
          },
        ];
  const [editingIdx, setEditingIdx] = useState<number | null>(null);


  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (data.onAddChannel) {
      data.onAddChannel();
      setEditingIdx(channels.length);
    } else if (data.onOpenStateTab) {
      data.onOpenStateTab();
    }
  };

  const handleUpdate = (
    idx: number,
    updated: Partial<LangGraphStateChannel>,
  ) => {
    if (data.onUpdateChannel) {
      data.onUpdateChannel(idx, updated);
    }
  };

  const handleDelete = (e?: React.MouseEvent, idx?: number) => {
    if (e) e.stopPropagation();
    if (idx !== undefined && data.onDeleteChannel) {
      data.onDeleteChannel(idx);
    }
    if (idx !== undefined && editingIdx === idx) {
      setEditingIdx(null);
    }
  };

  const handleDuplicate = (idx: number) => {
    if (data.onDuplicateChannel) {
      data.onDuplicateChannel(idx);
    } else if (data.onUpdateChannel) {
      const target = channels[idx];
      if (target && data.onAddChannel) {
        data.onAddChannel();
      }
    }
  };

  const reducerSnippets = useMemo(
    () =>
      channels
        .filter(
          (ch) =>
            (ch.reducer === "custom" || Boolean(ch.customReducerCode?.trim())) &&
            typeof ch.customReducerCode === "string" &&
            ch.customReducerCode.trim().length > 0,
        )
        .map((ch) => {
          const built = buildReducerFileContent({
            reducerName: `${ch.key || "channel"}Reducer`,
            reducerCode: ch.customReducerCode || "",
            fieldType: ch.type,
            packageImports: ch.packageImports,
            reducerType: ch.reducer,
            reducerActions: ch.reducerActions,
            reducerInputFields: ch.reducerInputFields,
          });
          return {
            key: `channel-${ch.key}`,
            ...built,
          };
        }),
    [channels],
  );
  const reducerDiagnostics = useNodeCodeDiagnostics({
    nodeId: id,
    snippets: reducerSnippets,
  });
  const hasTypeError = reducerDiagnostics.length > 0;

  return (
    <StudioNodeCard
      accent="blue"
      selected={selected}
      className={hasTypeError ? "w-[300px] border-destructive/80 ring-1 ring-destructive/30" : "w-[300px]"}
    >
      {/* Node Header */}
      <StudioNodeHeader
        accent="blue"
        icon={Database}
        eyebrow="Global State"
        label={data.label || "Global Graph State"}
        badges={
          <div className="flex items-center gap-1">
            <span className="text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold uppercase bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/25">
              {channels.length} {channels.length === 1 ? "field" : "fields"}
            </span>
            {hasTypeError && (
              <span
                className="text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold bg-destructive/15 text-destructive border border-destructive/30"
                title={reducerDiagnostics
                  .slice(0, 3)
                  .map((d) => `TS${d.code} (L${d.bodyLine}): ${d.message}`)
                  .join("\n")}
              >
                TS Error ({reducerDiagnostics.length})
              </span>
            )}
          </div>
        }
        onConfigure={() => {
          if (data.onOpenStateTab) {
            data.onOpenStateTab();
          } else {
            openInspector(id, "state");
          }
        }}
        configureTitle="Configure State Schema"
      />

      {/* State Fields List */}
      <div className="flex flex-col nodrag">
        <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-3 py-1.5 bg-secondary/20 border-b border-border/40 group">
          <span>State Fields</span>
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 text-muted-foreground hover:text-foreground hover:bg-secondary transition-all"
            onClick={handleAdd}
            title="Add State Field"
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>
        </div>

        <div className="max-h-[260px] overflow-y-auto overflow-x-hidden nowheel p-2.5 flex flex-col gap-1.5">
          {channels.length === 0 ? (
            <div className="text-[10px] text-muted-foreground italic text-center py-2">
              No state fields. Click + to add.
            </div>
          ) : (
            channels.map((ch, idx) => {
              const isEditing = editingIdx === idx;

              if (isEditing) {
                return (
                  <div
                    key={idx}
                    className="flex flex-col gap-2 p-2.5 rounded-lg bg-secondary/60 border border-blue-500/40 shadow-sm nodrag"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1.5">
                      <LocalInput
                        className="h-7 text-xs font-mono font-semibold bg-background flex-1 min-w-0"
                        value={ch.key}
                        placeholder="field_name"
                        autoFocus
                        onChange={(e) =>
                          handleUpdate(idx, { key: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            setEditingIdx(null);
                          }
                        }}
                      />
                      <Button
                        size="icon"
                        variant="default"
                        className="h-7 w-7 bg-blue-600 hover:bg-blue-700 text-white shrink-0"
                        onClick={() => setEditingIdx(null)}
                        title="Done editing"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                        onClick={(e) => handleDelete(e, idx)}
                        title="Delete state variable"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-[9px] text-muted-foreground font-medium">
                        Type
                      </span>
                      <Select
                        value={ch.customTypeId ? `custom:${ch.customTypeId}` : ch.type}
                        onValueChange={(val) => {
                          const matchedCustom = data.customReducers?.find(
                            (r) =>
                              r.name === ch.reducer ||
                              r.id === ch.reducer ||
                              (r.targetField && r.targetField === ch.key),
                          );

                          if (val.startsWith("custom:")) {
                            const typeId = val.replace("custom:", "");
                            const targetType = availableCustomTypes.find((t) => t.id === typeId);
                            const suggestedCode = getSuggestedReducerCodeForChannelType("object", targetType);
                            const reducerName = `${ch.key || targetType?.name || "state"}_reducer`;
                            handleUpdate(idx, {
                              type: "object",
                              reducer: reducerName,
                              customReducerCode: suggestedCode,
                              customTypeId: typeId,
                              customTypeName: targetType?.name,
                              customTypeSchema: targetType,
                            });
                            if (matchedCustom && data.onUpdateCustomReducer) {
                              data.onUpdateCustomReducer(matchedCustom.id, {
                                name: reducerName,
                                code: suggestedCode,
                                targetField: ch.key,
                              });
                            }
                            return;
                          }

                          if (isLangGraphChannelType(val)) {
                            const suggestedCode = getSuggestedReducerCodeForChannelType(val);
                            const reducerName =
                              val === "messages"
                                ? "add_messages"
                                : `${ch.key || val}_reducer`;
                            const hasMessageImports = ch.packageImports?.some(
                              (p) => p.packageName === "@langchain/core/messages",
                            );
                            handleUpdate(idx, {
                              type: val,
                              reducer: reducerName,
                              customReducerCode: suggestedCode,
                              customTypeId: undefined,
                              customTypeName: undefined,
                              customTypeSchema: undefined,
                              ...(val === "messages" && !hasMessageImports
                                ? {
                                    packageImports: [
                                      ...(ch.packageImports || []),
                                      ...DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
                                    ],
                                  }
                                : {}),
                            });
                            if (matchedCustom && data.onUpdateCustomReducer) {
                              data.onUpdateCustomReducer(matchedCustom.id, {
                                name: reducerName,
                                code: suggestedCode,
                                targetField: ch.key,
                              });
                            }
                          }
                        }}
                      >
                        <SelectTrigger
                          size="sm"
                          className="h-6 text-[10px] bg-background font-mono w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="font-mono text-xs">
                          <SelectItem value="messages">messages</SelectItem>
                          <SelectItem value="string">string</SelectItem>
                          <SelectItem value="number">number</SelectItem>
                          <SelectItem value="boolean">boolean</SelectItem>
                          <SelectItem value="array">array</SelectItem>
                          <SelectItem value="object">object (generic)</SelectItem>
                          {availableCustomTypes.length > 0 && (
                            <>
                              <div className="px-2 py-1 text-[10px] uppercase font-bold text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 rounded-sm my-1 flex items-center gap-1 font-mono">
                                <Braces className="w-3 h-3" /> Custom Types
                              </div>
                              {availableCustomTypes.map((t) => (
                                <SelectItem
                                  key={t.id}
                                  value={`custom:${t.id}`}
                                  className="text-xs font-mono text-cyan-600 dark:text-cyan-300"
                                >
                                  {t.name} ({t.kind})
                                </SelectItem>
                              ))}
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                );
              }

              const isBuiltin = ch.key === "messages";
              const resolvedTypeSchema = resolveChannelTypeSchema(
                ch,
                availableCustomTypes,
              );
              const displayTypeName = ch.customTypeName || resolvedTypeSchema?.name;
              const reducerInfo = resolveChannelReducerInfo(
                ch,
                data.customReducers || [],
                availableCustomTypes,
              );

              return (
                <div
                  key={idx}
                  className={`flex items-center justify-between gap-1.5 bg-secondary/40 hover:bg-secondary/70 px-2.5 py-2 rounded-lg text-[10px] font-mono border border-border/40 group transition-all nodrag ${
                    isBuiltin ? "border-blue-500/30 bg-blue-500/5" : ""
                  }`}
                >
                  <div
                    className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isBuiltin) {
                        data.onOpenStateTab?.();
                      } else {
                        setEditingIdx(idx);
                      }
                    }}
                    title={
                      isBuiltin
                        ? "Built-in chat history state (Click to view in inspector)"
                        : "Click to edit field name and configuration"
                    }
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                      {isBuiltin && (
                        <Lock className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      )}
                      <span
                        className={`font-bold truncate min-w-0 ${
                          isBuiltin
                            ? "text-blue-600 dark:text-blue-300"
                            : !ch.key
                              ? "text-amber-600 dark:text-amber-500 italic"
                              : "text-foreground"
                        }`}
                      >
                        {ch.key || "(unnamed)"}
                      </span>
                    </span>
                    {displayTypeName ? (
                      <Badge
                        variant="outline"
                        className="text-[9px] px-1 py-0 h-4 border-cyan-500/40 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 font-mono font-normal inline-flex items-center gap-1 max-w-full min-w-0"
                        title={
                          ch.type === "messages"
                            ? `LangGraph ${displayTypeName}[] (${resolvedTypeSchema?.packageSource || "@langchain/core/messages"})`
                            : `Custom Type: ${displayTypeName}`
                        }
                      >
                        <Braces className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate min-w-0">
                          {displayTypeName}
                          {ch.type === "messages" ? "[]" : ""}
                        </span>
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[9px] px-1 py-0 h-4 border-border/60 text-muted-foreground font-mono font-normal max-w-full truncate"
                      >
                        {ch.type}
                      </Badge>
                    )}
                    {isBuiltin && (
                      <Badge
                        variant="outline"
                        className="text-[8px] px-1 py-0 h-3.5 border-blue-500/30 text-blue-600 dark:text-blue-400 font-mono font-normal shrink-0"
                      >
                        chat history
                      </Badge>
                    )}
                    {ch.key === "message" && (
                      <Badge
                        variant="outline"
                        className="text-[8px] px-1 py-0 h-3.5 border-amber-500/30 text-amber-600 dark:text-amber-400 font-mono font-normal shrink-0"
                        title="Current turn prompt only (replace reducer)"
                      >
                        prompt turn
                      </Badge>
                    )}
                    {reducerInfo && (
                      <Badge
                        variant="outline"
                        className={`text-[8px] px-1 py-0 h-3.5 font-mono font-normal inline-flex items-center gap-0.5 max-w-full min-w-0 ${
                          reducerInfo.isCustom
                            ? "border-violet-500/35 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                            : "border-emerald-500/30 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400"
                        }`}
                        title={
                          reducerInfo.nonDefaultActions.length > 0
                            ? `Reducer "${reducerInfo.reducerName}" actions: ${reducerInfo.nonDefaultActions.map((a) => a.label).join(", ")}`
                            : `Reducer: ${reducerInfo.reducerName}`
                        }
                      >
                        <Zap className="w-2 h-2 shrink-0" />
                        <span className="truncate max-w-[140px]">
                          {reducerInfo.reducerName}
                        </span>
                        {reducerInfo.nonDefaultActions.length > 0 && (
                          <span className="opacity-75 shrink-0">
                            ({reducerInfo.nonDefaultActions.length})
                          </span>
                        )}
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {!isBuiltin ? (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingIdx(idx);
                          }}
                          title="Edit state variable"
                        >
                          <Pencil className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                          onClick={(e) => handleDelete(e, idx)}
                          title="Delete state variable"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground cursor-pointer"
                              onClick={(e) => e.stopPropagation()}
                              title="More options"
                            >
                              <MoreVertical className="w-3 h-3" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-44 text-xs font-sans"
                          >
                            <DropdownMenuItem
                              onClick={() => setEditingIdx(idx)}
                              className="gap-2 text-xs cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Edit inline
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => data.onOpenStateTab?.()}
                              className="gap-2 text-xs cursor-pointer"
                            >
                              <Settings2 className="w-3.5 h-3.5" /> Open in Inspector
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleDuplicate(idx)}
                              className="gap-2 text-xs cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" /> Duplicate field
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={(e) => handleDelete(e, idx)}
                              className="gap-2 text-xs text-destructive focus:text-destructive focus:bg-destructive/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete field
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-blue-300 cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          data.onOpenStateTab?.();
                        }}
                        title="View built-in state in inspector"
                      >
                        <Settings2 className="w-3 h-3" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>


    </StudioNodeCard>
  );
};
