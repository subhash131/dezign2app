"use client";

import React, { useEffect, useId, useState } from "react";
import { useTheme } from "next-themes";

interface MermaidDiagramProps {
  chart: string;
}

export function MermaidDiagram({ chart }: MermaidDiagramProps) {
  const rawId = useId();
  const safeId = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { resolvedTheme } = useTheme();
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const trimmed = chart.trim();
    if (!trimmed) {
      setSvg(null);
      return;
    }

    const renderDiagram = async () => {
      const renderId = `${safeId}-${Date.now()}`;
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "loose",
          suppressErrorRendering: true,
          theme: resolvedTheme === "dark" ? "dark" : "default",
          sequence: {
            useMaxWidth: true,
            diagramMarginX: 12,
            diagramMarginY: 12,
            actorMargin: 36,
            messageMargin: 28,
          },
        });

        await mermaid.parse(trimmed);
        const { svg: renderedSvg } = await mermaid.render(renderId, trimmed);
        if (!cancelled) {
          setSvg(renderedSvg);
        }
      } catch {
        // Clean up any detached error container Mermaid may have created
        document.getElementById(`d${renderId}`)?.remove();
        // Ignore parse errors during streaming or invalid syntax; fallback shows raw code
        if (!cancelled) {
          setSvg(null);
        }
      }
    };

    void renderDiagram();

    return () => {
      cancelled = true;
    };
  }, [chart, resolvedTheme, safeId]);

  if (!svg) {
    return (
      <pre className="my-2 overflow-x-auto rounded-lg border border-sidebar-border bg-sidebar-accent/60 p-2.5 text-[11px] leading-relaxed">
        <code>{chart}</code>
      </pre>
    );
  }

  return (
    <div
      className="my-2 overflow-x-auto rounded-lg border border-sidebar-border bg-background/80 p-3 [&_svg]:mx-auto [&_svg]:max-w-full [&_svg]:h-auto"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
