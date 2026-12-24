import { StudioComponentNode } from "@workspace/canvas";
import { buildComponentSharedAttrs, StudioJsxContext } from "./uiContext";
import { toPascalCase } from "./utils";
import { renderFormComponentJsx } from "./components/formComponents";
import { renderNavigationComponentJsx } from "./components/navigationComponents";
import { renderContainerComponentJsx } from "./components/containerComponents";
import { renderDisplayComponentJsx } from "./components/displayComponents";
import { renderOverlayComponentJsx } from "./components/overlayComponents";
import { injectExtraPropsIntoRootTag, injectExtraPropsIntoSubTag } from "../extraPropsHelper";

export function renderComponentInnerJsx(
  item: StudioComponentNode,
  depth: number,
  ctx: StudioJsxContext,
): string {
  const attrs = buildComponentSharedAttrs(item, ctx);
  const { safeId, labelJsx, hasAction, clickAttr } = attrs;

  if (
    (item.componentType === "custom" || item.customComponentId) &&
    ctx.customComponents.length > 0
  ) {
    const customComp = ctx.customComponents.find(
      (c) => c.id === item.customComponentId || c.name === item.name,
    );
    if (customComp) {
      const compSymbol = toPascalCase(customComp.name || "CustomBrick");
      ctx.customImports.add(`import { ${compSymbol} } from "@/components/custom/${compSymbol}";`);
      return `<${compSymbol}${hasAction && ctx.needsController ? ` onAction={(e) => void ctrl.actions.on_${safeId}(e)}` : ""} />`;
    }
  }

  const rendered =
    renderFormComponentJsx(item, depth, attrs, ctx) ??
    renderNavigationComponentJsx(item, depth, attrs, ctx) ??
    renderContainerComponentJsx(item, depth, attrs, ctx) ??
    renderDisplayComponentJsx(item, depth, attrs, ctx) ??
    renderOverlayComponentJsx(item, depth, attrs, ctx) ??
    `<div className="p-2 border rounded text-xs"${clickAttr}>${labelJsx}</div>`;

  if (item.componentType === "button") {
    return rendered;
  }

  const skip = new Set(["label", "variant", "size", "buttonSize", "disabled", "loading", "icon", "iconPosition"]);

  if (item.componentType === "sidebar") {
    return injectExtraPropsIntoSubTag(
      rendered,
      "Sidebar",
      item.propMappings?.extraProps,
      skip,
      undefined,
      "ctrl.values.",
    );
  }

  if (
    item.componentType === "dialog" ||
    item.componentType === "alert-dialog" ||
    item.componentType === "sheet" ||
    item.componentType === "drawer" ||
    item.componentType === "popover" ||
    item.componentType === "tooltip" ||
    item.componentType === "dropdown-menu" ||
    item.componentType === "hover-card" ||
    item.componentType === "collapsible"
  ) {
    return injectExtraPropsIntoSubTag(
      rendered,
      "Button",
      item.propMappings?.extraProps,
      skip,
      undefined,
      "ctrl.values.",
    );
  }

  return injectExtraPropsIntoRootTag(
    rendered,
    item.propMappings?.extraProps,
    skip,
    undefined,
    "ctrl.values.",
  );
}
