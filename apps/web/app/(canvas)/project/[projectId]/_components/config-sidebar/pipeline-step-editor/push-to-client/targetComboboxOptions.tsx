"use client";

import React from "react";
import { Globe, LayoutTemplate, Server } from "lucide-react";
import type { ServerTargetOption } from "@workspace/canvas";
import type { StepComboboxOption } from "../StepCombobox";
import type { LayoutTargetOption, PageTargetOption } from "../reference-connections/pageRefLayoutUtils";

export function buildTargetClientComboboxOptions({
  pages,
  layouts,
  servers,
  includeDefaultOption = false,
}: {
  pages: PageTargetOption[];
  layouts: LayoutTargetOption[];
  servers: ServerTargetOption[];
  includeDefaultOption?: boolean;
}): StepComboboxOption[] {
  const opts: StepComboboxOption[] = [];

  if (includeDefaultOption) {
    opts.push({
      value: "__default__",
      label: "Step Default Target",
      keywords: "default reset clear",
    });
  }

  for (const p of pages) {
    opts.push({
      value: p.id,
      label: p.label,
      group: "Pages",
      icon: <Globe size={11} className="text-indigo-400" />,
      badge: p.isRoot ? (
        <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-mono">
          / (Root)
        </span>
      ) : undefined,
      description: p.routePath !== p.label ? p.routePath : undefined,
      keywords: `page ${p.routePath} ${p.isRoot ? "root" : ""}`,
    });
  }

  for (const l of layouts) {
    opts.push({
      value: l.id,
      label: l.label,
      group: "Layouts (Persistent Stream)",
      icon: <LayoutTemplate size={11} className="text-purple-400" />,
      description: l.routePath,
      keywords: `layout persistent stream ${l.routePath} ${l.webAppName || ""}`,
    });
  }

  for (const s of servers) {
    opts.push({
      value: `server:${s.id}`,
      label: s.label,
      group: "Servers",
      icon: <Server size={11} className="text-emerald-400" />,
      badge: (
        <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono shrink-0">
          {s.typeLabel}
        </span>
      ),
      keywords: `server ${s.typeLabel} ${s.nodeType} ${s.baseUrl || ""} ${s.port || ""}`,
    });
  }

  return opts;
}
