import { BackendNode, BackendEdge } from "@/types/canvas";
import { Endpoint, AnyMessagingResource, CompiledFile, ServiceInfo } from "@workspace/canvas/types";
import { generateTypesPackageConfigs } from "./packageConfigs";
import { generateEntitiesModule } from "./entitiesGenerator";
import { generateServiceRouteTypes } from "./serviceRoutesGenerator";
import { generateEventsModule } from "./eventsGenerator";
import { generateCustomTypesModule } from "./customTypesGenerator";
import { generateAuthTypesModule } from "./authTypesGenerator";

export * from "./types";
export * from "./entitiesGenerator";
export * from "./responseInference";
export * from "./serviceRoutesGenerator";
export * from "./eventsGenerator";
export * from "./customTypesGenerator";
export * from "./packageConfigs";
export * from "./authTypesGenerator";

export function generateTypesPackage(
  nodes: BackendNode[],
  endpoints: (Endpoint & { nodeId: string })[] = [],
  events: (AnyMessagingResource & {
    nodeId: string;
    variant: "publish" | "consume";
  })[] = [],
  servicesInfo?: ServiceInfo[],
  edges: BackendEdge[] = [],
): CompiledFile[] {
  const files: CompiledFile[] = [];
  const barrelExports: string[] = [];

  // 1. package.json & tsconfig.json - Zero internal workspace dependencies to prevent cyclic dependencies
  files.push(...generateTypesPackageConfigs());

  // 1.5 Shared Authentication & User Identity Types: src/auth.ts
  const authModule = generateAuthTypesModule();
  files.push(authModule.file);
  barrelExports.push(authModule.exportStatement);

  // 2. Custom Reusable Types (defined on canvas via Types nodes)
  const customTypes = generateCustomTypesModule(nodes);
  const allCustomTypeNames = new Set<string>([
    ...(customTypes.exportedTypes || []),
    ...(customTypes.exportedValues || []),
  ]);

  // 3. Service Folders: src/<serviceFolderName>/<routeFileName>.ts
  //    (single pass: collects referencedEntities while generating route files)
  const serviceRoutes = generateServiceRouteTypes(nodes, endpoints, servicesInfo, edges);

  // 3.5 Entities & Schemas: src/entities/index.ts
  const entitiesExportedNames = new Set<string>();
  const entitiesModuleCode = generateEntitiesModule(
    nodes,
    serviceRoutes.referencedEntities,
    allCustomTypeNames,
    entitiesExportedNames,
  );
  files.push({
    filename: "src/entities/index.ts",
    language: "typescript",
    content: entitiesModuleCode,
  });
  barrelExports.push(`export * from "./entities";`);

  // 4. Append Service Route files & barrel exports (preserving exact barrel order)
  files.push(...serviceRoutes.files);
  barrelExports.push(...serviceRoutes.barrelExports);

  // 5. Events Types: src/events/index.ts
  const eventsModule = generateEventsModule(nodes, events);
  files.push(eventsModule.file);
  barrelExports.push(eventsModule.exportStatement);

  // 6. Custom Reusable Types File & Disambiguated Barrel Exports
  if (customTypes.file && customTypes.exportStatement) {
    files.push(customTypes.file);
    barrelExports.push(customTypes.exportStatement);

    // Disambiguate duplicate exports between custom types and entity modules (TS2308)
    const conflictingTypes: string[] = [];
    const conflictingValues: string[] = [];

    customTypes.exportedTypes?.forEach((typeName) => {
      if (entitiesExportedNames.has(typeName)) {
        conflictingTypes.push(typeName);
      }
    });

    customTypes.exportedValues?.forEach((valName) => {
      if (entitiesExportedNames.has(valName)) {
        conflictingValues.push(valName);
      }
    });

    const safeConflictingTypes = conflictingTypes.filter(
      (typeName) =>
        !barrelExports.some(
          (b) =>
            b.includes(`export * as ${typeName} `) ||
            b.includes(`export * as ${typeName} from`),
        ),
    );

    if (safeConflictingTypes.length > 0) {
      barrelExports.push(
        `export type { ${safeConflictingTypes.sort().join(", ")} } from "./custom";`,
      );
    }
    if (conflictingValues.length > 0) {
      barrelExports.push(
        `export { ${conflictingValues.sort().join(", ")} } from "./custom";`,
      );
    }
  }

  // 5. Root Index barrel: src/index.ts
  const indexContent = `/**
 * Shared Type Definitions & Zod Validation Schemas
 * Reused across all microservices (@workspace/*) and frontend web pages
 */
${barrelExports.join("\n")}
`;

  files.push({
    filename: "src/index.ts",
    language: "typescript",
    content: indexContent,
  });

  return files;
}
