import type { NodeLike } from "@workspace/canvas";

const SCHEMA_ONLY_TYPES = new Set([
  "group",
  "database",
  "entity",
  "redis_instance",
  "redis_schema",
]);

const TIER_X: Record<string, number> = {
  // Definition / left margin column
  types: 60,
  transformer: 60,
  hook: 60,
  // Security & Client State column
  payments: 420,
  auth: 420,
  identity_provider: 420,
  state_store: 420,
  browser_storage: 420,
  hook_ref: 760,
  // WebApp & Pages
  webApp: 820,
  webPage: 1260,
  page_ref: 1640,
  // Hanging compute bridges & Services
  transformer_ref: 1620,
  service: 1920,
  // Data / Cache / Storage / Messaging / External / Agentic AI
  db_ref: 2380,
  "redis-cache": 2380,
  vector_db_ref: 2380,
  storage_operation_ref: 2380,
  storage: 2740,
  kafka: 2420,
  websocket: 2420,
  external: 2420,
  langgraph: 1520,
  langgraph_step: 1520,
  // Schema View (arranged separately in Schema tab)
  database: 120,
  redis_instance: 120,
  entity: 560,
  redis_schema: 560,
};

/**
 * Computes a collision-free position aligned with `graphLayout.ts` visual tiers
 * so newly created nodes render in a structured left-to-right flow immediately.
 */
export function computeNextTierPosition(
  existingNodes: readonly NodeLike[],
  nodeType: string,
  options?: {
    isSchemaView?: boolean;
    anchorNodeId?: string;
    stackOrder?: number;
    offsetX?: number;
    offsetY?: number;
  },
): { x: number; y: number } {
  const isSchema = options?.isSchemaView ?? SCHEMA_ONLY_TYPES.has(nodeType);

  if (options?.anchorNodeId) {
    const anchor = existingNodes.find((n) => n.id === options.anchorNodeId);
    if (anchor?.position) {
      const targetX = anchor.position.x + (options.offsetX ?? 380);
      const targetY = anchor.position.y + (options.offsetY ?? 0);
      if (nodeType === "webPage" && options.stackOrder !== undefined) {
        return {
          x: targetX + options.stackOrder * 24,
          y: targetY + options.stackOrder * 42,
        };
      }
      return avoidCollisions(existingNodes, targetX, targetY, isSchema);
    }
  }

  const baseX = TIER_X[nodeType] ?? 1920;
  const sameTierNodes = existingNodes.filter((n) => {
    const t = n.type || "service";
    if (SCHEMA_ONLY_TYPES.has(t) !== isSchema) return false;
    const x = n.position?.x ?? 0;
    return Math.abs(x - baseX) < 180;
  });

  const ySpacing = nodeType === "webPage" || nodeType === "service" ? 300 : 220;
  const baseY = 100 + sameTierNodes.length * ySpacing;
  return avoidCollisions(existingNodes, baseX, baseY, isSchema);
}

function avoidCollisions(
  existingNodes: readonly NodeLike[],
  startX: number,
  startY: number,
  isSchema: boolean,
): { x: number; y: number } {
  let x = startX;
  let y = startY;
  for (let i = 0; i < 15; i += 1) {
    const collides = existingNodes.some((n) => {
      const nSchema = SCHEMA_ONLY_TYPES.has(n.type || "service");
      if (nSchema !== isSchema || !n.position) return false;
      return Math.abs(n.position.x - x) < 220 && Math.abs(n.position.y - y) < 150;
    });
    if (!collides) break;
    y += 220;
  }
  return { x: Math.max(60, Math.round(x)), y: Math.max(60, Math.round(y)) };
}
