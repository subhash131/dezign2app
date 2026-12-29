/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ai_connections from "../ai/connections.js";
import type * as ai_conversations from "../ai/conversations.js";
import type * as ai_messages from "../ai/messages.js";
import type * as ai_studioCheckpoints from "../ai/studioCheckpoints.js";
import type * as ai_usage from "../ai/usage.js";
import type * as ai_usageUtils from "../ai/usageUtils.js";
import type * as api_keys from "../api_keys.js";
import type * as auth from "../auth.js";
import type * as auth_guards from "../auth_guards.js";
import type * as billing from "../billing.js";
import type * as canvas from "../canvas.js";
import type * as canvas_canvasSyncPayload from "../canvas/canvasSyncPayload.js";
import type * as canvas_edges from "../canvas/edges.js";
import type * as canvas_elements from "../canvas/elements.js";
import type * as canvas_entities from "../canvas/entities.js";
import type * as canvas_frontend from "../canvas/frontend.js";
import type * as canvas_langgraphConversion from "../canvas/langgraphConversion.js";
import type * as canvas_langgraphSyncPayload from "../canvas/langgraphSyncPayload.js";
import type * as canvas_nodes from "../canvas/nodes.js";
import type * as canvas_snapshotHelpers from "../canvas/snapshotHelpers.js";
import type * as canvas_studio from "../canvas/studio.js";
import type * as canvas_tableRouting from "../canvas/tableRouting.js";
import type * as canvas_testCases from "../canvas/testCases.js";
import type * as canvas_transformerTestCases from "../canvas/transformerTestCases.js";
import type * as canvas_versions from "../canvas/versions.js";
import type * as canvas_webPageSyncPayload from "../canvas/webPageSyncPayload.js";
import type * as canvas_webpages from "../canvas/webpages.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as kanban from "../kanban.js";
import type * as langgraph from "../langgraph.js";
import type * as logger from "../logger.js";
import type * as project_chat from "../project_chat.js";
import type * as projects from "../projects.js";
import type * as requirements from "../requirements.js";
import type * as schema_aiConnections from "../schema/aiConnections.js";
import type * as schema_aiUsage from "../schema/aiUsage.js";
import type * as schema_auth from "../schema/auth.js";
import type * as schema_canvasValidators from "../schema/canvasValidators.js";
import type * as schema_canvasVersionsValidator from "../schema/canvasVersionsValidator.js";
import type * as schema_features from "../schema/features.js";
import type * as schema_langgraph from "../schema/langgraph.js";
import type * as schema_requirements from "../schema/requirements.js";
import type * as schema_validators_frontend from "../schema/validators/frontend.js";
import type * as schema_validators_frontendSteps from "../schema/validators/frontendSteps.js";
import type * as schema_validators_langgraph from "../schema/validators/langgraph.js";
import type * as schema_validators_pipelineAndServices from "../schema/validators/pipelineAndServices.js";
import type * as schema_validators_shared from "../schema/validators/shared.js";
import type * as schema_validators_studio from "../schema/validators/studio.js";
import type * as schema_workflows from "../schema/workflows.js";
import type * as users from "../users.js";
import type * as workflows__utils from "../workflows/_utils.js";
import type * as workflows_cron from "../workflows/cron.js";
import type * as workflows_crud from "../workflows/crud.js";
import type * as workflows_runs from "../workflows/runs.js";
import type * as workflows_secrets from "../workflows/secrets.js";
import type * as workflows_versions from "../workflows/versions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "ai/connections": typeof ai_connections;
  "ai/conversations": typeof ai_conversations;
  "ai/messages": typeof ai_messages;
  "ai/studioCheckpoints": typeof ai_studioCheckpoints;
  "ai/usage": typeof ai_usage;
  "ai/usageUtils": typeof ai_usageUtils;
  api_keys: typeof api_keys;
  auth: typeof auth;
  auth_guards: typeof auth_guards;
  billing: typeof billing;
  canvas: typeof canvas;
  "canvas/canvasSyncPayload": typeof canvas_canvasSyncPayload;
  "canvas/edges": typeof canvas_edges;
  "canvas/elements": typeof canvas_elements;
  "canvas/entities": typeof canvas_entities;
  "canvas/frontend": typeof canvas_frontend;
  "canvas/langgraphConversion": typeof canvas_langgraphConversion;
  "canvas/langgraphSyncPayload": typeof canvas_langgraphSyncPayload;
  "canvas/nodes": typeof canvas_nodes;
  "canvas/snapshotHelpers": typeof canvas_snapshotHelpers;
  "canvas/studio": typeof canvas_studio;
  "canvas/tableRouting": typeof canvas_tableRouting;
  "canvas/testCases": typeof canvas_testCases;
  "canvas/transformerTestCases": typeof canvas_transformerTestCases;
  "canvas/versions": typeof canvas_versions;
  "canvas/webPageSyncPayload": typeof canvas_webPageSyncPayload;
  "canvas/webpages": typeof canvas_webpages;
  health: typeof health;
  http: typeof http;
  kanban: typeof kanban;
  langgraph: typeof langgraph;
  logger: typeof logger;
  project_chat: typeof project_chat;
  projects: typeof projects;
  requirements: typeof requirements;
  "schema/aiConnections": typeof schema_aiConnections;
  "schema/aiUsage": typeof schema_aiUsage;
  "schema/auth": typeof schema_auth;
  "schema/canvasValidators": typeof schema_canvasValidators;
  "schema/canvasVersionsValidator": typeof schema_canvasVersionsValidator;
  "schema/features": typeof schema_features;
  "schema/langgraph": typeof schema_langgraph;
  "schema/requirements": typeof schema_requirements;
  "schema/validators/frontend": typeof schema_validators_frontend;
  "schema/validators/frontendSteps": typeof schema_validators_frontendSteps;
  "schema/validators/langgraph": typeof schema_validators_langgraph;
  "schema/validators/pipelineAndServices": typeof schema_validators_pipelineAndServices;
  "schema/validators/shared": typeof schema_validators_shared;
  "schema/validators/studio": typeof schema_validators_studio;
  "schema/workflows": typeof schema_workflows;
  users: typeof users;
  "workflows/_utils": typeof workflows__utils;
  "workflows/cron": typeof workflows_cron;
  "workflows/crud": typeof workflows_crud;
  "workflows/runs": typeof workflows_runs;
  "workflows/secrets": typeof workflows_secrets;
  "workflows/versions": typeof workflows_versions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};
