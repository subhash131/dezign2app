import { StudioComponentNode } from "@workspace/canvas";
import { ComponentSharedAttrs, StudioJsxContext } from "../uiContext";

function escapeJsxText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\{/g, "&#123;")
    .replace(/\}/g, "&#125;");
}

export function renderDisplayComponentJsx(
  item: StudioComponentNode,
  depth: number,
  attrs: ComponentSharedAttrs,
  ctx: StudioJsxContext,
): string | null {
  const { safeId, labelText, labelJsx, valExpr, setterVar, hasAction, clickAttr } = attrs;

  switch (item.componentType) {
    case "image": {
      const srcAttr = ctx.renderStringPropAttr(item, "src", "src", item.src || "/placeholder.svg");
      const altAttr = ctx.renderStringPropAttr(item, "alt", "alt", item.alt || labelText);
      return `<img${srcAttr}${altAttr} className="w-full h-full object-cover rounded-md" />`;
    }
    case "badge": {
      ctx.addShadcnImport("@workspace/ui/components/badge", ["Badge"]);
      const badgeBody = ctx.renderTextSlotContent(item, "label", labelText);
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const posRes = ctx.resolveBindingExpr(item, "iconPosition");
      const iconPos =
        posRes.isStatic && posRes.staticValue
          ? String(posRes.staticValue)
          : item.propMappings?.iconPosition || "left";
      const dataIcon = iconPos === "right" ? "inline-end" : "inline-start";
      const loadingRes = ctx.resolveBindingExpr(item, "loading");
      const hasSpinner = Boolean(loadingRes.isStatic && loadingRes.staticValue);
      let adornmentJsx = "";
      if (hasSpinner) {
        ctx.addShadcnImport("@workspace/ui/components/spinner", ["Spinner"]);
        adornmentJsx = `<Spinner data-icon=${JSON.stringify(dataIcon)} />`;
      } else if (iconSym) {
        adornmentJsx = `<${iconSym} data-icon=${JSON.stringify(dataIcon)} />`;
      }
      const innerJsx =
        iconPos === "right" ? `${badgeBody}${adornmentJsx}` : `${adornmentJsx}${badgeBody}`;
      const variant = item.variant || "default";
      const variantProp = variant !== "default" ? ` variant=${JSON.stringify(variant)}` : "";
      const hrefVal = item.href?.trim();
      if (hrefVal) {
        return `<Badge${variantProp} asChild><a href=${JSON.stringify(hrefVal)}>${innerJsx}</a></Badge>`;
      }
      return `<Badge${variantProp}${clickAttr}>${innerJsx}</Badge>`;
    }
    case "icon": {
      const iconSym = ctx.resolveOptionalLucideIconSym(item, "Sparkles")!;
      const sizeRes = ctx.resolveBindingExpr(item, "iconSize");
      const iconSize =
        sizeRes.isStatic && sizeRes.staticValue !== undefined
          ? Number(sizeRes.staticValue) || 20
          : item.propMappings?.iconSize ?? 20;
      const swRes = ctx.resolveBindingExpr(item, "iconStrokeWidth");
      const strokeWidth =
        swRes.isStatic && swRes.staticValue !== undefined
          ? Number(swRes.staticValue) || 2
          : item.propMappings?.iconStrokeWidth ?? 2;
      return `<${iconSym} size={${iconSize}} strokeWidth={${strokeWidth}} className="shrink-0"${clickAttr} />`;
    }
    case "alert": {
      ctx.addShadcnImport("@workspace/ui/components/alert", ["Alert"]);
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const iconJsx = iconSym ? `<${iconSym} />` : "";
      const variantProp =
        item.variant === "destructive" ? ' variant="destructive"' : "";
      const hasComposableAlert = Boolean(
        item.slots?.content?.children.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "alert-title" ||
              c.componentType === "alert-description" ||
              c.componentType === "alert-action"),
        ),
      );
      if (hasComposableAlert) {
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Alert${variantProp}>${iconJsx}${contentSlot}</Alert>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/alert", [
        "AlertDescription",
        "AlertTitle",
      ]);
      const titleBody = ctx.renderTextSlotContent(item, "title", labelText);
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.description || "Alert message",
      );
      return `<Alert${variantProp}>${iconJsx}<AlertTitle>${titleBody}</AlertTitle><AlertDescription>${descBody}</AlertDescription></Alert>`;
    }
    case "alert-title": {
      ctx.addShadcnImport("@workspace/ui/components/alert", ["AlertTitle"]);
      return `<AlertTitle>${labelJsx}</AlertTitle>`;
    }
    case "alert-description": {
      ctx.addShadcnImport("@workspace/ui/components/alert", ["AlertDescription"]);
      return `<AlertDescription>${labelJsx}</AlertDescription>`;
    }
    case "alert-action": {
      ctx.addShadcnImport("@workspace/ui/components/alert", ["AlertAction"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AlertAction>${contentSlot}</AlertAction>`;
    }
    case "avatar": {
      ctx.addShadcnImport("@workspace/ui/components/avatar", [
        "Avatar",
        "AvatarFallback",
        "AvatarImage",
      ]);
      const srcRes = ctx.resolveBindingExpr(item, "src");
      const fallbackBody = ctx.renderTextSlotContent(
        item,
        "fallback",
        labelText.slice(0, 2).toUpperCase(),
      );
      const imgJsx =
        srcRes.isStatic && srcRes.staticValue
          ? `<AvatarImage src={${JSON.stringify(String(srcRes.staticValue))}} alt={${JSON.stringify(labelText)}} />`
          : !srcRes.isStatic && srcRes.expr
            ? `{${srcRes.expr} && <AvatarImage src={String(${srcRes.expr})} alt={${JSON.stringify(labelText)}} />}`
            : "";
      return `<Avatar>${imgJsx}<AvatarFallback>${fallbackBody}</AvatarFallback></Avatar>`;
    }
    case "progress": {
      ctx.addShadcnImport("@workspace/ui/components/progress", ["Progress"]);
      const valExprStr = valExpr ? `Number(${valExpr}) || 0` : "60";
      return `<div className="flex flex-col gap-1 w-full"><span className="text-xs font-medium">${labelJsx}</span><Progress value={${valExprStr}} /></div>`;
    }
    case "skeleton": {
      ctx.addShadcnImport("@workspace/ui/components/skeleton", ["Skeleton"]);
      return `<Skeleton className="w-full h-6" />`;
    }
    case "spinner": {
      ctx.addShadcnImport("@workspace/ui/components/spinner", ["Spinner"]);
      return `<div className="inline-flex items-center gap-2 text-xs"><Spinner /><span>${labelJsx}</span></div>`;
    }
    case "kbd": {
      ctx.addShadcnImport("@workspace/ui/components/kbd", ["Kbd"]);
      return `<Kbd>${labelJsx}</Kbd>`;
    }
    case "empty": {
      ctx.addShadcnImport("@workspace/ui/components/empty", [
        "Empty",
        "EmptyContent",
        "EmptyDescription",
        "EmptyHeader",
        "EmptyTitle",
      ]);
      const titleBody = ctx.renderTextSlotContent(item, "title", "No items yet");
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        "Create your first record to get started.",
      );
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const iconJsx = iconSym
        ? `<div className="mb-1 flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground"><${iconSym} className="size-4" /></div>`
        : "";
      const actionsJsx = ctx.renderSlotChildrenJsx(item, "actions", depth + 1);
      return `<Empty><EmptyHeader>${iconJsx}<EmptyTitle>${titleBody}</EmptyTitle><EmptyDescription>${descBody}</EmptyDescription></EmptyHeader>${actionsJsx ? `<EmptyContent>${actionsJsx}</EmptyContent>` : ""}</Empty>`;
    }
    case "separator": {
      ctx.addShadcnImport("@workspace/ui/components/separator", ["Separator"]);
      const orientRes = ctx.resolveBindingExpr(item, "orientation");
      const isStaticVertical =
        orientRes.isStatic &&
        (orientRes.staticValue === "vertical" || item.propMappings?.orientation === "vertical");
      const orientAttr =
        !orientRes.isStatic && orientRes.expr
          ? ` orientation={${orientRes.expr} === "vertical" ? "vertical" : "horizontal"}`
          : isStaticVertical
            ? ` orientation="vertical"`
            : "";
      const decRes = ctx.resolveBindingExpr(item, "decorative");
      const decAttr =
        !decRes.isStatic && decRes.expr
          ? ` decorative={Boolean(${decRes.expr})}`
          : decRes.staticValue === false
            ? ` decorative={false}`
            : "";
      const cls = isStaticVertical ? "mx-2" : "my-2";
      return `<Separator${orientAttr}${decAttr} className="${cls}" />`;
    }
    case "text": {
      const textBody = ctx.renderTextSlotContent(item, "text", labelText);
      const hasExplicitFontSize = Boolean(
        item.style?.fontSize ||
          item.responsive?.tablet?.fontSize ||
          item.responsive?.mobile?.fontSize,
      );
      const hasExplicitFontWeight = Boolean(item.style?.fontWeight);
      const hasExplicitColor = Boolean(item.style?.textColor);
      const clsParts =
        item.variant === "heading"
          ? [
              !hasExplicitFontSize ? "text-xl" : "",
              !hasExplicitFontWeight ? "font-bold" : "",
              "tracking-tight",
            ]
          : item.variant === "muted"
            ? [
                !hasExplicitFontSize ? "text-sm" : "",
                !hasExplicitColor ? "text-muted-foreground" : "",
              ]
            : [!hasExplicitFontSize ? "text-sm" : ""];
      const cls = clsParts.filter(Boolean).join(" ");
      return cls ? `<div className="${cls}">${textBody}</div>` : `<div>${textBody}</div>`;
    }
    case "table": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        ctx.addShadcnImport("@workspace/ui/components/table", ["Table"]);
        return `<div className="rounded-md border overflow-auto w-full"><Table>${contentSlot}</Table></div>`;
      }
      const caption = ctx.renderTextSlotContent(
        item,
        "tableCaption",
        item.propMappings?.tableCaption || "",
      );
      const footerLabel = ctx.renderTextSlotContent(
        item,
        "tableFooterLabel",
        item.propMappings?.tableFooterLabel || "",
      );
      const footerValue = ctx.renderTextSlotContent(
        item,
        "tableFooterValue",
        item.propMappings?.tableFooterValue || "",
      );
      const hasFooter = Boolean(footerLabel || footerValue);
      const tableImports = [
        "Table",
        "TableBody",
        "TableCell",
        "TableHead",
        "TableHeader",
        "TableRow",
      ];
      if (caption) tableImports.push("TableCaption");
      if (hasFooter) tableImports.push("TableFooter");
      ctx.addShadcnImport("@workspace/ui/components/table", tableImports);
      const rowsRes = ctx.resolveBindingExpr(item, "rows");
      const rowsTarget = rowsRes.expr || valExpr;
      const rowsExpr = rowsTarget ? `(Array.isArray(${rowsTarget}) ? ${rowsTarget} : [])` : "[]";
      const cols =
        item.collectionConfig?.columns && item.collectionConfig.columns.length > 0
          ? item.collectionConfig.columns
          : [{ id: "col-1", header: labelText, accessorPath: "name", cellKind: "text" as const }];
      const emptyText = ctx.renderTextSlotContent(
        item,
        "emptyText",
        item.collectionConfig?.emptyText || "No records",
      );
      ctx.needsReadFieldHelper = true;
      const headCells = cols
        .map((c) => `<TableHead key=${JSON.stringify(c.id)}>${c.header}</TableHead>`)
        .join("");
      const bodyCells = cols
        .map((c) => {
          const valRead = `readStudioField(row, ${JSON.stringify(c.accessorPath)})`;
          if (c.cellKind === "badge") {
            ctx.addShadcnImport("@workspace/ui/components/badge", ["Badge"]);
            return `<TableCell key=${JSON.stringify(c.id)}><Badge variant="secondary">{String(${valRead} ?? "")}</Badge></TableCell>`;
          }
          return `<TableCell key=${JSON.stringify(c.id)} className="text-xs">{String(${valRead} ?? "")}</TableCell>`;
        })
        .join("");
      const captionJsx = caption ? `<TableCaption>${caption}</TableCaption>` : "";
      const footerJsx = hasFooter
        ? `<TableFooter><TableRow><TableCell colSpan={${Math.max(1, cols.length - 1)}}>${footerLabel}</TableCell>${cols.length > 1 ? `<TableCell className="text-right">${footerValue}</TableCell>` : ""}</TableRow></TableFooter>`
        : "";
      return `<div className="rounded-md border overflow-auto w-full"><Table>${captionJsx}<TableHeader><TableRow>${headCells}</TableRow></TableHeader><TableBody>{${rowsExpr}.length === 0 ? (<TableRow><TableCell colSpan={${cols.length}} className="text-center text-xs text-muted-foreground py-6">${emptyText}</TableCell></TableRow>) : ${rowsExpr}.map((row: unknown, idx: number) => (<TableRow key={idx}>${bodyCells}</TableRow>))}</TableBody>${footerJsx}</Table></div>`;
    }
    case "table-header": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableHeader"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TableHeader>${contentSlot}</TableHeader>`;
    }
    case "table-body": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableBody"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const rowsRes = ctx.resolveBindingExpr(item, "rows");
      const rowsTarget = rowsRes.expr || valExpr;
      if (rowsTarget) {
        const rowsExpr = `(Array.isArray(${rowsTarget}) ? ${rowsTarget} : [])`;
        return `<TableBody>{${rowsExpr}.map((row: unknown, idx: number) => (<React.Fragment key={idx}>${contentSlot}</React.Fragment>))}</TableBody>`;
      }
      return `<TableBody>${contentSlot}</TableBody>`;
    }
    case "table-footer": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableFooter"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TableFooter>${contentSlot}</TableFooter>`;
    }
    case "table-row": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableRow"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TableRow${clickAttr}>${contentSlot}</TableRow>`;
    }
    case "table-head": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableHead"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TableHead>${contentSlot || labelJsx}</TableHead>`;
    }
    case "table-cell": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableCell"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TableCell>${contentSlot || labelJsx}</TableCell>`;
    }
    case "table-caption": {
      ctx.addShadcnImport("@workspace/ui/components/table", ["TableCaption"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TableCaption>${contentSlot || labelJsx}</TableCaption>`;
    }
    case "item": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["Item"]);
      const variant = item.variant;
      const variantProp =
        variant === "outline" || variant === "muted"
          ? ` variant=${JSON.stringify(variant)}`
          : "";
      const size = item.propMappings?.itemSize;
      const sizeProp =
        size === "sm" || size === "xs" ? ` size=${JSON.stringify(size)}` : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<Item${variantProp}${sizeProp}>${contentSlot}</Item>`;
    }
    case "item-group": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemGroup"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ItemGroup>${contentSlot}</ItemGroup>`;
    }
    case "item-separator": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemSeparator"]);
      return `<ItemSeparator />`;
    }
    case "item-media": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemMedia"]);
      const variant = item.variant;
      const variantProp =
        variant === "icon" || variant === "image"
          ? ` variant=${JSON.stringify(variant)}`
          : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const iconSym = !contentSlot ? ctx.resolveOptionalLucideIconSym(item) : undefined;
      const iconJsx = iconSym ? `<${iconSym} />` : "";
      return `<ItemMedia${variantProp}>${contentSlot || iconJsx}</ItemMedia>`;
    }
    case "item-content": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ItemContent>${contentSlot}</ItemContent>`;
    }
    case "item-title": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemTitle"]);
      return `<ItemTitle>${labelJsx}</ItemTitle>`;
    }
    case "item-description": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemDescription"]);
      return `<ItemDescription>${labelJsx}</ItemDescription>`;
    }
    case "item-actions": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemActions"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ItemActions>${contentSlot}</ItemActions>`;
    }
    case "item-header": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemHeader"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ItemHeader>${contentSlot}</ItemHeader>`;
    }
    case "item-footer": {
      ctx.addShadcnImport("@workspace/ui/components/item", ["ItemFooter"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ItemFooter>${contentSlot}</ItemFooter>`;
    }
    case "attachment": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["Attachment"]);
      const state = item.propMappings?.attachmentState;
      const stateProp = state && state !== "done" ? ` state=${JSON.stringify(state)}` : "";
      const size = item.propMappings?.attachmentSize;
      const sizeProp = size && size !== "default" ? ` size=${JSON.stringify(size)}` : "";
      const orientation = item.propMappings?.orientation;
      const orientationProp =
        orientation === "vertical" ? ' orientation="vertical"' : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<Attachment${stateProp}${sizeProp}${orientationProp}>${contentSlot}</Attachment>`;
    }
    case "attachment-group": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentGroup"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AttachmentGroup>${contentSlot}</AttachmentGroup>`;
    }
    case "attachment-media": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentMedia"]);
      const variantProp = item.variant === "image" ? ' variant="image"' : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const iconSym = !contentSlot ? ctx.resolveOptionalLucideIconSym(item) : undefined;
      const imgJsx =
        !contentSlot && item.variant === "image" && item.src
          ? `<img src=${JSON.stringify(item.src)} alt=${JSON.stringify(labelText || "Attachment")} />`
          : "";
      const iconJsx = !contentSlot && !imgJsx && iconSym ? `<${iconSym} />` : "";
      return `<AttachmentMedia${variantProp}>${contentSlot || imgJsx || iconJsx}</AttachmentMedia>`;
    }
    case "attachment-content": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AttachmentContent>${contentSlot}</AttachmentContent>`;
    }
    case "attachment-title": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentTitle"]);
      return `<AttachmentTitle>${labelJsx}</AttachmentTitle>`;
    }
    case "attachment-description": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentDescription"]);
      return `<AttachmentDescription>${labelJsx}</AttachmentDescription>`;
    }
    case "attachment-actions": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentActions"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<AttachmentActions>${contentSlot}</AttachmentActions>`;
    }
    case "attachment-action": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentAction"]);
      const size = item.propMappings?.buttonSize;
      const sizeProp = size && size !== "icon" ? ` size=${JSON.stringify(size)}` : "";
      const variant = item.variant;
      const variantProp =
        variant && variant !== "ghost" ? ` variant=${JSON.stringify(variant)}` : "";
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const iconJsx = iconSym ? `<${iconSym} />` : "";
      const ariaProp = ` aria-label=${JSON.stringify(labelText || "Remove attachment")}`;
      return `<AttachmentAction${sizeProp}${variantProp}${ariaProp}>${iconJsx}</AttachmentAction>`;
    }
    case "attachment-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/attachment", ["AttachmentTrigger"]);
      const ariaProp = ` aria-label=${JSON.stringify(labelText || "Open attachment")}`;
      if (item.href) {
        return `<AttachmentTrigger asChild><a href=${JSON.stringify(item.href)} target="_blank" rel="noreferrer"${ariaProp} /></AttachmentTrigger>`;
      }
      return `<AttachmentTrigger${ariaProp} />`;
    }
    case "model-selector": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroup"]);
        return `<InputGroup>${contentSlot}</InputGroup>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/input-group", [
        "InputGroup",
        "InputGroupAddon",
        "InputGroupButton",
        "InputGroupTextarea",
      ]);
      ctx.addShadcnImport("@workspace/ui/components/dropdown-menu", [
        "DropdownMenu",
        "DropdownMenuContent",
        "DropdownMenuGroup",
        "DropdownMenuLabel",
        "DropdownMenuRadioGroup",
        "DropdownMenuRadioItem",
        "DropdownMenuTrigger",
      ]);
      ctx.lucideImports.add("ArrowUp");
      ctx.lucideImports.add("ChevronDown");
      const phRes = ctx.resolveBindingExpr(item, "placeholder");
      const placeholder =
        phRes.isStatic && phRes.staticValue
          ? String(phRes.staticValue)
          : item.propMappings?.placeholder || "Ask the agent to change your code...";
      const modelRes = ctx.resolveBindingExpr(item, "selectedModel");
      const defaultModel =
        modelRes.isStatic && modelRes.staticValue
          ? String(modelRes.staticValue)
          : item.propMappings?.selectedModel || "gpt-5";
      const effortRes = ctx.resolveBindingExpr(item, "reasoningEffort");
      const defaultEffort =
        effortRes.isStatic && effortRes.staticValue
          ? String(effortRes.staticValue)
          : item.propMappings?.reasoningEffort || "medium";
      const modelLabel =
        defaultModel === "gpt-5-mini"
          ? "GPT-5 mini"
          : defaultModel === "claude-sonnet-4-5"
            ? "Claude Sonnet 4.5"
            : defaultModel === "claude-haiku-4-5"
              ? "Claude Haiku 4.5"
              : "GPT-5";
      const effortLabel =
        defaultEffort === "low" ? "Low" : defaultEffort === "high" ? "High" : "Medium";
      const valBind = valExpr && setterVar ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}` : "";
      const submitBind = clickAttr || "";
      return `<InputGroup><InputGroupTextarea placeholder=${JSON.stringify(placeholder)}${valBind} /><InputGroupAddon align="block-end"><DropdownMenu><DropdownMenuTrigger asChild><InputGroupButton size="sm">${modelLabel}<ChevronDown /></InputGroupButton></DropdownMenuTrigger><DropdownMenuContent align="start"><DropdownMenuRadioGroup defaultValue=${JSON.stringify(defaultModel)}><DropdownMenuGroup><DropdownMenuLabel>OpenAI</DropdownMenuLabel><DropdownMenuRadioItem value="gpt-5">GPT-5</DropdownMenuRadioItem><DropdownMenuRadioItem value="gpt-5-mini">GPT-5 mini</DropdownMenuRadioItem></DropdownMenuGroup><DropdownMenuGroup><DropdownMenuLabel>Anthropic</DropdownMenuLabel><DropdownMenuRadioItem value="claude-sonnet-4-5">Claude Sonnet 4.5</DropdownMenuRadioItem><DropdownMenuRadioItem value="claude-haiku-4-5">Claude Haiku 4.5</DropdownMenuRadioItem></DropdownMenuGroup></DropdownMenuRadioGroup></DropdownMenuContent></DropdownMenu><DropdownMenu><DropdownMenuTrigger asChild><InputGroupButton size="sm">${effortLabel}<ChevronDown /></InputGroupButton></DropdownMenuTrigger><DropdownMenuContent align="start"><DropdownMenuRadioGroup defaultValue=${JSON.stringify(defaultEffort)}><DropdownMenuRadioItem value="low">Low</DropdownMenuRadioItem><DropdownMenuRadioItem value="medium">Medium</DropdownMenuRadioItem><DropdownMenuRadioItem value="high">High</DropdownMenuRadioItem></DropdownMenuRadioGroup></DropdownMenuContent></DropdownMenu><InputGroupButton type="submit" variant="default" className="ml-auto"${submitBind}><ArrowUp /></InputGroupButton></InputGroupAddon></InputGroup>`;
    }
    case "chat": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<div className="flex flex-col w-full h-full rounded-xl border bg-background overflow-hidden">${contentSlot}</div>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/chat", ["Chat"]);
      const title = ctx.renderTextSlotContent(
        item,
        "chatTitle",
        item.propMappings?.chatTitle || labelText || "AI Assistant",
      );
      const placeholder = ctx.renderTextSlotContent(
        item,
        "placeholder",
        item.propMappings?.placeholder || "Ask anything...",
      );
      const emptyTitle = ctx.renderTextSlotContent(
        item,
        "chatEmptyTitle",
        item.propMappings?.chatEmptyTitle || "Start a conversation",
      );
      const emptyDesc = ctx.renderTextSlotContent(
        item,
        "chatEmptyDescription",
        item.propMappings?.chatEmptyDescription || "Send a message to begin.",
      );
      const showAvatars = item.propMappings?.chatShowAvatars ?? true;
      const autoScroll = item.propMappings?.chatAutoScroll ?? true;
      const msgRes = ctx.resolveBindingExpr(item, "messages");
      const msgTarget = msgRes.expr || valExpr;
      const messagesAttr = msgTarget
        ? ` messages={Array.isArray(${msgTarget}) ? ${msgTarget} : []}`
        : "";
      const sendAttr = clickAttr ? ` onSendMessage={async () => {}}` : "";
      return `<Chat title=${JSON.stringify(title)} placeholder=${JSON.stringify(placeholder)} emptyTitle=${JSON.stringify(emptyTitle)} emptyDescription=${JSON.stringify(emptyDesc)} showAvatars={${showAvatars}} autoScroll={${autoScroll}}${messagesAttr}${sendAttr} />`;
    }
    case "chat-header": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<div className="flex items-center justify-between px-4 py-2.5 border-b border-border/40 bg-background/80">${contentSlot}</div>`;
      }
      ctx.lucideImports.add("Bot");
      return `<div className="flex items-center justify-between px-4 py-2.5 border-b border-border/40 bg-background/80"><div className="flex items-center gap-2 text-xs font-semibold"><Bot className="size-4 text-muted-foreground" /><span>${labelJsx}</span></div></div>`;
    }
    case "message-scroller": {
      ctx.addShadcnImport("@workspace/ui/components/message-scroller", [
        "MessageScrollerProvider",
        "MessageScroller",
        "MessageScrollerViewport",
        "MessageScrollerContent",
        "MessageScrollerButton",
      ]);
      const autoScroll = item.propMappings?.chatAutoScroll ?? true;
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<MessageScrollerProvider autoScroll={${autoScroll}}><MessageScroller className="flex-1 min-h-0 relative"><MessageScrollerViewport className="flex-1 w-full overflow-y-auto"><MessageScrollerContent className="py-4 px-4 flex flex-col gap-3 w-full">${contentSlot}</MessageScrollerContent></MessageScrollerViewport><MessageScrollerButton /></MessageScroller></MessageScrollerProvider>`;
    }
    case "chat-message": {
      ctx.addShadcnImport("@workspace/ui/components/message-scroller", ["MessageScrollerItem"]);
      ctx.addShadcnImport("@workspace/ui/components/message", [
        "Message",
        "MessageContent",
        "MessageAvatar",
      ]);
      ctx.addShadcnImport("@workspace/ui/components/bubble", ["Bubble", "BubbleContent"]);
      const isUser = item.variant === "user";
      const align = isUser ? "end" : "start";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<MessageScrollerItem messageId=${JSON.stringify(item.id)}${isUser ? " scrollAnchor" : ""}><Message align="${align}"><MessageContent align="${align}"><Bubble align="${align}" variant="${isUser ? "muted" : "default"}"><BubbleContent>\n${contentSlot}\n</BubbleContent></Bubble></MessageContent></Message></MessageScrollerItem>`;
      }
      const bubbleVariant = isUser ? "muted" : "default";
      const showAvatars = item.propMappings?.chatShowAvatars ?? true;
      const avatarJsx = showAvatars
        ? `<MessageAvatar fallback=${JSON.stringify(isUser ? "U" : "AI")} className=${JSON.stringify(isUser ? "order-last ml-1" : "mr-1")} />`
        : "";
      return `<MessageScrollerItem messageId=${JSON.stringify(item.id)}${isUser ? " scrollAnchor" : ""}><Message align="${align}"><MessageContent align="${align}">${avatarJsx}<Bubble align="${align}" variant="${bubbleVariant}"><BubbleContent>${labelJsx}</BubbleContent></Bubble></MessageContent></Message></MessageScrollerItem>`;
    }
    case "chat-input": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<div className="w-full p-3 border-t border-border/30"><div className="flex items-center rounded-2xl border border-border/80 bg-muted/40 px-3 py-1.5 gap-2">${contentSlot}</div></div>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/input", ["Input"]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      ctx.lucideImports.add("Send");
      const phRes = ctx.resolveBindingExpr(item, "placeholder");
      const ph =
        phRes.isStatic && phRes.staticValue
          ? String(phRes.staticValue)
          : item.propMappings?.placeholder || "Ask anything...";
      return `<div className="w-full p-3 border-t border-border/30"><div className="flex items-center rounded-2xl border border-border/80 bg-muted/40 px-3 py-1.5 gap-2"><Input placeholder=${JSON.stringify(ph)} className="flex-1 bg-transparent border-0 shadow-none focus-visible:ring-0 text-xs h-8 p-0" /><Button type="submit" size="sm"><Send className="size-3 mr-1" />Send</Button></div></div>`;
    }
    case "reasoning": {
      ctx.addShadcnImport("@workspace/ui/components/trace", ["Trace"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        return `<Trace>${contentSlot}</Trace>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/trace", [
        "TraceCollapsible",
        "TraceCollapsibleTrigger",
        "TraceCollapsibleContent",
        "TraceLine",
        "TraceIcon",
        "TraceTitle",
        "TraceDescription",
      ]);
      const streaming = Boolean(item.propMappings?.reasoningStreaming);
      const duration = item.propMappings?.reasoningDuration;
      const defaultOpen = item.propMappings?.reasoningDefaultOpen ?? true;
      ctx.lucideImports.add(streaming ? "LoaderCircle" : "CircleCheck");
      const iconJsx = streaming
        ? `<LoaderCircle className="animate-spin" />`
        : `<CircleCheck />`;
      const descJsx = duration
        ? `<TraceDescription>${escapeJsxText(duration)}</TraceDescription>`
        : "";
      const bodyText =
        item.label && item.label !== "Reasoning"
          ? item.label
          : "Checking the existing layout and theme setup before adding the toggle control.";
      return `<Trace><TraceCollapsible${defaultOpen || streaming ? " defaultOpen" : ""}><TraceCollapsibleTrigger><TraceLine${streaming ? ' status="running"' : ""}><TraceIcon>${iconJsx}</TraceIcon><TraceTitle>${streaming ? "Thinking" : "Thought"}</TraceTitle>${descJsx}</TraceLine></TraceCollapsibleTrigger><TraceCollapsibleContent className="whitespace-pre-wrap">${escapeJsxText(bodyText)}</TraceCollapsibleContent></TraceCollapsible></Trace>`;
    }
    case "trace-collapsible": {
      ctx.addShadcnImport("@workspace/ui/components/trace", [
        "TraceCollapsible",
        "TraceCollapsibleTrigger",
      ]);
      const defaultOpen = item.propMappings?.reasoningDefaultOpen ?? true;
      const slotChildren = item.slots?.content?.children ?? [];
      const lineChild = slotChildren.find(
        (c) => c.nodeType === "component" && c.componentType === "trace-line",
      );
      if (lineChild) {
        const restChildren = slotChildren.filter((c) => c.id !== lineChild.id);
        const triggerInner = ctx.renderNodeJsx(lineChild, depth + 1);
        const restJsx = restChildren
          .map((c) => ctx.renderNodeJsx(c, depth + 1))
          .filter(Boolean)
          .join("\n");
        return `<TraceCollapsible${defaultOpen ? " defaultOpen" : ""}><TraceCollapsibleTrigger>${triggerInner}</TraceCollapsibleTrigger>${restJsx}</TraceCollapsible>`;
      }
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TraceCollapsible${defaultOpen ? " defaultOpen" : ""}>${contentSlot || ""}</TraceCollapsible>`;
    }
    case "trace-line": {
      ctx.addShadcnImport("@workspace/ui/components/trace", ["TraceLine"]);
      const status = item.propMappings?.traceStatus;
      const statusAttr =
        status === "running" || status === "error"
          ? ` status=${JSON.stringify(status)}`
          : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<TraceLine${statusAttr}>${contentSlot || labelJsx}</TraceLine>`;
    }
    case "trace-icon": {
      ctx.addShadcnImport("@workspace/ui/components/trace", ["TraceIcon"]);
      const iconName = item.propMappings?.icon || item.label || "CircleCheck";
      const isSpinner = iconName === "LoaderCircle" || iconName === "Loader2";
      ctx.lucideImports.add(isSpinner ? "LoaderCircle" : "CircleCheck");
      return `<TraceIcon>${isSpinner ? '<LoaderCircle className="animate-spin" />' : "<CircleCheck />"}</TraceIcon>`;
    }
    case "trace-title": {
      ctx.addShadcnImport("@workspace/ui/components/trace", ["TraceTitle"]);
      return `<TraceTitle>${labelJsx}</TraceTitle>`;
    }
    case "trace-description": {
      ctx.addShadcnImport("@workspace/ui/components/trace", ["TraceDescription"]);
      return `<TraceDescription>${labelJsx}</TraceDescription>`;
    }
    case "trace-content": {
      ctx.addShadcnImport("@workspace/ui/components/trace", [
        "TraceCollapsibleContent",
      ]);
      return `<TraceCollapsibleContent className="whitespace-pre-wrap">${labelJsx}</TraceCollapsibleContent>`;
    }
    default:
      return null;
  }
}
