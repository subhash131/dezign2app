import { Id } from "@workspace/backend/_generated/dataModel";
import type { CanvasContextReference } from "@workspace/types";
import { BackendCanvasView } from "@/types/canvas";

export interface AiPanelProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  setView?: (view: BackendCanvasView) => void;
}

export interface AiCheckpointChangeSummary {
  nodesAdded: number;
  nodesModified: number;
  nodesDeleted: number;
  edgesAdded: number;
  edgesDeleted: number;
  endpointsChanged: number;
  eventsChanged: number;
  identityProvidersChanged: number;
  testCasesChanged: number;
}

export interface AiCheckpointChangedNode {
  nodeId: string;
  label: string;
  type: string;
  action: "added" | "modified" | "deleted";
}

export interface AiCheckpointChangeEntry {
  path: string;
  previous?: string;
  now?: string;
}

export interface AiCheckpointChangeDetail {
  kind: "node" | "edge" | "endpoint" | "event" | "identityProvider" | "testCase";
  targetId: string;
  label: string;
  subType?: string;
  action: "added" | "modified" | "deleted";
  entries: AiCheckpointChangeEntry[];
}

export interface AiChatCheckpoint {
  _id: Id<"project_ai_checkpoints">;
  messageId: Id<"project_chat_messages">;
  changeSummary: AiCheckpointChangeSummary;
  changedNodes: AiCheckpointChangedNode[];
  changeDetails?: AiCheckpointChangeDetail[];
  revertedAt?: number;
  createdAt: number;
}

export interface Message {
  id?: Id<"project_chat_messages">;
  role: "user" | "assistant";
  content: string;
  references?: CanvasContextReference[];
  reasoning?: string;
  isStreaming?: boolean;
  timestamp?: Date;
}

export interface SerializedEndpoint {
  id?: string;
  nodeId?: string;
  type?: string;
  name?: string;
  method?: string;
  path?: string;
  databaseNodeIds?: string[];
  databaseNodeId?: string;
  pipelineSteps?: Array<{ id?: string; name?: string; type?: string }>;
}

export interface SerializedEvent {
  id?: string;
  nodeId?: string;
  variant?: "publish" | "consume";
  name?: string;
}

export interface SerializedAuthProvidersObject {
  emailPassword?: { enabled?: boolean };
  socialEnabled?: boolean;
  oauthEnabled?: boolean;
  oauth?: Array<{ provider?: string; id?: string; name?: string; enabled?: boolean }>;
  magicLink?: boolean;
  passkey?: boolean;
}

export interface SerializedNodeData {
  label?: string;
  route?: string;
  compiledRoute?: string;
  zoneId?: string;
  isLayout?: boolean;
  layoutPageId?: string;
  authMode?: string;
  authNodeId?: string;
  framework?: string;
  provider?: string;
  storeName?: string;
  storageEngine?: string;
  storageType?: string;
  hookName?: string;
  functionName?: string;
  scope?: string;
  targetPageId?: string;
  targetWebAppId?: string;
  targetServiceId?: string;
  storageNodeId?: string;
  bucketName?: string;
  tableRef?: string;
  schemaRef?: string;
  collectionRef?: string;
  zones?: Array<{ id?: string; name?: string; handleId?: string; basePath?: string; accessType?: string }>;
  sections?: Array<{
    id?: string;
    name?: string;
    layoutId?: string;
    itemCount?: number;
    stateObjects?: Array<{
      id?: string;
      name?: string;
      type?: string;
      storeId?: string;
      storeName?: string;
      customTypeId?: string;
    }>;
    actions?: Array<{ id?: string; name?: string; event?: string; type?: string }>;
  }>;
  fields?: Array<{
    id?: string;
    name?: string;
    type?: string;
    customTypeId?: string;
  }>;
  stateObjects?: Array<{
    id?: string;
    name?: string;
    scope?: string;
    fields?: Array<{ id?: string; name?: string }>;
  }>;
  keys?: Array<{ id?: string; name?: string; key?: string; type?: string }>;
  providers?:
    | Array<{ id?: string; name?: string }>
    | SerializedAuthProvidersObject;
  plans?: Array<{ id?: string; name?: string }>;
  templates?: Array<{ id?: string; name?: string; subject?: string }>;
  paymentsWebhookHandlers?: Array<{ id?: string; events?: string[] }>;
  buckets?: Array<{ id?: string; name?: string }>;
  topics?: Array<{ id?: string; name?: string }>;
  types?: Array<{
    id?: string;
    name?: string;
    kind?: string;
    fields?: Array<{ name?: string; type?: string }>;
    enumValues?: string[];
  }>;
  graphSteps?: Array<{ id?: string; name?: string; type?: string }>;
  outputChannels?: Array<{ id?: string; name?: string }>;
  endpoints?: SerializedEndpoint[];
}

export interface ProjectChat {
  _id: Id<"project_chats">;
  _creationTime: number;
  projectId: Id<"projects">;
  title: string;
  createdAt?: number;
}

export type AiWorkflowTab = "requirements" | "design" | "implement";

export type ProjectRequirementsStatus = "pending" | "confirmed";

export type ProjectPlanStatus =
  | "none"
  | "proposed"
  | "approved"
  | "schema_built"
  | "schema_approved"
  | "nodes_built"
  | "nodes_approved"
  | "edges_built";

export type PersistedPlanStatus = Exclude<ProjectPlanStatus, "none">;

export interface ProjectRequirementsData {
  phase?: number;
  phaseLabel?: string;
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
  status: ProjectRequirementsStatus;
  updatedAt?: number;
}

export interface ProjectPlanData {
  phase?: number;
  content: string;
  status: ProjectPlanStatus;
  updatedAt?: number;
}

export interface ProjectPhaseSummary {
  phase: number;
  phaseLabel?: string;
  reqStatus: ProjectRequirementsStatus;
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
  planStatus: ProjectPlanStatus;
  planContent: string;
  updatedAt?: number;
}
