import { BackendNode, BackendEdge, SimulationTestCase } from "@/types/canvas";
import { Endpoint, AnyMessagingResource, CompiledWebPageResult } from "@workspace/canvas/types";
import type { WebSocketPackageMeta } from "./compileWebSocketNodes";
import type { CompiledFrontendResult } from "./compileFrontendHelpers";
import {
  compileNextjsV16WebClient,
  resolveLinkedEndpoint,
  resolvePageRefLink,
  getServicePort,
  resolveStoreActionBindings,
  LinkedEndpointInfo,
  LinkedPageRefInfo,
  LinkedRealtimeConnectionInfo,
  PageInfo,
} from "./webClients/nextjs/v16";

export {
  resolveLinkedEndpoint,
  resolvePageRefLink,
  getServicePort,
  resolveStoreActionBindings,
};
export type {
  LinkedEndpointInfo,
  LinkedPageRefInfo,
  LinkedRealtimeConnectionInfo,
  PageInfo,
};

/**
 * Compiles a single WebPage node into a project based on techStack and techVersion
 */
export function compileWebPageNode(
  webPageNode: BackendNode,
  endpoints: (Endpoint & { nodeId: string })[] = [],
  events: (AnyMessagingResource & {
    nodeId: string;
    variant: "publish" | "consume";
  })[] = [],
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
  projectName: string = "Dezign2App Monorepo",
  testCases: SimulationTestCase[] = [],
  appSlug?: string,
  webAppNode?: BackendNode,
  webSocketPackages?: WebSocketPackageMeta[],
): CompiledWebPageResult {
  return compileWebPageNodes(
    [webPageNode],
    endpoints,
    events,
    allNodes.length > 0 ? allNodes : [webPageNode],
    allEdges,
    projectName,
    testCases,
    appSlug,
    webAppNode,
    webSocketPackages,
  );
}

/**
 * Compiles a collection of WebPage nodes into a project based on techStack and techVersion
 */
export function compileWebPageNodes(
  webPageNodes: BackendNode[],
  endpoints: (Endpoint & { nodeId: string })[] = [],
  events: (AnyMessagingResource & {
    nodeId: string;
    variant: "publish" | "consume";
  })[] = [],
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
  projectName: string = "Dezign2App Monorepo",
  testCases: SimulationTestCase[] = [],
  appSlug?: string,
  webAppNode?: BackendNode,
  webSocketPackages?: WebSocketPackageMeta[],
  compiledFrontend?: CompiledFrontendResult,
): CompiledWebPageResult {
  return compileNextjsV16WebClient(
    webPageNodes,
    endpoints,
    events,
    allNodes,
    allEdges,
    projectName,
    testCases,
    appSlug,
    webAppNode,
    webSocketPackages,
    compiledFrontend,
  );
}
