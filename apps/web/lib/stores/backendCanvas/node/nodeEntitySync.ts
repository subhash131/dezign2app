import {
  BackendNode,
  BackendEdge,
  CanvasEntityColumn,
  CustomTypeItem,
  CustomTypeField,
} from "@/types/canvas";
import { generateKeyBetween } from "fractional-indexing";
import { getLastIndex } from "../utils";
import {
  toPascalCase as toCompilerPascalCase,
  toPlural,
  toSingular,
  toTableName,
} from "@/lib/compiler/utils";

/**
 * Converts a snake_case, kebab-case, or space-separated name to PascalCase.
 * e.g. "user_profiles" -> "UserProfiles", "order-items" -> "OrderItems"
 */
export function toPascalCase(str: string): string {
  if (!str) return "Entity";
  return str
    .replace(/[-_\s]+(.)?/g, (_, c: string | undefined) =>
      c ? c.toUpperCase() : "",
    )
    .replace(/^(.)/, (c) => c.toUpperCase());
}

/**
 * Maps a database column type string to the closest TypeScript primitive/type.
 */
export function mapColumnTypeToTS(colType: string): string {
  const t = (colType || "").toLowerCase().trim();

  // String-like
  if (
    t.startsWith("varchar") ||
    t === "text" ||
    t === "char" ||
    t === "string" ||
    t === "uuid" ||
    t === "bpchar" ||
    t === "citext" ||
    t === "tsvector" ||
    t === "bytea"
  ) {
    return "string";
  }

  // Numeric
  if (
    t === "int" ||
    t === "integer" ||
    t === "int2" ||
    t === "int4" ||
    t === "int8" ||
    t === "bigint" ||
    t === "smallint" ||
    t === "serial" ||
    t === "bigserial" ||
    t === "float" ||
    t === "float4" ||
    t === "float8" ||
    t === "double precision" ||
    t === "decimal" ||
    t === "numeric" ||
    t === "real" ||
    t === "number"
  ) {
    return "number";
  }

  // Boolean
  if (t === "bool" || t === "boolean") {
    return "boolean";
  }

  // Binary/Blob
  if (t === "blob") {
    return "Uint8Array | string";
  }

  // JSON
  if (t === "json" || t === "jsonb") {
    return "Record<string, unknown>";
  }

  // Date / time
  if (
    t === "timestamp" ||
    t === "timestamptz" ||
    t === "date" ||
    t === "datetime" ||
    t === "time" ||
    t === "timetz" ||
    t === "interval"
  ) {
    return "Date";
  }

  // Enum hint — caller handles enumValues directly
  if (t === "enum") {
    return "string";
  }

  return "string";
}

/**
 * Maps Entity columns to CustomTypeField items for TypesNode.
 * Reuses existing field IDs if column names match to maintain stability.
 */
export function mapColumnsToTypeFields(
  columns: CanvasEntityColumn[],
  existingFields: CustomTypeField[] = [],
  tableName: string = "Entity",
  typeIdPrefix: string = "f",
): CustomTypeField[] {
  return columns.map((col, index) => {
    const existing = existingFields.find((f) => f.name === col.name);
    const id = existing?.id || `${typeIdPrefix}-${index}-${col.name}`;

    const fieldType =
      col.enumValues && col.enumValues.length > 0
        ? col.enumValues.map((v) => JSON.stringify(v)).join(" | ")
        : mapColumnTypeToTS(col.type);

    const required = Boolean(
      col.isNotNull ||
      col.required ||
      col.isPrimaryKey ||
      col.isPrimary ||
      col.primaryKey,
    );

    return {
      id,
      name: col.name,
      type: fieldType,
      required,
      isArray: false,
      description: col.description || `Column from ${tableName}`,
      enumValues: col.enumValues ? [...col.enumValues] : undefined,
    };
  });
}

/**
 * Determines whether a TypesNode was derived from a specific EntityNode.
 */
