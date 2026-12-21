import { StudioComponentNode } from "@workspace/canvas";
import { ComponentSharedAttrs, OverlayKind, StudioJsxContext } from "../uiContext";

function getOverlayPrefix(pkg: OverlayKind): string {
  switch (pkg) {
    case "alert-dialog":
      return "AlertDialog";
    case "sheet":
      return "Sheet";
    case "drawer":
      return "Drawer";
    case "popover":
      return "Popover";
    case "dialog":
    default:
      return "Dialog";
  }
}

function hasOverlayHeaderOrTitle(item: StudioComponentNode): boolean {
  return (item.slots?.overlay?.children || []).some(
    (c) =>
      c.nodeType === "component" &&
      (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
  );
}

export function renderOverlayComponentJsx(
  item: StudioComponentNode,
  depth: number,
  attrs: ComponentSharedAttrs,
  ctx: StudioJsxContext,
): string | null {
  const { safeId, labelText, labelJsx, valExpr, disabledAttr, clickAttr } = attrs;
  const controlledOpenAttr =
    ctx.needsController && ctx.controlledOverlayIds.has(item.id)
      ? ` open={Boolean(ctrl.values.overlayOpen_${safeId})} onOpenChange={ctrl.setters.setOverlayOpen_${safeId}}`
      : "";

  switch (item.componentType) {
    case "tooltip": {
      ctx.addShadcnImport("@workspace/ui/components/tooltip", [
        "Tooltip",
        "TooltipContent",
        "TooltipTrigger",
      ]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(item, "triggerLabel", labelText);
      const tipBody = ctx.renderTextSlotContent(item, "description", "Tooltip");
      return `<Tooltip><TooltipTrigger asChild><Button variant="${item.variant || "outline"}" size="sm">${trigBody}</Button></TooltipTrigger><TooltipContent>${tipBody}</TooltipContent></Tooltip>`;
    }
    case "dialog": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const titleBody = ctx.renderTextSlotContent(
        item,
        "title",
        item.overlayConfig?.title || labelText,
      );
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.overlayConfig?.description || "",
      );
      const overlaySlot = ctx.renderOverlaySlotWithKind(item, "dialog", depth + 1);
      if (overlaySlot) {
        const hasHdr = hasOverlayHeaderOrTitle(item);
        ctx.addShadcnImport(
          "@workspace/ui/components/dialog",
          hasHdr
            ? ["Dialog", "DialogContent", "DialogTrigger"]
            : ["Dialog", "DialogContent", "DialogTitle", "DialogTrigger"],
        );
        const srTitle = hasHdr ? "" : `<DialogTitle className="sr-only">${titleBody}</DialogTitle>`;
        return `<Dialog${controlledOpenAttr}><DialogTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DialogTrigger><DialogContent>${srTitle}${overlaySlot}</DialogContent></Dialog>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/dialog", [
        "Dialog",
        "DialogContent",
        "DialogDescription",
        "DialogHeader",
        "DialogTitle",
        "DialogTrigger",
      ]);
      return `<Dialog${controlledOpenAttr}><DialogTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>${titleBody}</DialogTitle>${descBody ? `<DialogDescription>${descBody}</DialogDescription>` : ""}</DialogHeader></DialogContent></Dialog>`;
    }
    case "alert-dialog": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const titleBody = ctx.renderTextSlotContent(
        item,
        "title",
        item.overlayConfig?.title || "Are you sure?",
      );
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.overlayConfig?.description || "This action cannot be undone.",
      );
      const overlaySlot = ctx.renderOverlaySlotWithKind(item, "alert-dialog", depth + 1);
      if (overlaySlot) {
        const hasHdr = hasOverlayHeaderOrTitle(item);
        ctx.addShadcnImport(
          "@workspace/ui/components/alert-dialog",
          hasHdr
            ? ["AlertDialog", "AlertDialogContent", "AlertDialogTrigger"]
            : ["AlertDialog", "AlertDialogContent", "AlertDialogTitle", "AlertDialogTrigger"],
        );
        const srTitle = hasHdr
          ? ""
          : `<AlertDialogTitle className="sr-only">${titleBody}</AlertDialogTitle>`;
        return `<AlertDialog${controlledOpenAttr}><AlertDialogTrigger asChild><Button variant="${item.variant || "destructive"}">${trigBody}</Button></AlertDialogTrigger><AlertDialogContent>${srTitle}${overlaySlot}</AlertDialogContent></AlertDialog>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/alert-dialog", [
        "AlertDialog",
        "AlertDialogAction",
        "AlertDialogCancel",
        "AlertDialogContent",
        "AlertDialogDescription",
        "AlertDialogFooter",
        "AlertDialogHeader",
        "AlertDialogTitle",
        "AlertDialogTrigger",
      ]);
      return `<AlertDialog${controlledOpenAttr}><AlertDialogTrigger asChild><Button variant="${item.variant || "destructive"}">${trigBody}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>${titleBody}</AlertDialogTitle><AlertDialogDescription>${descBody}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction${clickAttr}>Continue</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>`;
    }
    case "sheet": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const titleBody = ctx.renderTextSlotContent(
        item,
        "title",
        item.overlayConfig?.title || labelText,
      );
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.overlayConfig?.description || "",
      );
      const rawSide = item.propMappings?.sheetSide || item.overlayConfig?.side || "right";
      const side =
        rawSide === "top" || rawSide === "bottom" || rawSide === "left" ? rawSide : "right";
      const showCloseAttr =
        item.propMappings?.showCloseButton === false ? " showCloseButton={false}" : "";
      const overlaySlot = ctx.renderOverlaySlotWithKind(item, "sheet", depth + 1);
      if (overlaySlot) {
        const hasHdr = hasOverlayHeaderOrTitle(item);
        ctx.addShadcnImport(
          "@workspace/ui/components/sheet",
          hasHdr
            ? ["Sheet", "SheetContent", "SheetTrigger"]
            : ["Sheet", "SheetContent", "SheetTitle", "SheetTrigger"],
        );
        const srTitle = hasHdr ? "" : `<SheetTitle className="sr-only">${titleBody}</SheetTitle>`;
        return `<Sheet${controlledOpenAttr}><SheetTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></SheetTrigger><SheetContent side="${side}"${showCloseAttr}>${srTitle}<div className="p-4">${overlaySlot}</div></SheetContent></Sheet>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/sheet", [
        "Sheet",
        "SheetContent",
        "SheetDescription",
        "SheetHeader",
        "SheetTitle",
        "SheetTrigger",
      ]);
      return `<Sheet${controlledOpenAttr}><SheetTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></SheetTrigger><SheetContent side="${side}"${showCloseAttr}><SheetHeader><SheetTitle>${titleBody}</SheetTitle>${descBody ? `<SheetDescription>${descBody}</SheetDescription>` : ""}</SheetHeader></SheetContent></Sheet>`;
    }
    case "drawer": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const titleBody = ctx.renderTextSlotContent(
        item,
        "title",
        item.overlayConfig?.title || labelText,
      );
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.overlayConfig?.description || "",
      );
      const overlaySlot = ctx.renderOverlaySlotWithKind(item, "drawer", depth + 1);
      if (overlaySlot) {
        const hasHdr = hasOverlayHeaderOrTitle(item);
        ctx.addShadcnImport(
          "@workspace/ui/components/drawer",
          hasHdr
            ? ["Drawer", "DrawerContent", "DrawerTrigger"]
            : ["Drawer", "DrawerContent", "DrawerTitle", "DrawerTrigger"],
        );
        const srTitle = hasHdr ? "" : `<DrawerTitle className="sr-only">${titleBody}</DrawerTitle>`;
        return `<Drawer${controlledOpenAttr}><DrawerTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DrawerTrigger><DrawerContent>${srTitle}<div className="p-4">${overlaySlot}</div></DrawerContent></Drawer>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/drawer", [
        "Drawer",
        "DrawerContent",
        "DrawerDescription",
        "DrawerHeader",
        "DrawerTitle",
        "DrawerTrigger",
      ]);
      return `<Drawer${controlledOpenAttr}><DrawerTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DrawerTrigger><DrawerContent><DrawerHeader><DrawerTitle>${titleBody}</DrawerTitle>${descBody ? `<DrawerDescription>${descBody}</DrawerDescription>` : ""}</DrawerHeader></DrawerContent></Drawer>`;
    }
    case "popover": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const titleBody = ctx.renderTextSlotContent(
        item,
        "title",
        item.overlayConfig?.title || "",
      );
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.overlayConfig?.description || "",
      );
      const overlayChildren = item.slots?.overlay?.children || [];
      const hasCustomPopoverContent = overlayChildren.some(
        (c) => c.nodeType === "component" && c.componentType === "popover-content",
      );
      const hasCustomPopoverHeader = overlayChildren.some(
        (c) =>
          c.nodeType === "component" &&
          (c.componentType === "popover-header" ||
            c.componentType === "popover-title" ||
            c.componentType === "popover-description"),
      );
      const overlaySlot = ctx.renderSlotChildrenJsx(item, "overlay", depth + 1);
      if (hasCustomPopoverContent) {
        ctx.addShadcnImport("@workspace/ui/components/popover", [
          "Popover",
          "PopoverTrigger",
        ]);
        return `<Popover${controlledOpenAttr}><PopoverTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></PopoverTrigger>${overlaySlot}</Popover>`;
      }
      const popoverImports = ["Popover", "PopoverContent", "PopoverTrigger"];
      let headerJsx = "";
      if (!hasCustomPopoverHeader && (titleBody || descBody)) {
        popoverImports.push("PopoverHeader");
        if (titleBody) popoverImports.push("PopoverTitle");
        if (descBody) popoverImports.push("PopoverDescription");
        headerJsx = `<PopoverHeader>${titleBody ? `<PopoverTitle>${titleBody}</PopoverTitle>` : ""}${descBody ? `<PopoverDescription>${descBody}</PopoverDescription>` : ""}</PopoverHeader>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/popover", popoverImports);
      const bodyJsx = `${headerJsx}${overlaySlot}`;
      return `<Popover${controlledOpenAttr}><PopoverTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></PopoverTrigger><PopoverContent>${bodyJsx || labelText}</PopoverContent></Popover>`;
    }
    case "popover-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/popover", ["PopoverTrigger"]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      return `<PopoverTrigger asChild><Button variant="${item.variant || "outline"}">${labelJsx}</Button></PopoverTrigger>`;
    }
    case "popover-content": {
      ctx.addShadcnImport("@workspace/ui/components/popover", ["PopoverContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<PopoverContent>${contentSlot}</PopoverContent>`;
    }
    case "popover-header": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      if (contentSlot) {
        ctx.addShadcnImport("@workspace/ui/components/popover", ["PopoverHeader"]);
        return `<PopoverHeader>${contentSlot}</PopoverHeader>`;
      }
      const titleBody = ctx.renderTextSlotContent(item, "title", labelText);
      const descBody = ctx.renderTextSlotContent(item, "description", "");
      const syms = ["PopoverHeader", "PopoverTitle"];
      if (descBody) syms.push("PopoverDescription");
      ctx.addShadcnImport("@workspace/ui/components/popover", syms);
      return `<PopoverHeader><PopoverTitle>${titleBody}</PopoverTitle>${descBody ? `<PopoverDescription>${descBody}</PopoverDescription>` : ""}</PopoverHeader>`;
    }
    case "popover-title": {
      ctx.addShadcnImport("@workspace/ui/components/popover", ["PopoverTitle"]);
      const titleBody = ctx.renderTextSlotContent(item, "text", labelText);
      return `<PopoverTitle>${titleBody}</PopoverTitle>`;
    }
    case "popover-description": {
      ctx.addShadcnImport("@workspace/ui/components/popover", ["PopoverDescription"]);
      const descBody = ctx.renderTextSlotContent(item, "text", labelText);
      return `<PopoverDescription>${descBody}</PopoverDescription>`;
    }
    case "overlay-header": {
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const pkg = ctx.activeOverlayKind || "dialog";
      const prefix = getOverlayPrefix(pkg);
      if (contentSlot) {
        ctx.addShadcnImport(`@workspace/ui/components/${pkg}`, [`${prefix}Header`]);
        return `<${prefix}Header>${contentSlot}</${prefix}Header>`;
      }
      const titleBody = ctx.renderTextSlotContent(item, "title", labelText);
      const descBody = ctx.renderTextSlotContent(item, "description", "");
      const syms = [`${prefix}Header`, `${prefix}Title`];
      if (descBody) syms.push(`${prefix}Description`);
      ctx.addShadcnImport(`@workspace/ui/components/${pkg}`, syms);
      return `<${prefix}Header><${prefix}Title>${titleBody}</${prefix}Title>${descBody ? `<${prefix}Description>${descBody}</${prefix}Description>` : ""}</${prefix}Header>`;
    }
    case "overlay-title": {
      const pkg = ctx.activeOverlayKind || "dialog";
      const prefix = getOverlayPrefix(pkg);
      ctx.addShadcnImport(`@workspace/ui/components/${pkg}`, [`${prefix}Title`]);
      const titleBody = ctx.renderTextSlotContent(item, "text", labelText);
      return `<${prefix}Title>${titleBody}</${prefix}Title>`;
    }
    case "overlay-description": {
      const pkg = ctx.activeOverlayKind || "dialog";
      const prefix = getOverlayPrefix(pkg);
      ctx.addShadcnImport(`@workspace/ui/components/${pkg}`, [`${prefix}Description`]);
      const descBody = ctx.renderTextSlotContent(item, "text", labelText);
      return `<${prefix}Description>${descBody}</${prefix}Description>`;
    }
    case "hover-card": {
      ctx.addShadcnImport("@workspace/ui/components/hover-card", [
        "HoverCard",
        "HoverCardContent",
        "HoverCardTrigger",
      ]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const descBody = ctx.renderTextSlotContent(
        item,
        "description",
        item.overlayConfig?.description || "",
      );
      const overlaySlot = ctx.renderSlotChildrenJsx(item, "overlay", depth + 1);
      return `<HoverCard><HoverCardTrigger asChild><Button variant="${item.variant || "link"}">${trigBody}</Button></HoverCardTrigger><HoverCardContent>${overlaySlot || descBody || labelText}</HoverCardContent></HoverCard>`;
    }
    case "dropdown-menu": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const trigBody = ctx.renderTextSlotContent(
        item,
        "triggerLabel",
        item.overlayConfig?.triggerLabel || labelText,
      );
      const overlaySlot = ctx.renderSlotChildrenJsx(item, "overlay", depth + 1);
      if (overlaySlot) {
        ctx.addShadcnImport("@workspace/ui/components/dropdown-menu", [
          "DropdownMenu",
          "DropdownMenuContent",
          "DropdownMenuTrigger",
        ]);
        return `<DropdownMenu><DropdownMenuTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DropdownMenuTrigger><DropdownMenuContent className="p-1">${overlaySlot}</DropdownMenuContent></DropdownMenu>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/dropdown-menu", [
        "DropdownMenu",
        "DropdownMenuContent",
        "DropdownMenuItem",
        "DropdownMenuTrigger",
      ]);
      const opts = item.collectionConfig?.options || [
        { id: "m1", label: "Edit", value: "edit" },
        { id: "m2", label: "Delete", value: "delete" },
      ];
      const itemsJsx = opts
        .map((o) => `<DropdownMenuItem key=${JSON.stringify(o.id)}>${o.label}</DropdownMenuItem>`)
        .join("");
      return `<DropdownMenu><DropdownMenuTrigger asChild><Button variant="${item.variant || "outline"}">${trigBody}</Button></DropdownMenuTrigger><DropdownMenuContent>${itemsJsx}</DropdownMenuContent></DropdownMenu>`;
    }
    case "menubar": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["Menubar"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<Menubar>${content}</Menubar>`;
    }
    case "menubar-menu": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarMenu"]);
      const trig = ctx.renderSlotChildrenJsx(item, "trigger", depth + 1);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<MenubarMenu>${trig}${content}</MenubarMenu>`;
    }
    case "menubar-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarTrigger"]);
      return `<MenubarTrigger${disabledAttr}>${labelJsx}</MenubarTrigger>`;
    }
    case "menubar-content": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarContent"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<MenubarContent>${content}</MenubarContent>`;
    }
    case "menubar-group": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarGroup"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<MenubarGroup>${content}</MenubarGroup>`;
    }
    case "menubar-label": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarLabel"]);
      const insetRes = ctx.resolveBindingExpr(item, "inset");
      const inset = item.propMappings?.inset || (insetRes.isStatic && Boolean(insetRes.staticValue));
      return `<MenubarLabel${inset ? " inset" : ""}>${labelJsx}</MenubarLabel>`;
    }
    case "menubar-item": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarItem"]);
      const insetRes = ctx.resolveBindingExpr(item, "inset");
      const inset = item.propMappings?.inset || (insetRes.isStatic && Boolean(insetRes.staticValue));
      const variantAttr = item.variant === "destructive" ? ' variant="destructive"' : "";
      const shortcutRes = ctx.resolveBindingExpr(item, "shortcut");
      const shortcutText =
        shortcutRes.isStatic && shortcutRes.staticValue
          ? String(shortcutRes.staticValue)
          : item.propMappings?.shortcut || "";
      let shortcutJsx = "";
      if (shortcutText) {
        ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarShortcut"]);
        shortcutJsx = `<MenubarShortcut>${shortcutText}</MenubarShortcut>`;
      }
      return `<MenubarItem${inset ? " inset" : ""}${variantAttr}${disabledAttr}${clickAttr}>${labelJsx}${shortcutJsx}</MenubarItem>`;
    }
    case "menubar-checkbox-item": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarCheckboxItem"]);
      const chkRes = ctx.resolveBindingExpr(item, "checked");
      const checkedAttr =
        !chkRes.isStatic && chkRes.expr
          ? ` checked={Boolean(${chkRes.expr})}`
          : chkRes.staticValue || item.propMappings?.defaultChecked
            ? " checked"
            : "";
      return `<MenubarCheckboxItem${checkedAttr}${disabledAttr}>${labelJsx}</MenubarCheckboxItem>`;
    }
    case "menubar-radio-group": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarRadioGroup"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const valAttr = valExpr ? ` value={String(${valExpr} ?? "")}` : "";
      return `<MenubarRadioGroup${valAttr}>${content}</MenubarRadioGroup>`;
    }
    case "menubar-radio-item": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarRadioItem"]);
      const valRes = ctx.resolveBindingExpr(item, "value");
      const itemVal =
        valRes.isStatic && valRes.staticValue
          ? String(valRes.staticValue)
          : item.propMappings?.value || labelText || "option";
      return `<MenubarRadioItem value=${JSON.stringify(itemVal)}${disabledAttr}>${labelJsx}</MenubarRadioItem>`;
    }
    case "menubar-separator": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarSeparator"]);
      return `<MenubarSeparator />`;
    }
    case "menubar-shortcut": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarShortcut"]);
      return `<MenubarShortcut>${labelJsx}</MenubarShortcut>`;
    }
    case "menubar-sub": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarSub"]);
      const trig = ctx.renderSlotChildrenJsx(item, "trigger", depth + 1);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<MenubarSub>${trig}${content}</MenubarSub>`;
    }
    case "menubar-sub-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarSubTrigger"]);
      const insetRes = ctx.resolveBindingExpr(item, "inset");
      const inset = item.propMappings?.inset || (insetRes.isStatic && Boolean(insetRes.staticValue));
      return `<MenubarSubTrigger${inset ? " inset" : ""}>${labelJsx}</MenubarSubTrigger>`;
    }
    case "menubar-sub-content": {
      ctx.addShadcnImport("@workspace/ui/components/menubar", ["MenubarSubContent"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<MenubarSubContent>${content}</MenubarSubContent>`;
    }
    default:
      return null;
  }
}
