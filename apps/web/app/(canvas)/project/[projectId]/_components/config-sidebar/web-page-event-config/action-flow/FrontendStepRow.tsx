import React, { useMemo, useState } from "react";
import { AlertCircle } from "lucide-react";
import { Draggable } from "@hello-pangea/dnd";
import { getActionStepTypeMismatches, type BackendNode, type Endpoint, type UIEventItem } from "@workspace/canvas";
import type { ActionStepItem } from "../TargetEndpointSection";
import type { FrontendActionStepDraft, AvailablePath } from "./types";
import type { ComboboxOption } from "./ActionFlowCombobox";
import { FrontendStepRowHeader } from "./FrontendStepRowHeader";
import { ApiCallStep } from "./ApiCallStep";
import { StoragePutStep } from "./StoragePutStep";
import { StateMutationStep } from "./StateMutationStep";
import { HookCallStep } from "./HookCallStep";
import { DefineHookStep } from "./DefineHookStep";
import { NavigationStep } from "./NavigationStep";
import { QueryParamsStep } from "./QueryParamsStep";
import { TransformerStep } from "./TransformerStep";
import { ConditionStep } from "./ConditionStep";
import { NotificationStep } from "./NotificationStep";
import { ResetFormStep } from "./ResetFormStep";
import { BrowserStorageStep } from "./BrowserStorageStep";
import { AuthStep } from "./AuthStep";
import { WebSocketEmitStep } from "./WebSocketEmitStep";
import { WebRtcEmitStep } from "./WebRtcEmitStep";
import { VariableStep } from "./VariableStep";
import { LoopStep } from "./LoopStep";
import { TryCatchStep } from "./TryCatchStep";
import { ParallelStep } from "./ParallelStep";
import { EarlyReturnStep } from "./EarlyReturnStep";

export interface FrontendStepRowProps {
  step: FrontendActionStepDraft;
  index: number;
  canvasStep?: ActionStepItem;
  allSteps: FrontendActionStepDraft[];
  allCanvasSteps: ActionStepItem[];
  allNodes: BackendNode[];
  serviceNodes: BackendNode[];
  endpoints: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  actionId?: string;
  actionItem?: UIEventItem;
  isProtected?: boolean;
  incomingPaths?: AvailablePath[];
  isItemScoped?: boolean;
  itemKeyField?: string;
  itemSourceStateName?: string;
  itemPropSuggestions?: ComboboxOption[];
  onChange: (updated: FrontendActionStepDraft) => void;
  onDelete: () => void;
}

export const FrontendStepRow: React.FC<FrontendStepRowProps> = ({
  step,
  index,
  canvasStep,
  allSteps,
  allCanvasSteps,
  allNodes,
  serviceNodes,
  endpoints,
  webPageNodeId,
  actionId,
  actionItem,
  isProtected,
  incomingPaths,
  isItemScoped,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions,
  onChange,
  onDelete,
}) => {
  const [expanded, setExpanded] = useState(false);
  const stepErrors = useMemo(
    () =>
      getActionStepTypeMismatches(allSteps, allNodes, {
        actionId,
        actionName: actionItem?.name,
      }).filter((m) => m.stepId === step.id),
    [allSteps, allNodes, actionId, actionItem?.name, step.id],
  );
  const hasStepErrors = stepErrors.length > 0;

  return (
    <Draggable draggableId={step.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          className={`rounded-lg border bg-card transition-all ${
            snapshot.isDragging
              ? "shadow-lg border-primary/50 opacity-90 ring-1 ring-primary/30"
              : hasStepErrors
                ? "shadow-xs border-destructive/70 ring-1 ring-destructive/25 bg-destructive/[0.03]"
                : "shadow-xs border-border/70 hover:border-border"
          }`}
        >
          {/* Header Row */}
          <FrontendStepRowHeader
            step={step}
            index={index}
            expanded={expanded}
            allNodes={allNodes}
            endpoints={endpoints}
            dragHandleProps={provided.dragHandleProps}
            stepErrors={stepErrors}
            onToggleExpand={() => setExpanded(!expanded)}
            onDelete={onDelete}
          />

          {hasStepErrors && (
            <div className="px-2.5 py-1.5 bg-destructive/10 border-t border-destructive/20 flex flex-col gap-0.5 text-[11px] text-destructive">
              {stepErrors.map((err, errIdx) => (
                <div key={errIdx} className="flex items-start gap-1.5">
                  <AlertCircle size={12} className="shrink-0 mt-0.5" />
                  <span>{err.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* Expanded Step Body */}
          {expanded && (
            <div className="p-3 border-t border-border/40 bg-card/40 space-y-3">
              {step.type === "api_call" && (
                <ApiCallStep
                  draft={step}
                  canvasStep={canvasStep}
                  stepIndex={index}
                  allSteps={allSteps}
                  allCanvasSteps={allCanvasSteps}
                  serviceNodes={serviceNodes}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}

                  isProtected={isProtected}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "auth" && (
                <AuthStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  serviceNodes={serviceNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  isProtected={isProtected}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "storage_put" && (
                <StoragePutStep
                  draft={step}
                  canvasStep={canvasStep}
                  stepIndex={index}
                  allSteps={allSteps}
                  allCanvasSteps={allCanvasSteps}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}

                  onChange={onChange}
                />
              )}

              {step.type === "state_mutation" && (
                <StateMutationStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "hook_call" && (
                <HookCallStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "define_hook" && (
                <DefineHookStep draft={step} onChange={onChange} />
              )}

              {step.type === "browser_storage" && (
                <BrowserStorageStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "navigation" && (
                <NavigationStep
                  draft={step}
                  allNodes={allNodes}
                  allSteps={allSteps}
                  stepIndex={index}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "update_query_params" && (
                <QueryParamsStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  onChange={onChange}
                />
              )}

              {step.type === "transform" && (
                <TransformerStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "condition" && (
                <ConditionStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  serviceNodes={serviceNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  isProtected={isProtected}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "notification" && (
                <NotificationStep
                  draft={step}
                  onChange={onChange}
                />
              )}

              {step.type === "reset_form" && (
                <ResetFormStep
                  draft={step}
                  onChange={onChange}
                />
              )}

              {step.type === "websocket_emit" && (
                <WebSocketEmitStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "webrtc_emit" && (
                <WebRtcEmitStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "variable" && (
                <VariableStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "loop" && (
                <LoopStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  serviceNodes={serviceNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  isProtected={isProtected}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "try_catch" && (
                <TryCatchStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  serviceNodes={serviceNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  isProtected={isProtected}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "parallel" && (
                <ParallelStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  serviceNodes={serviceNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  isProtected={isProtected}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}

              {step.type === "early_return" && (
                <EarlyReturnStep
                  draft={step}
                  allSteps={allSteps}
                  stepIndex={index}
                  allNodes={allNodes}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  actionItem={actionItem}
                  incomingPaths={incomingPaths}
                  isItemScoped={isItemScoped}
                  itemKeyField={itemKeyField}
                  itemSourceStateName={itemSourceStateName}
                  itemPropSuggestions={itemPropSuggestions}
                  onChange={onChange}
                />
              )}
            </div>
          )}
        </div>
      )}
    </Draggable>
  );
};