export function isNodeDerivedFromEntity(
  node: BackendNode,
  entityId: string,
  edges: BackendEdge[] = [],
): boolean {
  if (node.type !== "types") return false;

  // Extended TypesNodes extend another TypesNode, they are never derived from an entity
  if (node.data?.isExtended || node.data?.extendedFromNodeId) return false;

  // Never match self
  if (node.id === entityId) return false;

  // Consolidated node containing type from this entity
  if (
    node.id === "types-entity-schemas" ||
    node.data?.isEntitySchemas ||
    node.data?.label === "Entity Types"
  ) {
    return Boolean(
      node.data?.types?.some(
        (t) =>
          t.id === `type-entity-${entityId}` ||
          t.id.startsWith(`type-entity-${entityId}`) ||
          t.description?.includes(entityId),
      ),
    );
  }

  // Explicit sourceEntityId in data
  if (node.data?.sourceEntityId === entityId) return true;

  // Contains type with entity-derived ID
  if (
    node.data?.types?.some(
      (t) =>
        t.id === `type-entity-${entityId}` ||
        t.id.startsWith(`type-entity-${entityId}`),
    )
  ) {
    return true;
  }

  // ID follows entity-derived naming conventions
  if (
    node.id === `types-entity-${entityId}` ||
    node.id.startsWith(`types-from-entity-${entityId}`)
  ) {
    return true;
  }

  // Direct edge from entity to types node (entity generates types)
  const hasEdge = edges.some(
    (e) =>
      e.source === entityId &&
      e.target === node.id &&
      (e.type === "type-reference" ||
        e.data?.label === "generates" ||
        e.data?.isTypeReference) &&
      !e.data?.isExtensionEdge,
  );
  if (hasEdge) return true;

  return false;
}

/**
 * Resolves the full set of node IDs that should be deleted, including:
 * 1. The initial node IDs requested for deletion
 * 2. Nested child nodes (nodes whose parentId is in the deletion set)
 * 3. Database child entity nodes (tables belonging to deleted database nodes via databaseId or parentId)
 * 4. Associated TypesNodes derived from any deleted EntityNode (or redis_schema)
 * 5. Extended TypesNodes extending any deleted TypesNode (via extendedFromNodeId)
 */
export function resolveCascadeDeletedNodeIds(
  nodes: BackendNode[],
  edges: BackendEdge[] = [],
  initialIdsToDelete: string[],
): string[] {
  const allIdsSet = new Set<string>();
  initialIdsToDelete.forEach((id) => {
    if (id) allIdsSet.add(id);
  });

  if (allIdsSet.size === 0) return [];

  const nodeById = new Map<string, BackendNode>();
  for (const n of nodes) {
    if (n?.id) nodeById.set(n.id, n);
  }
  const edgesByNodeId = new Map<string, BackendEdge[]>();
  for (const e of edges) {
    if (!e) continue;
    let sList = edgesByNodeId.get(e.source);
    if (!sList) edgesByNodeId.set(e.source, (sList = []));
    sList.push(e);
    if (e.target !== e.source) {
      let tList = edgesByNodeId.get(e.target);
      if (!tList) edgesByNodeId.set(e.target, (tList = []));
      tList.push(e);
    }
  }

  let addedNew = true;
  while (addedNew) {
    addedNew = false;
    const deletedEntityIds: string[] = [];
    for (const deletedId of allIdsSet) {
      const target = nodeById.get(deletedId);
      if (target && (target.type === "entity" || target.type === "redis_schema")) {
        deletedEntityIds.push(deletedId);
      }
    }

    for (const node of nodes) {
      if (!node || allIdsSet.has(node.id)) continue;

      // 1. Nested child nodes via parentId
      if (node.parentId && allIdsSet.has(node.parentId)) {
        allIdsSet.add(node.id);
        addedNew = true;
        continue;
      }
      if (node.data?.parentId && allIdsSet.has(node.data.parentId)) {
        allIdsSet.add(node.id);
        addedNew = true;
        continue;
      }

      // 2. Entity table nodes belonging to a deleted database node
      if (
        (node.type === "entity" || node.type === "redis_schema") &&
        node.data?.databaseId &&
        allIdsSet.has(node.data.databaseId)
      ) {
        allIdsSet.add(node.id);
        addedNew = true;
        continue;
      }

      // 2b. Transformer ref nodes pointing to a deleted master transformer
      if (
        node.type === "transformer_ref" &&
        node.data?.transformerRef &&
        allIdsSet.has(node.data.transformerRef)
      ) {
        allIdsSet.add(node.id);
        addedNew = true;
        continue;
      }

      // 3. Associated TypesNode derived from any deleted entity / redis_schema node
      if (node.type === "types") {
        const isConsolidated =
          node.id === "types-entity-schemas" ||
          Boolean(node.data?.isEntitySchemas) ||
          node.data?.label === "Entity Types";

        if (!isConsolidated) {
          const nodeEdges = edgesByNodeId.get(node.id) || [];
          let isDerivedFromDeletedEntity = false;
          for (const deletedId of deletedEntityIds) {
            if (isNodeDerivedFromEntity(node, deletedId, nodeEdges)) {
              isDerivedFromDeletedEntity = true;
              break;
            }
          }
          if (isDerivedFromDeletedEntity) {
            allIdsSet.add(node.id);
            addedNew = true;
            continue;
          }
        } else {
          // If all types in the consolidated Entity Types node are from deleted entities, delete the node
          const currentTypes = node.data?.types || [];
          const hasRemainingType = currentTypes.some((t) => {
            for (const deletedId of deletedEntityIds) {
              if (
                t.id === `type-entity-${deletedId}` ||
                t.id.startsWith(`type-entity-${deletedId}`) ||
                t.description?.includes(deletedId)
              ) {
                return false;
              }
            }
            return true;
          });
          if (!hasRemainingType) {
            allIdsSet.add(node.id);
            addedNew = true;
            continue;
          }
        }

        // 3b. Companion TypesNode derived from a deleted service
        if (
          Boolean(node.data?.isServiceEndpointSchemas) ||
          node.id.startsWith("types-service-") ||
          Boolean(node.data?.sourceServiceId)
        ) {
          const serviceId = node.data?.sourceServiceId || node.id.replace("types-service-", "");
          if (allIdsSet.has(serviceId)) {
            allIdsSet.add(node.id);
            addedNew = true;
            continue;
          }
        }

        // 3c. Companion TypesNode derived from a deleted LangGraph node
        if (
          Boolean(node.data?.isLangGraphPackage) ||
          node.id.startsWith("types-langgraph-") ||
          Boolean(node.data?.sourceLangGraphId)
        ) {
          const langGraphId =
            node.data?.sourceLangGraphId || node.id.replace("types-langgraph-", "");
          if (allIdsSet.has(langGraphId)) {
            allIdsSet.add(node.id);
            addedNew = true;
            continue;
          }
        }

        // 4. Extended TypesNode extending a deleted TypesNode
        if (
          node.data?.extendedFromNodeId &&
          allIdsSet.has(node.data.extendedFromNodeId)
        ) {
          allIdsSet.add(node.id);
          addedNew = true;
          continue;
        }
      }
    }
  }

  return Array.from(allIdsSet);
}

