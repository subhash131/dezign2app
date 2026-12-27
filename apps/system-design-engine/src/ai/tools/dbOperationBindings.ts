import {
  generateCanvasId,
  getPriorStepDeclaredOutputPaths,
  resolveDbHelperImportPath,
  toPascalCase,
  toSqlIdentifier,
  toTableName,
  toVarName,
  type NodeLike,
  type PipelineStepDraft,
  type PipelineStepInputBinding,
} from "@workspace/canvas";
import type {
  AvailableDbOpSummary,
  EndpointDataForBinding,
  EntityColumnLike,
  ParamFieldLike,
  PipelineStepLike,
  StepInputBindingLike,
} from "@workspace/types";

interface CustomDbOpLike {
  id?: string;
  name?: string;
  kind?: string;
  signature?: string;
  returnType?: string;
  enabled?: boolean;
  params?: Array<{
    name?: string;
    type?: string;
    required?: boolean;
    defaultValue?: string;
  }>;
}

export function normalizeIdentifier(value: string | undefined): string {
  return (value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function toSingularWord(word: string): string {
  if (!word) return word;
  const lower = word.toLowerCase();
  if (lower.endsWith("ies") && word.length > 3) return `${word.slice(0, -3)}y`;
  if (
    (lower.endsWith("ses") || lower.endsWith("xes") || lower.endsWith("ches") || lower.endsWith("shes")) &&
    word.length > 3
  ) {
    return word.slice(0, -2);
  }
  if (lower.endsWith("s") && !lower.endsWith("ss") && word.length > 1) {
    return word.slice(0, -1);
  }
  return word;
}

function toPluralWord(word: string): string {
  if (!word) return word;
  const lower = word.toLowerCase();
  if (lower.endsWith("s")) return word;
  if (lower.endsWith("y") && word.length > 1 && !/[aeiou]y$/i.test(word)) {
    return `${word.slice(0, -1)}ies`;
  }
  return `${word}s`;
}

function isIgnoredAutoMapField(argName: string): boolean {
  const norm = normalizeIdentifier(argName);
  return norm === "id" || norm === "createdat" || norm === "updatedat";
}

function isUserIdentityField(argName: string): boolean {
  const norm = normalizeIdentifier(argName);
  return (
    norm === "userid" ||
    norm === "createdby" ||
    norm === "authorid" ||
    norm === "ownerid" ||
    norm === "senderid" ||
    norm === "actorid"
  );
}

function isOrgIdentityField(argName: string): boolean {
  const norm = normalizeIdentifier(argName);
  return norm === "organizationid" || norm === "orgid";
}

export function isBindingConfigured(
  binding: Partial<PipelineStepInputBinding> | Partial<StepInputBindingLike> | undefined,
): boolean {
  if (!binding?.source?.kind) return false;
  const src = binding.source;
  const argLower = (binding.argName || "").trim().toLowerCase();
  const isWholeObjectArg =
    !argLower ||
    argLower === "payload" ||
    argLower === "data" ||
    argLower === "body" ||
    argLower === "_spread";

  if (src.kind === "inline") {
    if (src.value === undefined || src.value === null) return false;
    if (typeof src.value === "string" && src.value.trim().length === 0) return false;
    return true;
  }
  if (src.kind === "step_output") {
    if (!src.stepId?.trim()) return false;
    if (isWholeObjectArg) return true;
    return "field" in src && src.field !== undefined && String(src.field).trim().length > 0;
  }
  if (src.kind === "req_body" || src.kind === "auth") {
    if (isWholeObjectArg) return true;
    return "field" in src && src.field !== undefined && String(src.field).trim().length > 0;
  }
  return "field" in src && src.field !== undefined && String(src.field).trim().length > 0;
}

function matchesEntityName(candidateNorm: string, entity: NodeLike): boolean {
  if (!candidateNorm) return false;
  const rawNames = [entity.data?.tableName, entity.data?.label]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  const candidateSing = normalizeIdentifier(toSingularWord(candidateNorm));
  const candidatePlur = normalizeIdentifier(toPluralWord(candidateNorm));
  return rawNames.some((raw) => {
    const tblNorm = normalizeIdentifier(raw);
    if (!tblNorm) return false;
    const tblSing = normalizeIdentifier(toSingularWord(raw));
    const tblPlur = normalizeIdentifier(toPluralWord(raw));
    return (
      tblNorm === candidateNorm ||
      tblNorm === `${candidateNorm}s` ||
      `${tblNorm}s` === candidateNorm ||
      tblNorm === `${candidateNorm}es` ||
      tblSing === candidateSing ||
      tblPlur === candidatePlur
    );
  });
}

/**
 * Resolves the SchemaView `entity` node for a `db_operation` step from `tableNodeId`,
 * `dbRefNodeId`, `databaseId`, or operation/step naming conventions.
 */
export function resolveDbOperationTargetEntity(
  step: PipelineStepDraft | PipelineStepLike,
  nodes: readonly NodeLike[],
): { entity?: NodeLike; databaseId?: string } {
  const entities = nodes.filter(
    (n) => n.type === "entity" && n.data?.dbType !== "redis",
  );
  if (entities.length === 0) {
    return { databaseId: step.databaseId };
  }

  const byId = (candidate?: string) =>
    candidate ? entities.find((e) => e.id === candidate) : undefined;

  let entity = byId(step.tableNodeId);

  if (!entity) {
    const dbRefCandidateId = step.dbRefNodeId || step.tableNodeId;
    const dbRefNode = dbRefCandidateId
      ? nodes.find((n) => n.id === dbRefCandidateId && n.type === "db_ref")
      : undefined;
    if (dbRefNode?.data?.tableRef) {
      entity = byId(String(dbRefNode.data.tableRef));
    }
  }

  if (!entity && step.tableNodeId) {
    const targetNorm = normalizeIdentifier(step.tableNodeId);
    entity = entities.find((e) => matchesEntityName(targetNorm, e));
  }

  if (!entity) {
    const opRaw = step.operationId || step.functionRef?.name || step.name || "";
    const stripped = opRaw
      .replace(/^(create|insert|upsert|update|delete|findAll|findOne|find|get|list|fetch)/i, "")
      .replace(/(ById|By[A-Z][a-zA-Z0-9]*)$/i, "");
    const opNorm = normalizeIdentifier(stripped);
    if (opNorm) {
      entity = entities.find((e) => matchesEntityName(opNorm, e));
    }
  }

  const databaseId =
    step.databaseId ||
    (entity?.data?.databaseId ? String(entity.data.databaseId) : undefined);

  return { entity, databaseId };
}

function deriveArgsForOpKind(
  opKind: string,
  opParams: CustomDbOpLike["params"],
  columns: EntityColumnLike[],
): Array<{ name: string; type: string; required: boolean }> {
  const pkCol = columns.find((c) => c.isPrimaryKey) || columns[0];
  const pkName = pkCol?.name || "id";
  const pkType = pkCol?.type || "string";
  const writableCols = columns.filter((c) => !c.isPrimaryKey);

  if (opKind === "fetchByIndex" && opParams?.length) {
    return opParams
      .filter((p): p is { name: string; type?: string; required?: boolean; defaultValue?: string } =>
        Boolean(p?.name?.trim()),
      )
      .map((p) => ({
        name: p.name.trim(),
        type: p.type || "string",
        required: p.required !== false && p.defaultValue === undefined,
      }));
  }
  if (opKind === "findAll") {
    return [];
  }
  if (opKind === "create" || opKind === "upsert") {
    return writableCols
      .filter((c) => !isIgnoredAutoMapField(c.name))
      .map((c) => ({
        name: c.name,
        type: c.type || "string",
        required: Boolean(c.isNotNull),
      }));
  }
  if (opKind === "update") {
    return [
      { name: pkName, type: pkType, required: true },
      ...writableCols
        .filter((c) => !isIgnoredAutoMapField(c.name))
        .map((c) => ({
          name: c.name,
          type: c.type || "string",
          required: false,
        })),
    ];
  }
  if (opKind === "findById" || opKind === "delete") {
    return [{ name: pkName, type: pkType, required: true }];
  }
  if (opParams?.length) {
    return opParams
      .filter((p): p is { name: string; type?: string; required?: boolean; defaultValue?: string } =>
        Boolean(p?.name?.trim()),
      )
      .map((p) => ({
        name: p.name.trim(),
        type: p.type || "string",
        required: p.required !== false && p.defaultValue === undefined,
      }));
  }
  return [];
}

/**
 * Computes the available DB operations for an entity node by merging any stored
 * `entity.data.dbOperations` with standard CRUD + index operations generated from
 * `tableName`, `columns`, and `indexes` (mirroring `entityOperationsResolver`).
 */
export function getAvailableEntityDbOperations(
  entity: NodeLike,
): AvailableDbOpSummary[] {
  const rawLabel = String(entity.data?.tableName || entity.data?.label || "table");
  const tableName = toTableName(rawLabel);
  const pascal = toPascalCase(tableName);
  const pascalSingular = toPascalCase(toSingularWord(tableName));
  const pascalPlural = toPascalCase(toPluralWord(tableName));

  const rawColumns =
    (entity.data?.columns as EntityColumnLike[] | undefined)?.filter(
      (c) => Boolean(c?.name?.trim()),
    ) || [];
  const columns = rawColumns.map((c) => ({
    ...c,
    name: toSqlIdentifier(c.name, "col"),
  }));
  const pkCol = columns.find((c) => c.isPrimaryKey) || columns[0] || { name: "id", type: "string", isPrimaryKey: true };
  const pkName = pkCol.name || "id";
  const pkVarName = toVarName(pkName);
  const pkType = pkCol.type || "string";
  const writableCols = columns.filter((c) => !c.isPrimaryKey);
  const destructuredFields = writableCols.map((c) => c.name).join(", ") || pkVarName;

  const storedOps = ((entity.data?.dbOperations as CustomDbOpLike[] | undefined) || [])
    .filter((o) => Boolean(o?.name?.trim()) && o.enabled !== false)
    .map((o): AvailableDbOpSummary => {
      const name = o.name!.trim();
      const kind = o.kind || inferKindFromName(name);
      const returnIsArray =
        kind === "findAll" ||
        name.toLowerCase().includes("findall") ||
        Boolean(o.returnType && (o.returnType.includes("[]") || o.returnType.includes("Array<")));
      return {
        id: o.id || name,
        name,
        kind,
        signature:
          o.signature ||
          `${name}(${(o.params || []).map((p) => p.name).filter(Boolean).join(", ")})`,
        returnIsArray,
        args: deriveArgsForOpKind(kind, o.params, columns),
      };
    });

  const defaults: AvailableDbOpSummary[] = [
    {
      id: `auto-find-all-${tableName}`,
      name: `findAll${pascalPlural}`,
      kind: "findAll",
      signature: `findAll${pascalPlural}(limit?: number, offset?: number): Promise<${pascal}[]>`,
      returnIsArray: true,
      args: [],
    },
    {
      id: `auto-find-by-id-${tableName}`,
      name: `find${pascalSingular}ById`,
      kind: "findById",
      signature: `find${pascalSingular}ById(${pkVarName}: ${pkType}): Promise<${pascal} | null>`,
      returnIsArray: false,
      args: [{ name: pkName, type: pkType, required: true }],
    },
    {
      id: `auto-create-${tableName}`,
      name: `create${pascalSingular}`,
      kind: "create",
      signature: `create${pascalSingular}({ ${destructuredFields} }: Create${pascal}Data): Promise<${pascal}>`,
      returnIsArray: false,
      args: deriveArgsForOpKind("create", undefined, columns),
    },
    {
      id: `auto-update-${tableName}`,
      name: `update${pascalSingular}`,
      kind: "update",
      signature: `update${pascalSingular}(${pkVarName}: ${pkType}, data: Update${pascal}Data): Promise<${pascal} | null>`,
      returnIsArray: false,
      args: deriveArgsForOpKind("update", undefined, columns),
    },
    {
      id: `auto-upsert-${tableName}`,
      name: `upsert${pascalSingular}`,
      kind: "upsert",
      signature: `upsert${pascalSingular}({ ${destructuredFields} }: Upsert${pascal}Data): Promise<${pascal}>`,
      returnIsArray: false,
      args: deriveArgsForOpKind("upsert", undefined, columns),
    },
    {
      id: `auto-delete-${tableName}`,
      name: `delete${pascalSingular}ById`,
      kind: "delete",
      signature: `delete${pascalSingular}ById(${pkVarName}: ${pkType}): Promise<{ success: boolean; message: string }>`,
      returnIsArray: false,
      args: [{ name: pkName, type: pkType, required: true }],
    },
  ];

  const indexes =
    (entity.data?.indexes as Array<{ name?: string; columns?: string; isUnique?: boolean }> | undefined) ||
    [];
  const seenIndexCols = new Set<string>();
  indexes.forEach((idx, i) => {
    const colList = (idx.columns || "")
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
    const normCols = colList.join(",").toLowerCase();
    if (!normCols || seenIndexCols.has(normCols)) return;
    seenIndexCols.add(normCols);

    const rawIdxName = idx.name || `idx_${colList.join("_")}`;
    const cleanName = rawIdxName.replace(new RegExp(`^idx_${tableName}_|^idx_|^by_`, "i"), "");
    const pascalIdxName = toPascalCase(
      cleanName || colList.map((c) => toPascalCase(toVarName(c))).join("And"),
    );
    const colIsFk = colList.some(
      (c) =>
        columns.find((col) => col.name.toLowerCase() === c.toLowerCase())?.isForeignKey ||
        c.toLowerCase().endsWith("_id"),
    );
    const isUnique = Boolean(idx.isUnique) && !colIsFk;

    const fnName =
      cleanName.toLowerCase().startsWith("findall") ||
      cleanName.toLowerCase().startsWith("findby")
        ? cleanName
        : cleanName.toLowerCase().startsWith(pascalSingular.toLowerCase()) ||
            cleanName.toLowerCase().startsWith(pascalPlural.toLowerCase())
          ? `findBy${pascalIdxName}`
          : isUnique
            ? `find${pascalSingular}By${pascalIdxName}`
            : `findAll${pascalPlural}By${pascalIdxName}`;

    const args = colList.map((colRaw) => {
      const matchedCol = columns.find(
        (c) => normalizeIdentifier(c.name) === normalizeIdentifier(colRaw),
      );
      return {
        name: matchedCol?.name || colRaw,
        type: matchedCol?.type || "string",
        required: true,
      };
    });

    defaults.push({
      id: `auto-index-${tableName}-${rawIdxName}-${i}`,
      name: fnName,
      kind: "fetchByIndex",
      signature: `${fnName}(${args.map((a) => `${toVarName(a.name)}: ${a.type}`).join(", ")})`,
      returnIsArray: !isUnique,
      args,
    });
  });

  const merged: AvailableDbOpSummary[] = [...storedOps];
  for (const defOp of defaults) {
    const exists = merged.some(
      (m) =>
        m.id === defOp.id ||
        normalizeIdentifier(m.name) === normalizeIdentifier(defOp.name) ||
        (m.kind === defOp.kind && defOp.kind !== "fetchByIndex"),
    );
    if (!exists) merged.push(defOp);
  }

  return merged;
}

/**
 * Shallow-clones non-Redis entity nodes so `data.dbOperations` includes
 * auto-synthesized CRUD and index operations alongside all raw stored operations
 * (preserving `enabled: false` entries).
 */
export function hydrateEntityDbOperationsForValidation<
  T extends { id: string; type?: string; data?: Record<string, unknown> },
>(nodes: readonly T[]): T[] {
  return nodes.map((node) => {
    if (node.type !== "entity" || node.data?.dbType === "redis") {
      return node;
    }
    const rawStoredOps = Array.isArray(node.data?.dbOperations)
      ? (node.data.dbOperations as CustomDbOpLike[])
      : [];
    const synthesizedOps = getAvailableEntityDbOperations(node as NodeLike);
    const mergedOps = [...rawStoredOps];
    for (const op of synthesizedOps) {
      const existsInStored = rawStoredOps.some(
        (s) =>
          (s.id && s.id === op.id) ||
          (s.name && normalizeIdentifier(s.name) === normalizeIdentifier(op.name)) ||
          (s.kind && s.kind === op.kind && op.kind !== "fetchByIndex"),
      );
      if (!existsInStored) {
        mergedOps.push({
          id: op.id,
          name: op.name,
          kind: op.kind,
          enabled: true,
          params: op.args,
        });
      }
    }
    return {
      ...node,
      data: {
        ...(node.data || {}),
        dbOperations: mergedOps,
      },
    };
  });
}

function inferKindFromName(opName: string): string {
  const lower = opName.toLowerCase();
  if (lower.includes("findall") && !lower.includes("by")) return "findAll";
  if (lower.includes("upsert")) return "upsert";
  if (lower.includes("create") || lower.includes("insert")) return "create";
  if (lower.includes("update")) return "update";
  if (lower.includes("delete") || lower.includes("remove")) return "delete";
  if (lower.includes("byid") || lower.includes("findone")) return "findById";
  if (lower.includes("by")) return "fetchByIndex";
  if (lower.startsWith("list") || lower.startsWith("getall")) return "findAll";
  return "custom";
}

/**
 * Resolves a `db_operation` step against the target entity's available DB operations.
 */
export function resolveDbOperationForEntity(
  step: PipelineStepDraft | PipelineStepLike,
  entity: NodeLike,
): AvailableDbOpSummary | undefined {
  const available = getAvailableEntityDbOperations(entity);
  const candidates = [step.operationId, step.functionRef?.name, step.name]
    .map((v) => (v || "").trim())
    .filter(Boolean);

  for (const cand of candidates) {
    const exact = available.find((op) => op.id === cand || op.name === cand);
    if (exact) return exact;
  }

  for (const cand of candidates) {
    const candNorm = normalizeIdentifier(cand);
    const normMatch = available.find(
      (op) =>
        normalizeIdentifier(op.id) === candNorm ||
        normalizeIdentifier(op.name) === candNorm,
    );
    if (normMatch) return normMatch;
  }

  // Match find*By<Column> against index operations or single-column lookups
  for (const cand of candidates) {
    const byMatch = cand.match(/By([A-Z][a-zA-Z0-9]+)$/);
    if (byMatch?.[1]) {
      const colNorm = normalizeIdentifier(byMatch[1]);
      const indexMatch = available.find(
        (op) =>
          op.kind === "fetchByIndex" &&
          op.args.some((a) => normalizeIdentifier(a.name) === colNorm),
      );
      if (indexMatch) return indexMatch;
    }
  }

  // Fallback by operation verb/kind (e.g. insertConversation -> createConversation)
  for (const cand of candidates) {
    const kind = inferKindFromName(cand);
    if (kind !== "custom" && kind !== "fetchByIndex") {
      const byKind = available.find((op) => op.kind === kind);
      if (byKind) return byKind;
    }
  }

  return undefined;
}

function getExpectedDbArgs(
  step: PipelineStepDraft | PipelineStepLike,
  entity: NodeLike,
): Array<{ name: string; type: string; required: boolean }> {
  const resolvedOp = resolveDbOperationForEntity(step, entity);
  if (resolvedOp) {
    return resolvedOp.args;
  }

  const columns =
    (entity.data?.columns as EntityColumnLike[] | undefined)?.filter(
      (c) => Boolean(c?.name?.trim()),
    ) || [];
  const byMatch = (step.operationId || step.functionRef?.name || step.name || "").match(
    /By([A-Z][a-zA-Z0-9]+)$/,
  );
  if (byMatch?.[1]) {
    const targetNorm = normalizeIdentifier(byMatch[1]);
    const matchedCol = columns.find((c) => normalizeIdentifier(c.name) === targetNorm);
    if (matchedCol) {
      return [{ name: matchedCol.name, type: matchedCol.type || "string", required: true }];
    }
  }

  return [];
}

function findMatchingParamName(
  argName: string,
  fields: readonly ParamFieldLike[],
): string | undefined {
  const argNorm = normalizeIdentifier(argName);
  const exact = fields.find((f) => normalizeIdentifier(f.name) === argNorm);
  return exact?.name;
}

function extractRouteParamNames(route: string | undefined): string[] {
  if (!route) return [];
  const params: string[] = [];
  const re = /:([a-zA-Z0-9_]+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(route)) !== null) {
    if (match[1]) params.push(match[1]);
  }
  return params;
}

/**
 * Ensures every `db_operation` step on an endpoint resolves its target `entity`,
 * matches an available DB operation (`functionRef` + `operationId`), auto-maps any
 * missing `inputBindings`, and ensures referenced request schema fields exist.
 */
export function enrichEndpointDbOperationSteps<T extends EndpointDataForBinding>(
  endpointData: T,
  nodes: readonly NodeLike[],
): T {
  const rawSteps = Array.isArray(endpointData.pipelineSteps)
    ? endpointData.pipelineSteps
    : [];
  if (rawSteps.length === 0) return endpointData;

  const pathParams: ParamFieldLike[] = [...(endpointData.pathParams || [])];
  const queryParams: ParamFieldLike[] = [...(endpointData.queryParams || [])];
  const requestBodyFields: ParamFieldLike[] = [
    ...(endpointData.requestBody?.fields || []),
  ];
  const method = String(endpointData.type || "GET").toUpperCase();
  const routeParamNames = extractRouteParamNames(endpointData.name);
  const hasAuthNode = nodes.some((n) => n.type === "auth");
  const isBodyMethod = method === "POST" || method === "PUT" || method === "PATCH";

  const ensureParamField = (
    list: ParamFieldLike[],
    name: string,
    type = "string",
    required = true,
  ) => {
    const norm = normalizeIdentifier(name);
    if (!list.some((f) => normalizeIdentifier(f.name) === norm)) {
      list.push({
        id: generateCanvasId("param"),
        name,
        type,
        required,
      });
    }
  };

  for (const rp of routeParamNames) {
    ensureParamField(pathParams, rp, "string", true);
  }

  const enrichStepList = (
    stepList: readonly PipelineStepLike[],
    outerPriorSteps: readonly PipelineStepLike[],
  ): PipelineStepLike[] => {
    const priorSteps: PipelineStepLike[] = [...outerPriorSteps];
    const nextSteps: PipelineStepLike[] = [];

    for (const rawStep of stepList) {
      let stepToProcess: PipelineStepLike = rawStep;

      if (rawStep.type !== "db_operation") {
        for (const b of rawStep.inputBindings || []) {
          const field = b.source?.field?.trim();
          if (!field) continue;
          if (b.source.kind === "req_body") ensureParamField(requestBodyFields, field);
          else if (b.source.kind === "req_params") ensureParamField(pathParams, field);
          else if (b.source.kind === "req_query") ensureParamField(queryParams, field, "string", false);
        }
      } else {
        const { entity, databaseId } = resolveDbOperationTargetEntity(rawStep, nodes);
        const existingBindings = (rawStep.inputBindings || []).filter((b) =>
          isBindingConfigured(b),
        );

        for (const b of existingBindings) {
          const field = b.source?.field?.trim();
          if (!field) continue;
          if (b.source.kind === "req_body") ensureParamField(requestBodyFields, field);
          else if (b.source.kind === "req_params") ensureParamField(pathParams, field);
          else if (b.source.kind === "req_query") ensureParamField(queryParams, field, "string", false);
        }

        if (!entity) {
          stepToProcess = {
            ...rawStep,
            ...(databaseId ? { databaseId } : {}),
            inputBindings: existingBindings,
          };
        } else {
          const resolvedOp = resolveDbOperationForEntity(rawStep, entity);
          const expectedArgs = resolvedOp
            ? resolvedOp.args
            : getExpectedDbArgs(rawStep, entity);
          const tableName = toTableName(
            String(entity.data?.tableName || entity.data?.label || "table"),
          );

          const hasPriorAuthVerify = priorSteps.find(
            (s) => s.type === "auth_verify" && s.enabled !== false && s.id,
          );
          const opLower = (
            resolvedOp?.name ||
            rawStep.operationId ||
            rawStep.functionRef?.name ||
            rawStep.name ||
            ""
          ).toLowerCase();
          const isCreateOp =
            resolvedOp?.kind === "create" ||
            resolvedOp?.kind === "upsert" ||
            opLower.includes("create") ||
            opLower.includes("insert") ||
            opLower.includes("upsert");
          const hasAnyNotNullArg = expectedArgs.some((a) => a.required);

          const mappedBindings: StepInputBindingLike[] = [...existingBindings];
          const isArgMapped = (argName: string) =>
            mappedBindings.some(
              (b) => normalizeIdentifier(b.argName) === normalizeIdentifier(argName),
            );

          for (const arg of expectedArgs) {
            if (isArgMapped(arg.name)) continue;

            const paramMatch =
              findMatchingParamName(arg.name, pathParams) ||
              (normalizeIdentifier(arg.name) === "id" && pathParams.length === 1
                ? pathParams[0]?.name
                : undefined);
            if (paramMatch) {
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "req_params", field: paramMatch },
              });
              continue;
            }

            const queryMatch = findMatchingParamName(arg.name, queryParams);
            if (queryMatch) {
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "req_query", field: queryMatch },
              });
              continue;
            }

            if (hasPriorAuthVerify?.id) {
              if (isUserIdentityField(arg.name)) {
                mappedBindings.push({
                  argName: arg.name,
                  source: {
                    kind: "step_output",
                    stepId: hasPriorAuthVerify.id,
                    field: "userId",
                  },
                });
                continue;
              }
              if (isOrgIdentityField(arg.name)) {
                mappedBindings.push({
                  argName: arg.name,
                  source: {
                    kind: "step_output",
                    stepId: hasPriorAuthVerify.id,
                    field: "orgId",
                  },
                });
                continue;
              }
            }

            const bodyMatch = findMatchingParamName(arg.name, requestBodyFields);
            if (bodyMatch) {
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "req_body", field: bodyMatch },
              });
              continue;
            }

            let matchedPriorOutput: { stepId: string; field: string } | undefined;
            const argNormForPrior = normalizeIdentifier(arg.name);
            for (let i = priorSteps.length - 1; i >= 0; i--) {
              const p = priorSteps[i]!;
              if (p.enabled === false || !p.id) continue;
              const declared = getPriorStepDeclaredOutputPaths(
                p as unknown as PipelineStepDraft,
                nodes,
              );
              const matchedField = declared.paths.find(
                (dp) => normalizeIdentifier(dp.path) === argNormForPrior,
              );
              if (matchedField) {
                matchedPriorOutput = { stepId: p.id, field: matchedField.path };
                break;
              }
            }
            if (matchedPriorOutput) {
              mappedBindings.push({
                argName: arg.name,
                source: {
                  kind: "step_output",
                  stepId: matchedPriorOutput.stepId,
                  field: matchedPriorOutput.field,
                },
              });
              continue;
            }

            if ((endpointData.requireAuth || hasAuthNode) && isUserIdentityField(arg.name)) {
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "auth", field: "userId" },
              });
              continue;
            }
            if ((endpointData.requireAuth || hasAuthNode) && isOrgIdentityField(arg.name)) {
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "auth", field: "orgId" },
              });
              continue;
            }

            const mustBind =
              arg.required || (isCreateOp && !hasAnyNotNullArg && mappedBindings.length === 0);
            if (!mustBind) continue;

            const fieldName = toVarName(arg.name) || arg.name;
            if (isBodyMethod) {
              ensureParamField(requestBodyFields, fieldName, arg.type, true);
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "req_body", field: fieldName },
              });
            } else {
              ensureParamField(queryParams, fieldName, arg.type, true);
              mappedBindings.push({
                argName: arg.name,
                source: { kind: "req_query", field: fieldName },
              });
            }
          }

          stepToProcess = {
            ...rawStep,
            tableNodeId: entity.id,
            ...(databaseId ? { databaseId } : {}),
            ...(resolvedOp
              ? {
                  operationId: resolvedOp.id,
                  functionRef: rawStep.functionRef?.name
                    ? {
                        ...rawStep.functionRef,
                        importPath: resolveDbHelperImportPath(
                          tableName,
                          rawStep.functionRef.importPath,
                        ),
                      }
                    : {
                        name: resolvedOp.name,
                        importPath: resolveDbHelperImportPath(tableName),
                        signature: resolvedOp.signature,
                        returnIsArray: resolvedOp.returnIsArray,
                      },
                }
              : {}),
            inputBindings: mappedBindings,
          };
        }
      }

      const childOuter = [...priorSteps, stepToProcess];
      const enrichedChildren: PipelineStepLike = { ...stepToProcess };
      if (Array.isArray(stepToProcess.thenSteps)) {
        enrichedChildren.thenSteps = enrichStepList(
          stepToProcess.thenSteps as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.elseSteps)) {
        enrichedChildren.elseSteps = enrichStepList(
          stepToProcess.elseSteps as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.trySteps)) {
        enrichedChildren.trySteps = enrichStepList(
          stepToProcess.trySteps as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.catchSteps)) {
        enrichedChildren.catchSteps = enrichStepList(
          stepToProcess.catchSteps as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.loopBody)) {
        enrichedChildren.loopBody = enrichStepList(
          stepToProcess.loopBody as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.cacheMissSteps)) {
        enrichedChildren.cacheMissSteps = enrichStepList(
          stepToProcess.cacheMissSteps as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.switchDefault)) {
        enrichedChildren.switchDefault = enrichStepList(
          stepToProcess.switchDefault as PipelineStepLike[],
          childOuter,
        );
      }
      if (Array.isArray(stepToProcess.switchCases)) {
        enrichedChildren.switchCases = (
          stepToProcess.switchCases as Array<{
            steps?: PipelineStepLike[];
            [k: string]: unknown;
          }>
        ).map((c) => ({
          ...c,
          steps: Array.isArray(c?.steps)
            ? enrichStepList(c.steps, childOuter)
            : c?.steps,
        }));
      }
      if (Array.isArray(stepToProcess.parallelBranches)) {
        enrichedChildren.parallelBranches = (
          stepToProcess.parallelBranches as Array<{
            steps?: PipelineStepLike[];
            [k: string]: unknown;
          }>
        ).map((b) => ({
          ...b,
          steps: Array.isArray(b?.steps)
            ? enrichStepList(b.steps, childOuter)
            : b?.steps,
        }));
      }

      priorSteps.push(enrichedChildren);
      nextSteps.push(enrichedChildren);
    }

    return nextSteps;
  };

  const nextSteps = enrichStepList(rawSteps, []);

  return {
    ...endpointData,
    pathParams,
    queryParams,
    requestBody: {
      ...(endpointData.requestBody || { id: generateCanvasId("req") }),
      fields: requestBodyFields,
    },
    pipelineSteps: nextSteps,
  };
}

