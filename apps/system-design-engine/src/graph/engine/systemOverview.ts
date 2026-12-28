import type { CanvasElements } from "@workspace/canvas";
import { buildGraph } from "./builder";
import {
  extractEndpointSummaries,
  extractTestCaseSummaries,
  serializeSubgraph,
} from "./serialization";

/**
 * Generates a full system overview directly from live database canvas elements.
 * 1. Shows DB Schema & Entity Relations (tables, columns, indexes, foreign keys).
 * 2. Shows Architecture Graph (services, brokers, endpoints, events, connections).
 * 3. Truncates graph nodes if exceeding maxGraphNodes and prompts user to query for details.
 */
export function generateSystemOverview(
  elements: CanvasElements,
  query?: string,
  maxGraphNodes: number = 200,
): string {
  const graph = buildGraph(elements);
  const lines: string[] = ["# System Overview", ""];
  const lowerQuery = query?.trim().toLowerCase() || "";

  // PART 1: Database Schema (Entity Relations)
  const allEntityNodes = Array.from(graph.nodes.values()).filter(
    (n) => n.type === "entity",
  );
  const entityNodes = lowerQuery
    ? allEntityNodes.filter((n) => {
        const data = n.data as {
          tableName?: string;
          columns?: Array<{ name: string; type?: string; description?: string }>;
          indexes?: Array<{ name?: string; columns?: string }>;
        };
        const hay = [
          n.nodeId,
          n.label,
          n.description,
          data.tableName,
          ...(data.columns ?? []).flatMap((c) => [c.name, c.type, c.description]),
          ...(data.indexes ?? []).flatMap((idx) => [idx.name, idx.columns]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(lowerQuery);
      })
    : allEntityNodes;

  lines.push(
    `## 1. Database Schema & Entity Relations (${entityNodes.length}${lowerQuery && entityNodes.length !== allEntityNodes.length ? ` of ${allEntityNodes.length}` : ""} table${entityNodes.length === 1 ? "" : "s"})`,
  );
  lines.push("");

  if (allEntityNodes.length === 0) {
    lines.push("No database entity tables defined.");
    lines.push("");
  } else if (entityNodes.length === 0 && lowerQuery) {
    lines.push(
      `No entity tables matched "${query}". Available tables (${allEntityNodes.length}): ${allEntityNodes.map((n) => `\`${n.label}\``).join(", ")}`,
    );
    lines.push("");
  } else {
    for (const node of entityNodes) {
      lines.push(`### Table: \`${node.label}\` [id: \`${node.nodeId}\`]`);
      if (node.description) lines.push(`Description: ${node.description}`);

      const data = node.data as {
        columns?: Array<{
          name: string;
          type: string;
          isPrimaryKey?: boolean;
          isForeignKey?: boolean;
          isNotNull?: boolean;
          isUnique?: boolean;
          defaultValue?: unknown;
          description?: string;
          references?: { table: string; column: string };
        }>;
        indexes?: Array<{ name: string; columns: string; isUnique?: boolean }>;
        dbType?: string;
      };

      if (data.dbType) lines.push(`Database Type: ${data.dbType}`);

      if (data.columns && data.columns.length > 0) {
        const colSummary = data.columns
          .map((col) => {
            const flags: string[] = [];
            if (col.isPrimaryKey) flags.push("PK");
            if (col.isForeignKey) {
              flags.push(
                col.references
                  ? `FK->${col.references.table}.${col.references.column}`
                  : "FK",
              );
            }
            if (col.isNotNull) flags.push("!");
            if (col.isUnique) flags.push("UQ");
            if (col.defaultValue !== undefined && col.defaultValue !== "") {
              flags.push(`default=${String(col.defaultValue)}`);
            }
            return `\`${col.name}\`:${col.type}${flags.length > 0 ? `(${flags.join(",")})` : ""}`;
          })
          .join(", ");
        lines.push(`Columns: ${colSummary}`);
      }

      if (data.indexes && data.indexes.length > 0) {
        lines.push(
          `Indexes: ${data.indexes
            .map((idx) => `${idx.name}(${idx.columns}${idx.isUnique ? ",UQ" : ""})`)
            .join(", ")}`,
        );
      }

      const outFkTargets = (graph.outgoing.get(node.nodeId) ?? [])
        .filter((e) => e.type === "foreign-key")
        .map((e) => graph.nodes.get(e.target)?.label ?? e.target);
      if (outFkTargets.length > 0) {
        lines.push(`Referenced by: ${Array.from(new Set(outFkTargets)).join(", ")}`);
      }

      lines.push("");
    }
  }

  // PART 2: Architecture Graph (Services, Messaging & Infrastructure)
  const allArchNodes = Array.from(graph.nodes.values()).filter(
    (n) => n.type !== "entity",
  );
  let archNodes = allArchNodes;

  if (lowerQuery) {
    const endpointsByNode = new Map<string, string[]>();
    for (const ep of elements.endpoints) {
      const list = endpointsByNode.get(ep.nodeId) ?? [];
      list.push(
        [ep.type, ep.name, ep.summary, ep.businessLogic, ep.route]
          .filter(Boolean)
          .join(" "),
      );
      endpointsByNode.set(ep.nodeId, list);
    }
    const eventsByNode = new Map<string, string[]>();
    for (const ev of elements.events ?? []) {
      const list = eventsByNode.get(ev.nodeId) ?? [];
      list.push([ev.name, ev.variant, ev.publishedWhen].filter(Boolean).join(" "));
      eventsByNode.set(ev.nodeId, list);
    }
    const matchedIds = new Set<string>();
    for (const n of allArchNodes) {
      const hay = [
        n.nodeId,
        n.label,
        n.description,
        n.type,
        n.data ? JSON.stringify(n.data) : "",
        ...(endpointsByNode.get(n.nodeId) ?? []),
        ...(eventsByNode.get(n.nodeId) ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (hay.includes(lowerQuery)) {
        matchedIds.add(n.nodeId);
      }
    }
    // Include 1-hop connected non-entity architecture neighbors of matched entities or arch nodes
    const seedIds = [
      ...entityNodes.map((e) => e.nodeId),
      ...Array.from(matchedIds),
    ];
    for (const seedId of seedIds) {
      for (const edge of graph.outgoing.get(seedId) ?? []) {
        const tgt = graph.nodes.get(edge.target);
        if (tgt && tgt.type !== "entity") matchedIds.add(tgt.nodeId);
      }
      for (const edge of graph.incoming.get(seedId) ?? []) {
        const src = graph.nodes.get(edge.source);
        if (src && src.type !== "entity") matchedIds.add(src.nodeId);
      }
    }
    archNodes = allArchNodes.filter((n) => matchedIds.has(n.nodeId));
  }

  const totalArchNodes = archNodes.length;
  const isTruncated = totalArchNodes > maxGraphNodes;
  const displayNodes = isTruncated
    ? archNodes.slice(0, maxGraphNodes)
    : archNodes;

  lines.push(
    `## 2. Architecture Graph (${displayNodes.length}${lowerQuery && totalArchNodes !== allArchNodes.length ? ` matching of ${allArchNodes.length}` : ` of ${totalArchNodes}`} node${totalArchNodes === 1 ? "" : "s"})`,
  );
  lines.push("");

  if (displayNodes.length === 0) {
    if (lowerQuery && allArchNodes.length > 0) {
      lines.push(
        `No architecture nodes matched "${query}". Available nodes (${allArchNodes.length}): ${allArchNodes.map((n) => `[${n.type}] "${n.label}" (\`${n.nodeId}\`)`).join(", ")}`,
      );
    } else {
      lines.push("No architecture nodes found.");
    }
    lines.push("");
  } else {
    const nodeIdSet = new Set<string>(displayNodes.map((n) => n.nodeId));
    const endpointSummaries = extractEndpointSummaries(
      elements.endpoints,
      nodeIdSet,
    );
    const testCaseSummaries = extractTestCaseSummaries(
      elements.testCases,
      nodeIdSet,
    );

    lines.push(
      serializeSubgraph(
        graph,
        displayNodes,
        endpointSummaries,
        testCaseSummaries,
        elements,
      ),
    );
  }

  if (isTruncated) {
    lines.push("");
    lines.push(
      `> [!WARNING]\n` +
        `> **Notice: Graph output truncated (${totalArchNodes} total nodes present).**\n` +
        `> Showing the first ${maxGraphNodes} nodes above. To inspect specific nodes or routes in detail, please call \`get_system_design_context\` or \`traverse_architecture_graph\` with a specific \`query\` / \`topic\` (e.g. \`query: "payment"\` or \`query: "kafka"\`).`,
    );
  }

  return lines.join("\n");
}