/**
 * Compares an EntityNode with a derived TypesNode to check if they are in sync.
 * Returns true if the TypesNode has an interface matching the entity name and all column definitions.
 */
export function isEntitySyncedWithTypes(
  entityNode: BackendNode,
  typesNode: BackendNode,
): boolean {
  if (entityNode.type !== "entity" || typesNode.type !== "types") return true;

  const tableName =
    entityNode.data.tableName || entityNode.data.label || "Entity";
  const columns = entityNode.data.columns ?? [];
  const pascalName = toPascalCase(tableName);
  const targetTypeId = `type-entity-${entityNode.id}`;

  const currentTypes = typesNode.data.types ?? [];
  const typeItem =
    currentTypes.find((t) => t.id === targetTypeId) ||
    currentTypes.find(
      (t) =>
        t.id.startsWith("type-entity-") ||
        t.name.toLowerCase() === pascalName.toLowerCase(),
    ) ||
    currentTypes[0];

  // If there's no type definition in the TypesNode yet, it's out of sync
  if (!typeItem) return false;

  // If the interface name doesn't match the current entity table name, it's out of sync
  if (typeItem.name !== pascalName) return false;

  const fields = typeItem.fields ?? [];
  // If column count differs, it's out of sync
  if (columns.length !== fields.length) return false;

  // Check each column against the type fields
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (!col) continue;

    const expectedFieldType =
      col.enumValues && col.enumValues.length > 0
        ? col.enumValues.map((v) => JSON.stringify(v)).join(" | ")
        : mapColumnTypeToTS(col.type);

    const expectedRequired = Boolean(
      col.isNotNull ||
      col.required ||
      col.isPrimaryKey ||
      col.isPrimary ||
      col.primaryKey,
    );

    const matchingField = fields.find((f) => f.name === col.name);
    if (!matchingField) return false;
    if (matchingField.type !== expectedFieldType) return false;
    if (Boolean(matchingField.required) !== expectedRequired) return false;
  }

  return true;
}

