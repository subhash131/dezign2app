// @vitest-environment node
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  normalizePageRoute,
  arePageRoutesEqual,
  deduplicateEndpointRoutePathParams,
  extractEndpointPathParams,
  validateEndpointParamKeys,
  reconcileEndpointPathParams,
  syncEndpointRouteWithPathParams,
  isValidConnection,
  findAndRemoveOrphanedGraphEdges,
  toTableName,
  toVarName,
  toPascalCase,
  toFolderName,
  type Parameter,
  type OrphanHealNodeLike,
  type OrphanHealEdgeLike,
} from "../index";

describe("Canvas Property Tests (Historical Bug Fixes & Implicit Invariants)", () => {
  // Commit 3d2b974c: endpoint route param dedup, validation & reconciliation
  it("deduplicateEndpointRoutePathParams is idempotent and matches extractEndpointPathParams case-insensitively", () => {
    const segArb = fc.oneof(
      fc.stringMatching(/^[a-z0-9-]{1,10}$/),
      fc.constantFrom(":id", ":Id", ":orgId", ":OrgId", "{userId}", "[slug]"),
    );
    const routeArb = fc.array(segArb, { minLength: 1, maxLength: 6 }).map((s) => "/" + s.join("/"));

    fc.assert(
      fc.property(routeArb, (route) => {
        const once = deduplicateEndpointRoutePathParams(route);
        const twice = deduplicateEndpointRoutePathParams(once);
        expect(twice).toBe(once);

        const rawParams = extractEndpointPathParams(route);
        const dedupedParams = extractEndpointPathParams(once);
        expect(dedupedParams.length).toBe(rawParams.length);
        const lowerSet = new Set(dedupedParams.map((p) => p.toLowerCase()));
        expect(lowerSet.size).toBe(dedupedParams.length);
      }),
      { numRuns: 300 },
    );
  });

  // Counterexample fix: removing sole param from "/:id?sort=asc" preserves leading "/"
  it("syncEndpointRouteWithPathParams preserves leading '/' when removing all params with query string", () => {
    const paramNameArb = fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_]{0,8}$/);
    const queryArb = fc.stringMatching(/^[a-z]{1,6}=[a-z0-9]{1,6}$/);

    fc.assert(
      fc.property(paramNameArb, queryArb, (pName, q) => {
        const result = syncEndpointRouteWithPathParams({
          currentRoute: `/:${pName}?${q}`,
          oldPathParams: [{ id: "p1", name: pName }],
          newPathParams: [],
        });
        expect(result.startsWith("/")).toBe(true);
        expect(result).toBe(`/?${q}`);
      }),
      { numRuns: 150 },
    );
  });

  it("validateEndpointParamKeys catches within-section duplicates and path/query cross-conflicts", () => {
    const keyArb = fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_]{0,8}$/);
    fc.assert(
      fc.property(keyArb, (k) => {
        const crossConflict = validateEndpointParamKeys({
          pathParams: [{ name: k }],
          queryParams: [{ name: k.toUpperCase() }],
        });
        expect(crossConflict.isValid).toBe(false);

        const withinConflict = validateEndpointParamKeys({
          queryParams: [
            { name: k },
            { name: k.toLowerCase() },
          ],
        });
        expect(withinConflict.isValid).toBe(false);
      }),
      { numRuns: 150 },
    );
  });

  it("reconcileEndpointPathParams preserves existing Parameter metadata on non-deleted params", () => {
    const keyArb = fc.stringMatching(/^[a-z][a-zA-Z0-9]{1,8}$/);
    fc.assert(
      fc.property(keyArb, keyArb, (a, b) => {
        fc.pre(a.toLowerCase() !== b.toLowerCase());
        const existing: Parameter[] = [
          { id: "keep-id", name: a, type: "number", required: true, description: "meta" },
        ];
        const next = reconcileEndpointPathParams({
          currentPathParams: existing,
          newRoute: `/items/:${a}/:${b}`,
          oldRoute: `/items/:${a}`,
        });
        const kept = next.find((p) => p.name.toLowerCase() === a.toLowerCase());
        expect(kept?.id).toBe("keep-id");
        expect(kept?.description).toBe("meta");
        expect(next.some((p) => p.name.toLowerCase() === b.toLowerCase())).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  // Commits 2631c282, 53dea0ff: normalizePageRoute & arePageRoutesEqual
  it("normalizePageRoute is idempotent, strips queries, and arePageRoutesEqual is an equivalence relation", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.string({ maxLength: 60 }), (r1, r2) => {
        const n1 = normalizePageRoute(r1);
        expect(normalizePageRoute(n1)).toBe(n1);
        expect(n1 === "layout" || n1.startsWith("/")).toBe(true);
        expect(n1.includes("?")).toBe(false);

        expect(arePageRoutesEqual(r1, r1)).toBe(true);
        expect(arePageRoutesEqual(r1, r2)).toBe(arePageRoutesEqual(r2, r1));
        expect(arePageRoutesEqual(r1, n1)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  // Connectability & empty-string duplicate fix
  it("isValidConnection rejects self-connections and treats '', undefined, and null handles identically for duplicates", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("", undefined, null),
        fc.constantFrom("", undefined, null),
        (h1, h2) => {
          const selfRes = isValidConnection("service", h1, "service", h2, {
            sourceNodeId: "s1",
            targetNodeId: "s1",
          });
          expect(selfRes.valid).toBe(false);
          if (!selfRes.valid) {
            expect(selfRes.code).toBe("SELF_CONNECTION");
          }

          const dupForward = isValidConnection("service", h1, "service", h2, {
            sourceNodeId: "s1",
            targetNodeId: "s2",
            existingEdges: [{ source: "s1", target: "s2", sourceHandle: h1 === "" ? undefined : h1, targetHandle: h2 === "" ? undefined : h2 }],
          });
          expect(dupForward.valid).toBe(false);
          if (!dupForward.valid) {
            expect(dupForward.code).toBe("DUPLICATE_EDGE");
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Commits b781f164, 4bf1a627, 28b34fcc: orphanHealer idempotence & extended handles
  it("findAndRemoveOrphanedGraphEdges is idempotent, preserves page-reference on rtc, and prunes orphaned action-in/ws-in/store-action-in", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.constantFrom("action-in-missing", "ws-in-missing", "section-state-in-missing"),
        (hasTargetNode, targetHandle) => {
          const nodes: OrphanHealNodeLike[] = [
            { id: "s1", type: "service", data: {} },
            ...(hasTargetNode
              ? [{ id: "wp1", type: "webPage", data: { sections: [], events: [], realtimeConnections: [] } }]
              : []),
            { id: "st1", type: "state_store", data: { fields: [], actions: [] } },
          ];
          const edges: OrphanHealEdgeLike[] = [
            { id: "e_bad", source: "s1", target: "wp1", targetHandle },
            { id: "e_store_bad", source: "s1", target: "st1", targetHandle: "store-action-in-missing" },
            ...(hasTargetNode
              ? [{ id: "e_pageref", source: "s1", target: "wp1", targetHandle: "rtc-in-missing", type: "page-reference" }]
              : []),
          ];

          const once = findAndRemoveOrphanedGraphEdges({ nodes, edges });
          const twice = findAndRemoveOrphanedGraphEdges({ nodes: once.nodes, edges: once.edges });
          expect(twice.changed).toBe(false);
          expect(twice.edges.length).toBe(once.edges.length);
          expect(once.edges.some((e) => e.id === "e_bad")).toBe(false);
          expect(once.edges.some((e) => e.id === "e_store_bad")).toBe(false);
          if (hasTargetNode) {
            expect(once.edges.some((e) => e.id === "e_pageref")).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Naming invariants in packages/canvas/naming.ts
  it("toTableName, toVarName, toPascalCase, and toFolderName always produce valid non-empty strings", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const tbl = toTableName(s);
        const v = toVarName(s);
        const p = toPascalCase(s);
        const f = toFolderName(s);
        expect(/^[a-z_][a-z0-9_]*$/.test(tbl)).toBe(true);
        expect(/^[a-z_$][a-zA-Z0-9_$]*$/.test(v)).toBe(true);
        expect(/^[A-Z_][a-zA-Z0-9_]*$/.test(p)).toBe(true);
        expect(f.length).toBeGreaterThan(0);
      }),
      { numRuns: 500 },
    );
  });
});
