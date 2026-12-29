import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { z } from "zod";
import {
  backendNodeDataValidator,
  schemaNodeDataValidator,
  backendEdgeDataValidator,
  backendTestCaseDataValidator,
  transformerTestCaseDataValidator,
  backendEndpointDataValidator,
  backendEventDataValidator,
  backendIdentityProviderDataValidator,
  canvasContextReferenceValidator,
} from "./canvasValidators";
import { changeSummaryValidator } from "./canvasVersionsValidator";
import {
  hookItemConvexValidator,
  pageStateObjectConvexValidator,
  realtimeConnectionConvexValidator,
  sectionComponentBindingConvexValidator,
  webPageEventConvexValidator,
} from "./validators/frontend";
import {
  customStudioComponentValidator,
  studioNodeInputFields,
  themeDesignTokensValidator,
} from "./validators/studio";

export const aiCheckpointChangeSummaryValidator = v.object({
  nodesAdded: v.number(),
  nodesModified: v.number(),
  nodesDeleted: v.number(),
  edgesAdded: v.number(),
  edgesDeleted: v.number(),
  endpointsChanged: v.number(),
  eventsChanged: v.number(),
  identityProvidersChanged: v.number(),
  testCasesChanged: v.number(),
  studioChanged: v.optional(v.number()),
});

export const aiCheckpointChangedNodeValidator = v.object({
  nodeId: v.string(),
  label: v.string(),
  type: v.string(),
  action: v.union(
    v.literal("added"),
    v.literal("modified"),
    v.literal("deleted"),
  ),
});

export const aiCheckpointChangeDetailValidator = v.object({
  kind: v.union(
    v.literal("node"),
    v.literal("edge"),
    v.literal("endpoint"),
    v.literal("event"),
    v.literal("identityProvider"),
    v.literal("testCase"),
    v.literal("studio"),
  ),
  targetId: v.string(),
  label: v.string(),
  subType: v.optional(v.string()),
  action: v.union(
    v.literal("added"),
    v.literal("modified"),
    v.literal("deleted"),
  ),
  entries: v.array(
    v.object({
      path: v.string(),
      previous: v.optional(v.string()),
      now: v.optional(v.string()),
    }),
  ),
});