/**
 * Returns any derived TypesNodes that are currently out of sync with this EntityNode.
 */
export function getOutOfSyncDerivedTypesNodes(
  entityNode: BackendNode,
  derivedTypesNodes: BackendNode[],
): BackendNode[] {
  return derivedTypesNodes.filter(
    (typesNode) => !isEntitySyncedWithTypes(entityNode, typesNode),
  );
}

/**
 * Finds all downstream nodes that consume or extend the given TypesNodes.
 */
export function findDownstreamAffectedNodes(
  allNodes: BackendNode[],
  edges: BackendEdge[],
  typesNodeIds: string[],
): BackendNode[] {
  const typesIdSet = new Set(typesNodeIds);
  const affectedIds = new Set<string>();

  // Outgoing edges from types nodes to consumers (services, endpoints, webApps, etc.)
  for (const edge of edges) {
    if (typesIdSet.has(edge.source) && !typesIdSet.has(edge.target)) {
      affectedIds.add(edge.target);
    }
  }

  // Also check if any TypesNodes extend a type from these types nodes
  for (const node of allNodes) {
    if (
      node.type === "types" &&
      !typesIdSet.has(node.id) &&
      node.data.isExtended &&
      node.data.extendedFromNodeId &&
      typesIdSet.has(node.data.extendedFromNodeId)
    ) {
      affectedIds.add(node.id);
      // And its downstream targets
      for (const edge of edges) {
        if (edge.source === node.id && !typesIdSet.has(edge.target)) {
          affectedIds.add(edge.target);
        }
      }
    }
  }

  return allNodes.filter((n) => affectedIds.has(n.id));
}

export interface EntityDerivedSyncResult {
  nextNodes: BackendNode[];
  updatedTypesNodes: BackendNode[];
  affectedDownstreamNodes: BackendNode[];
}

/**
 * Automatically synchronizes derived TypesNodes and extended types when an EntityNode is updated.
 * Also populates entitySyncWarning metadata listing affected downstream components.
 */
