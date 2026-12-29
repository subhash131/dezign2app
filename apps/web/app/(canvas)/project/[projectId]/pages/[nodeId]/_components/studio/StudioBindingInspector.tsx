"use client";

import React from "react";
import {
  findEnclosingRepeatConfigs,
  findEnclosingSectionId,
  getPrimitiveBindingSchema,
  resolveNodeBinding,
  type ComponentPropMappings,
  type PrimitivePropDescriptor,
  type StudioBindingSource,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useShallow } from "zustand/react/shallow";
import { AdditionalPropsMappingSection } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-state-config/prop-mappings/AdditionalPropsMappingSection";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { AlertCircle, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { StudioSidebarInspector } from "./StudioSidebarInspector";
import { buildFakeDataPatchForNode } from "./studioFakeData";
import {
  buildExtraPropsBindingPatch,
  buildPropBindingPatch,
  buildStateOptions,
  buildStateStoreInfos,
} from "./binding-inspector/bindingPatchUtils";
import { StudioBindingField } from "./binding-inspector/StudioBindingField";
import { CollectionAndSlotsSection } from "./binding-inspector/CollectionAndSlotsSection";
import { EventsAndFunctionsSection } from "./binding-inspector/EventsAndFunctionsSection";
import type { StudioBindingInspectorProps } from "./binding-inspector/types";

export type { StudioBindingInspectorProps };

