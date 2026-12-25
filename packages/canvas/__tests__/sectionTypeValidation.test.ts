import { describe, it, expect } from "vitest";
import {
  buildCustomTypeMap,
  getDefaultInitialValueForType,
  getHookInitialValueError,
  getWebPageSectionTypeMismatches,
  getWebPageTypeMismatches,
  validateHookInitialValue,
} from "../sectionTypeValidation";
import type { BackendNode, CustomTypeItem, PageSection } from "../types";

const accountCustomType: CustomTypeItem = {
  id: "type-account",
  name: "Account",
  kind: "interface",
  fields: [
    { id: "f1", name: "id", type: "string", required: true },
    { id: "f2", name: "balance", type: "number", required: true },
    { id: "f3", name: "nickname", type: "string", required: false },
  ],
};

const roleEnumType: CustomTypeItem = {
  id: "type-role",
  name: "Role",
  kind: "enum",
  enumValues: ["ADMIN", "USER"],
};

const statusAliasType: CustomTypeItem = {
  id: "type-status",
  name: "Status",
  kind: "type",
  typeAliasValue: '"open" | "closed"',
};

const typesNode: BackendNode = {
  id: "types-1",
  type: "types",
  position: { x: 0, y: 0 },
  fractionalIndex: "a0",
  data: {
    label: "Types",
    types: [accountCustomType, roleEnumType, statusAliasType],
  },
};

describe("Hook initial-value type validation", () => {
  const customTypeMap = buildCustomTypeMap([typesNode]);

  it("flags empty initial value when type does not allow undefined", () => {
    expect(validateHookInitialValue("", "Account[]", customTypeMap).error).toContain(
      "Initial value is required for type Account[]",
    );
    expect(validateHookInitialValue("   ", "number", customTypeMap).error).toContain(
      "Initial value is required for type number",
    );
    expect(validateHookInitialValue("", "string", customTypeMap).error).toContain(
      "Initial value is required for type string",
    );

    expect(validateHookInitialValue("", "string | undefined", customTypeMap).error).toBeNull();
    expect(validateHookInitialValue("", "undefined", customTypeMap).error).toBeNull();
    expect(validateHookInitialValue("", "any", customTypeMap).error).toBeNull();
    expect(validateHookInitialValue("", "unknown", customTypeMap).error).toBeNull();
  });

  it("flags null and undefined unless allowed by the type", () => {
    expect(validateHookInitialValue("null", "Account[]", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("undefined", "Account[]", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("null", "number", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("null", "string", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("undefined", "boolean", customTypeMap).error).not.toBeNull();

    expect(validateHookInitialValue("null", "Account | null", customTypeMap)).toEqual({
      formatted: "null",
      error: null,
    });
    expect(validateHookInitialValue("undefined", "Account[] | undefined", customTypeMap)).toEqual({
      formatted: "undefined",
      error: null,
    });
  });

  it("validates primitives, string literals, and union types accurately", () => {
    expect(validateHookInitialValue("42", "number")).toEqual({ formatted: "42", error: null });
    expect(validateHookInitialValue("abc", "number").error).not.toBeNull();
    expect(validateHookInitialValue("true", "boolean")).toEqual({ formatted: "true", error: null });
    expect(validateHookInitialValue("yes", "boolean").error).not.toBeNull();
    expect(validateHookInitialValue('""', "string")).toEqual({ formatted: '""', error: null });
    expect(validateHookInitialValue("hello", "string")).toEqual({ formatted: '"hello"', error: null });
    expect(validateHookInitialValue('"unterminated', "string").error).not.toBeNull();

    expect(validateHookInitialValue("42", "string | number")).toEqual({
      formatted: "42",
      error: null,
    });
    expect(validateHookInitialValue("open", "Status", customTypeMap)).toEqual({
      formatted: '"open"',
      error: null,
    });
    expect(validateHookInitialValue("pending", "Status", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("ADMIN", "Role", customTypeMap)).toEqual({
      formatted: '"ADMIN"',
      error: null,
    });
    expect(validateHookInitialValue("GUEST", "Role", customTypeMap).error).not.toBeNull();
  });

  it("validates array elements and custom interface fields", () => {
    expect(validateHookInitialValue("[]", "Account[]", customTypeMap)).toEqual({
      formatted: "[]",
      error: null,
    });
    expect(validateHookInitialValue("{}", "Account[]", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("[123]", "Account[]", customTypeMap).error).toContain(
      "Element at index 0",
    );
    expect(validateHookInitialValue('["oops"]', "number[]", customTypeMap).error).toContain(
      "Element at index 0",
    );
    expect(validateHookInitialValue("[123]", "string[]", customTypeMap).error).toContain(
      "Element at index 0",
    );
    expect(
      validateHookInitialValue('[{"id":"a1","balance":100}]', "Account[]", customTypeMap).error,
    ).toBeNull();
    expect(
      validateHookInitialValue('[{"id":"a1","balance":"bad"}]', "Account[]", customTypeMap).error,
    ).toContain("Element at index 0.balance");

    expect(validateHookInitialValue("{}", "Account", customTypeMap).error).toContain(
      'missing required field "id"',
    );
    expect(
      validateHookInitialValue('{"id":"a1","balance":0,"extra":1}', "Account", customTypeMap).error,
    ).toContain('unknown property "extra"');
    expect(
      validateHookInitialValue('{"id":"a1","balance":0}', "Account", customTypeMap).error,
    ).toBeNull();

    expect(
      validateHookInitialValue('{"a":1}', "Record<string, number>", customTypeMap).error,
    ).toBeNull();
    expect(
      validateHookInitialValue('{"a":"nope"}', "Record<string, number>", customTypeMap).error,
    ).toContain("Value.a");
  });

  it("uses valid object defaults for unknown custom types", () => {
    expect(getDefaultInitialValueForType("UnknownCustom", customTypeMap)).toBe("{}");
    expect(getDefaultInitialValueForType("Account", customTypeMap)).toBe(
      '{ "id": "", "balance": 0, "nickname": "" }',
    );
    expect(getDefaultInitialValueForType("Account[]", customTypeMap)).toBe("[]");
  });

  it("reports hook initial-value mismatches in section and page mismatch checks", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Accounts",
      actions: [],
      localHooks: [
        {
          id: "h-1",
          name: "test",
          hookType: "useState",
          valueType: "Account[]",
          initialValue: "",
        },
        {
          id: "h-2",
          name: "validCount",
          hookType: "useState",
          valueType: "number",
          initialValue: "0",
        },
      ],
    };

    const sectionMismatches = getWebPageSectionTypeMismatches(section, [typesNode]);
    expect(sectionMismatches).toHaveLength(1);
    expect(sectionMismatches[0]).toMatchObject({
      kind: "hook",
      itemId: "h-1",
      itemName: "test",
    });

    const pageMismatches = getWebPageTypeMismatches([section], [typesNode], [
      {
        id: "ph-1",
        name: "pageCount",
        hookType: "useState",
        valueType: "number",
        initialValue: "not-a-number",
      },
    ]);
    expect(pageMismatches).toHaveLength(2);
    expect(pageMismatches[0]).toMatchObject({
      kind: "hook",
      itemId: "ph-1",
      sectionName: "Page Hooks",
    });

    expect(
      getHookInitialValueError(
        { hookType: "useRef", valueType: "number", initialValue: "null" },
        customTypeMap,
      ),
    ).toBeNull();
    expect(
      getHookInitialValueError(
        { hookType: "useReducer", valueType: "number", initialValue: "bad" },
        customTypeMap,
      ),
    ).not.toBeNull();
  });
});