export function syncEntityDerivedTypes(
  currentNodes: BackendNode[],
  entityId: string,
  updatedEntity: BackendNode,
  edges: BackendEdge[],
): EntityDerivedSyncResult {
  const tableName =
    updatedEntity.data.tableName || updatedEntity.data.label || "Entity";
  const columns = updatedEntity.data.columns ?? [];
  const pascalName = toPascalCase(tableName);

  // Identify all TypesNodes derived from this entity
  const derivedTypesNodes = currentNodes.filter((n) =>
    isNodeDerivedFromEntity(n, entityId, edges),
  );

  if (derivedTypesNodes.length === 0) {
    return {
      nextNodes: currentNodes,
      updatedTypesNodes: [],
      affectedDownstreamNodes: [],
    };
  }

  const derivedIds = new Set(derivedTypesNodes.map((n) => n.id));
  const downstreamNodes = findDownstreamAffectedNodes(
    currentNodes,
    edges,
    Array.from(derivedIds),
  );

  const affectedSummary = {
    entityId,
    entityName: tableName,
    updatedAt: Date.now(),
    affectedNodes: downstreamNodes.map((d) => ({
      id: d.id,
      name: d.data.label || d.id,
      type: d.type,
    })),
  };

  const updatedTypesNodes: BackendNode[] = [];

  // Update derived TypesNodes
  let nextNodes = currentNodes.map((node) => {
    if (!derivedIds.has(node.id)) return node;

    const currentTypes = node.data.types ?? [];
    const targetTypeId = `type-entity-${entityId}`;

    // Find the type item derived from this entity
    const existingType =
      currentTypes.find((t) => t.id === targetTypeId) ||
      currentTypes.find(
        (t) =>
          t.name.toLowerCase() === pascalName.toLowerCase() ||
          t.description?.includes(entityId),
      ) ||
      currentTypes[0];

    const existingFields = existingType?.fields ?? [];
    const newFields = mapColumnsToTypeFields(
      columns,
      existingFields,
      tableName,
      `f-${targetTypeId}`,
    );

    const updatedTypeItem: CustomTypeItem = {
      ...(existingType || {}),
      id: existingType?.id || targetTypeId,
      name: pascalName,
      kind: "interface",
      description: `Auto-generated TypeScript interface from entity: ${tableName}`,
      fields: newFields,
    };

    const nextTypes = currentTypes.some((t) => t.id === updatedTypeItem.id)
      ? currentTypes.map((t) => (t.id === updatedTypeItem.id ? updatedTypeItem : t))
      : [...currentTypes, updatedTypeItem];

    const isConsolidated =
      node.id === "types-entity-schemas" ||
      Boolean(node.data?.isEntitySchemas) ||
      node.data?.label === "Entity Types";

    // Update node label if it was default/auto-generated
    const currentLabel = node.data.label || "";
    const shouldUpdateLabel =
      !currentLabel ||
      currentLabel.endsWith(" Types") ||
      currentLabel === "Types";
    const nextLabel = isConsolidated
      ? (node.data.label || "Entity Types")
      : shouldUpdateLabel
        ? `${pascalName} Types`
        : currentLabel;

    const updatedNode: BackendNode = {
      ...node,
      data: {
        ...node.data,
        label: nextLabel,
        isEntitySchemas: isConsolidated ? true : node.data.isEntitySchemas,
        sourceEntityId: isConsolidated ? node.data.sourceEntityId : entityId,
        sourceEntityName: isConsolidated ? "All Entities" : tableName,
        entityUpdatedAt: Date.now(),
        entitySyncWarning: affectedSummary,
        types: nextTypes,
      },
    };

    updatedTypesNodes.push(updatedNode);
    return updatedNode;
  });

  // Also update any extended types that extend the derived base type
  const baseTypeIds = new Set(
    updatedTypesNodes.flatMap((n) => (n.data.types ?? []).map((t) => t.id)),
  );

  nextNodes = nextNodes.map((node) => {
    if (node.type !== "types" || !node.data.isExtended) return node;

    let extendedChanged = false;
    const currentTypes = node.data.types ?? [];

    const nextTypes = currentTypes.map((extType) => {
      if (
        extType.extendedFromTypeId &&
        baseTypeIds.has(extType.extendedFromTypeId)
      ) {
        const baseNode = updatedTypesNodes.find((bn) =>
          bn.data.types?.some((bt) => bt.id === extType.extendedFromTypeId),
        );
        const baseType = baseNode?.data.types?.find(
          (bt) => bt.id === extType.extendedFromTypeId,
        );

        if (!baseType) return extType;

        extendedChanged = true;
        // Keep custom user-added fields
        const customFields = (extType.fields ?? []).filter(
          (f) => !f.isInherited,
        );
        // Regenerate inherited fields from base type
        const newInheritedFields = (baseType.fields ?? []).map((bf) => ({
          ...bf,
          id: `f-${extType.id}-${bf.name}`,
          description: bf.description || `Inherited from ${baseType.name}`,
          isInherited: true,
        }));

        return {
          ...extType,
          extendedFrom: baseType.name,
          fields: [...newInheritedFields, ...customFields],
        };
      }
      return extType;
    });

    if (extendedChanged) {
      const updatedExtNode: BackendNode = {
        ...node,
        data: {
          ...node.data,
          entitySyncWarning: affectedSummary,
          types: nextTypes,
        },
      };
      updatedTypesNodes.push(updatedExtNode);
      return updatedExtNode;
    }
    return node;
  });

  return {
    nextNodes,
    updatedTypesNodes,
    affectedDownstreamNodes: downstreamNodes,
  };
}

const STATE_STORE_PRIMITIVE_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "unknown",
  "any",
  "void",
  "null",
  "undefined",
  "never",
  "Date",
  "object",
  "array",
  "Record<string, unknown>",
  "Record<string, any>",
]);

