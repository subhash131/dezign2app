import { describe, expect, it } from "vitest";
import type { StudioComponentNode } from "../../types/studio";
import {
  extractArrayElementType,
  findEnclosingRepeatConfigs,
  getPrimitiveBindingSchema,
  inferObjectFieldPaths,
  isArrayLikeType,
  isObjectLikeType,
  resolveNodeBinding,
} from "../bindingSchema";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  collectStudioComponentNodes,
  deleteStudioNode,
  findStudioNodeById,
  insertStudioNode,
  updateStudioNodeById,
} from "../treeEngine";

describe("Studio Shadcn Primitive Binding Schema & Slot Traversal", () => {
  it("resolves legacy flat fields via resolveNodeBinding with backward compatibility", () => {
    const legacyInput: StudioComponentNode = {
      id: "in-1",
      nodeType: "component",
      name: "Email",
      label: "Email Address",
      componentType: "input",
      placeholder: "you@acme.com",
      valueStateName: "email",
      valueStoreName: "AuthStore",
      disabledStateName: "isSaving",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    };

    expect(resolveNodeBinding(legacyInput, "label")).toEqual({
      kind: "static",
      value: "Email Address",
    });
    expect(resolveNodeBinding(legacyInput, "placeholder")).toEqual({
      kind: "static",
      value: "you@acme.com",
    });
    expect(resolveNodeBinding(legacyInput, "value")).toEqual({
      kind: "state",
      stateName: "email",
      storeName: "AuthStore",
      sourceType: "store",
    });
    expect(resolveNodeBinding(legacyInput, "disabled")).toEqual({
      kind: "state",
      stateName: "isSaving",
      storeName: undefined,
    });
  });

  it("prefers explicit StudioBindingSource over legacy fields", () => {
    const node: StudioComponentNode = {
      id: "txt-1",
      nodeType: "component",
      name: "Title",
      label: "Fallback",
      componentType: "text",
      bindings: {
        text: { kind: "loopItem", itemAlias: "user", fieldPath: "fullName" },
      },
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    };

    expect(resolveNodeBinding(node, "text")).toEqual({
      kind: "loopItem",
      itemAlias: "user",
      fieldPath: "fullName",
    });
  });

  it("traverses composite Shadcn slots in treeEngine and discovers enclosing repeats", () => {
    let root = buildDefaultPageStudioRoot("Users", false);
    const repeatFrame = buildDefaultStudioNode({
      id: "repeat-frame",
      name: "User List",
      componentType: "stack-v",
    });
    if (repeatFrame.nodeType === "frame") {
      repeatFrame.repeat = {
        enabled: true,
        arrayStateName: "users",
        itemAlias: "user",
      };
    }

    const card = buildDefaultStudioNode({
      id: "user-card",
      name: "User Card",
      componentType: "card",
    });
    expect(card.nodeType).toBe("component");
    if (card.nodeType !== "component") throw new Error("expected component");
    expect(card.slots?.content).toBeDefined();
    expect(card.slots?.footer).toBeDefined();

    const badge = buildDefaultStudioNode({
      id: "role-badge",
      name: "Role",
      componentType: "badge",
    });

    root = insertStudioNode(root, root.id, repeatFrame);
    root = insertStudioNode(root, "repeat-frame", card);
    root = insertStudioNode(root, card.slots!.content!.id, badge);

    // Find and update inside Card slot
    expect(findStudioNodeById(root, "role-badge")?.id).toBe("role-badge");
    root = updateStudioNodeById(root, "role-badge", (n) =>
      n.nodeType === "component"
        ? {
            ...n,
            bindings: {
              label: { kind: "loopItem", itemAlias: "user", fieldPath: "role" },
            },
          }
        : n,
    );

    const updatedBadge = findStudioNodeById(root, "role-badge");
    expect(updatedBadge?.nodeType).toBe("component");
    if (updatedBadge?.nodeType === "component") {
      expect(updatedBadge.bindings?.label).toEqual({
        kind: "loopItem",
        itemAlias: "user",
        fieldPath: "role",
      });
    }

    // Collect component nodes across slots
    const allComps = collectStudioComponentNodes(root);
    expect(allComps.map((c) => c.id)).toEqual([
      "user-card",
      "user-card-hdr-title",
      "user-card-hdr-desc",
      "role-badge",
    ]);

    // Enclosing repeat discovery crosses Card -> slot -> badge
    const repeats = findEnclosingRepeatConfigs(root, "role-badge");
    expect(repeats).toHaveLength(1);
    expect(repeats[0]?.itemAlias).toBe("user");

    // Delete inside slot
    root = deleteStudioNode(root, "role-badge");
    expect(findStudioNodeById(root, "role-badge")).toBeNull();
  });

  it("exposes schemas for newly added Shadcn primitives", () => {
    expect(getPrimitiveBindingSchema("input").props.map((p) => p.key)).toEqual([
      "placeholder",
      "inputType",
      "value",
      "disabled",
      "readOnly",
    ]);
    expect(getPrimitiveBindingSchema("radio-group").supportsOptions).toBe(true);
    expect(getPrimitiveBindingSchema("table").supportsTableColumns).toBe(true);
    expect(getPrimitiveBindingSchema("field").slots?.map((s) => s.key)).toEqual(["control"]);
    expect(getPrimitiveBindingSchema("slider").props.find((p) => p.key === "value")?.twoWay).toBe(true);
  });

  it("identifies array-like types and includes self-repeat configs for standalone repeating components", () => {
    expect(isArrayLikeType("string[]")).toBe(true);
    expect(isArrayLikeType("array")).toBe(true);
    expect(isArrayLikeType("Array<User>")).toBe(true);
    expect(isArrayLikeType("list")).toBe(true);
    expect(isArrayLikeType("string")).toBe(false);
    expect(isArrayLikeType("boolean")).toBe(false);

    let root = buildDefaultPageStudioRoot("ArrayPage", false);
    const repeatInput = buildDefaultStudioNode({
      id: "rep-input",
      name: "Item Input",
      componentType: "input",
    }) as StudioComponentNode;
    repeatInput.repeat = {
      enabled: true,
      arrayStateName: "test",
      itemAlias: "item",
    };
    root = insertStudioNode(root, root.id, repeatInput);

    const repeats = findEnclosingRepeatConfigs(root, "rep-input");
    expect(repeats).toHaveLength(1);
    expect(repeats[0]?.arrayStateName).toBe("test");
    expect(repeats[0]?.itemAlias).toBe("item");
  });

  it("identifies object-like types and infers nested field paths from custom types, sample JSON, and itemSchema", () => {
    expect(isObjectLikeType("object")).toBe(true);
    expect(isObjectLikeType("User")).toBe(true);
    expect(isObjectLikeType("Record<string, unknown>")).toBe(true);
    expect(isObjectLikeType("string")).toBe(false);
    expect(isObjectLikeType("User[]")).toBe(false);
    expect(extractArrayElementType("User[]")).toBe("User");
    expect(extractArrayElementType("Array<OrderItem>")).toBe("OrderItem");

    const pathsFromCustomType = inferObjectFieldPaths({
      typeStr: "User[]",
      customTypes: [
        {
          id: "t-profile",
          name: "Profile",
          kind: "interface",
          fields: [{ id: "f-email", name: "email", type: "string" }],
        },
        {
          id: "t-user",
          name: "User",
          kind: "interface",
          fields: [
            { id: "f-name", name: "name", type: "string" },
            { id: "f-prof", name: "profile", type: "Profile" },
          ],
        },
      ],
    });
    expect(pathsFromCustomType).toEqual(["name", "profile", "profile.email"]);

    const pathsFromJson = inferObjectFieldPaths({
      typeStr: "object",
      sampleValue: '{"title":"Hello","meta":{"author":"Subha"}}',
    });
    expect(pathsFromJson).toEqual(["title", "meta", "meta.author"]);
  });
});
