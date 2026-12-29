import { BackendCanvasState } from "../types";
import { BackendCanvasView } from "@/types/canvas";
import { ArchitectureSnapshot, SchemaSnapshot } from "../history/types";
import {
  captureSchemaSnapshot,
  applySchemaSnapshot,
} from "../history/schemaHistory";
import {
  captureArchitectureSnapshot,
  applyArchitectureSnapshot,
} from "../history/architectureHistory";

export interface HistorySlice {
  architectureUndoStack: ArchitectureSnapshot[];
  architectureRedoStack: ArchitectureSnapshot[];
  schemaUndoStack: SchemaSnapshot[];
  schemaRedoStack: SchemaSnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  pushArchitectureHistorySnapshot: () => void;
  pushSchemaHistorySnapshot: () => void;
  pushHistorySnapshot: (view?: BackendCanvasView) => void;
  undoArchitecture: () => void;
  undoSchema: () => void;
  undo: () => void;
  redoArchitecture: () => void;
  redoSchema: () => void;
  redo: () => void;
  clearHistory: () => void;
}

const MAX_HISTORY_LIMIT = 50;

export const createHistorySlice = (
  set: (
    partial:
      | Partial<BackendCanvasState>
      | ((state: BackendCanvasState) => Partial<BackendCanvasState>),
  ) => void,
  get: () => BackendCanvasState,
): HistorySlice => ({
  architectureUndoStack: [],
  architectureRedoStack: [],
  schemaUndoStack: [],
  schemaRedoStack: [],
  canUndo: false,
  canRedo: false,

  pushArchitectureHistorySnapshot: () => {
    const currentState = get();
    const snapshot = captureArchitectureSnapshot(currentState);
    const updatedGraphUndoStack = [
      ...currentState.architectureUndoStack,
      snapshot,
    ].slice(-MAX_HISTORY_LIMIT);

    const isCurrent = (currentState.canvasView || "architecture") === "architecture";

    set({
      architectureUndoStack: updatedGraphUndoStack,
      architectureRedoStack: [],
      ...(isCurrent && {
        canUndo: updatedGraphUndoStack.length > 0,
        canRedo: false,
      }),
    });
  },

  pushSchemaHistorySnapshot: () => {
    const currentState = get();
    const snapshot = captureSchemaSnapshot(currentState);
    const updatedSchemaUndoStack = [
      ...currentState.schemaUndoStack,
      snapshot,
    ].slice(-MAX_HISTORY_LIMIT);

    const isCurrent = currentState.canvasView === "schema";

    set({
      schemaUndoStack: updatedSchemaUndoStack,
      schemaRedoStack: [],
      ...(isCurrent && {
        canUndo: updatedSchemaUndoStack.length > 0,
        canRedo: false,
      }),
    });
  },

  pushHistorySnapshot: (viewOverride?: BackendCanvasView) => {
    const activeView = viewOverride || get().canvasView || "architecture";
    if (activeView === "schema") {
      get().pushSchemaHistorySnapshot();
    } else {
      get().pushArchitectureHistorySnapshot();
    }
  },

  undoSchema: () => {
    const currentState = get();
    if (currentState.schemaUndoStack.length === 0) return;

    const currentSnapshot = captureSchemaSnapshot(currentState);
    const newSchemaUndoStack = [...currentState.schemaUndoStack];
    const previousSnapshot = newSchemaUndoStack.pop();

    if (!previousSnapshot) return;

    const newSchemaRedoStack = [
      ...currentState.schemaRedoStack,
      currentSnapshot,
    ].slice(-MAX_HISTORY_LIMIT);

    const diffUpdates = applySchemaSnapshot(previousSnapshot, currentState);
    const isCurrent = currentState.canvasView === "schema";

    set({
      ...diffUpdates,
      schemaUndoStack: newSchemaUndoStack,
      schemaRedoStack: newSchemaRedoStack,
      ...(isCurrent && {
        canUndo: newSchemaUndoStack.length > 0,
        canRedo: newSchemaRedoStack.length > 0,
      }),
    });
  },

  undoArchitecture: () => {
    const currentState = get();
    if (currentState.architectureUndoStack.length === 0) return;

    const currentSnapshot = captureArchitectureSnapshot(currentState);
    const newGraphUndoStack = [...currentState.architectureUndoStack];
    const previousSnapshot = newGraphUndoStack.pop();

    if (!previousSnapshot) return;

    const newGraphRedoStack = [
      ...currentState.architectureRedoStack,
      currentSnapshot,
    ].slice(-MAX_HISTORY_LIMIT);

    const diffUpdates = applyArchitectureSnapshot(previousSnapshot, currentState);
    const isCurrent = (currentState.canvasView || "architecture") === "architecture";

    set({
      ...diffUpdates,
      architectureUndoStack: newGraphUndoStack,
      architectureRedoStack: newGraphRedoStack,
      ...(isCurrent && {
        canUndo: newGraphUndoStack.length > 0,
        canRedo: newGraphRedoStack.length > 0,
      }),
    });
  },

  undo: () => {
    const activeView = get().canvasView || "architecture";
    if (activeView === "schema") {
      get().undoSchema();
    } else {
      get().undoArchitecture();
    }
  },

  redoSchema: () => {
    const currentState = get();
    if (currentState.schemaRedoStack.length === 0) return;

    const currentSnapshot = captureSchemaSnapshot(currentState);
    const newSchemaRedoStack = [...currentState.schemaRedoStack];
    const nextSnapshot = newSchemaRedoStack.pop();

    if (!nextSnapshot) return;

    const newSchemaUndoStack = [
      ...currentState.schemaUndoStack,
      currentSnapshot,
    ].slice(-MAX_HISTORY_LIMIT);

    const diffUpdates = applySchemaSnapshot(nextSnapshot, currentState);
    const isCurrent = currentState.canvasView === "schema";

    set({
      ...diffUpdates,
      schemaUndoStack: newSchemaUndoStack,
      schemaRedoStack: newSchemaRedoStack,
      ...(isCurrent && {
        canUndo: newSchemaUndoStack.length > 0,
        canRedo: newSchemaRedoStack.length > 0,
      }),
    });
  },

  redoArchitecture: () => {
    const currentState = get();
    if (currentState.architectureRedoStack.length === 0) return;

    const currentSnapshot = captureArchitectureSnapshot(currentState);
    const newGraphRedoStack = [...currentState.architectureRedoStack];
    const nextSnapshot = newGraphRedoStack.pop();

    if (!nextSnapshot) return;

    const newGraphUndoStack = [
      ...currentState.architectureUndoStack,
      currentSnapshot,
    ].slice(-MAX_HISTORY_LIMIT);

    const diffUpdates = applyArchitectureSnapshot(nextSnapshot, currentState);
    const isCurrent = (currentState.canvasView || "architecture") === "architecture";

    set({
      ...diffUpdates,
      architectureUndoStack: newGraphUndoStack,
      architectureRedoStack: newGraphRedoStack,
      ...(isCurrent && {
        canUndo: newGraphUndoStack.length > 0,
        canRedo: newGraphRedoStack.length > 0,
      }),
    });
  },

  redo: () => {
    const activeView = get().canvasView || "architecture";
    if (activeView === "schema") {
      get().redoSchema();
    } else {
      get().redoArchitecture();
    }
  },

  clearHistory: () => {
    set({
      architectureUndoStack: [],
      architectureRedoStack: [],
      schemaUndoStack: [],
      schemaRedoStack: [],
      canUndo: false,
      canRedo: false,
    });
  },
});


