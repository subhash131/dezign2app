"use client";

import { useEffect } from "react";
import { StudioFrameDisplay, StudioNode } from "@workspace/canvas";
import { toast } from "sonner";

interface UseStudioKeyboardShortcutsParams {
  selectedNode: StudioNode;
  selectedNodeIds: string[];
  studioRootId: string;
  devicePreview: boolean;
  customModalOpen: boolean;
  activeOverlayNodeId: string | null;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteSelection: (nodeIds: string[]) => void;
  onDuplicateNode: (nodeId: string) => void;
  onGroupSelection: (nodeIds?: string[], display?: StudioFrameDisplay) => void;
  onWrapInFrame: (nodeId: string, display?: StudioFrameDisplay) => void;
  onUnwrapFrame: (frameId: string) => void;
}

/**
 * Keyboard shortcuts: Undo/Redo, Delete, Wrap (Ctrl/Cmd+G),
 * Ungroup (Ctrl/Cmd+Shift+G), Duplicate (Ctrl/Cmd+D).
 */
export function useStudioKeyboardShortcuts({
  selectedNode,
  selectedNodeIds,
  studioRootId,
  devicePreview,
  customModalOpen,
  activeOverlayNodeId,
  onUndo,
  onRedo,
  onDeleteNode,
  onDeleteSelection,
  onDuplicateNode,
  onGroupSelection,
  onWrapInFrame,
  onUnwrapFrame,
}: UseStudioKeyboardShortcutsParams) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        devicePreview ||
        customModalOpen ||
        activeOverlayNodeId
      ) {
        return;
      }

      const target = e.target;
      if (target instanceof HTMLElement) {
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(
            target.closest(
              '[contenteditable="true"], .monaco-editor, [role="textbox"], [role="listbox"], [role="option"]',
            ),
          )
        ) {
          return;
        }
      }

      const mod = e.metaKey || e.ctrlKey;

      if (mod && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          onRedo();
        } else {
          onUndo();
        }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "y") {
        e.preventDefault();
        onRedo();
        return;
      }

      if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          if (
            selectedNodeIds.length === 1 &&
            selectedNode?.nodeType === "frame" &&
            selectedNode.id !== studioRootId
          ) {
            onUnwrapFrame(selectedNode.id);
          }
          return;
        }
        if (selectedNodeIds.length > 1) {
          onGroupSelection(selectedNodeIds, "stack-v");
          return;
        }
        if (!selectedNode || selectedNode.id === studioRootId) return;
        onWrapInFrame(selectedNode.id, "stack-v");
        return;
      }

      if (mod && e.key.toLowerCase() === "d") {
        if (!selectedNode || selectedNode.id === studioRootId) return;
        e.preventDefault();
        onDuplicateNode(selectedNode.id);
        return;
      }

      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (mod || e.altKey) return;
      if (selectedNodeIds.length > 1) {
        e.preventDefault();
        onDeleteSelection(selectedNodeIds);
        return;
      }
      if (!selectedNode || selectedNode.id === studioRootId) return;

      if (selectedNode.locked) {
        e.preventDefault();
        toast.info("Component is locked. Unlock it to delete.");
        return;
      }

      e.preventDefault();
      onDeleteNode(selectedNode.id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedNode,
    selectedNodeIds,
    studioRootId,
    devicePreview,
    customModalOpen,
    activeOverlayNodeId,
    onDeleteNode,
    onDeleteSelection,
    onDuplicateNode,
    onGroupSelection,
    onWrapInFrame,
    onUnwrapFrame,
    onUndo,
    onRedo,
  ]);
}