export function StudioBindingInspector({
  selectedNode,
  studioRoot,
  sections,
  appRouterEntries,
  catalog,
  realtimeConnections = [],
  typeMismatches = [],
  onEnsureStateSubscribed,
  onUpdateNode,
  onSelectNode,
}: StudioBindingInspectorProps) {
  const schema = getPrimitiveBindingSchema(selectedNode.componentType);

  const enclosingSectionId = React.useMemo(() => {
    if (studioRoot) {
      const matched = findEnclosingSectionId(studioRoot, selectedNode.id);
      if (matched) return matched;
      const hasAnySectionFrames = studioRoot.children.some(
        (c) => c.nodeType === "frame" && Boolean(c.sectionId),
      );
      if (!hasAnySectionFrames && sections.length === 1) {
        return sections[0]!.id;
      }
      return null;
    }
    return sections.length === 1 ? sections[0]!.id : null;
  }, [studioRoot, selectedNode.id, sections]);

  const scopedSections = React.useMemo(
    () =>
      enclosingSectionId
        ? sections.filter((s) => s.id === enclosingSectionId)
        : [],
    [enclosingSectionId, sections],
  );

  const allActions = scopedSections.flatMap((s) => s.actions || []);

  const canvasStoreNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "state_store")),
  );
  const canvasHookNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "hook")),
  );

  const stateStores = React.useMemo(
    () => buildStateStoreInfos(canvasStoreNodes, canvasHookNodes, scopedSections),
    [canvasStoreNodes, canvasHookNodes, scopedSections],
  );

  const stateOptions = React.useMemo(
    () => buildStateOptions(catalog, scopedSections),
    [catalog, scopedSections],
  );

  const nodeTypeMismatches = typeMismatches.filter(
    (m) =>
      m.itemId === selectedNode.id ||
      (!m.itemId && m.itemName === (selectedNode.name || selectedNode.componentType)),
  );

  const enclosingRepeats = studioRoot
    ? findEnclosingRepeatConfigs(studioRoot, selectedNode.id)
    : [];

  const updatePropBinding = (
    desc: PrimitivePropDescriptor,
    next: StudioBindingSource | undefined,
  ) => {
    onUpdateNode(selectedNode.id, buildPropBindingPatch(selectedNode, desc, next));
  };

  const handleUpdateExtraProps = (changes: Partial<ComponentPropMappings>) => {
    onUpdateNode(
      selectedNode.id,
      buildExtraPropsBindingPatch(selectedNode, stateStores, changes),
    );
  };

  if (selectedNode.componentType === "sidebar") {
    return (
      <div className="space-y-4">
        <StudioSidebarInspector
          selectedNode={selectedNode}
          appRouterEntries={appRouterEntries}
          onUpdateNode={onUpdateNode}
          onSelectNode={onSelectNode}
        />
      </div>
    );
  }

  const contentProps = schema.props.filter((p) => p.category === "content");
  const inputProps = schema.props.filter((p) => p.category === "input");
  const guardProps = schema.props.filter((p) => p.category === "guard");

  const renderPropField = (desc: PrimitivePropDescriptor) => (
    <StudioBindingField
      key={desc.key}
      descriptor={desc}
      value={resolveNodeBinding(selectedNode, desc.key)}
      stateOptions={stateOptions}
      catalog={catalog}
      enclosingRepeats={enclosingRepeats}
      appRouterEntries={appRouterEntries}
      nodeId={selectedNode.id}
      onEnsureStateSubscribed={onEnsureStateSubscribed}
      onChange={(next) => updatePropBinding(desc, next)}
    />
  );

  return (
    <div className="space-y-4">
      {nodeTypeMismatches.length > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[10px] text-destructive space-y-1">
          {nodeTypeMismatches.map((m, idx) => (
            <div key={`${m.kind}-${idx}`} className="flex items-start gap-1.5">
              <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
              <span>{m.message}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/50 px-2 py-1.5">
        <span className="text-[10px] font-medium text-muted-foreground">
          Sample Preview Data
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onUpdateNode(selectedNode.id, buildFakeDataPatchForNode(selectedNode));
            toast.success(
              `Populated sample data for ${selectedNode.label || selectedNode.name}`,
            );
          }}
          className="h-6 px-2 text-[10px] gap-1"
        >
          <Wand2 className="w-3 h-3 text-primary" />
          Populate Fake Data
        </Button>
      </div>

      {contentProps.length > 0 && (
        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Content &amp; Props
          </div>
          {contentProps.map(renderPropField)}
        </div>
      )}

      {inputProps.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Input &amp; Value Mapping
          </div>
          {inputProps.map(renderPropField)}

          {(selectedNode.componentType === "input" ||
            selectedNode.componentType === "input-group") && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">
                  Debounce (ms)
                </Label>
                <LocalInput
                  type="number"
                  min={0}
                  step={50}
                  value={selectedNode.propMappings?.debounceMs ?? 0}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      propMappings: {
                        ...(selectedNode.propMappings || {}),
                        debounceUpdate: Number(e.target.value) > 0,
                        debounceMs: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="h-6 text-[10px] font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">
                  Commit Enter
                </Label>
                <div className="h-6 flex items-center">
                  <Switch
                    checked={Boolean(selectedNode.propMappings?.commitOnEnter)}
                    onCheckedChange={(v) =>
                      onUpdateNode(selectedNode.id, {
                        propMappings: {
                          ...(selectedNode.propMappings || {}),
                          commitOnEnter: v,
                        },
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <CollectionAndSlotsSection
        selectedNode={selectedNode}
        schema={schema}
        stateOptions={stateOptions}
        catalog={catalog}
        enclosingRepeats={enclosingRepeats}
        appRouterEntries={appRouterEntries}
        onEnsureStateSubscribed={onEnsureStateSubscribed}
        onUpdateNode={onUpdateNode}
        onSelectNode={onSelectNode}
      />

      {guardProps.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Guards &amp; Validation
          </div>
          {guardProps.map(renderPropField)}
        </div>
      )}

      <AdditionalPropsMappingSection
        componentType={selectedNode.componentType}
        propMappings={selectedNode.propMappings || {}}
        stateStores={stateStores}
        onUpdatePropMapping={handleUpdateExtraProps}
      />

      <EventsAndFunctionsSection
        selectedNode={selectedNode}
        schema={schema}
        allActions={allActions}
        realtimeConnections={realtimeConnections}
        appRouterEntries={appRouterEntries}
        catalog={catalog}
        onEnsureStateSubscribed={onEnsureStateSubscribed}
        onUpdateNode={onUpdateNode}
      />
    </div>
  );
}
