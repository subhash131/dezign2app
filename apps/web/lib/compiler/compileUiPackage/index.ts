import { CompiledFile, ThemeDesignTokens } from "@workspace/canvas/types";
import { compileUiManifests } from "./manifests";
import { compileUiStyles } from "./styles";
import { compileUiHooks } from "./hooks";
import { compileAllUiComponents } from "./components";

/**
 * Compiles the entire `@workspace/ui` package matching the monorepo's
 * Shadcn UI configuration, CSS variables, and components.
 */
export function compileUiPackage(themeTokens?: ThemeDesignTokens): { files: CompiledFile[] } {
  const files: CompiledFile[] = [
    ...compileUiManifests(),
    ...compileUiStyles(themeTokens),
    ...compileUiHooks(),
    ...compileAllUiComponents(),
  ];

  return { files };
}

export * from "./manifests";
export * from "./styles";
export * from "./hooks";
export * from "./components";

