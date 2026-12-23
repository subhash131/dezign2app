import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import {
  VersionChangeSummary,
  VersionListItem,
} from "../schema/canvasVersionsValidator";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { log } from "../logger";

import {
  applyCanvasSnapshot,
  bumpCanvasRevision,
  collectCanvasSnapshot,
  parseSnapshot,
  type WireSnapshot,
} from "./snapshotHelpers";

export type { VersionChangeSummary, VersionListItem };

export const getProjectVersions = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args): Promise<VersionListItem[]> => {
    log(`[getProjectVersions] Listing versions for project ${args.projectId}`);
    const versions = await ctx.db
      .query("project_versions")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .collect();

    return versions.map((vDoc) => ({
      _id: vDoc._id,
      _creationTime: vDoc._creationTime,
      projectId: vDoc.projectId,
      versionNumber: vDoc.versionNumber,
      title: vDoc.title,
      description: vDoc.description,
      authorId: vDoc.authorId,
      authorName: vDoc.authorName,
      authorAvatar: vDoc.authorAvatar,
      changeSummary: vDoc.changeSummary,
      isAutoSave: vDoc.isAutoSave,
      createdAt: vDoc.createdAt,
    }));
  },
});

export const getVersionById = query({
  args: { versionId: v.id("project_versions") },
  handler: async (
    ctx,
    args,
  ): Promise<(VersionListItem & { snapshot: WireSnapshot }) | null> => {
    log(`[getVersionById] Fetching version ${args.versionId}`);
    const version = await ctx.db.get(args.versionId);
    if (!version) return null;

    return {
      _id: version._id,
      _creationTime: version._creationTime,
      projectId: version.projectId,
      versionNumber: version.versionNumber,
      title: version.title,
      description: version.description,
      authorId: version.authorId,
      authorName: version.authorName,
      authorAvatar: version.authorAvatar,
      changeSummary: version.changeSummary,
      isAutoSave: version.isAutoSave,
      createdAt: version.createdAt,
      snapshot: parseSnapshot(version.snapshotJson),
    };
  },
});

