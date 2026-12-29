import React, { useState, useEffect } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import {
  Globe,
  Trash,
  Code,
  Key,
  Shield,
  Sparkles,
  Brain,
  ListFilter,
  PenLine,
  Plus,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectSeparator,
} from "@workspace/ui/components/select";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@workspace/ui/components/tabs";
import { isBackendNodeOfType, type LangGraphLLMNode, type LangGraphCanvasNode } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
} from "../constants";
import { LLM_PROVIDER_PRESETS } from "../components/inspector/constants";
import { LocalInput, LocalTextarea } from "../../../common";
import { saveLocalEnvVariable } from "@/lib/utils/localEnvSync";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { toast } from "sonner";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

export const LangGraphCanvasLLMNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphLLMNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "LLM");

  useEffect(() => {
    setNameValue(data.label || "LLM");
  }, [data.label]);

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (data.onDeleteLLM) {
      data.onDeleteLLM();
    }
    setNodes((nds) =>
      nds
        .filter((n) => n.id !== id)
        .map((n) => {
          if (
            n.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
            n.data &&
            "llmRef" in n.data &&
            n.data.llmRef === id
          ) {
            return {
              ...n,
              data: {
                ...n.data,
                llmRef: undefined,
                label: "LLM Ref",
              },
            };
          }
          return n;
        }),
    );
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
  };

  const updateLLMData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_LLM
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };


  const handleApiKeyChange = (val: string) => {
    updateLLMData({ apiKeyHeader: val });

    const cleanVal = val.replace(/^Bearer\s+/i, "").trim();
    if (!cleanVal) return;

    const provider = (data.provider || "openai").toLowerCase();
    const envVarName =
      LLM_PROVIDER_PRESETS[provider]?.defaultApiKeyEnv ||
      (provider === "groq" ? "GROQ_API_KEY" : `${provider.toUpperCase()}_API_KEY`);

    // 1. Immediately cache in localStorage for browser simulation
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(`dezign2app_lg_key_${provider}`, cleanVal);
        localStorage.setItem(`dezign2app_env_${envVarName}`, cleanVal);
      } catch {}
    }

    // 2. Automatically sync to local .env file on disk via /api/env
    saveLocalEnvVariable(envVarName, cleanVal)
      .then((res) => {
        if (res.success) {
          toast.success(`Saved ${envVarName} to local .env`);
        }
      })
      .catch(() => {});

    // 3. Ensure parent LangGraphNode has this env var in data.envVars
    const store = useBackendCanvasStore.getState();
    const allCanvasNodes = store.nodes;
    const parentLangGraphNode =
      allCanvasNodes.find(
        (n) =>
          isBackendNodeOfType(n, "langgraph") &&
          (n.data?.customLlmNodes || []).some((llm) => llm.id === id),
      ) || allCanvasNodes.find((n) => isBackendNodeOfType(n, "langgraph"));

    if (parentLangGraphNode && isBackendNodeOfType(parentLangGraphNode, "langgraph")) {
      const existingVars = parentLangGraphNode.data?.envVars || [];
      if (!existingVars.some((v) => v.name === envVarName)) {
        store.updateNode(parentLangGraphNode.id, {
          data: {
            ...parentLangGraphNode.data,
            envVars: [
              ...existingVars,
              { id: `env-${Date.now()}`, name: envVarName },
            ],
          },
        });
      }

      // 4. Also propagate to any connected Service nodes
      const allEdges = store.edges;
      const connectedEdges = allEdges.filter(
        (e) =>
          (e.source === parentLangGraphNode.id &&
            allCanvasNodes.find((n) => n.id === e.target)?.type === "service") ||
          (e.target === parentLangGraphNode.id &&
            allCanvasNodes.find((n) => n.id === e.source)?.type === "service"),
      );

      for (const edge of connectedEdges) {
        const serviceNodeId =
          edge.source === parentLangGraphNode.id ? edge.target : edge.source;
        const serviceNode = allCanvasNodes.find((n) => n.id === serviceNodeId);
        if (serviceNode && isBackendNodeOfType(serviceNode, "service")) {
          const srvVars = serviceNode.data?.envVars || [];
          if (!srvVars.some((v) => v.name === envVarName)) {
            store.updateNode(serviceNode.id, {
              data: {
                ...serviceNode.data,
                envVars: [
                  ...srvVars,
                  {
                    id: `env-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    name: envVarName,
                  },
                ],
              },
            });
          }
        }
      }
    }
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "LLM";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateLLMData({ label: trimmed });
    }
  };

  const activeProviderKey = data.provider || "openai";
  const activePreset =
    LLM_PROVIDER_PRESETS[activeProviderKey] || LLM_PROVIDER_PRESETS.custom;
  const currentModels = activePreset?.models || [];

  const isModelInPresets = currentModels.includes(data.model || "");
  const [isCustomModel, setIsCustomModel] = useState(
    !isModelInPresets && Boolean(data.model),
  );

  useEffect(() => {
    if (data.model && !currentModels.includes(data.model)) {
      setIsCustomModel(true);
    }
  }, [data.provider, data.model, currentModels]);

  const defaultBody = JSON.stringify(
    {
      model: data.model || activePreset?.defaultModel || "gpt-4o-mini",
      messages: [{ role: "user", content: "{{input}}" }],
      temperature: data.temperature ?? 0.7,
    },
    null,
    2,
  );

  const defaultHeaders = JSON.stringify(
    {
      "Content-Type": "application/json",
      Authorization: data.apiKeyHeader
        ? `Bearer ${data.apiKeyHeader}`
        : "Bearer YOUR_API_KEY",
    },
    null,
    2,
  );

  return (
    <StudioNodeCard
      accent="blue"
      selected={selected}
      className="min-w-[300px] max-w-[360px]"
    >
      {/* Output Handle on right side to connect to ref or step nodes */}
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_LLM_OUT}
        style={{ top: "24px" }}
        isValidConnection={(connection: Connection) =>
          connection.targetHandle === HANDLE_LLM_IN
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-sky-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to LLM Ref or Step Node LLM Config"
      />

      {/* Header */}
      <StudioNodeHeader
        accent="blue"
        icon={Brain}
        eyebrow="LLM Config"
        label={data.label || "LLM"}
        subtitle={data.model || activePreset?.defaultModel || "Model Config"}
        badges={
          <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 font-mono border border-sky-500/25">
            {activeProviderKey.toUpperCase()}
          </span>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "LLM");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure LLM"
        onDelete={() => {
          if (data.onDeleteLLM) {
            data.onDeleteLLM();
          }
          setNodes((nds) =>
            nds
              .filter((n) => n.id !== id)
              .map((n) => {
                if (
                  n.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
                  n.data &&
                  "llmRef" in n.data &&
                  n.data.llmRef === id
                ) {
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      llmRef: undefined,
                      label: "LLM Ref",
                    },
                  };
                }
                return n;
              }),
          );
          setEdges((eds) =>
            eds.filter((e) => e.source !== id && e.target !== id),
          );
        }}
        deleteTitle="Delete LLM"
        editTitle="Click to rename LLM"
      />

      <div className="p-3 flex flex-col gap-2.5">
        {/* Provider Selector Row */}
        <div className="flex flex-col gap-1 nodrag">
          <label className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
            <span>Provider Preset</span>
            <span className="text-sky-600 dark:text-sky-400 font-mono text-[9px]">
              {activePreset?.label}
            </span>
          </label>
        <Select
          value={activeProviderKey}
          onValueChange={(val: string) => {
            const preset = LLM_PROVIDER_PRESETS[val];
            if (preset) {
              updateLLMData({
                provider: val,
                url: preset.defaultUrl,
                baseUrl: preset.defaultUrl,
                model: preset.defaultModel,
              });
            } else {
              updateLLMData({ provider: val });
            }
            setIsCustomModel(false);
          }}
        >
          <SelectTrigger className="h-6 text-[10px] bg-background border border-border/60 rounded px-2 font-medium text-foreground nodrag">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="nodrag">
            {Object.entries(LLM_PROVIDER_PRESETS).map(([key, preset]) => (
              <SelectItem key={key} value={key}>
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Model & API Key Configuration */}
      {activeProviderKey === "custom" ? (
        <Tabs defaultValue="endpoint" className="w-full text-xs nodrag">
          <TabsList className="grid grid-cols-3 h-7 bg-secondary/50 p-0.5 rounded-lg border border-border/50 text-[10px] nodrag">
            <TabsTrigger
              value="endpoint"
              className="h-6 text-[10px] font-medium data-[state=active]:bg-background data-[state=active]:text-sky-400 nodrag"
            >
              Endpoint
            </TabsTrigger>
            <TabsTrigger
              value="headers"
              className="h-6 text-[10px] font-medium data-[state=active]:bg-background data-[state=active]:text-amber-400 nodrag"
            >
              Headers
            </TabsTrigger>
            <TabsTrigger
              value="body"
              className="h-6 text-[10px] font-medium data-[state=active]:bg-background data-[state=active]:text-emerald-400 nodrag"
            >
              Body
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: Custom Endpoint URL */}
          <TabsContent
            value="endpoint"
            className="flex flex-col gap-2 pt-2 nodrag"
          >
            <div className="flex flex-col gap-0.5">
              <label className="text-[9px] font-medium text-muted-foreground">
                Model Identifier
              </label>
              <LocalInput
                className="h-6 text-[10px] bg-background border border-border/60 rounded px-1.5 font-mono text-foreground nodrag"
                placeholder="e.g. gpt-4o, claude-3-5-sonnet, llama3:8b"
                value={data.model || ""}
                onChange={(e) => updateLLMData({ model: e.target.value })}
              />
            </div>

            <div className="flex flex-col gap-0.5">
              <label className="text-[9px] font-medium text-muted-foreground flex items-center gap-1">
                <Globe className="w-3 h-3 text-sky-400" /> Base URL / Endpoint
              </label>
              <div className="flex items-center gap-1.5">
                <Select
                  value={data.method || "POST"}
                  onValueChange={(val: string) =>
                    updateLLMData({ method: val })
                  }
                >
                  <SelectTrigger className="h-6 w-16 text-[9.5px] bg-background border border-border/60 rounded px-1 font-bold font-mono text-sky-400 nodrag">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="nodrag">
                    <SelectItem value="POST">POST</SelectItem>
                    <SelectItem value="GET">GET</SelectItem>
                    <SelectItem value="PUT">PUT</SelectItem>
                  </SelectContent>
                </Select>
                <LocalInput
                  className="h-6 text-[10px] bg-background border border-border/60 rounded px-1.5 font-mono text-foreground flex-1 nodrag"
                  placeholder="https://api.openai.com/v1/chat/completions"
                  value={
                    data.url || data.baseUrl || activePreset?.defaultUrl || ""
                  }
                  onChange={(e) =>
                    updateLLMData({
                      url: e.target.value,
                      baseUrl: e.target.value,
                    })
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-0.5">
              <label className="text-[9px] font-medium text-muted-foreground flex items-center gap-1">
                <Shield className="w-3 h-3 text-amber-400" /> API Key / Secret
                Token (Optional)
              </label>
              <LocalInput
                type="password"
                className="h-6 text-[10px] bg-background border border-border/60 rounded px-1.5 font-mono text-foreground nodrag"
                placeholder="Bearer sk-... or secret token"
                value={data.apiKeyHeader || ""}
                onChange={(e) =>
                  updateLLMData({ apiKeyHeader: e.target.value })
                }
              />
            </div>
          </TabsContent>

          {/* Tab 2: Headers */}
          <TabsContent
            value="headers"
            className="flex flex-col gap-1.5 pt-2 nodrag"
          >
            <label className="text-[9px] font-medium text-muted-foreground flex items-center gap-1">
              <Key className="w-3 h-3 text-amber-400" /> Request Headers (JSON)
            </label>
            <LocalTextarea
              className="min-h-[90px] max-h-[160px] text-[9.5px] bg-background border border-border/60 rounded p-1.5 font-mono text-foreground nodrag resize-y"
              placeholder='{\n  "Content-Type": "application/json"\n}'
              rows={4}
              value={
                data.headersJson !== undefined
                  ? data.headersJson
                  : defaultHeaders
              }
              onChange={(e) => updateLLMData({ headersJson: e.target.value })}
            />
          </TabsContent>

          {/* Tab 3: Request Body */}
          <TabsContent
            value="body"
            className="flex flex-col gap-1.5 pt-2 nodrag"
          >
            <label className="text-[9px] font-medium text-muted-foreground flex items-center gap-1">
              <Code className="w-3 h-3 text-emerald-400" /> Request Payload
              (JSON Body)
            </label>
            <LocalTextarea
              className="min-h-[100px] max-h-[180px] text-[9.5px] bg-background border border-border/60 rounded p-1.5 font-mono text-foreground nodrag resize-y"
              placeholder='{\n  "model": "gpt-4o",\n  "messages": [{"role": "user", "content": "{{input}}"}]\n}'
              rows={5}
              value={data.bodyJson !== undefined ? data.bodyJson : defaultBody}
              onChange={(e) => updateLLMData({ bodyJson: e.target.value })}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="flex flex-col gap-2 nodrag">
          {/* Model Selection */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
              <span>Model Identifier</span>
              <div className="flex items-center gap-1.5">
                {currentModels.length > 0 && (
                  isCustomModel ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomModel(false);
                        const fallback =
                          activePreset?.defaultModel || currentModels[0] || "";
                        updateLLMData({ model: fallback });
                      }}
                      className="text-[8.5px] text-sky-400 hover:underline cursor-pointer flex items-center gap-0.5 nodrag"
                      title="Switch to preset models"
                    >
                      <ListFilter className="w-2.5 h-2.5" />
                      <span>Presets</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsCustomModel(true)}
                      className="text-[8.5px] text-muted-foreground hover:text-sky-400 hover:underline cursor-pointer flex items-center gap-0.5 nodrag"
                      title="Configure custom model"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>Custom</span>
                    </button>
                  )
                )}
                {isCustomModel ? (
                  <span className="text-[8px] font-mono text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1 rounded border border-amber-500/20">
                    Custom
                  </span>
                ) : (
                  <span className="font-mono text-[8.5px] text-sky-600 dark:text-sky-400">
                    {data.model || activePreset?.defaultModel}
                  </span>
                )}
              </div>
            </label>
            {currentModels.length > 0 && !isCustomModel ? (
              <div className="flex items-center gap-1">
                <Select
                  value={
                    currentModels.includes(data.model || "")
                      ? data.model
                      : activePreset?.defaultModel || currentModels[0]
                  }
                  onValueChange={(val: string) => {
                    if (val === "__custom__") {
                      setIsCustomModel(true);
                    } else {
                      updateLLMData({ model: val });
                    }
                  }}
                >
                  <SelectTrigger className="h-6 text-[10px] bg-background border border-border/60 rounded px-1.5 font-mono text-foreground flex-1 nodrag">
                    <SelectValue placeholder="Select model" />
                  </SelectTrigger>
                  <SelectContent className="nodrag">
                    {currentModels.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                    <SelectSeparator />
                    <SelectItem
                      value="__custom__"
                      className="text-sky-400 font-medium focus:text-sky-400 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Plus className="w-3 h-3" />
                        Custom Model...
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
                <button
                  type="button"
                  className="h-6 w-6 rounded bg-secondary/50 hover:bg-secondary text-muted-foreground hover:text-sky-400 border border-border/60 flex items-center justify-center shrink-0 nodrag transition-colors"
                  onClick={() => setIsCustomModel(true)}
                  title="Configure custom model"
                >
                  <PenLine className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <LocalInput
                  autoFocus={isCustomModel}
                  className="h-6 text-[10px] bg-background border border-border/60 rounded px-1.5 font-mono text-foreground flex-1 nodrag"
                  placeholder={
                    activePreset?.defaultModel
                      ? `e.g. ${activePreset.defaultModel}, custom-model`
                      : "e.g. gpt-4o, claude-3-5-sonnet, llama3:8b"
                  }
                  value={data.model || ""}
                  onChange={(e) => updateLLMData({ model: e.target.value })}
                />
                {currentModels.length > 0 && (
                  <button
                    type="button"
                    className="h-6 px-1.5 text-[9px] rounded bg-secondary/60 hover:bg-secondary text-muted-foreground hover:text-foreground border border-border/60 flex items-center gap-1 shrink-0 nodrag transition-colors"
                    onClick={() => {
                      setIsCustomModel(false);
                      const fallback =
                        activePreset?.defaultModel || currentModels[0] || "";
                      updateLLMData({ model: fallback });
                    }}
                    title="Switch back to preset models"
                  >
                    <ListFilter className="w-3 h-3 text-sky-400" />
                    <span>Presets</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* API Key / Secret Token */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[9px] font-medium text-muted-foreground flex items-center gap-1">
              <Shield className="w-3 h-3 text-amber-400" /> API Key / Secret
              Token (Optional)
            </label>
            <LocalInput
              type="password"
              className="h-6 text-[10px] bg-background border border-border/60 rounded px-1.5 font-mono text-foreground nodrag"
              placeholder="Bearer sk-... or secret token"
              value={data.apiKeyHeader || ""}
              onChange={(e) => handleApiKeyChange(e.target.value)}
            />
          </div>
        </div>
      )}
      </div>
    </StudioNodeCard>
  );
};
