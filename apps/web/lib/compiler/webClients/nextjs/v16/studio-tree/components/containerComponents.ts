import { StudioComponentNode } from "@workspace/canvas";
import { ComponentSharedAttrs, StudioJsxContext } from "../uiContext";

export function renderContainerComponentJsx(
  item: StudioComponentNode,
  depth: number,
  attrs: ComponentSharedAttrs,
  ctx: StudioJsxContext,
): string | null {
  const { safeId, labelText, labelJsx, valExpr, setterVar, hasAction, clickAttr, submitNeedsDomEvent } = attrs;
  const itemType = item.componentType;

  switch (itemType) {
    case "card":
    case "form": {
      const hasFooter = Boolean(item.slots?.footer && item.slots.footer.children.length > 0);
      const headerSlotJsx = item.slots?.header?.children.length
        ? ctx.renderSlotChildrenJsx(item, "header", depth + 1)
        : "";
      const cardSizeProp =
        itemType === "card" && item.propMappings?.cardSize === "sm" ? ' size="sm"' : "";
      ctx.addShadcnImport("@workspace/ui/components/card", [
        "Card",
        "CardContent",
        "CardHeader",
        ...(headerSlotJsx ? [] : ["CardTitle", "CardDescription"]),
        ...(hasFooter ? ["CardFooter"] : []),
      ]);
      const titleBody = ctx.renderTextSlotContent(item, "title", labelText);
      const descBody = ctx.renderTextSlotContent(item, "description", item.description || "");
      const descLine = descBody ? `<CardDescription>${descBody}</CardDescription>` : "";
      const headerInner = headerSlotJsx || `<CardTitle>${titleBody}</CardTitle>${descLine}`;
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const footerSlot = hasFooter ? ctx.renderSlotChildrenJsx(item, "footer", depth + 1) : "";
      const bodyContent = contentSlot
        ? contentSlot
        : valExpr
          ? `<div className="text-lg font-semibold">{String(${valExpr} ?? "")}</div>`
          : `<div className="text-xs text-muted-foreground">${labelText}</div>`;
      const footerBlock = footerSlot ? `<CardFooter>${footerSlot}</CardFooter>` : "";
      const cardInner = `<Card${cardSizeProp} className="w-full"><CardHeader>${headerInner}</CardHeader><CardContent>${bodyContent}</CardContent>${footerBlock}</Card>`;
      if (itemType === "form" && hasAction && ctx.needsController) {
        return `<form onSubmit={(e) => { e.preventDefault(); void ctrl.actions.on_${safeId}${submitNeedsDomEvent ? "_event(e)" : "()"}; }} className="w-full">${cardInner}</form>`;
      }
      return cardInner;
    }
    case "card-header": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        ctx.addShadcnImport("@workspace/ui/components/card", ["CardHeader"]);
        return `<CardHeader>${contentSlot}</CardHeader>`;
      }
      const titleBody = ctx.renderTextSlotContent(item, "title", labelText || "Card Title");
      const descBody = ctx.renderTextSlotContent(item, "description", "");
      ctx.addShadcnImport("@workspace/ui/components/card", [
        "CardHeader",
        "CardTitle",
        ...(descBody ? ["CardDescription"] : []),
      ]);
      return `<CardHeader><CardTitle>${titleBody}</CardTitle>${descBody ? `<CardDescription>${descBody}</CardDescription>` : ""}</CardHeader>`;
    }
    case "card-title": {
      ctx.addShadcnImport("@workspace/ui/components/card", ["CardTitle"]);
      const titleBody = ctx.renderTextSlotContent(item, "text", labelText || "Card Title");
      return `<CardTitle>${titleBody}</CardTitle>`;
    }
    case "card-description": {
      ctx.addShadcnImport("@workspace/ui/components/card", ["CardDescription"]);
      const descBody = ctx.renderTextSlotContent(item, "text", labelText || "Card Description");
      return `<CardDescription>${descBody}</CardDescription>`;
    }
    case "card-action": {
      ctx.addShadcnImport("@workspace/ui/components/card", ["CardAction"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return contentSlot ? `<CardAction>${contentSlot}</CardAction>` : "<CardAction />";
    }
    case "card-content": {
      ctx.addShadcnImport("@workspace/ui/components/card", ["CardContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<CardContent>${contentSlot}</CardContent>`;
      }
      const contentBody = ctx.renderTextSlotContent(item, "text", labelText || "Card Content");
      return `<CardContent><p>${contentBody}</p></CardContent>`;
    }
    case "card-footer": {
      ctx.addShadcnImport("@workspace/ui/components/card", ["CardFooter"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<CardFooter>${contentSlot}</CardFooter>`;
      }
      const footerBody = ctx.renderTextSlotContent(item, "text", labelText || "Card Footer");
      return `<CardFooter><p>${footerBody}</p></CardFooter>`;
    }
    case "tabs": {
      const hasComposableList = Boolean(item.slots?.list?.children.length);
      const hasComposableContent = Boolean(
        item.slots?.content?.children.some(
          (c) => c.nodeType === "component" && c.componentType === "tabs-content",
        ),
      );
      const orientationProp =
        item.propMappings?.orientation === "vertical" ? ' orientation="vertical"' : "";
      if (hasComposableList || hasComposableContent) {
        ctx.addShadcnImport("@workspace/ui/components/tabs", ["Tabs"]);
        const defaultTab =
          item.propMappings?.defaultValue ||
          item.expandableConfig?.defaultActiveTabId ||
          "tab-1";
        const valProps =
          valExpr && setterVar
            ? ` value={String(${valExpr} || ${JSON.stringify(defaultTab)})} onValueChange={(v) => ${setterVar}(v)}`
            : ` defaultValue=${JSON.stringify(defaultTab)}`;
        const listJsx = ctx.renderSlotChildrenJsx(item, "list", depth + 1);
        const contentJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Tabs${valProps}${orientationProp} className="w-full">${listJsx}${contentJsx}</Tabs>`;
      }

      ctx.addShadcnImport("@workspace/ui/components/tabs", [
        "Tabs",
        "TabsContent",
        "TabsList",
        "TabsTrigger",
      ]);
      const tabItems = item.expandableConfig?.items || [
        { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
        { id: "tab-2", label: "Details", content: "Details content", elements: [] },
      ];
      const defaultTab = item.expandableConfig?.defaultActiveTabId || tabItems[0]?.id || "tab-1";
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} || ${JSON.stringify(defaultTab)})} onValueChange={(v) => ${setterVar}(v)}`
          : ` defaultValue=${JSON.stringify(defaultTab)}`;
      const triggers = tabItems
        .map(
          (t) =>
            `<TabsTrigger key=${JSON.stringify(t.id)} value=${JSON.stringify(t.id)}>${t.label}</TabsTrigger>`,
        )
        .join("");
      const contents = tabItems
        .map((t) => {
          const slotJsx = ctx.renderSlotChildrenJsx(item, t.id, depth + 1);
          return `<TabsContent key=${JSON.stringify(t.id)} value=${JSON.stringify(t.id)} className="p-3 border rounded-md mt-2">${slotJsx || t.content || t.label}</TabsContent>`;
        })
        .join("");
      return `<Tabs${valProps}${orientationProp} className="w-full"><TabsList>${triggers}</TabsList>${contents}</Tabs>`;
    }
    case "tabs-list": {
      ctx.addShadcnImport("@workspace/ui/components/tabs", ["TabsList"]);
      const variantProp =
        item.propMappings?.variant === "line" || item.variant === "line"
          ? ' variant="line"'
          : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TabsList${variantProp}>${contentSlot}</TabsList>`;
    }
    case "tabs-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/tabs", ["TabsTrigger"]);
      const val = item.propMappings?.value || item.id;
      const disabledProp = item.propMappings?.disabled ? " disabled" : "";
      return `<TabsTrigger value=${JSON.stringify(val)}${disabledProp}>${labelJsx}</TabsTrigger>`;
    }
    case "tabs-content": {
      ctx.addShadcnImport("@workspace/ui/components/tabs", ["TabsContent"]);
      const val = item.propMappings?.value || "tab-1";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TabsContent value=${JSON.stringify(val)}>${contentSlot || labelJsx}</TabsContent>`;
    }
    case "accordion": {
      ctx.addShadcnImport("@workspace/ui/components/accordion", ["Accordion"]);
      const hasComposableItems = Boolean(
        item.slots?.content?.children.some(
          (c) => c.nodeType === "component" && c.componentType === "accordion-item",
        ),
      );
      const selectionMode =
        item.propMappings?.selectionMode === "multiple" ? "multiple" : "single";
      const collapsibleProp =
        selectionMode === "single" && item.propMappings?.collapsible !== false
          ? " collapsible"
          : "";
      const defaultVal =
        typeof item.propMappings?.defaultValue === "string" &&
        item.propMappings.defaultValue.trim()
          ? item.propMappings.defaultValue.trim()
          : undefined;
      const defaultValProp = defaultVal
        ? selectionMode === "multiple"
          ? ` defaultValue={${JSON.stringify([defaultVal])}}`
          : ` defaultValue=${JSON.stringify(defaultVal)}`
        : "";
      if (hasComposableItems) {
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Accordion type=${JSON.stringify(selectionMode)}${collapsibleProp}${defaultValProp} className="w-full">${contentSlot}</Accordion>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/accordion", [
        "AccordionContent",
        "AccordionItem",
        "AccordionTrigger",
      ]);
      const accItems = item.expandableConfig?.items || [
        { id: "acc-1", label: "Section 1", content: "Expandable content 1", elements: [] },
      ];
      const itemsJsx = accItems
        .map((a) => {
          const slotJsx = ctx.renderSlotChildrenJsx(item, a.id, depth + 1);
          return `<AccordionItem key=${JSON.stringify(a.id)} value=${JSON.stringify(a.id)}><AccordionTrigger>${a.label}</AccordionTrigger><AccordionContent>${slotJsx || a.content || a.label}</AccordionContent></AccordionItem>`;
        })
        .join("");
      return `<Accordion type=${JSON.stringify(selectionMode)}${collapsibleProp}${defaultValProp} className="w-full">${itemsJsx}</Accordion>`;
    }
    case "accordion-item": {
      ctx.addShadcnImport("@workspace/ui/components/accordion", ["AccordionItem"]);
      const val = item.propMappings?.value || item.id;
      const disabledProp = item.propMappings?.disabled ? " disabled" : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AccordionItem value=${JSON.stringify(val)}${disabledProp}>${contentSlot}</AccordionItem>`;
    }
    case "accordion-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/accordion", ["AccordionTrigger"]);
      return `<AccordionTrigger>${labelJsx}</AccordionTrigger>`;
    }
    case "accordion-content": {
      ctx.addShadcnImport("@workspace/ui/components/accordion", ["AccordionContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AccordionContent>${contentSlot || labelJsx}</AccordionContent>`;
    }
    case "collapsible": {
      const hasComposableParts = Boolean(
        item.slots?.content?.children.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "collapsible-trigger" ||
              c.componentType === "collapsible-content"),
        ),
      );
      if (hasComposableParts) {
        ctx.addShadcnImport("@workspace/ui/components/collapsible", ["Collapsible"]);
        const defaultOpenProp = item.propMappings?.defaultOpen === false ? "" : " defaultOpen";
        const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Collapsible${defaultOpenProp} className="w-full">${slotJsx}</Collapsible>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/collapsible", [
        "Collapsible",
        "CollapsibleContent",
        "CollapsibleTrigger",
      ]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<Collapsible className="w-full"><CollapsibleTrigger asChild><Button variant="outline" size="sm">${labelJsx}</Button></CollapsibleTrigger><CollapsibleContent className="pt-2">${slotJsx}</CollapsibleContent></Collapsible>`;
    }
    case "collapsible-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/collapsible", ["CollapsibleTrigger"]);
      return `<CollapsibleTrigger className="w-full flex items-center justify-between text-sm font-medium py-1">${labelJsx}</CollapsibleTrigger>`;
    }
    case "collapsible-content": {
      ctx.addShadcnImport("@workspace/ui/components/collapsible", ["CollapsibleContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<CollapsibleContent className="pt-2">${contentSlot || labelJsx}</CollapsibleContent>`;
    }
    case "scroll-area": {
      ctx.addShadcnImport("@workspace/ui/components/scroll-area", ["ScrollArea"]);
      const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ScrollArea className="w-full h-full">${slotJsx}</ScrollArea>`;
    }
    case "resizable-panel-group": {
      ctx.addShadcnImport("@workspace/ui/components/resizable", ["ResizablePanelGroup"]);
      const orientRes = ctx.resolveBindingExpr(item, "orientation");
      const rawOrient =
        orientRes.isStatic && orientRes.staticValue
          ? String(orientRes.staticValue)
          : item.propMappings?.orientation || "horizontal";
      const orientation = rawOrient === "vertical" ? "vertical" : "horizontal";
      const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ResizablePanelGroup direction="${orientation}" className="w-full h-full rounded-lg border">${slotJsx}</ResizablePanelGroup>`;
    }
    case "resizable-panel": {
      ctx.addShadcnImport("@workspace/ui/components/resizable", ["ResizablePanel"]);
      const defaultSize = item.propMappings?.defaultSize;
      const minSize = item.propMappings?.minSize;
      const maxSize = item.propMappings?.maxSize;
      const sizeAttrs = [
        defaultSize !== undefined ? ` defaultSize={${defaultSize}}` : "",
        minSize !== undefined ? ` minSize={${minSize}}` : "",
        maxSize !== undefined ? ` maxSize={${maxSize}}` : "",
      ].join("");
      const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ResizablePanel${sizeAttrs}>${slotJsx || labelJsx}</ResizablePanel>`;
    }
    case "resizable-handle": {
      ctx.addShadcnImport("@workspace/ui/components/resizable", ["ResizableHandle"]);
      const handleRes = ctx.resolveBindingExpr(item, "withHandle");
      const withHandle =
        item.propMappings?.withHandle !== undefined
          ? Boolean(item.propMappings.withHandle)
          : handleRes.isStatic && Boolean(handleRes.staticValue);
      return `<ResizableHandle${withHandle ? " withHandle" : ""} />`;
    }
    case "aspect-ratio": {
      ctx.addShadcnImport("@workspace/ui/components/aspect-ratio", ["AspectRatio"]);
      const ratioRes = ctx.resolveBindingExpr(item, "ratio");
      const ratioStr =
        ratioRes.isStatic && ratioRes.staticValue ? String(ratioRes.staticValue) : "16/9";
      const [w, h] = ratioStr.split("/").map(Number);
      const ratioNum = w && h ? (w / h).toFixed(4) : "1.7778";
      const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AspectRatio ratio={${ratioNum}}>${slotJsx || `<div className="w-full h-full bg-muted rounded-md" />`}</AspectRatio>`;
    }
    case "div": {
      const slotJsx = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<div className="w-full h-full"${clickAttr}>${slotJsx}</div>`;
    }
    default:
      return null;
  }
}
