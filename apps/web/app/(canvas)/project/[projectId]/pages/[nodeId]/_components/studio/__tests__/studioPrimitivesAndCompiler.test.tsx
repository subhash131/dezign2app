import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioBindingInspector } from "../StudioBindingInspector";

describe("Shadcn Primitives Compiler & Binding Inspector", () => {
  it("compiles slotted Card, Dialog overlay, Table columns, dynamic Select, Slider, and loopItem Input", () => {
    let root = buildDefaultPageStudioRoot("Dashboard", false);

    // 1. Card with nested Input inside content slot
    const card = buildDefaultStudioNode({
      id: "profile-card",
      name: "Profile Card",
      componentType: "card",
    }) as StudioComponentNode;
    card.bindings = {
      title: { kind: "static", value: "Profile Settings" },
      description: { kind: "static", value: "Update your info" },
    };

    const emailInput = buildDefaultStudioNode({
      id: "email-input",
      name: "Email",
      componentType: "input",
    }) as StudioComponentNode;
    emailInput.bindings = {
      placeholder: { kind: "static", value: "name@company.com" },
      value: { kind: "state", stateName: "email", sourceType: "local" },
      readOnly: { kind: "state", stateName: "isLocked", sourceType: "local" },
    };

    // 2. Dynamic Select
    const roleSelect = buildDefaultStudioNode({
      id: "role-select",
      name: "Role",
      componentType: "select",
    }) as StudioComponentNode;
    roleSelect.bindings = {
      value: { kind: "state", stateName: "selectedRole", sourceType: "local" },
    };
    roleSelect.collectionConfig = {
      optionsMode: "dynamic",
      itemsBinding: { kind: "state", stateName: "roles", sourceType: "local" },
      labelField: "title",
      valueField: "id",
    };

    // 3. Slider with numeric state adapter
    const volumeSlider = buildDefaultStudioNode({
      id: "vol-slider",
      name: "Volume",
      componentType: "slider",
    }) as StudioComponentNode;
    volumeSlider.bindings = {
      value: { kind: "state", stateName: "volume", sourceType: "local" },
      min: { kind: "static", value: 10 },
      max: { kind: "static", value: 90 },
    };

    // 4. Table with columns
    const usersTable = buildDefaultStudioNode({
      id: "users-table",
      name: "Users",
      componentType: "table",
    }) as StudioComponentNode;
    usersTable.bindings = {
      rows: { kind: "state", stateName: "usersList", sourceType: "local" },
    };
    usersTable.collectionConfig = {
      columns: [
        { id: "c1", header: "Full Name", accessorPath: "profile.name", cellKind: "text" },
        { id: "c2", header: "Plan", accessorPath: "plan", cellKind: "badge" },
      ],
    };

    // 5. Dialog with child inside overlay slot
    const confirmDialog = buildDefaultStudioNode({
      id: "edit-dialog",
      name: "Edit Modal",
      componentType: "dialog",
    }) as StudioComponentNode;
    const dialogText = buildDefaultStudioNode({
      id: "dlg-msg",
      name: "Dialog Msg",
      componentType: "text",
    }) as StudioComponentNode;
    dialogText.bindings = {
      text: { kind: "route", source: "query", key: "tab" },
    };

    // 6. Repeat frame with loopItem text
    const repeatRow = buildDefaultStudioNode({
      id: "repeat-items",
      name: "Item Row",
      componentType: "stack-h",
    });
    if (repeatRow.nodeType === "frame") {
      repeatRow.repeat = {
        enabled: true,
        arrayStateName: "items",
        itemAlias: "item",
      };
    }
    const itemTitle = buildDefaultStudioNode({
      id: "item-title",
      name: "Item Title",
      componentType: "text",
    }) as StudioComponentNode;
    itemTitle.bindings = {
      text: { kind: "loopItem", itemAlias: "item", fieldPath: "title" },
    };

    root = insertStudioNode(root, root.id, card);
    root = insertStudioNode(root, card.slots!.content!.id, emailInput);
    root = insertStudioNode(root, root.id, roleSelect);
    root = insertStudioNode(root, root.id, volumeSlider);
    root = insertStudioNode(root, root.id, usersTable);
    root = insertStudioNode(root, root.id, confirmDialog);
    root = insertStudioNode(root, confirmDialog.slots!.overlay!.id, dialogText);
    root = insertStudioNode(root, root.id, repeatRow);
    root = insertStudioNode(root, "repeat-items", itemTitle);

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "components/dashboard",
      compName: "DashboardView",
      sections: [
        {
          id: "sec-1",
          name: "Main",
          actions: [],
          states: [
            { id: "s1", name: "email", type: "string", defaultValue: "" },
            { id: "s2", name: "isLocked", type: "boolean", defaultValue: false },
            { id: "s3", name: "selectedRole", type: "string", defaultValue: "" },
            { id: "s4", name: "roles", type: "array", defaultValue: [] },
            { id: "s5", name: "volume", type: "number", defaultValue: 50 },
            { id: "s6", name: "usersList", type: "array", defaultValue: [] },
            { id: "s7", name: "items", type: "array", defaultValue: [] },
          ],
        },
      ],
    });

    const uiFile = files.find((f) => f.filename.endsWith("DashboardView.tsx"));
    const cssFile = files.find((f) => f.filename.endsWith("DashboardView.module.css"));
    expect(uiFile).toBeDefined();
    expect(cssFile).toBeDefined();

    const tsx = uiFile!.content;
    // Card slot emits nested Input
    expect(tsx).toContain("<Card");
    expect(tsx).toContain('placeholder={"name@company.com"}');
    expect(tsx).toContain("readOnly={Boolean(ctrl.values.isLocked)}");
    // Dynamic Select
    expect(tsx).toContain('readStudioField(opt, "title")');
    // Slider value adapter
    expect(tsx).toContain("value={[Number(ctrl.values.volume) || 0]}");
    expect(tsx).toContain("ctrl.setters.setVolume(vals[0] ?? 0)");
    // Table columns
    expect(tsx).toContain("Full Name");
    expect(tsx).toContain('readStudioField(row, "profile.name")');
    // Dialog portal + route query inside overlay slot
    expect(tsx).toContain("<DialogContent>");
    expect(tsx).toContain('routeSearchParams?.get("tab")');
    // Repeat loop item field
    expect(tsx).toContain('readStudioField(item, "title")');
    // CSS includes rules for nodes nested inside slots
    expect(cssFile!.content).toContain(".node_email_input");
    expect(cssFile!.content).toContain(".node_dlg_msg");
  });

  it("StudioBindingInspector switches a prop binding between Static, State, and Loop modes", () => {
    let root = buildDefaultPageStudioRoot("ListPage", false);
    const repeatFrame = buildDefaultStudioNode({
      id: "rep-1",
      name: "List",
      componentType: "stack-v",
    });
    if (repeatFrame.nodeType === "frame") {
      repeatFrame.repeat = { enabled: true, arrayStateName: "tasks", itemAlias: "task" };
    }
    const badge = buildDefaultStudioNode({
      id: "badge-1",
      name: "Status",
      componentType: "badge",
    }) as StudioComponentNode;

    root = insertStudioNode(root, root.id, repeatFrame);
    root = insertStudioNode(root, "rep-1", badge);

    const onUpdateNode = vi.fn();
    render(
      <StudioBindingInspector
        selectedNode={badge}
        studioRoot={root}
        sections={[
          {
            id: "s1",
            name: "Main",
            actions: [],
            states: [{ id: "st-1", name: "statusText", type: "string", defaultValue: "Open" }],
          },
        ]}
        appRouterEntries={[]}
        onUpdateNode={onUpdateNode}
      />,
    );

    // Loop mode button should be available because badge is inside repeatFrame
    const loopBtn = screen.getByRole("button", { name: "Loop" });
    fireEvent.click(loopBtn);

    expect(onUpdateNode).toHaveBeenCalledWith(
      "badge-1",
      expect.objectContaining({
        bindings: expect.objectContaining({
          label: {
            kind: "loopItem",
            itemAlias: "task",
            fieldPath: "",
          },
        }),
      }),
    );
  });
});
