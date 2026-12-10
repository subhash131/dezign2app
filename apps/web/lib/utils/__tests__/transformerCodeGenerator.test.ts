import { describe, it, expect } from "vitest";
import {
  generateDefaultTransformerCode,
  isLegacyOrEmptyTransformerCode,
  isDefaultStarterTransformerCode,
} from "../transformerCodeGenerator";

describe("transformerCodeGenerator", () => {
  it("generates default code with no input fields", () => {
    const code = generateDefaultTransformerCode();
    expect(code).toContain("// Transform input parameters to match TransformerOutput");
    expect(code).toContain('result: "transformed"');
    expect(code).not.toContain("inputs");
    expect(code).not.toContain("any");
  });

  it("generates code using input parameter demo", () => {
    const code = generateDefaultTransformerCode({
      inputSchema: [{ name: "demo", type: "string", required: true }],
      outputTypeName: "TransformerOutput",
    });
    expect(code).toBe(
      "// Transform input parameters to match TransformerOutput\nreturn {\n  result: demo,\n};\n",
    );
    expect(code).not.toContain("inputs");
    expect(code).not.toContain("any");
  });

  it("generates code matching return schema fields", () => {
    const code = generateDefaultTransformerCode({
      inputSchema: [{ name: "demo", type: "string" }],
      returnSchema: [{ name: "demo", type: "string" }, { name: "extra", type: "string" }],
    });
    expect(code).toBe(
      "// Transform input parameters to match TransformerOutput\nreturn {\n  demo,\n  extra: demo,\n};\n",
    );
  });

  it("includes prompt in comment when provided", () => {
    const code = generateDefaultTransformerCode({
      prompt: "Uppercase input string",
      inputSchema: [{ name: "demo", type: "string" }],
    });
    expect(code).toContain("// Specification: Uppercase input string");
    expect(code).toContain("result: demo");
  });

  it("detects legacy flawed default templates", () => {
    const legacy1 = "// TypeScript transformer logic: (inputs, state, clone) => any\nreturn {\n  ...inputs\n};\n";
    const legacy2 = "return {\n  ...inputs\n};";
    const legacy3 = "...inputs";

    expect(isLegacyOrEmptyTransformerCode(legacy1)).toBe(true);
    expect(isLegacyOrEmptyTransformerCode(legacy2)).toBe(true);
    expect(isLegacyOrEmptyTransformerCode(legacy3)).toBe(true);
    expect(isLegacyOrEmptyTransformerCode("")).toBe(true);
    expect(isLegacyOrEmptyTransformerCode(null)).toBe(true);
    expect(isLegacyOrEmptyTransformerCode(undefined)).toBe(true);

    const validCode = "return { result: demo.trim() };";
    expect(isLegacyOrEmptyTransformerCode(validCode)).toBe(false);
  });

  it("identifies starter templates for auto-sync without overwriting custom logic", () => {
    const starter = "// Transform input parameters to match TransformerOutput\nreturn {\n  result: demo,\n};\n";
    expect(isDefaultStarterTransformerCode(starter)).toBe(true);

    const custom = "const trimmed = demo.trim();\nreturn { result: trimmed, length: trimmed.length };";
    expect(isDefaultStarterTransformerCode(custom)).toBe(false);
  });

  it("scaffolds calls to imported library functions from packageImports", () => {
    const code = generateDefaultTransformerCode({
      inputSchema: [{ name: "title", type: "string" }],
      returnSchema: [{ name: "slug", type: "string" }],
      packageImports: [
        { packageName: "slugify", defaultImport: "slugify" },
        { packageName: "uuid", namedImports: ["v4"] },
        { packageName: "dayjs", namedImports: ["Dayjs"], isTypeOnly: false },
      ],
    });

    expect(code).toContain("const slugifyResult = slugify(title); // from slugify");
    expect(code).toContain("const v4Result = v4(); // from uuid");
    expect(code).not.toContain("Dayjs(");
    expect(code).toContain("slug: slugifyResult,");
  });

  it("scaffolds calls to importedTransformers and namespace imports", () => {
    const code = generateDefaultTransformerCode({
      inputSchema: [{ name: "email", type: "string" }],
      packageImports: [{ packageName: "lodash-es", namespaceImport: "* as _" }],
      importedTransformers: [
        {
          functionName: "normalizeEmail",
          isAsync: true,
          inputParamNames: ["email"],
        },
      ],
    });

    expect(code).toContain('// Available library namespace: _ (from "lodash-es")');
    expect(code).toContain("const normalizeEmailResult = await normalizeEmail({ email });");
    expect(code).toContain("result: normalizeEmailResult,");
  });

  it("supports ImportedTransformerItem shape with name, inputSignature, and isCircular", () => {
    const code = generateDefaultTransformerCode({
      inputSchema: [{ name: "email", type: "string" }],
      importedTransformers: [
        {
          name: "formatEmail",
          inputSignature: "{ email }: FormatEmailInput",
          isAsync: false,
        },
        {
          name: "circularHelper",
          isCircular: true,
        },
      ],
    });

    expect(code).toContain("const formatEmailResult = formatEmail({ email });");
    expect(code).not.toContain("circularHelper");
    expect(code).toContain("result: formatEmailResult,");
  });
});
