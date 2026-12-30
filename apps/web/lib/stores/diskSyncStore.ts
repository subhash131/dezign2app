import { create } from "zustand";

export type HardSyncPendingReason = "mcp" | "ai";

export interface HardSyncPendingEntry {
  pending: boolean;
  reason?: HardSyncPendingReason;
  updatedAt: number;
}

const LOCAL_MUTATION_GRACE_MS = 3500;

function getPendingStorageKey(projectId: string): string {
  return `hard_sync_pending_${projectId}`;
}

function readPersistedPending(projectId: string): HardSyncPendingEntry | null {
  if (typeof window === "undefined" || !projectId) return null;
  try {
    const raw = window.localStorage.getItem(getPendingStorageKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HardSyncPendingEntry>;
    if (parsed && parsed.pending === true) {
      return {
        pending: true,
        reason: parsed.reason === "mcp" || parsed.reason === "ai" ? parsed.reason : undefined,
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      };
    }
  } catch {}
  return null;
}

function writePersistedPending(projectId: string, entry: HardSyncPendingEntry | null): void {
  if (typeof window === "undefined" || !projectId) return;
  try {
    const key = getPendingStorageKey(projectId);
    if (entry?.pending) {
      window.localStorage.setItem(key, JSON.stringify(entry));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {}
}

interface DiskSyncStoreState {
  hydratedScope: string | null;
  hardSyncPendingByProject: Record<string, HardSyncPendingEntry>;
  inFlightLocalMutationsByProject: Record<string, number>;
  lastLocalMutationAtByProject: Record<string, number>;
  setHydratedScope: (scope: string | null) => void;
  hydratePendingFromStorage: (projectId: string) => void;
  beginLocalMutation: (projectId: string) => void;
  endLocalMutation: (projectId: string) => void;
  isWithinLocalMutationWindow: (projectId: string, graceMs?: number) => boolean;
  markHardSyncPending: (projectId: string, reason: HardSyncPendingReason) => void;
  clearHardSyncPending: (projectId: string) => void;
}

export const useDiskSyncStore = create<DiskSyncStoreState>((set, get) => ({
  hydratedScope: null,
  hardSyncPendingByProject: {},
  inFlightLocalMutationsByProject: {},
  lastLocalMutationAtByProject: {},

  setHydratedScope: (scope) => set({ hydratedScope: scope }),

  hydratePendingFromStorage: (projectId) => {
    if (!projectId) return;
    if (get().hardSyncPendingByProject[projectId]) return;
    const persisted = readPersistedPending(projectId);
    if (!persisted) return;
    set((state) => ({
      hardSyncPendingByProject: {
        ...state.hardSyncPendingByProject,
        [projectId]: persisted,
      },
    }));
  },

  beginLocalMutation: (projectId) => {
    if (!projectId) return;
    set((state) => ({
      inFlightLocalMutationsByProject: {
        ...state.inFlightLocalMutationsByProject,
        [projectId]: (state.inFlightLocalMutationsByProject[projectId] ?? 0) + 1,
      },
      lastLocalMutationAtByProject: {
        ...state.lastLocalMutationAtByProject,
        [projectId]: Date.now(),
      },
    }));
  },

  endLocalMutation: (projectId) => {
    if (!projectId) return;
    set((state) => {
      const current = state.inFlightLocalMutationsByProject[projectId] ?? 0;
      return {
        inFlightLocalMutationsByProject: {
          ...state.inFlightLocalMutationsByProject,
          [projectId]: Math.max(0, current - 1),
        },
        lastLocalMutationAtByProject: {
          ...state.lastLocalMutationAtByProject,
          [projectId]: Date.now(),
        },
      };
    });
  },

  isWithinLocalMutationWindow: (projectId, graceMs = LOCAL_MUTATION_GRACE_MS) => {
    if (!projectId) return false;
    const state = get();
    const inFlight = state.inFlightLocalMutationsByProject[projectId] ?? 0;
    if (inFlight > 0) return true;
    const lastAt = state.lastLocalMutationAtByProject[projectId] ?? 0;
    return lastAt > 0 && Date.now() - lastAt < graceMs;
  },

  markHardSyncPending: (projectId, reason) => {
    if (!projectId) return;
    const entry: HardSyncPendingEntry = {
      pending: true,
      reason,
      updatedAt: Date.now(),
    };
    writePersistedPending(projectId, entry);
    set((state) => ({
      hardSyncPendingByProject: {
        ...state.hardSyncPendingByProject,
        [projectId]: entry,
      },
    }));
  },

  clearHardSyncPending: (projectId) => {
    if (!projectId) return;
    writePersistedPending(projectId, null);
    set((state) => {
      const next = { ...state.hardSyncPendingByProject };
      delete next[projectId];
      return { hardSyncPendingByProject: next };
    });
  },
}));
