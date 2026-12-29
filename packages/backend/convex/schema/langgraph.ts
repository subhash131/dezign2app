import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  langgraphAgentFieldsValidator,
  langgraphEdgeFieldsValidator,
  langgraphGraphFieldsValidator,
  langgraphResourceFieldsValidator,
  langgraphScalarValidator,
  langgraphStepFieldsValidator,
  langgraphToolFieldsValidator,
} from "./validators/langgraph";

export const langgraphTables = {
  // 1. Graph-level configuration per LangGraph node
  langgraph_graphs: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphGraphFieldsValidator,
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"]),

  // 2. Normalized LangGraph Tool definitions & pipelines
  langgraph_tools: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphToolFieldsValidator,
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_node_tool", ["projectId", "nodeId", "toolId"]),

  // 3. Normalized LangGraph Agent definitions
  langgraph_agents: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphAgentFieldsValidator,
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_node_agent", ["projectId", "nodeId", "agentId"]),

  // 4. Normalized LangGraph Studio resource & reference nodes
  langgraph_resources: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphResourceFieldsValidator,
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_node_kind", ["projectId", "nodeId", "kind"])
    .index("by_project_node_resource", ["projectId", "nodeId", "resourceId"]),

  // 5. Granular LangGraph Pipeline Steps
  canvas_backend_langgraph_steps: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(), // Parent LangGraph Canvas Node ID
    ...langgraphStepFieldsValidator,
    updatedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_node_step", ["projectId", "nodeId", "stepId"]),

  // 6. LangGraph Graph Topology Edges & Routers
  canvas_backend_langgraph_edges: defineTable({
    projectId: v.id("projects"),
    nodeId: v.string(), // Parent LangGraph Canvas Node ID
    ...langgraphEdgeFieldsValidator,
    updatedAt: v.optional(v.number()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_node", ["projectId", "nodeId"])
    .index("by_project_node_edge", ["projectId", "nodeId", "edgeId"]),

  // 7. Thread Execution Checkpoints (Hydration/Dehydration)
  langgraph_checkpoints: defineTable({
    projectId: v.optional(v.id("projects")),
    threadId: v.string(), // Session/User Thread ID
    checkpointId: v.string(),
    status: v.string(), // "RUNNING" | "INTERRUPTED" | "COMPLETED" | "FAILED" | "TIMED_OUT"
    stateSnapshot: v.record(
      v.string(),
      v.union(
        langgraphScalarValidator,
        v.array(langgraphScalarValidator),
        v.record(v.string(), langgraphScalarValidator),
      ),
    ), // Hydrated state (messages, summary, channels)
    waitingPortId: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_thread", ["threadId"])
    .index("by_status", ["status"])
    .index("by_project", ["projectId"]),

  // 8. Single-Use Cryptographic Resume Tokens
  langgraph_resume_tokens: defineTable({
    threadId: v.string(),
    resumeToken: v.string(), // 256-bit CSPRNG token string
    waitingPortId: v.string(),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_token", ["resumeToken"])
    .index("by_thread", ["threadId"]),
};
