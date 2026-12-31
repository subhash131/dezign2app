import {
  CompiledFile,
  CustomStudioComponent,
  PageSection,
  StudioFrameNode,
  collectStudioComponentNodes,
} from "@workspace/canvas";
import { EventComponentMeta } from "./eventGenerators";
import { SectionUnmountOptions } from "./sectionGenerators";
import { generateStudioController } from "./studio-tree/controllerGenerator";
import { generateStudioCssModule } from "./studio-tree/cssModuleGenerator";
import { generateStudioUiTsx } from "./studio-tree/uiTsxGenerator";
import { collectDomEventKeys, collectStudioFrameNodes } from "./studio-tree/utils";

export { generateCustomStudioComponentFiles } from "./studio-tree/customComponentGenerator";

export interface CompileStudioTreeParams {
  rootFrame: StudioFrameNode;
  outputDir: string;
  compName: string;
  isLayout?: boolean;
  sections?: PageSection[];
  eventComponents?: EventComponentMeta[];
  sectionUnmountOptions?: SectionUnmountOptions;
  customComponents?: CustomStudioComponent[];
}

/**
 * Compiles a recursive Framer-style StudioFrameNode tree (for either a Next.js Layout
 * with `{children}` or a Page/Section) into separated Controller (.ts), UI (.tsx),
 * and Flexbox/CSS Module (.module.css) files.
 */
export function compileStudioTreeToFiles(
  params: CompileStudioTreeParams,
): CompiledFile[] {
  const {
    rootFrame,
    outputDir,
    compName,
    isLayout = false,
    sections = [],
    eventComponents = [],
    sectionUnmountOptions,
    customComponents = [],
  } = params;

  const files: CompiledFile[] = [];
  const allComponents = collectStudioComponentNodes(rootFrame);
  const allFrames = collectStudioFrameNodes(rootFrame);
  const domEventKeys = collectDomEventKeys([...allComponents, ...allFrames], sections, eventComponents);

  // 1. Controller file (for pages/sections or interactive layouts)
  const controllerResult = generateStudioController({
    rootFrame,
    allComponents,
    allFrames,
    outputDir,
    compName,
    isLayout,
    sections,
    eventComponents,
    sectionUnmountOptions,
  });
  if (controllerResult.file) {
    files.push(controllerResult.file);
  }

  // 2. CSS Module file (<CompName>.module.css)
  files.push(generateStudioCssModule(rootFrame, outputDir, compName));

  // 3. UI TSX file (<CompName>.tsx)
  files.push(
    generateStudioUiTsx({
      rootFrame,
      allComponents,
      allFrames,
      domEventKeys,
      outputDir,
      compName,
      isLayout,
      needsController: controllerResult.needsController,
      controllerHookName: controllerResult.controllerHookName,
      customComponents,
    }),
  );

  return files;
}
