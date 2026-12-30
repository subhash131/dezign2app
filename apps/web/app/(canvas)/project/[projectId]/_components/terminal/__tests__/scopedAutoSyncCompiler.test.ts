import { describe, it, expect } from "vitest";
import {
  resolveDiskAutoSyncScope,
  compileScopedFilesForAutoSync,
} from "../utils/scopedAutoSyncCompiler";
import type { BackendNode } from "@/types/canvas";

describe("scopedAutoSyncCompiler", () => {
  it("resolves disk auto-sync scope from pathname and canvasView", () => {
    expect(
      resolveDiskAutoSyncScope("/project/proj-1/langgraph/lg-agent-1", "architecture"),
    ).toEqual({ kind: "langgraph", nodeId: "lg-agent-1" });

    expect(
      resolveDiskAutoSyncScope("/project/proj-1", "schema"),
    ).toEqual({ kind: "schema" });

    expect(
      resolveDiskAutoSyncScope("/project/proj-1", "architecture"),
    ).toEqual({ kind: "architecture" });
  });

  it("emits only packages/langgraph/<folder>/** when scope is langgraph", () => {
    const lgNode: BackendNode = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Support Agent",
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
      },
    };
    const dbNode: BackendNode = {
      id: "db-1",
      type: "database",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Postgres", dbEngine: "postgres" },
    };
    const srvNode: BackendNode = {
      id: "srv-1",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: { label: "API Service" },
    };

    const result = compileScopedFilesForAutoSync({
      scope: { kind: "langgraph", nodeId: "lg-1" },
      nodes: [lgNode, dbNode, srvNode],
      edges: [],
      endpoints: [],
      events: [],
      testCases: [],
      formattedProjectName: "Test Monorepo",
      personas: [],
    });

    expect(result.compileError).toBeNull();
    expect(result.autoSyncFiles.length).toBeGreaterThan(0);
    expect(
      result.autoSyncFiles.every((f) => f.filename.startsWith("packages/langgraph/Support-Agent/")),
    ).toBe(true);
  });

  it("emits only packages/db/** when scope is schema", () => {
    const dbNode: BackendNode = {
      id: "db-1",
      type: "database",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Main DB", dbEngine: "postgres" },
    };
    const entityNode: BackendNode = {
      id: "ent-1",
      type: "entity",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Users",
        tableName: "users",
        columns: [{ name: "id", type: "uuid", isPrimaryKey: true }],
      },
    };

    const result = compileScopedFilesForAutoSync({
      scope: { kind: "schema" },
      nodes: [dbNode, entityNode],
      edges: [],
      endpoints: [],
      events: [],
      testCases: [],
      formattedProjectName: "Test Monorepo",
      personas: [],
    });

    expect(result.compileError).toBeNull();
    expect(result.autoSyncFiles.length).toBeGreaterThan(0);
    expect(
      result.autoSyncFiles.every((f) => f.filename.startsWith("packages/db/")),
    ).toBe(true);
  });

  it("excludes packages/langgraph/** and packages/db/** when scope is architecture", () => {
    const lgNode: BackendNode = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Support Agent" },
    };
    const dbNode: BackendNode = {
      id: "db-1",
      type: "database",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Postgres", dbEngine: "postgres" },
    };
    const srvNode: BackendNode = {
      id: "srv-1",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: { label: "API Service" },
    };

    const result = compileScopedFilesForAutoSync({
      scope: { kind: "architecture" },
      nodes: [lgNode, dbNode, srvNode],
      edges: [],
      endpoints: [],
      events: [],
      testCases: [],
      formattedProjectName: "Test Monorepo",
      personas: [],
    });

    expect(result.compileError).toBeNull();
    expect(result.autoSyncFiles.length).toBeGreaterThan(0);
    expect(
      result.autoSyncFiles.some((f) => f.filename.startsWith("packages/langgraph/")),
    ).toBe(false);
    expect(
      result.autoSyncFiles.some((f) => f.filename.startsWith("packages/db/")),
    ).toBe(false);
    expect(
      result.autoSyncFiles.some((f) => f.filename.startsWith("apps/")),
    ).toBe(true);
  });

  it("refuses to compile a slim ArchitectureView langgraph summary before Studio hydrates", () => {
    const slimLgNode: BackendNode = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "LangGraph Agent",
        studioNormalized: true,
        agentDefinitions: [{ id: "agent_1", agentId: "agent_1", name: "agentNode" }],
      },
    };

    const result = compileScopedFilesForAutoSync({
      scope: { kind: "langgraph", nodeId: "lg-1" },
      nodes: [slimLgNode],
      edges: [],
      endpoints: [],
      events: [],
      testCases: [],
      formattedProjectName: "Test Monorepo",
      personas: [],
    });

    expect(result.compileError).toBeNull();
    expect(result.autoSyncFiles).toEqual([]);
  });
});
