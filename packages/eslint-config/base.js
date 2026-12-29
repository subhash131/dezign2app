import js from "@eslint/js"
import eslintConfigPrettier from "eslint-config-prettier"
import onlyWarn from "eslint-plugin-only-warn"
import turboPlugin from "eslint-plugin-turbo"
import tseslint from "typescript-eslint"

export const typeSafetyConfig = [
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    ignores: ["**/_generated/**", "dist/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    ignores: ["**/*.test.*", "**/*.spec.*", "**/__tests__/**", "**/_generated/**", "dist/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAsExpression[typeAnnotation.type='TSAnyKeyword']",
          message: "Avoid `as any` casts; use proper types or narrow `unknown` instead.",
        },
        {
          selector: "TSAsExpression[typeAnnotation.type='TSNeverKeyword']",
          message: "Avoid `as never` casts; align types or narrow cleanly instead.",
        },
        {
          selector:
            "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']",
          message: "Avoid `as unknown as T` double-casts; fix the underlying type boundary instead.",
        },
      ],
    },
  },
]

/**
 * A shared ESLint configuration for the repository.
 *
 * @type {import("eslint").Linter.Config}
 * */
export const config = [
  js.configs.recommended,
  eslintConfigPrettier,
  ...tseslint.configs.recommended,
  {
    plugins: {
      turbo: turboPlugin,
    },
    rules: {
      "turbo/no-undeclared-env-vars": "warn",
    },
  },
  {
    plugins: {
      onlyWarn,
    },
  },
  ...typeSafetyConfig,
  {
    ignores: ["dist/**"],
  },
]