export const featureTables = {
  conversations: defineTable({
    organizationId: v.string(),
    userId: v.string(),
    title: v.string(),
    type: v.optional(v.union(v.literal("node_building"), v.literal("ui_design"), v.string())),
    projectId: v.optional(v.id("projects")),
    nodeId: v.optional(v.string()),
    updatedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_project", ["projectId"])
    .index("by_project_type", ["projectId", "type"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_node_type", ["projectId", "nodeId", "type"])
    .index("by_user_project_node_type", ["userId", "projectId", "nodeId", "type"]),

  messages: defineTable({
    conversationId: v.id("conversations"),
    content: v.string(),
    role: v.union(
      v.literal("USER"),
      v.literal("AI"),
      v.literal("SYSTEM"),
      v.literal("user"),
      v.literal("assistant"),
      v.literal("system")
    ),
    thinking: v.optional(v.string()),
    context: v.optional(v.array(v.any())),
    clientMessageId: v.optional(v.string()),
    plan: v.optional(v.string()),
    createdAt: v.optional(v.number()),
  }).index("by_conversation", ["conversationId"]),

  embeddings: defineTable({
    task_id: v.id("kanban_tasks"),
    task_title: v.string(),
    embedding: v.array(v.float64()),
  })
    .index("by_task", ["task_id"])
    .vectorIndex("by_embedding", {
      vectorField: "embedding",
      dimensions: 384,
      filterFields: ["task_title"],
    }),

  kanban_tasks: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("todo"),
      v.literal("in-progress"),
      v.literal("done"),
    ),
    position: v.float64(),
    userId: v.string(),
    organizationId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_organization", ["organizationId"])
    .index("by_status", ["status"])
    .index("by_user_status", ["userId", "status"])
    .index("by_org_status", ["organizationId", "status"]),

  project_chats: defineTable({
    projectId: v.id("projects"),
    title: v.string(),
    createdAt: v.number(),
  }).index("by_project", ["projectId"]),

  project_chat_messages: defineTable({
    chatId: v.id("project_chats"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    references: v.optional(v.array(canvasContextReferenceValidator)),
    createdAt: v.number(),
  }).index("by_chat", ["chatId"]),

  project_ai_checkpoints: defineTable({
    projectId: v.id("projects"),
    chatId: v.id("project_chats"),
    messageId: v.optional(v.id("project_chat_messages")),
    snapshotJson: v.string(),
    changeSummary: v.optional(aiCheckpointChangeSummaryValidator),
    changedNodes: v.optional(v.array(aiCheckpointChangedNodeValidator)),
    changeDetails: v.optional(v.array(aiCheckpointChangeDetailValidator)),
    redoSnapshotJson: v.optional(v.string()),
    revertedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_chat", ["chatId"])
    .index("by_message", ["messageId"]),

  studio_ai_checkpoints: defineTable({
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    messageId: v.optional(v.id("messages")),
    targetNodeId: v.string(),
    snapshotJson: v.string(),
    changeSummary: v.optional(aiCheckpointChangeSummaryValidator),
    changedNodes: v.optional(v.array(aiCheckpointChangedNodeValidator)),
    changeDetails: v.optional(v.array(aiCheckpointChangeDetailValidator)),
    redoSnapshotJson: v.optional(v.string()),
    revertedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_conversation", ["conversationId"])
    .index("by_message", ["messageId"]),

  // Granular tldraw records — one row per shape/asset/camera
  canvas_frontend_records: defineTable({
    projectId: v.id("projects"),
    recordId: v.string(), // tldraw native ID e.g. "shape:xyz"
    typeName: v.string(), // "shape" | "asset" | "camera" | etc.
    record: v.any(),
    isDeleted: v.boolean(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_record", ["projectId", "recordId"]),

  // ArchitectureView React Flow nodes
  canvas_architecture_nodes: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    type: v.string(),
    position: v.object({ x: v.number(), y: v.number() }),
    data: v.optional(backendNodeDataValidator),
    fractionalIndex: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"]),

  // ArchitectureView React Flow edges
  canvas_architecture_edges: defineTable({
    projectId: v.id("projects"),
    edgeId: v.string(),
    source: v.string(),
    target: v.string(),
    type: v.string(),
    sourceHandle: v.optional(v.string()),
    targetHandle: v.optional(v.string()),
    data: v.optional(backendEdgeDataValidator),
    fractionalIndex: v.string(),
    rulesVersion: v.optional(v.number()), // Edge validation rules version (backward compat: undefined for pre-validation edges)
  })
    .index("by_project", ["projectId"])
    .index("by_project_edge", ["projectId", "edgeId"])
    .index("by_project_source", ["projectId", "source"])
    .index("by_project_target", ["projectId", "target"]),

  // SchemaView React Flow nodes (databases, entities, redis instances/schemas, groups)
  canvas_schema_nodes: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    type: v.string(),
    position: v.object({ x: v.number(), y: v.number() }),
    data: v.optional(schemaNodeDataValidator),
    fractionalIndex: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"]),

  // SchemaView React Flow edges (foreign-key, database-connection)
  canvas_schema_edges: defineTable({
    projectId: v.id("projects"),
    edgeId: v.string(),
    source: v.string(),
    target: v.string(),
    type: v.string(),
    sourceHandle: v.optional(v.string()),
    targetHandle: v.optional(v.string()),
    data: v.optional(backendEdgeDataValidator),
    fractionalIndex: v.string(),
    rulesVersion: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_edge", ["projectId", "edgeId"])
    .index("by_project_source", ["projectId", "source"])
    .index("by_project_target", ["projectId", "target"]),

  // Endpoints separated from Service Node
  canvas_backend_endpoints: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    endpointId: v.string(),
    data: backendEndpointDataValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_node_endpoint", ["nodeId", "endpointId"]),

  // Messaging events (publish / consume) separated from Service Node
  canvas_backend_events: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    eventId: v.string(),
    variant: v.union(v.literal("publish"), v.literal("consume")),
    data: backendEventDataValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_node_event", ["nodeId", "eventId"]),

  // Identity Providers separated from Identity Provider Node
  canvas_backend_identity_providers: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    providerId: v.string(),
    data: backendIdentityProviderDataValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_node_provider", ["nodeId", "providerId"]),

  // Global project test cases
  canvas_backend_test_cases: defineTable({
    projectId: v.id("projects"),
    testCaseId: v.string(),
    data: backendTestCaseDataValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_test_case", ["projectId", "testCaseId"]),

  // Transformer node test cases
  canvas_backend_transformer_test_cases: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    testCaseId: v.string(),
    data: transformerTestCaseDataValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_test_case", ["projectId", "testCaseId"]),

  // Long-term project versions and commit history
  project_versions: defineTable({
    projectId: v.id("projects"),
    versionNumber: v.number(),
    title: v.string(),
    description: v.optional(v.string()),
    authorId: v.string(),
    authorName: v.string(),
    authorAvatar: v.optional(v.string()),
    snapshotJson: v.string(),
    changeSummary: changeSummaryValidator,
    isAutoSave: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_project", ["projectId", "createdAt"])
    .index("by_project_version", ["projectId", "versionNumber"]),

  // Dedicated Webpage Studio Framer-style UI documents (isolated from canvas_architecture_nodes)
  webpage_studio_documents: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    docType: v.optional(v.union(v.literal("page"), v.literal("webapp"))),
    studioSchemaVersion: v.number(),
    rootNodeId: v.optional(v.string()),
    layoutScope: v.optional(
      v.union(v.literal("root"), v.literal("route-group"), v.literal("segment")),
    ),
    customComponents: v.optional(v.array(customStudioComponentValidator)),
    themeTokens: v.optional(themeDesignTokensValidator),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"]),

  // Normalized individual Webpage Studio nodes (frames, containers with slots/childrenIds, and leaf components)
  webpage_studio_nodes: defineTable({
    projectId: v.id("projects"),
    ...studioNodeInputFields,
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_page", ["projectId", "pageNodeId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_parent", ["projectId", "pageNodeId", "parentId"]),

  // WebPage sections separated from WebPageNode
  canvas_webpage_sections: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.string(),
    name: v.string(),
    order: v.optional(v.number()),
    renderMode: v.optional(v.union(v.literal("server"), v.literal("client"))),
    loadStrategy: v.optional(
      v.union(
        v.literal("eager"),
        v.literal("dynamic"),
        v.literal("dynamic-no-ssr"),
      ),
    ),
    description: v.optional(v.string()),
    uiPrompt: v.optional(v.string()),
    title: v.optional(v.string()),
    libraries: v.optional(v.array(v.string())),
    stateObjects: v.optional(v.array(pageStateObjectConvexValidator)),
    hookRefs: v.optional(
      v.array(
        v.object({
          hookNodeId: v.string(),
          hookId: v.string(),
          hookName: v.optional(v.string()),
          hookType: v.optional(v.string()),
          hookScope: v.optional(v.union(v.literal("app"), v.literal("zone"))),
        }),
      ),
    ),
    separateUiAndCode: v.optional(v.boolean()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_node_section", ["nodeId", "sectionId"]),

  // WebPage & section actions/events separated from WebPageNode
  canvas_webpage_actions: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.optional(v.string()),
    actionId: v.string(),
    data: webPageEventConvexValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_section", ["projectId", "nodeId", "sectionId"])
    .index("by_node_action", ["nodeId", "actionId"]),

  // Section component bindings separated from WebPageNode
  canvas_webpage_component_bindings: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.string(),
    bindingId: v.string(),
    order: v.optional(v.number()),
    data: sectionComponentBindingConvexValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_section", ["projectId", "nodeId", "sectionId"])
    .index("by_node_binding", ["nodeId", "bindingId"]),

  // Page & section local hooks separated from WebPageNode
  canvas_webpage_hooks: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.optional(v.string()),
    hookId: v.string(),
    scope: v.union(v.literal("page"), v.literal("section")),
    data: hookItemConvexValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_section", ["projectId", "nodeId", "sectionId"])
    .index("by_node_hook", ["nodeId", "hookId"]),

  // WebPage realtime connections separated from WebPageNode
  canvas_webpage_realtime_connections: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    connectionId: v.string(),
    data: realtimeConnectionConvexValidator,
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_node_connection", ["nodeId", "connectionId"]),
};