function rewriteEntityTypeReference(
  rawType: string | undefined,
  oldNames: Set<string>,
  newPascal: string,
  matchesCustomTypeId: boolean,
): string | undefined {
  if (!rawType) return rawType;
  const trimmed = rawType.trim();
  const isArr = trimmed.endsWith("[]");
  const base = isArr ? trimmed.slice(0, -2).trim() : trimmed;
  const suffix = isArr ? "[]" : "";
  if (
    !base ||
    STATE_STORE_PRIMITIVE_TYPES.has(trimmed) ||
    STATE_STORE_PRIMITIVE_TYPES.has(base) ||
    /[\s{|&<>()=>]/.test(base)
  ) {
    return rawType;
  }

  const crudMatch = base.match(/^(Create|Update|Upsert)(.+)Data$/);
  if (crudMatch && oldNames.has(crudMatch[2]!)) {
    return `${crudMatch[1]}${newPascal}Data${suffix}`;
  }
  if (matchesCustomTypeId || oldNames.has(base)) {
    return `${newPascal}${suffix}`;
  }
  return rawType;
}

/**
 * If an entity node's label changes, update referencing columns, db_ref nodes,
 * and state_store nodes referencing the renamed entity's types.
 */
export function syncEntityRenameReferences(
  currentNodes: BackendNode[],
  id: string,
  updatedNode: BackendNode,
  changes: Partial<BackendNode>,
): BackendNode[] {
  const nextLabel = changes.data?.label ?? changes.data?.tableName;
  const prevLabel = updatedNode.data.label ?? updatedNode.data.tableName;
  if (
    updatedNode.type !== "entity" ||
    nextLabel === undefined ||
    nextLabel === prevLabel
  ) {
    return currentNodes;
  }

  const oldLabel = prevLabel;
  const newLabel = nextLabel;

  if (
    !oldLabel ||
    oldLabel.trim() === "" ||
    !newLabel ||
    newLabel.trim() === ""
  ) {
    return currentNodes;
  }

  const oldTable = toTableName(oldLabel);
  const oldTypeCandidates = new Set(
    [
      toPascalCase(oldLabel),
      toCompilerPascalCase(oldLabel),
      toCompilerPascalCase(toSingular(oldTable)),
      toCompilerPascalCase(toPlural(oldTable)),
    ].filter(Boolean),
  );
  const newCanonicalPascal = toCompilerPascalCase(newLabel);
  const entityTypeId = `type-entity-${id}`;

  return currentNodes.map((node) => {
    if (node.id === id) {
      return node;
    }
    if (node.type === "db_ref" && node.data?.tableRef === id) {
      return {
        ...node,
        data: {
          ...node.data,
          label: newLabel,
          ...(node.data.tableName !== undefined ? { tableName: newLabel } : {}),
        },
      };
    }
    if (node.type === "state_store") {
      let storeChanged = false;
      const nextFields = (node.data?.fields || []).map((field) => {
        const nextType = rewriteEntityTypeReference(
          field.type,
          oldTypeCandidates,
          newCanonicalPascal,
          field.customTypeId === entityTypeId,
        );
        if (nextType && nextType !== field.type) {
          storeChanged = true;
          return { ...field, type: nextType };
        }
        return field;
      });
      const nextActions = (node.data?.actions || []).map((act) => {
        if (!Array.isArray(act.parameters) || act.parameters.length === 0) {
          return act;
        }
        let paramsChanged = false;
        const nextParams = act.parameters.map((param) => {
          const nextType = rewriteEntityTypeReference(
            param.type,
            oldTypeCandidates,
            newCanonicalPascal,
            false,
          );
          if (nextType && nextType !== param.type) {
            paramsChanged = true;
            return { ...param, type: nextType };
          }
          return param;
        });
        if (!paramsChanged) return act;
        storeChanged = true;
        return { ...act, parameters: nextParams };
      });
      const nextCustomTypes = Array.isArray(node.data?.customTypes)
        ? node.data.customTypes.map((ct) => {
            if (ct.id === entityTypeId && ct.name !== newCanonicalPascal) {
              storeChanged = true;
              return { ...ct, name: newCanonicalPascal };
            }
            return ct;
          })
        : node.data?.customTypes;

      return storeChanged
        ? {
            ...node,
            data: {
              ...node.data,
              ...(node.data?.fields ? { fields: nextFields } : {}),
              ...(node.data?.actions ? { actions: nextActions } : {}),
              ...(node.data?.customTypes ? { customTypes: nextCustomTypes } : {}),
            },
          }
        : node;
    }
    if (node.type !== "entity" || !node.data.columns) {
      return node;
    }
    let colsChanged = false;
    const newCols = node.data.columns.map((col) => {
      if (col.references?.table === oldLabel || col.references?.table === oldTable) {
        colsChanged = true;
        return {
          ...col,
          references: {
            ...col.references,
            table: col.references.table === oldTable ? toTableName(newLabel) : newLabel,
          },
        };
      }
      return col;
    });
    return colsChanged
      ? { ...node, data: { ...node.data, columns: newCols } }
      : node;
  });
}

export interface CompanionTypesResult {
  typesNode: BackendNode;
  typesEdge: BackendEdge;
  isExistingNode?: boolean;
}

/**
 * Builds or updates the single consolidated EntityTypes TypesNode and a "generates" type-reference edge.
 * Automatically aligns the EntityTypes node in Column 1 (x: 60, y: 60).
 */
export function buildCompanionTypesNodeAndEdge(
  entityNode: BackendNode,
  existingNodes: BackendNode[] = [],
  existingEdges: BackendEdge[] = [],
  customPosition?: { x: number; y: number },
): CompanionTypesResult {
  const tableName =
    entityNode.data?.tableName || entityNode.data?.label || "Entity";
  const columns = entityNode.data?.columns ?? [];
  const pascalName = toPascalCase(tableName);
  const typeId = `type-entity-${entityNode.id}`;
  const now = Date.now();

  const fields = mapColumnsToTypeFields(
    columns,
    [],
    tableName,
    `f-${typeId}`,
  );

  const typeItem: CustomTypeItem = {
    id: typeId,
    name: pascalName,
    kind: "interface",
    description: `Auto-generated TypeScript interface from ${
      entityNode.type === "redis_schema" ? "schema" : "entity"
    }: ${tableName}`,
    fields,
  };

  const existingEntityTypesNode = existingNodes.find(
    (n) =>
      n.type === "types" &&
      (n.id === "types-entity-schemas" ||
        Boolean(n.data?.isEntitySchemas) ||
        n.data?.label === "Entity Types"),
  );

  if (existingEntityTypesNode) {
    const currentTypes = existingEntityTypesNode.data?.types ?? [];
    const typeExists = currentTypes.some(
      (t) => t.id === typeId || t.name.toLowerCase() === pascalName.toLowerCase(),
    );
    const updatedTypes = typeExists
      ? currentTypes.map((t) =>
          t.id === typeId || t.name.toLowerCase() === pascalName.toLowerCase()
            ? { ...t, ...typeItem, id: t.id || typeId }
            : t,
        )
      : [...currentTypes, typeItem];

    const updatedNode: BackendNode = {
      ...existingEntityTypesNode,
      data: {
        ...existingEntityTypesNode.data,
        label: "Entity Types",
        isEntitySchemas: true,
        sourceEntityName: "All Entities",
        entityUpdatedAt: now,
        types: updatedTypes,
      },
    };

    const existingEdge = existingEdges.find(
      (e) =>
        e.source === entityNode.id && e.target === existingEntityTypesNode.id,
    );

    if (existingEdge) {
      return {
        typesNode: updatedNode,
        typesEdge: existingEdge,
        isExistingNode: true,
      };
    }

    const lastEdgeIdx = getLastIndex(existingEdges);
    const typesEdgeIdx = generateKeyBetween(lastEdgeIdx, null);
    const typesEdgeId = `edge-entity-types-${entityNode.id}-${existingEntityTypesNode.id}`;
    const typesEdge: BackendEdge = {
      id: typesEdgeId,
      source: entityNode.id,
      target: existingEntityTypesNode.id,
      targetHandle: "types-in",
      type: "type-reference",
      fractionalIndex: typesEdgeIdx,
      data: { label: "generates" },
    };

    return {
      typesNode: updatedNode,
      typesEdge,
      isExistingNode: true,
    };
  }

  const typesNodeId = "types-entity-schemas";
  const typesPos = customPosition ?? { x: 60, y: 60 };

  const lastNodeIdx = getLastIndex(existingNodes);
  const typesIndex = generateKeyBetween(lastNodeIdx, null);

  const typesNode: BackendNode = {
    id: typesNodeId,
    type: "types",
    position: typesPos,
    fractionalIndex: typesIndex,
    selected: false,
    data: {
      label: "Entity Types",
      scope: "global",
      isEntitySchemas: true,
      sourceEntityId: entityNode.id,
      sourceEntityName: "All Entities",
      entityUpdatedAt: now,
      types: [typeItem],
    },
  };

  const lastEdgeIdx = getLastIndex(existingEdges);
  const typesEdgeIdx = generateKeyBetween(lastEdgeIdx, null);

  const typesEdgeId = `edge-entity-types-${entityNode.id}-${typesNodeId}`;
  const typesEdge: BackendEdge = {
    id: typesEdgeId,
    source: entityNode.id,
    target: typesNodeId,
    targetHandle: "types-in",
    type: "type-reference",
    fractionalIndex: typesEdgeIdx,
    data: { label: "generates" },
  };

  return { typesNode, typesEdge, isExistingNode: false };
}
