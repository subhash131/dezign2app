import { BackendNode, BackendEdge, SimulationTestCase } from "@/types/canvas";
import { Endpoint, AnyMessagingResource, CompiledFile, CompiledServiceResult, ReusableFunction } from "@workspace/canvas/types";
import { generateCoreFiles } from "./coreGenerator";
import { generateRoutes } from "./routeGenerator";
import { generateEventConsumersAndProducers } from "./eventGenerators";
import { generateServerAndTestFiles } from "./serverAndTestGenerators";
import { generateManifestFiles } from "./manifestGenerators";
import { compileAuthNode } from "./authGenerator";
import { injectFastApiPaymentsFiles } from "../../../../generators/servicePaymentsGenerator";
import { injectFastApiEmailFiles } from "../../../../generators/serviceEmailGenerator";

export { compileAuthNode };

export function compileFastAPIService(
  node: BackendNode,
  endpoints: (Endpoint & { nodeId: string })[] = [],
  events: (AnyMessagingResource & {
    nodeId: string;
    variant: "publish" | "consume";
  })[] = [],
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
  testCases: SimulationTestCase[] = [],
  _dbFunctions: ReusableFunction[] = [],
  _kafkaFunctions: ReusableFunction[] = [],
): CompiledServiceResult {
  const serviceName = node.data.label || "Service";
  const sanitizedName =
    serviceName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "") || "service";
  const port = String(node.data.port || "8080");
  const cors = node.data.cors ?? true;
  const corsOrigins = node.data.corsOrigins || "*";

  let nodeEndpoints = endpoints.filter((e) => e.nodeId === node.id);
  if (nodeEndpoints.length === 0 && node.data?.endpoints) {
    nodeEndpoints = node.data.endpoints.map((ep) => ({
      ...ep,
      nodeId: node.id,
    }));
  }
  if (node.data?.routeGroups) {
    for (const group of node.data.routeGroups) {
      if (group.endpoints) {
        const groupEndpoints = group.endpoints.map((ep) => ({
          ...ep,
          nodeId: node.id,
        }));
        nodeEndpoints = [...nodeEndpoints, ...groupEndpoints];
      }
    }
  }

  let nodeConsumedEvents = events.filter(
    (e) => e.nodeId === node.id && e.variant === "consume",
  );
  if (nodeConsumedEvents.length === 0 && node.data?.consumedEvents) {
    nodeConsumedEvents = node.data.consumedEvents.map((e) => ({
      ...e,
      nodeId: node.id,
      variant: "consume",
    }));
  }

  let nodePublishedEvents = events.filter(
    (e) => e.nodeId === node.id && e.variant === "publish",
  );
  if (nodePublishedEvents.length === 0 && node.data?.publishedEvents) {
    nodePublishedEvents = node.data.publishedEvents.map((e) => ({
      ...e,
      nodeId: node.id,
      variant: "publish",
    }));
  }

  const files: CompiledFile[] = [];

  // 1. Core Files
  files.push(...generateCoreFiles({ serviceName, port, corsOrigins }));

  // 2. Routes Files
  const routeResult = generateRoutes({
    node,
    serviceName,
    nodeEndpoints,
    allNodes,
    allEdges,
    endpoints,
  });
  files.push(...routeResult.files);

  // 3 & 4. Consumer and Producer Files
  files.push(
    ...generateEventConsumersAndProducers({
      node,
      serviceName,
      nodeConsumedEvents,
      nodePublishedEvents,
      allNodes,
      allEdges,
    }),
  );

  // 5 & 6. Server & Test Files
  files.push(
    ...generateServerAndTestFiles({
      node,
      serviceName,
      sanitizedName,
      cors,
      corsOrigins,
      nodeEndpoints,
    }),
  );

  // 7. Manifest & Configuration Files
  files.push(
    ...generateManifestFiles({
      node,
      serviceName,
      sanitizedName,
      port,
      nodeEndpoints,
      allNodes,
      allEdges,
      endpoints,
    }),
  );

  // 8. Creem.io payments integration (when wired directly or used by payments_operation)
  injectFastApiPaymentsFiles(files, node, allNodes, allEdges, nodeEndpoints);

  // 9. Resend email & inbound webhook integration (when wired directly to this service)
  injectFastApiEmailFiles(files, node, allNodes, allEdges);

  return {
    serviceId: node.id,
    serviceName,
    files,
  };
}
