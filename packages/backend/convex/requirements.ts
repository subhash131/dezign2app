import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { assertActiveSubscriptionForProject } from "./auth_guards";

const planStatusValidator = v.union(
  v.literal("proposed"),
  v.literal("approved"),
  v.literal("schema_built"),
  v.literal("schema_approved"),
  v.literal("nodes_built"),
  v.literal("nodes_approved"),
  v.literal("edges_built"),
);

function normalizePhase(phase?: number): number {
  return typeof phase === "number" && phase >= 1 ? Math.floor(phase) : 1;
}

export const get = query({
  args: {
    projectId: v.string(),
    phase: v.optional(v.number()),
  },
  handler: async (ctx, { projectId, phase }) => {
    const targetPhase = normalizePhase(phase);
    const docs = await ctx.db
      .query("projectRequirements")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    return docs.find((d) => normalizePhase(d.phase) === targetPhase) ?? null;
  },
});

export const upsert = mutation({
  args: {
    projectId: v.string(),
    phase: v.optional(v.number()),
    phaseLabel: v.optional(v.string()),
    functional: v.array(v.string()),
    nonFunctional: v.array(v.string()),
    assumptions: v.array(v.string()),
    status: v.union(v.literal("pending"), v.literal("confirmed")),
  },
  handler: async (ctx, args) => {
    await assertActiveSubscriptionForProject(
      ctx,
      args.projectId as Id<"projects">,
    );

    const targetPhase = normalizePhase(args.phase);
    const docs = await ctx.db
      .query("projectRequirements")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const existing = docs.find((d) => normalizePhase(d.phase) === targetPhase);

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...args,
        phase: targetPhase,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("projectRequirements", {
        ...args,
        phase: targetPhase,
        updatedAt: Date.now(),
      });
    }
  },
});

export const getPlan = query({
  args: {
    projectId: v.string(),
    phase: v.optional(v.number()),
  },
  handler: async (ctx, { projectId, phase }) => {
    const targetPhase = normalizePhase(phase);
    const docs = await ctx.db
      .query("projectPlans")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    return docs.find((d) => normalizePhase(d.phase) === targetPhase) ?? null;
  },
});

export const upsertPlan = mutation({
  args: {
    projectId: v.string(),
    phase: v.optional(v.number()),
    content: v.string(),
    status: planStatusValidator,
  },
  handler: async (ctx, args) => {
    await assertActiveSubscriptionForProject(
      ctx,
      args.projectId as Id<"projects">,
    );

    const targetPhase = normalizePhase(args.phase);
    const docs = await ctx.db
      .query("projectPlans")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const existing = docs.find((d) => normalizePhase(d.phase) === targetPhase);

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...args,
        phase: targetPhase,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("projectPlans", {
        ...args,
        phase: targetPhase,
        updatedAt: Date.now(),
      });
    }
  },
});

export const clearPlan = mutation({
  args: {
    projectId: v.string(),
    phase: v.optional(v.number()),
  },
  handler: async (ctx, { projectId, phase }) => {
    await assertActiveSubscriptionForProject(
      ctx,
      projectId as Id<"projects">,
    );

    const targetPhase = normalizePhase(phase);
    const docs = await ctx.db
      .query("projectPlans")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();

    for (const doc of docs) {
      if (normalizePhase(doc.phase) === targetPhase) {
        await ctx.db.delete(doc._id);
      }
    }
  },
});

export const listPhases = query({
  args: { projectId: v.string() },
  handler: async (ctx, { projectId }) => {
    const [reqDocs, planDocs] = await Promise.all([
      ctx.db
        .query("projectRequirements")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("projectPlans")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    ]);

    const phaseMap = new Map<
      number,
      {
        phase: number;
        phaseLabel?: string;
        reqStatus: "pending" | "confirmed";
        functional: string[];
        nonFunctional: string[];
        assumptions: string[];
        planStatus:
          | "none"
          | "proposed"
          | "approved"
          | "schema_built"
          | "schema_approved"
          | "nodes_built"
          | "nodes_approved"
          | "edges_built";
        planContent: string;
        updatedAt?: number;
      }
    >();

    phaseMap.set(1, {
      phase: 1,
      reqStatus: "pending",
      functional: [],
      nonFunctional: [],
      assumptions: [],
      planStatus: "none",
      planContent: "",
    });

    for (const r of reqDocs) {
      const p = normalizePhase(r.phase);
      const current = phaseMap.get(p) ?? {
        phase: p,
        reqStatus: "pending" as const,
        functional: [],
        nonFunctional: [],
        assumptions: [],
        planStatus: "none" as const,
        planContent: "",
      };
      phaseMap.set(p, {
        ...current,
        phaseLabel: r.phaseLabel ?? current.phaseLabel,
        reqStatus: r.status,
        functional: r.functional,
        nonFunctional: r.nonFunctional,
        assumptions: r.assumptions,
        updatedAt: Math.max(current.updatedAt ?? 0, r.updatedAt) || r.updatedAt,
      });
    }

    for (const pl of planDocs) {
      const p = normalizePhase(pl.phase);
      const current = phaseMap.get(p) ?? {
        phase: p,
        reqStatus: "pending" as const,
        functional: [],
        nonFunctional: [],
        assumptions: [],
        planStatus: "none" as const,
        planContent: "",
      };
      phaseMap.set(p, {
        ...current,
        planStatus: pl.status,
        planContent: pl.content,
        updatedAt: Math.max(current.updatedAt ?? 0, pl.updatedAt) || pl.updatedAt,
      });
    }

    return Array.from(phaseMap.values()).sort((a, b) => a.phase - b.phase);
  },
});

export const createPhase = mutation({
  args: {
    projectId: v.string(),
    phaseLabel: v.optional(v.string()),
  },
  handler: async (ctx, { projectId, phaseLabel }) => {
    await assertActiveSubscriptionForProject(
      ctx,
      projectId as Id<"projects">,
    );

    const [reqDocs, planDocs] = await Promise.all([
      ctx.db
        .query("projectRequirements")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("projectPlans")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    ]);

    let maxPhase = 1;
    for (const r of reqDocs) maxPhase = Math.max(maxPhase, normalizePhase(r.phase));
    for (const p of planDocs) maxPhase = Math.max(maxPhase, normalizePhase(p.phase));

    const nextPhase = maxPhase + 1;
    await ctx.db.insert("projectRequirements", {
      projectId,
      phase: nextPhase,
      phaseLabel: phaseLabel?.trim() || undefined,
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending",
      updatedAt: Date.now(),
    });

    return nextPhase;
  },
});

export const renamePhase = mutation({
  args: {
    projectId: v.string(),
    phase: v.number(),
    phaseLabel: v.string(),
  },
  handler: async (ctx, { projectId, phase, phaseLabel }) => {
    await assertActiveSubscriptionForProject(
      ctx,
      projectId as Id<"projects">,
    );

    const targetPhase = normalizePhase(phase);
    const cleanedLabel = phaseLabel.trim() || undefined;
    const docs = await ctx.db
      .query("projectRequirements")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    const existing = docs.find((d) => normalizePhase(d.phase) === targetPhase);

    if (existing) {
      await ctx.db.patch(existing._id, {
        phase: targetPhase,
        phaseLabel: cleanedLabel,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("projectRequirements", {
        projectId,
        phase: targetPhase,
        phaseLabel: cleanedLabel,
        functional: [],
        nonFunctional: [],
        assumptions: [],
        status: "pending",
        updatedAt: Date.now(),
      });
    }
  },
});
