"use client";

import React from "react";
import { AlertTriangle, Bot, ChevronRight, Database, KeyRound, Lock, ShieldCheck, Zap } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Badge } from "@workspace/ui/components/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible";
import {
  DesignDocCategory,
  isCanonicalBetterAuthEntityName,
  isCanonicalLangGraphEntityName,
  parseSchemaSection,
  SchemaStoreGroup,
  SchemaTableSpec,
} from "./designDocUtils";

interface MarkdownContentProps {
  content: string;
  className?: string;
}

/**
 * Renders design and stage markdown with explicit Tailwind styles so lists,
 * subheadings, tables, and inline code pills remain readable without @tailwindcss/typography.
 */
export function MarkdownContent({ content, className = "" }: MarkdownContentProps) {
  return (
    <div className={`text-[11.5px] leading-relaxed text-sidebar-foreground/90 space-y-1.5 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h3 className="text-xs font-semibold text-sidebar-foreground mt-2.5 first:mt-0 mb-1 pb-0.5 border-b border-sidebar-border/50">
              {children}
            </h3>
          ),
          h2: ({ children }) => (
            <h4 className="text-[11.5px] font-semibold text-sidebar-foreground mt-2.5 first:mt-0 mb-1 pb-0.5 border-b border-sidebar-border/40">
              {children}
            </h4>
          ),
          h3: ({ children }) => (
            <h5 className="text-[11px] font-semibold text-sidebar-foreground/95 mt-2 first:mt-0 mb-1 flex items-center gap-1.5">
              {children}
            </h5>
          ),
          h4: ({ children }) => (
            <h6 className="text-[11px] font-medium text-muted-foreground mt-1.5 first:mt-0 mb-0.5">
              {children}
            </h6>
          ),
          p: ({ children }) => (
            <p className="leading-relaxed mb-1.5 last:mb-0 break-words">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-4 space-y-1 my-1 last:mb-0">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-4 space-y-1 my-1 last:mb-0">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="leading-relaxed pl-0.5 break-words [&>ul]:mt-1 [&>ol]:mt-1">
              {children}
            </li>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-sidebar-foreground">{children}</strong>
          ),
          em: ({ children }) => (
            <em className="italic text-sidebar-foreground/85">{children}</em>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-primary/40 pl-2.5 text-muted-foreground italic my-1.5">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="border-sidebar-border/60 my-2" />,
          pre: ({ children }) => (
            <pre className="rounded-md border border-sidebar-border/70 bg-sidebar/80 p-2 overflow-x-auto font-mono text-[10.5px] leading-relaxed my-1.5">
              {children}
            </pre>
          ),
          code: ({ className: codeClassName, children }) => {
            const isBlock = Boolean(codeClassName && /language-/.test(codeClassName));
            if (isBlock) {
              return <code className="font-mono text-[10.5px]">{children}</code>;
            }
            return (
              <code className="font-mono text-[10.5px] bg-sidebar-accent/90 border border-sidebar-border/60 px-1 py-0.5 rounded text-sidebar-foreground break-words">
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="overflow-x-auto my-1.5 rounded-md border border-sidebar-border/70">
              <table className="w-full border-collapse text-[11px]">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-sidebar-accent/60 text-sidebar-foreground">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-sidebar-border/70 px-2 py-1 text-left font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-t border-sidebar-border/50 px-2 py-1 align-top">
              {children}
            </td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline underline-offset-2 hover:text-primary/80"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function SchemaTableCard({ table }: { table: SchemaTableSpec }) {
  const isFixedAuthTable = isCanonicalBetterAuthEntityName(table.name);
  const isFixedLangGraphTable =
    isCanonicalLangGraphEntityName(table.name) || Boolean(table.isCanonicalLangGraph);
  const isFixedSystemTable = table.isCanonicalAuthOrBilling || isFixedLangGraphTable;
  const countParts: string[] = [];
  if (table.columns.length > 0) {
    countParts.push(
      `${table.columns.length} ${table.columns.length === 1 ? "field" : "fields"}`,
    );
  }
  if (table.indexes.length > 0) {
    countParts.push(
      `${table.indexes.length} ${table.indexes.length === 1 ? "index" : "indexes"}`,
    );
  }

  return (
    <div className="rounded-md border border-sidebar-border/70 bg-sidebar/65 px-2.5 py-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <code className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 truncate">
            {table.name}
          </code>
          {table.category && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 border-sidebar-border/80 bg-sidebar-accent/50 text-muted-foreground font-normal shrink-0"
            >
              {table.category}
            </Badge>
          )}
          {isFixedSystemTable && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-normal gap-0.5 shrink-0"
              title={
                isFixedAuthTable
                  ? "Fixed BetterAuth schema — do not alter or execution will fail"
                  : isFixedLangGraphTable
                    ? "Fixed LangGraph checkpointer schema — do not alter or execution will fail"
                    : "Fixed Creem billing schema — do not alter or execution will fail"
              }
            >
              <Lock className="w-2.5 h-2.5" />
              {isFixedAuthTable
                ? "Fixed · Auth"
                : isFixedLangGraphTable
                  ? "Fixed · LangGraph"
                  : "Fixed · Billing"}
            </Badge>
          )}
        </div>
        {countParts.length > 0 && (
          <span className="text-[9.5px] text-muted-foreground tabular-nums shrink-0">
            {countParts.join(" · ")}
          </span>
        )}
      </div>

      {table.columns.length > 0 ? (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[9.5px] uppercase tracking-wider font-medium text-muted-foreground">
              Fields
            </span>
            {table.columnsSource === "canonical" && (
              <span className="text-[9px] px-1 py-0 rounded bg-sidebar-accent/80 border border-sidebar-border/60 text-muted-foreground">
                canonical
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {table.columns.map((col, i) => (
              <span
                key={`${table.name}-col-${i}-${col.name}`}
                className="inline-flex flex-wrap items-center gap-1 rounded border border-sidebar-border/65 bg-sidebar-accent/35 px-1.5 py-0.5 font-mono text-[10px] leading-tight max-w-full break-all"
              >
                <span className="text-sidebar-foreground font-medium">
                  {col.name}
                </span>
                {col.type && (
                  <span className="text-muted-foreground/85 text-[9.5px]">
                    {col.type}
                  </span>
                )}
                {col.isPrimaryKey && (
                  <span className="text-[8.5px] uppercase tracking-wide px-1 py-0 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 font-sans font-semibold">
                    PK
                  </span>
                )}
                {col.isForeignKey && (
                  <span className="text-[8.5px] px-1 py-0 rounded bg-violet-500/15 text-violet-600 dark:text-violet-300 font-sans font-semibold">
                    {col.references ? `FK→${col.references}` : "FK"}
                  </span>
                )}
                {col.isUnique && !col.isPrimaryKey && (
                  <span className="text-[8.5px] uppercase tracking-wide px-1 py-0 rounded bg-sky-500/15 text-sky-600 dark:text-sky-300 font-sans font-semibold">
                    UQ
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      ) : (
        table.columnsSummary && (
          <div className="text-[10.5px] font-mono text-sidebar-foreground/85 leading-relaxed break-words bg-sidebar-accent/35 rounded px-2 py-1 border border-sidebar-border/40">
            {table.columnsSummary}
          </div>
        )
      )}

      {table.indexes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[9.5px] uppercase tracking-wider font-medium text-muted-foreground mr-0.5">
            Indexes
          </span>
          {table.indexes.map((idx, i) => (
            <span
              key={`${table.name}-idx-${i}-${idx.name}`}
              className="inline-flex flex-wrap items-center gap-1 rounded border border-sidebar-border/75 bg-sidebar-accent/55 px-1.5 py-0.5 font-mono text-[10px] leading-tight max-w-full break-all"
            >
              <span className="text-muted-foreground">{idx.name}</span>
              {idx.columns && (
                <span className="text-sidebar-foreground font-medium">
                  ({idx.columns})
                </span>
              )}
              {idx.isUnique && (
                <span className="text-[9px] uppercase tracking-wide px-1 py-0 rounded bg-sky-500/15 text-sky-600 dark:text-sky-300 font-sans font-semibold">
                  unique
                </span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function StoreHeaderIcon({ group }: { group: SchemaStoreGroup }) {
  if (group.kind === "redis") {
    return <Zap className="w-3 h-3 text-rose-400 shrink-0" />;
  }
  if (/langgraph|checkpointer/i.test(group.title)) {
    return <Bot className="w-3 h-3 text-emerald-400 shrink-0" />;
  }
  if (/auth|billing/i.test(group.title)) {
    return <ShieldCheck className="w-3 h-3 text-sky-400 shrink-0" />;
  }
  return <Database className="w-3 h-3 text-amber-400 shrink-0" />;
}

function FixedSchemaSubgroup({
  title,
  icon,
  warning,
  tables,
  groupId,
  keyPrefix,
  defaultOpen = false,
}: {
  title: string;
  icon: React.ReactNode;
  warning: React.ReactNode;
  tables: SchemaTableSpec[];
  groupId: string;
  keyPrefix: string;
  defaultOpen?: boolean;
}) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      className="rounded-md border border-sidebar-border/75 bg-sidebar/45 overflow-hidden"
    >
      <CollapsibleTrigger className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/50 transition-colors cursor-pointer group text-left">
        <div className="flex items-center gap-1.5 min-w-0">
          <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
          {icon}
          <span className="text-[10.5px] font-semibold text-sidebar-foreground truncate">
            {title}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge
            variant="outline"
            className="text-[9px] px-1.5 py-0 h-4 border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 font-normal gap-0.5 shrink-0"
            title="System schema is fixed and read-only"
          >
            <Lock className="w-2.5 h-2.5" />
            Fixed
          </Badge>
          <Badge
            variant="secondary"
            className="text-[9px] px-1.5 py-0 h-4 tabular-nums shrink-0"
          >
            {tables.length}
          </Badge>
        </div>
      </CollapsibleTrigger>
      <div className="px-2.5 pb-1.5 space-y-1.5 border-t border-sidebar-border/40 pt-1.5">
        <div className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
          <span>{warning}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {tables.map((t) => (
            <code
              key={`${groupId}-${keyPrefix}pill-${t.name}`}
              className="font-mono text-[9.5px] px-1.5 py-0 rounded bg-sidebar-accent/70 border border-sidebar-border/60 text-muted-foreground"
            >
              {t.name}
            </code>
          ))}
        </div>
      </div>
      <CollapsibleContent className="border-t border-sidebar-border/60 p-2 space-y-1.5">
        {tables.map((table, idx) => (
          <SchemaTableCard
            key={`${groupId}-${keyPrefix}-${idx}-${table.name}`}
            table={table}
          />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

function SchemaStoreGroupView({
  group,
  hasSeparateDomainGroup,
}: {
  group: SchemaStoreGroup;
  hasSeparateDomainGroup: boolean;
}) {
  const domainTables = group.tables.filter(
    (t) => !t.isCanonicalAuthOrBilling && !t.isCanonicalLangGraph,
  );
  const authBillingTables = group.tables.filter((t) => t.isCanonicalAuthOrBilling);
  const langGraphTables = group.tables.filter((t) => Boolean(t.isCanonicalLangGraph));

  const shouldCollapseAuthSubgroup =
    (domainTables.length > 0 || langGraphTables.length > 0) &&
    authBillingTables.length >= 4;
  const shouldCollapseLangGraphSubgroup =
    (domainTables.length > 0 || authBillingTables.length > 0) &&
    langGraphTables.length >= 2;

  const shouldCollapseWholeAuthGroup =
    hasSeparateDomainGroup &&
    domainTables.length === 0 &&
    langGraphTables.length === 0 &&
    authBillingTables.length >= 4 &&
    /auth|billing/i.test(group.title);
  const shouldCollapseWholeLangGraphGroup =
    hasSeparateDomainGroup &&
    domainTables.length === 0 &&
    authBillingTables.length === 0 &&
    langGraphTables.length >= 2 &&
    /langgraph|checkpointer/i.test(group.title);

  if (shouldCollapseWholeAuthGroup || shouldCollapseWholeLangGraphGroup) {
    const isLangGraphGroup = shouldCollapseWholeLangGraphGroup;
    return (
      <Collapsible
        defaultOpen={false}
        className="rounded-md border border-sidebar-border/75 bg-sidebar/45 overflow-hidden"
      >
        <CollapsibleTrigger className="w-full px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-sidebar-accent/50 transition-colors cursor-pointer group text-left">
          <div className="flex items-center gap-1.5 min-w-0">
            <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
            {isLangGraphGroup ? (
              <Bot className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="text-[11px] font-semibold text-sidebar-foreground truncate">
              {group.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 font-normal gap-0.5 shrink-0"
              title={
                isLangGraphGroup
                  ? "LangGraph checkpointer schema is fixed and read-only"
                  : "BetterAuth schema is fixed and read-only"
              }
            >
              <Lock className="w-2.5 h-2.5" />
              Fixed
            </Badge>
            <Badge
              variant="secondary"
              className="text-[9.5px] px-1.5 py-0 h-4 tabular-nums shrink-0"
            >
              {group.tables.length} tables
            </Badge>
          </div>
        </CollapsibleTrigger>
        <div className="px-2.5 pb-2 space-y-2 border-t border-sidebar-border/40 pt-1.5">
          <div className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
            <span>
              {isLangGraphGroup ? (
                <>
                  <strong>Do not alter these tables:</strong> LangGraph checkpointer schemas (<code className="font-mono">checkpoints</code>, <code className="font-mono">checkpoint_blobs</code>, <code className="font-mono">checkpoint_writes</code>, <code className="font-mono">checkpoint_migrations</code>) are fixed and read-only. Editing them will cause execution to fail.
                </>
              ) : (
                <>
                  <strong>Do not alter these tables:</strong> Auth schemas are fixed by BetterAuth v1.6 and billing tables (<code className="font-mono">subscription</code>, <code className="font-mono">webhook_event</code>) are fixed by Creem. Editing them will cause execution to fail.
                </>
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {group.tables.map((t) => (
              <code
                key={`${group.id}-pill-${t.name}`}
                className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-sidebar-accent/70 border border-sidebar-border/60 text-sidebar-foreground/90"
              >
                {t.name}
              </code>
            ))}
          </div>
        </div>
        <CollapsibleContent className="border-t border-sidebar-border/60 p-2 space-y-1.5">
          {group.tables.map((table, idx) => (
            <SchemaTableCard key={`${group.id}-t-${idx}-${table.name}`} table={table} />
          ))}
          {group.notes.length > 0 && (
            <MarkdownContent content={group.notes.join("\n")} className="pt-1" />
          )}
        </CollapsibleContent>
      </Collapsible>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-sidebar-border/50">
        <div className="flex items-center gap-1.5 min-w-0">
          <StoreHeaderIcon group={group} />
          <span className="text-[11px] font-semibold text-sidebar-foreground truncate">
            {group.title}
          </span>
        </div>
        {group.tables.length > 0 && (
          <Badge
            variant="outline"
            className="text-[9.5px] px-1.5 py-0 h-4 border-sidebar-border/75 bg-sidebar/60 text-muted-foreground font-normal tabular-nums shrink-0"
          >
            {group.tables.length} {group.tables.length === 1 ? "table" : "tables"}
          </Badge>
        )}
      </div>

      {shouldCollapseAuthSubgroup || shouldCollapseLangGraphSubgroup ? (
        <div className="space-y-2">
          {domainTables.length > 0 && (
            <div className="space-y-1.5">
              {domainTables.map((table, idx) => (
                <SchemaTableCard key={`${group.id}-dom-${idx}-${table.name}`} table={table} />
              ))}
            </div>
          )}

          {!shouldCollapseAuthSubgroup && authBillingTables.length > 0 && (
            <div className="space-y-1.5">
              {authBillingTables.map((table, idx) => (
                <SchemaTableCard key={`${group.id}-authflat-${idx}-${table.name}`} table={table} />
              ))}
            </div>
          )}

          {!shouldCollapseLangGraphSubgroup && langGraphTables.length > 0 && (
            <div className="space-y-1.5">
              {langGraphTables.map((table, idx) => (
                <SchemaTableCard key={`${group.id}-lgflat-${idx}-${table.name}`} table={table} />
              ))}
            </div>
          )}

          {shouldCollapseAuthSubgroup && (
            <FixedSchemaSubgroup
              title="Auth & Billing Tables (BetterAuth / Creem)"
              icon={<KeyRound className="w-3 h-3 text-sky-400 shrink-0" />}
              warning={
                <>
                  <strong>Do not alter these tables:</strong> Auth schemas are fixed by BetterAuth v1.6 and billing tables (<code className="font-mono">subscription</code>, <code className="font-mono">webhook_event</code>) are fixed by Creem. Editing them will cause execution to fail.
                </>
              }
              tables={authBillingTables}
              groupId={group.id}
              keyPrefix="auth"
            />
          )}

          {shouldCollapseLangGraphSubgroup && (
            <FixedSchemaSubgroup
              title="LangGraph Checkpointer Tables (Fixed · Read-only)"
              icon={<Bot className="w-3 h-3 text-emerald-400 shrink-0" />}
              warning={
                <>
                  <strong>Do not alter these tables:</strong> LangGraph checkpointer schemas are fixed and read-only. Editing them will cause execution to fail.
                </>
              }
              tables={langGraphTables}
              groupId={group.id}
              keyPrefix="lg"
            />
          )}
        </div>
      ) : (
        group.tables.length > 0 && (
          <div className="space-y-1.5">
            {group.tables.map((table, idx) => (
              <SchemaTableCard key={`${group.id}-t-${idx}-${table.name}`} table={table} />
            ))}
          </div>
        )
      )}

      {group.notes.length > 0 && (
        <MarkdownContent content={group.notes.join("\n")} className="pt-0.5" />
      )}
    </div>
  );
}

export interface DesignSectionContentProps {
  body: string;
  category: DesignDocCategory;
}

/**
 * Renders an architecture design section cleanly, giving SchemaView tables & indexes
 * structured cards while rendering all other sections with crisp markdown hierarchy.
 */
export function DesignSectionContent({ body, category }: DesignSectionContentProps) {
  if (category === "schema") {
    const groups = parseSchemaSection(body);
    const hasParsedTables = groups.some((g) => g.tables.length > 0);
    if (hasParsedTables) {
      const hasSeparateDomainGroup = groups.some((g) =>
        g.tables.some((t) => !t.isCanonicalAuthOrBilling && !t.isCanonicalLangGraph),
      );
      return (
        <div className="space-y-3">
          {groups.map((group) => (
            <SchemaStoreGroupView
              key={group.id}
              group={group}
              hasSeparateDomainGroup={hasSeparateDomainGroup}
            />
          ))}
        </div>
      );
    }
  }

  return <MarkdownContent content={body} />;
}