export const createProjectVersion = mutation({
  args: {
    projectId: v.id("projects"),
    title: v.string(),
    description: v.optional(v.string()),
    isAutoSave: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Id<"project_versions">> => {
    log(
      `[createProjectVersion] Creating version for project ${args.projectId}: "${args.title}" (autoSave=${args.isAutoSave ?? false})`,
    );
    const { identity } = await assertActiveSubscriptionForProject(
      ctx,
      args.projectId,
    );
    const authorId = identity.subject;
    const authorName =
      identity.name ?? identity.nickname ?? identity.email ?? "Collaborator";
    const authorAvatar = identity.pictureUrl;

    // Collect current live state for project
    const snapshot = await collectCanvasSnapshot(ctx, args.projectId);
    const { nodes, edges } = snapshot;

    // Find previous version to calculate changeSummary
    const latestVersion = await ctx.db
      .query("project_versions")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .first();

    const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1;

    let changeSummary: VersionChangeSummary = {
      nodesAdded: nodes.length,
      nodesModified: 0,
      nodesDeleted: 0,
      edgesAdded: edges.length,
      edgesDeleted: 0,
    };

    if (latestVersion) {
      const prevSnapshot = parseSnapshot(latestVersion.snapshotJson);
      const prevNodesMap = new Map(
        prevSnapshot.nodes.map((n) => [n.nodeId, n]),
      );
      const currentNodesMap = new Map(nodes.map((n) => [n.nodeId, n]));

      let addedNodesCount = 0;
      let modifiedNodesCount = 0;
      let deletedNodesCount = 0;

      for (const [nodeId, currNode] of currentNodesMap) {
        const prevNode = prevNodesMap.get(nodeId);
        if (!prevNode) {
          addedNodesCount++;
        } else {
          // Compare position or data serialization
          const isPosChanged =
            prevNode.position.x !== currNode.position.x ||
            prevNode.position.y !== currNode.position.y;
          const isDataChanged =
            JSON.stringify(prevNode.data) !== JSON.stringify(currNode.data);
          if (isPosChanged || isDataChanged) {
            modifiedNodesCount++;
          }
        }
      }

      for (const [nodeId] of prevNodesMap) {
        if (!currentNodesMap.has(nodeId)) {
          deletedNodesCount++;
        }
      }

      const prevEdgesMap = new Map(
        prevSnapshot.edges.map((e) => [e.edgeId, e]),
      );
      const currentEdgesMap = new Map(edges.map((e) => [e.edgeId, e]));

      let addedEdgesCount = 0;
      let deletedEdgesCount = 0;

      for (const [edgeId] of currentEdgesMap) {
        if (!prevEdgesMap.has(edgeId)) {
          addedEdgesCount++;
        }
      }

      for (const [edgeId] of prevEdgesMap) {
        if (!currentEdgesMap.has(edgeId)) {
          deletedEdgesCount++;
        }
      }

      changeSummary = {
        nodesAdded: addedNodesCount,
        nodesModified: modifiedNodesCount,
        nodesDeleted: deletedNodesCount,
        edgesAdded: addedEdgesCount,
        edgesDeleted: deletedEdgesCount,
      };
    }

    return await ctx.db.insert("project_versions", {
      projectId: args.projectId,
      versionNumber: nextVersionNumber,
      title: args.title,
      description: args.description,
      authorId,
      authorName,
      authorAvatar,
      snapshotJson: JSON.stringify(snapshot),
      changeSummary,
      isAutoSave: args.isAutoSave ?? false,
      createdAt: Date.now(),
    });
  },
});

export const restoreProjectVersion = mutation({
  args: {
    projectId: v.id("projects"),
    versionId: v.id("project_versions"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ restoredVersionNumber: number; newVersionId: Id<"project_versions"> }> => {
    log(
      `[restoreProjectVersion] Restoring project ${args.projectId} to version ${args.versionId}`,
    );
    const { identity } = await assertActiveSubscriptionForProject(
      ctx,
      args.projectId,
    );

    const versionToRestore = await ctx.db.get(args.versionId);
    if (!versionToRestore || versionToRestore.projectId !== args.projectId) {
      throw new Error("Version not found or does not belong to project.");
    }

    const authorId = identity.subject;
    const authorName =
      identity.name ?? identity.nickname ?? identity.email ?? "Collaborator";
    const authorAvatar = identity.pictureUrl;

    // 1 & 2. Replace current project elements with restored snapshot
    const snapshot = parseSnapshot(versionToRestore.snapshotJson);
    const { deletedNodesCount, deletedEdgesCount } = await applyCanvasSnapshot(
      ctx,
      args.projectId,
      snapshot,
    );

    // 3. Create a safe rollback audit commit
    const latestVersion = await ctx.db
      .query("project_versions")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .first();

    const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1;

    const newVersionId = await ctx.db.insert("project_versions", {
      projectId: args.projectId,
      versionNumber: nextVersionNumber,
      title: `Rollback to v${versionToRestore.versionNumber}: ${versionToRestore.title}`,
      description: `Restored canvas elements to checkpoint #${versionToRestore.versionNumber}`,
      authorId,
      authorName,
      authorAvatar,
      snapshotJson: JSON.stringify(snapshot),
      changeSummary: {
        nodesAdded: snapshot.nodes.length,
        nodesModified: 0,
        nodesDeleted: deletedNodesCount,
        edgesAdded: snapshot.edges.length,
        edgesDeleted: deletedEdgesCount,
      },
      isAutoSave: false,
      createdAt: Date.now(),
    });

    await bumpCanvasRevision(ctx, args.projectId);

    return {
      restoredVersionNumber: versionToRestore.versionNumber,
      newVersionId,
    };
  },
});