/**
 * Finds missing required argument names (or unknown operation) for a `db_operation` step.
 */
export function findUnmappedDbOperationArgs(
  step: PipelineStepDraft | PipelineStepLike,
  nodes: readonly NodeLike[],
): string[] {
  const { entity } = resolveDbOperationTargetEntity(step, nodes);
  if (!entity) return ["tableNodeId"];

  const opRaw = (
    step.operationId ||
    step.functionRef?.name ||
    step.name ||
    ""
  ).trim();
  if (!opRaw) return ["operationId"];

  const resolvedOp = resolveDbOperationForEntity(step, entity);
  const opLower = (resolvedOp?.name || opRaw).toLowerCase();

  if (resolvedOp?.kind === "findAll" || (opLower.includes("findall") && !opLower.includes("by"))) {
    return [];
  }

  const bindings = step.inputBindings || [];
  const unconfiguredArgNames = bindings
    .filter((b) => {
      const lower = (b.argName || "").toLowerCase();
      if (lower === "limit" || lower === "offset") return false;
      return !isBindingConfigured(b);
    })
    .map((b) => b.argName)
    .filter(Boolean);

  const expectedArgs = getExpectedDbArgs(step, entity);
  const missing: string[] = [...unconfiguredArgNames];

  const isCreateOp =
    resolvedOp?.kind === "create" ||
    resolvedOp?.kind === "upsert" ||
    opLower.includes("create") ||
    opLower.includes("insert") ||
    opLower.includes("upsert");
  const requiredArgs = expectedArgs.filter((a) => a.required);

  if (requiredArgs.length > 0) {
    for (const reqArg of requiredArgs) {
      const bound = bindings.find(
        (b) =>
          normalizeIdentifier(b.argName) === normalizeIdentifier(reqArg.name) &&
          isBindingConfigured(b),
      );
      if (!bound && !missing.includes(reqArg.name)) {
        missing.push(reqArg.name);
      }
    }
  } else if (isCreateOp && expectedArgs.length > 0 && bindings.length === 0) {
    missing.push(...expectedArgs.map((a) => a.name));
  }

  return missing;
}
