import { StudioComponentNode } from "@workspace/canvas";
import { hasButtonStyleTokens } from "../cssModuleGenerator";
import { ComponentSharedAttrs, StudioJsxContext } from "../uiContext";
import { toCamelCase } from "../utils";

export function renderFormComponentJsx(
  item: StudioComponentNode,
  depth: number,
  attrs: ComponentSharedAttrs,
  ctx: StudioJsxContext,
): string | null {
  const {
    safeId,
    labelText,
    labelJsx,
    valExpr,
    setterVar,
    disabledAttr,
    readOnlyAttr,
    clickAttr,
    datasetAttr,
    extraAttrs,
  } = attrs;

  switch (item.componentType) {
    case "button": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const extraProps = item.propMappings?.extraProps || {};
      const sizeResolved = ctx.resolveBindingExpr(item, "buttonSize");
      const btnSize =
        extraProps.size?.mode === "inline" && extraProps.size.value
          ? extraProps.size.value
          : sizeResolved.isStatic && sizeResolved.staticValue
            ? String(sizeResolved.staticValue)
            : item.propMappings?.buttonSize || "default";
      const variantAttr =
        extraProps.variant?.mode === "store_var" && extraProps.variant.value
          ? ` variant={ctrl.values.${toCamelCase(extraProps.variant.value)}}`
          : extraProps.variant?.mode === "expression" && extraProps.variant.value
            ? ` variant={${extraProps.variant.value}}`
            : ` variant="${extraProps.variant?.mode === "inline" && extraProps.variant.value ? extraProps.variant.value : item.variant || "default"}"`;
      const loadingResolved = ctx.resolveBindingExpr(item, "loading");
      const spinnerJsx =
        !loadingResolved.isStatic && loadingResolved.expr
          ? `{Boolean(${loadingResolved.expr}) && <Spinner className="size-3 mr-1" />}`
          : extraProps.loading?.mode === "inline" && extraProps.loading.value !== "false"
            ? `<Spinner className="size-3 mr-1" />`
            : extraProps.loading?.mode === "expression" && extraProps.loading.value
              ? `{Boolean(${extraProps.loading.value}) && <Spinner className="size-3 mr-1" />}`
              : "";
      if (spinnerJsx) {
        ctx.addShadcnImport("@workspace/ui/components/spinner", ["Spinner"]);
      }
      const iconSym = ctx.resolveOptionalLucideIconSym(
        item,
        extraProps.icon?.mode === "inline" ? extraProps.icon.value : undefined,
      );
      const posRes = ctx.resolveBindingExpr(item, "iconPosition");
      const iconPos =
        extraProps.iconPosition?.mode === "inline" && extraProps.iconPosition.value
          ? extraProps.iconPosition.value
          : posRes.isStatic && posRes.staticValue
            ? String(posRes.staticValue)
            : item.propMappings?.iconPosition || "left";
      const iconJsx = iconSym ? `<${iconSym} className="size-4 shrink-0" />` : "";
      const isIconOnly = btnSize === "icon" && Boolean(iconSym);
      const innerJsx = isIconOnly
        ? `${spinnerJsx}${iconJsx}`
        : iconPos === "right"
          ? `${spinnerJsx}${labelJsx}${iconJsx}`
          : `${spinnerJsx}${iconJsx}${labelJsx}`;
      const extraClass = extraProps.className;
      const hasBtnStyle =
        hasButtonStyleTokens(item);
      const classExprParts = [
        hasBtnStyle ? `styles.node_${safeId}_btn` : "",
        ...(extraClass?.mode === "inline" && extraClass.value.trim()
          ? [JSON.stringify(extraClass.value.trim())]
          : []),
      ].filter(Boolean);
      const classAttr =
        extraClass?.mode === "store_var" && extraClass.value
          ? ` className={[${hasBtnStyle ? `styles.node_${safeId}_btn, ` : ""}"cursor-pointer gap-1.5", ctrl.values.${toCamelCase(extraClass.value)}].filter(Boolean).join(" ")}`
          : extraClass?.mode === "expression" && extraClass.value
            ? ` className={[${hasBtnStyle ? `styles.node_${safeId}_btn, ` : ""}"cursor-pointer gap-1.5", ${extraClass.value}].filter(Boolean).join(" ")}`
            : hasBtnStyle
              ? ` className={[${["\"cursor-pointer gap-1.5\"", ...classExprParts].join(", ")}].join(" ")}`
              : ` className=${JSON.stringify(["cursor-pointer gap-1.5", extraClass?.mode === "inline" ? extraClass.value.trim() : ""].filter(Boolean).join(" "))}`;
      return `<Button${variantAttr} size="${btnSize}"${disabledAttr}${clickAttr}${datasetAttr}${extraAttrs}${classAttr}>${innerJsx}</Button>`;
    }
    case "button-group": {
      ctx.addShadcnImport("@workspace/ui/components/button-group", ["ButtonGroup"]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const opts = item.collectionConfig?.options || [
        { id: "opt-1", label: "Left", value: "left" },
        { id: "opt-2", label: "Right", value: "right" },
      ];
      const orientResolved = ctx.resolveBindingExpr(item, "orientation");
      const orient =
        orientResolved.isStatic && orientResolved.staticValue
          ? String(orientResolved.staticValue)
          : "horizontal";
      const btnsJsx = opts
        .map(
          (o) =>
            `<Button key=${JSON.stringify(o.id)} variant="${item.variant || "outline"}" size="sm">${o.label}</Button>`,
        )
        .join("");
      return `<ButtonGroup orientation="${orient}">${btnsJsx}</ButtonGroup>`;
    }
    case "input": {
      ctx.addShadcnImport("@workspace/ui/components/input", ["Input"]);
      const phAttr = ctx.renderStringPropAttr(
        item,
        "placeholder",
        "placeholder",
        item.propMappings?.placeholder || item.placeholder || `Enter ${labelText}...`,
      );
      const typeResolved = ctx.resolveBindingExpr(item, "inputType");
      const inType =
        typeResolved.isStatic && typeResolved.staticValue
          ? String(typeResolved.staticValue)
          : item.propMappings?.inputType || "text";
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : valExpr
            ? ` defaultValue={String(${valExpr} ?? "")}`
            : "";
      return `<Input type="${inType}"${phAttr}${valProps}${disabledAttr}${readOnlyAttr} className="w-full" />`;
    }
    case "input-group": {
      if (item.slots?.content?.children.length) {
        ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroup"]);
        const disabledGroupAttr = item.propMappings?.disabled ? ' data-disabled="true"' : "";
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<InputGroup${disabledGroupAttr}>${contentSlot}</InputGroup>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/input-group", [
        "InputGroup",
        "InputGroupAddon",
        "InputGroupInput",
        "InputGroupText",
      ]);
      const prefixText = ctx.renderTextSlotContent(item, "prefixText", "");
      const suffixText = ctx.renderTextSlotContent(item, "suffixText", "");
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const startAddon =
        iconSym || prefixText
          ? `<InputGroupAddon align="inline-start"><InputGroupText className="gap-1">${iconSym ? `<${iconSym} className="size-3.5 shrink-0" />` : ""}${prefixText}</InputGroupText></InputGroupAddon>`
          : "";
      const phAttr = ctx.renderStringPropAttr(
        item,
        "placeholder",
        "placeholder",
        "Enter value...",
      );
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : valExpr
            ? ` defaultValue={String(${valExpr} ?? "")}`
            : "";
      return `<InputGroup>${startAddon}<InputGroupInput${phAttr}${valProps}${disabledAttr}${readOnlyAttr} />${suffixText ? `<InputGroupAddon align="inline-end"><InputGroupText>${suffixText}</InputGroupText></InputGroupAddon>` : ""}</InputGroup>`;
    }
    case "input-group-input": {
      ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroupInput"]);
      const phAttr = ctx.renderStringPropAttr(item, "placeholder", "placeholder", "Search...");
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : valExpr
            ? ` defaultValue={String(${valExpr} ?? "")}`
            : "";
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      return `<InputGroupInput${phAttr}${valProps}${invalidProp}${disabledAttr}${readOnlyAttr} />`;
    }
    case "input-group-textarea": {
      ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroupTextarea"]);
      const phAttr = ctx.renderStringPropAttr(
        item,
        "placeholder",
        "placeholder",
        "Enter message...",
      );
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : valExpr
            ? ` defaultValue={String(${valExpr} ?? "")}`
            : "";
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      return `<InputGroupTextarea${phAttr}${valProps}${invalidProp}${disabledAttr}${readOnlyAttr} />`;
    }
    case "input-group-addon": {
      ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroupAddon"]);
      const align = item.propMappings?.addonAlign || "inline-start";
      const alignProp = align !== "inline-start" ? ` align=${JSON.stringify(align)}` : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<InputGroupAddon${alignProp}>${contentSlot}</InputGroupAddon>`;
    }
    case "input-group-button": {
      ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroupButton"]);
      const size = item.propMappings?.inputGroupButtonSize;
      const sizeProp = size && size !== "xs" ? ` size=${JSON.stringify(size)}` : "";
      const variant = item.variant;
      const variantProp =
        variant && variant !== "ghost" ? ` variant=${JSON.stringify(variant)}` : "";
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const iconJsx = iconSym ? `<${iconSym} className="size-3.5 shrink-0" />` : "";
      const isIconOnly = size === "icon-xs" || size === "icon-sm";
      return `<InputGroupButton${sizeProp}${variantProp}${disabledAttr}>${iconJsx}${isIconOnly ? "" : labelJsx}</InputGroupButton>`;
    }
    case "input-group-text": {
      ctx.addShadcnImport("@workspace/ui/components/input-group", ["InputGroupText"]);
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const iconJsx = iconSym ? `<${iconSym} className="size-3.5 shrink-0" />` : "";
      const hasText = Boolean(item.label?.trim()) || Boolean(item.bindings?.label);
      return `<InputGroupText>${iconJsx}${hasText ? labelJsx : ""}</InputGroupText>`;
    }
    case "input-otp": {
      ctx.addShadcnImport("@workspace/ui/components/input-otp", ["InputOTP"]);
      const maxLenResolved = ctx.resolveBindingExpr(item, "maxLength");
      const maxLen =
        maxLenResolved.isStatic && maxLenResolved.staticValue !== undefined
          ? Number(maxLenResolved.staticValue) || 6
          : typeof item.propMappings?.maxLength === "number"
            ? item.propMappings.maxLength
            : 6;
      const pattern = item.propMappings?.otpPattern;
      let patternProp = "";
      if (pattern === "digits") {
        ctx.addShadcnImport("input-otp", ["REGEXP_ONLY_DIGITS"]);
        patternProp = " pattern={REGEXP_ONLY_DIGITS}";
      } else if (pattern === "digits_and_chars") {
        ctx.addShadcnImport("input-otp", ["REGEXP_ONLY_DIGITS_AND_CHARS"]);
        patternProp = " pattern={REGEXP_ONLY_DIGITS_AND_CHARS}";
      }
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(v) => ${setterVar}(v)}`
          : "";
      if (item.slots?.content?.children.length) {
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<InputOTP maxLength={${maxLen}}${patternProp}${valProps}${disabledAttr}>${contentSlot}</InputOTP>`;
      }
      return `<InputOTP maxLength={${maxLen}}${patternProp}${valProps}${disabledAttr} />`;
    }
    case "input-otp-group": {
      ctx.addShadcnImport("@workspace/ui/components/input-otp", ["InputOTPGroup"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<InputOTPGroup>${contentSlot}</InputOTPGroup>`;
    }
    case "input-otp-slot": {
      ctx.addShadcnImport("@workspace/ui/components/input-otp", ["InputOTPSlot"]);
      const idx =
        typeof item.propMappings?.slotIndex === "number" ? item.propMappings.slotIndex : 0;
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      return `<InputOTPSlot index={${idx}}${invalidProp} />`;
    }
    case "input-otp-separator": {
      ctx.addShadcnImport("@workspace/ui/components/input-otp", ["InputOTPSeparator"]);
      return `<InputOTPSeparator />`;
    }
    case "textarea": {
      ctx.addShadcnImport("@workspace/ui/components/textarea", ["Textarea"]);
      const phAttr = ctx.renderStringPropAttr(
        item,
        "placeholder",
        "placeholder",
        item.propMappings?.placeholder || item.placeholder || labelText,
      );
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}`
          : valExpr
            ? ` defaultValue={String(${valExpr} ?? "")}`
            : "";
      return `<Textarea${phAttr}${valProps}${disabledAttr}${readOnlyAttr} className="w-full" />`;
    }
    case "select": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["Select"]);
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
          : "";
      const cc = item.collectionConfig;
      const hasComposableSelect =
        Boolean(item.slots?.trigger?.children.length) ||
        Boolean(item.slots?.content?.children.length);
      if (
        hasComposableSelect &&
        !(
          cc?.optionsMode === "dynamic" &&
          cc.itemsBinding?.kind === "state" &&
          cc.itemsBinding.stateName
        )
      ) {
        const triggerSlot = ctx.renderSlotChildrenJsx(item, "trigger", depth + 1);
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Select${valProps}${disabledAttr}>${triggerSlot}${contentSlot}</Select>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/select", [
        "SelectContent",
        "SelectItem",
        "SelectTrigger",
        "SelectValue",
      ]);
      const phAttr = ctx.renderStringPropAttr(item, "placeholder", "placeholder", labelText);
      let itemsJsx = `<SelectItem value="option-1">Option 1</SelectItem><SelectItem value="option-2">Option 2</SelectItem>`;
      if (
        cc?.optionsMode === "dynamic" &&
        cc.itemsBinding?.kind === "state" &&
        cc.itemsBinding.stateName
      ) {
        ctx.needsReadFieldHelper = true;
        const arrExpr = `ctrl.values.${toCamelCase(cc.itemsBinding.stateName)}`;
        const lf = JSON.stringify(cc.labelField || "label");
        const vf = JSON.stringify(cc.valueField || "value");
        itemsJsx = `{(Array.isArray(${arrExpr}) ? ${arrExpr} : []).map((opt: unknown, idx: number) => { const v = String(readStudioField(opt, ${vf}) ?? idx); const l = String(readStudioField(opt, ${lf}) ?? v); return <SelectItem key={v} value={v}>{l}</SelectItem>; })}`;
      } else if (cc?.options && cc.options.length > 0) {
        itemsJsx = cc.options
          .map(
            (o) =>
              `<SelectItem key=${JSON.stringify(o.id)} value=${JSON.stringify(o.value)}>${o.label}</SelectItem>`,
          )
          .join("");
      }
      return `<Select${valProps}${disabledAttr}><SelectTrigger className="w-full"><SelectValue${phAttr} /></SelectTrigger><SelectContent>${itemsJsx}</SelectContent></Select>`;
    }
    case "select-trigger": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectTrigger"]);
      const sizeProp = item.propMappings?.selectSize === "sm" ? ' size="sm"' : "";
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<SelectTrigger${sizeProp}${invalidProp}${disabledAttr} className="w-full">${contentSlot}</SelectTrigger>`;
    }
    case "select-value": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectValue"]);
      const phAttr = ctx.renderStringPropAttr(item, "placeholder", "placeholder", labelText);
      return `<SelectValue${phAttr} />`;
    }
    case "select-content": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectContent"]);
      const posProp =
        item.propMappings?.alignItemWithTrigger === false ? ' position="popper"' : "";
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<SelectContent${posProp}>${contentSlot}</SelectContent>`;
    }
    case "select-group": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectGroup"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<SelectGroup>${contentSlot}</SelectGroup>`;
    }
    case "select-label": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectLabel"]);
      return `<SelectLabel>${labelJsx}</SelectLabel>`;
    }
    case "select-item": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectItem"]);
      const val = item.propMappings?.value || item.id;
      return `<SelectItem value=${JSON.stringify(val)}${disabledAttr}>${labelJsx}</SelectItem>`;
    }
    case "select-separator": {
      ctx.addShadcnImport("@workspace/ui/components/select", ["SelectSeparator"]);
      return `<SelectSeparator />`;
    }
    case "combobox": {
      const hasComposableCombobox =
        Boolean(item.slots?.input?.children.length) ||
        Boolean(item.slots?.content?.children.length);
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
          : "";
      if (hasComposableCombobox) {
        ctx.addShadcnImport("@workspace/ui/components/combobox", ["Combobox"]);
        const multipleProp = item.propMappings?.multiple ? " multiple" : "";
        const autoHighlightProp = item.propMappings?.autoHighlight ? " autoHighlight" : "";
        const inputSlot = ctx.renderSlotChildrenJsx(item, "input", depth + 1);
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<Combobox${multipleProp}${autoHighlightProp}${valProps}${disabledAttr}>${inputSlot}${contentSlot}</Combobox>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/select", [
        "Select",
        "SelectContent",
        "SelectItem",
        "SelectTrigger",
        "SelectValue",
      ]);
      const phAttr = ctx.renderStringPropAttr(item, "placeholder", "placeholder", "Search...");
      const opts = item.collectionConfig?.options || [
        { id: "opt-1", label: "Option 1", value: "option-1" },
        { id: "opt-2", label: "Option 2", value: "option-2" },
      ];
      const itemsJsx = opts
        .map(
          (o) =>
            `<SelectItem key=${JSON.stringify(o.id)} value=${JSON.stringify(o.value)}>${o.label}</SelectItem>`,
        )
        .join("");
      return `<Select${valProps}${disabledAttr}><SelectTrigger className="w-full"><SelectValue${phAttr} /></SelectTrigger><SelectContent>${itemsJsx}</SelectContent></Select>`;
    }
    case "combobox-input": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxInput"]);
      const phAttr = ctx.renderStringPropAttr(item, "placeholder", "placeholder", "Select a framework");
      const showClearProp = item.propMappings?.showClear ? " showClear" : "";
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      return `<ComboboxInput${phAttr}${showClearProp}${invalidProp}${disabledAttr} />`;
    }
    case "combobox-content": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxContent"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ComboboxContent>${contentSlot}</ComboboxContent>`;
    }
    case "combobox-empty": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxEmpty"]);
      return `<ComboboxEmpty>${labelJsx}</ComboboxEmpty>`;
    }
    case "combobox-list": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxList"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ComboboxList>${contentSlot}</ComboboxList>`;
    }
    case "combobox-group": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxGroup"]);
      const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<ComboboxGroup>${contentSlot}</ComboboxGroup>`;
    }
    case "combobox-label": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxLabel"]);
      return `<ComboboxLabel>${labelJsx}</ComboboxLabel>`;
    }
    case "combobox-item": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxItem"]);
      const val = item.propMappings?.value || item.id;
      return `<ComboboxItem value=${JSON.stringify(val)}${disabledAttr}>${labelJsx}</ComboboxItem>`;
    }
    case "combobox-separator": {
      ctx.addShadcnImport("@workspace/ui/components/combobox", ["ComboboxSeparator"]);
      return `<ComboboxSeparator />`;
    }
    case "radio-group": {
      ctx.addShadcnImport("@workspace/ui/components/radio-group", ["RadioGroup"]);
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => ${setterVar}(v)}`
          : "";
      const defaultVal =
        typeof item.propMappings?.defaultValue === "string" &&
        item.propMappings.defaultValue.trim()
          ? item.propMappings.defaultValue.trim()
          : undefined;
      const defaultValProp =
        !valProps && defaultVal ? ` defaultValue=${JSON.stringify(defaultVal)}` : "";
      const orientationProp =
        item.propMappings?.orientation === "horizontal" ? ' orientation="horizontal"' : "";
      if (item.slots?.content?.children.length) {
        const contentSlot = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
        return `<RadioGroup${valProps}${defaultValProp}${orientationProp}${disabledAttr}>${contentSlot}</RadioGroup>`;
      }
      ctx.addShadcnImport("@workspace/ui/components/radio-group", ["RadioGroupItem"]);
      ctx.addShadcnImport("@workspace/ui/components/label", ["Label"]);
      const opts = item.collectionConfig?.options || [
        { id: "opt-1", label: "Option 1", value: "option-1" },
        { id: "opt-2", label: "Option 2", value: "option-2" },
      ];
      const itemsJsx = opts
        .map(
          (o) =>
            `<div key=${JSON.stringify(o.id)} className="flex items-center gap-2"><RadioGroupItem value=${JSON.stringify(o.value)} id=${JSON.stringify(`${safeId}_${o.id}`)} /><Label htmlFor=${JSON.stringify(`${safeId}_${o.id}`)}>${o.label}</Label></div>`,
        )
        .join("");
      return `<RadioGroup${valProps}${defaultValProp}${orientationProp}${disabledAttr}>${itemsJsx}</RadioGroup>`;
    }
    case "radio-group-item": {
      ctx.addShadcnImport("@workspace/ui/components/radio-group", ["RadioGroupItem"]);
      const val = item.propMappings?.value || item.id;
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      const hasLabel = Boolean(item.label?.trim()) || Boolean(item.bindings?.label);
      if (hasLabel) {
        ctx.addShadcnImport("@workspace/ui/components/label", ["Label"]);
        return `<div className="flex items-center gap-2"><RadioGroupItem value=${JSON.stringify(val)} id=${JSON.stringify(safeId)}${invalidProp}${disabledAttr} /><Label htmlFor=${JSON.stringify(safeId)}>${labelJsx}</Label></div>`;
      }
      return `<RadioGroupItem value=${JSON.stringify(val)}${invalidProp}${disabledAttr} />`;
    }
    case "switch": {
      ctx.addShadcnImport("@workspace/ui/components/switch", ["Switch"]);
      const chk = ctx.resolveBindingExpr(item, "checked");
      const chkExpr = chk.expr || valExpr;
      const chkSetter = chk.setter || setterVar;
      const checkedProps =
        chkExpr && chkSetter
          ? ` checked={Boolean(${chkExpr})} onCheckedChange={(c) => ${chkSetter}(c)}`
          : chkExpr
            ? ` checked={Boolean(${chkExpr})}`
            : item.propMappings?.defaultChecked
              ? " defaultChecked"
              : "";
      const sizeProp = item.propMappings?.switchSize === "sm" ? ' size="sm"' : "";
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      return `<Switch${sizeProp}${checkedProps}${invalidProp}${disabledAttr} />`;
    }
    case "checkbox": {
      ctx.addShadcnImport("@workspace/ui/components/checkbox", ["Checkbox"]);
      const chk = ctx.resolveBindingExpr(item, "checked");
      const chkExpr = chk.expr || valExpr;
      const chkSetter = chk.setter || setterVar;
      const checkedProps =
        chkExpr && chkSetter
          ? ` checked={Boolean(${chkExpr})} onCheckedChange={(c) => ${chkSetter}(Boolean(c))}`
          : chkExpr
            ? ` checked={Boolean(${chkExpr})}`
            : item.propMappings?.defaultChecked
              ? " defaultChecked"
              : "";
      const invalidProp = item.propMappings?.invalid ? " aria-invalid" : "";
      return `<Checkbox${checkedProps}${invalidProp}${disabledAttr} />`;
    }
    case "slider": {
      ctx.addShadcnImport("@workspace/ui/components/slider", ["Slider"]);
      const minRes = ctx.resolveBindingExpr(item, "min");
      const maxRes = ctx.resolveBindingExpr(item, "max");
      const stepRes = ctx.resolveBindingExpr(item, "step");
      const minVal =
        minRes.isStatic && minRes.staticValue !== undefined
          ? Number(minRes.staticValue)
          : 0;
      const maxVal =
        maxRes.isStatic && maxRes.staticValue !== undefined
          ? Number(maxRes.staticValue)
          : 100;
      const stepVal =
        stepRes.isStatic && stepRes.staticValue !== undefined
          ? Number(stepRes.staticValue)
          : 1;
      const rawDefault = item.propMappings?.defaultValue;
      const defaultArr =
        typeof rawDefault === "string" && rawDefault.trim()
          ? rawDefault
              .split(",")
              .map((p) => Number(p.trim()))
              .filter((n) => Number.isFinite(n))
          : typeof rawDefault === "number" && Number.isFinite(rawDefault)
            ? [rawDefault]
            : [];
      const defaultProp =
        defaultArr.length > 0 ? ` defaultValue={${JSON.stringify(defaultArr)}}` : " defaultValue={[50]}";
      const valProps =
        valExpr && setterVar
          ? ` value={[Number(${valExpr}) || 0]} onValueChange={(vals) => ${setterVar}(vals[0] ?? 0)}`
          : valExpr
            ? ` value={[Number(${valExpr}) || 0]}`
            : defaultProp;
      const orientationProp =
        item.propMappings?.orientation === "vertical" ? ' orientation="vertical"' : "";
      return `<Slider${valProps} min={${minVal}} max={${maxVal}} step={${stepVal}}${orientationProp}${disabledAttr} />`;
    }
    case "toggle": {
      ctx.addShadcnImport("@workspace/ui/components/toggle", ["Toggle"]);
      const prs = ctx.resolveBindingExpr(item, "pressed");
      const pressedProps =
        prs.expr && prs.setter
          ? ` pressed={Boolean(${prs.expr})} onPressedChange={(p) => ${prs.setter}(p)}`
          : "";
      return `<Toggle variant="${item.variant || "outline"}"${pressedProps}${disabledAttr}>${labelJsx}</Toggle>`;
    }
    case "toggle-group": {
      ctx.addShadcnImport("@workspace/ui/components/toggle-group", [
        "ToggleGroup",
        "ToggleGroupItem",
      ]);
      const opts = item.collectionConfig?.options || [
        { id: "opt-1", label: "A", value: "a" },
        { id: "opt-2", label: "B", value: "b" },
      ];
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onValueChange={(v) => v && ${setterVar}(v)}`
          : "";
      const itemsJsx = opts
        .map(
          (o) =>
            `<ToggleGroupItem key=${JSON.stringify(o.id)} value=${JSON.stringify(o.value)}>${o.label}</ToggleGroupItem>`,
        )
        .join("");
      return `<ToggleGroup type="single" variant="${item.variant || "outline"}"${valProps}${disabledAttr}>${itemsJsx}</ToggleGroup>`;
    }
    case "calendar": {
      ctx.addShadcnImport("@workspace/ui/components/calendar", ["Calendar"]);
      const modeRes = ctx.resolveBindingExpr(item, "calendarMode");
      const rawMode =
        modeRes.isStatic && modeRes.staticValue
          ? String(modeRes.staticValue)
          : item.propMappings?.calendarMode || "single";
      const mode = rawMode === "range" || rawMode === "multiple" ? rawMode : "single";
      const captionRes = ctx.resolveBindingExpr(item, "captionLayout");
      const rawCaption =
        captionRes.isStatic && captionRes.staticValue
          ? String(captionRes.staticValue)
          : item.propMappings?.captionLayout || "label";
      const captionAttr =
        rawCaption === "dropdown" ||
        rawCaption === "dropdown-months" ||
        rawCaption === "dropdown-years"
          ? ` captionLayout="${rawCaption}"`
          : "";
      const weekRes = ctx.resolveBindingExpr(item, "showWeekNumber");
      const showWeekNumber =
        item.propMappings?.showWeekNumber !== undefined
          ? Boolean(item.propMappings.showWeekNumber)
          : weekRes.isStatic
            ? Boolean(weekRes.staticValue)
            : false;
      const weekAttr = showWeekNumber ? " showWeekNumber" : "";
      const outsideRes = ctx.resolveBindingExpr(item, "showOutsideDays");
      const showOutsideDays =
        item.propMappings?.showOutsideDays !== undefined
          ? item.propMappings.showOutsideDays !== false
          : outsideRes.isStatic
            ? outsideRes.staticValue !== false
            : true;
      const outsideAttr = showOutsideDays ? "" : " showOutsideDays={false}";
      const btnVarRes = ctx.resolveBindingExpr(item, "buttonVariant");
      const rawBtnVar =
        btnVarRes.isStatic && btnVarRes.staticValue
          ? String(btnVarRes.staticValue)
          : item.propMappings?.buttonVariant || "ghost";
      const btnVarAttr =
        rawBtnVar === "outline" || rawBtnVar === "default" || rawBtnVar === "secondary"
          ? ` buttonVariant="${rawBtnVar}"`
          : "";
      const valProps =
        valExpr && setterVar
          ? ` selected={${valExpr} ? new Date(String(${valExpr})) : undefined} onSelect={(d) => ${setterVar}(d ? d.toISOString() : "")}`
          : "";
      return `<Calendar mode="${mode}"${captionAttr}${weekAttr}${outsideAttr}${btnVarAttr}${valProps}${disabledAttr} />`;
    }
    case "date-picker": {
      ctx.addShadcnImport("@workspace/ui/components/popover", [
        "Popover",
        "PopoverContent",
        "PopoverTrigger",
      ]);
      ctx.addShadcnImport("@workspace/ui/components/calendar", ["Calendar"]);
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      ctx.addShadcnImport("date-fns", ["format"]);
      ctx.lucideImports.add("Calendar as CalendarIcon");

      const dpVariantRes = ctx.resolveBindingExpr(item, "datePickerVariant");
      const rawDpVariant =
        dpVariantRes.isStatic && dpVariantRes.staticValue
          ? String(dpVariantRes.staticValue)
          : item.propMappings?.datePickerVariant || "button";
      const isInputVariant = rawDpVariant === "input";
      if (isInputVariant) {
        ctx.addShadcnImport("@workspace/ui/components/input", ["Input"]);
      }

      const dpFormatRes = ctx.resolveBindingExpr(item, "dateFormat");
      const rawDpFormat =
        dpFormatRes.isStatic && dpFormatRes.staticValue
          ? String(dpFormatRes.staticValue)
          : item.propMappings?.dateFormat || "PPP";
      const dateFormat =
        rawDpFormat === "PP" || rawDpFormat === "P" || rawDpFormat === "yyyy-MM-dd"
          ? rawDpFormat
          : "PPP";

      const phRes = ctx.resolveBindingExpr(item, "placeholder");
      const placeholder =
        phRes.isStatic && phRes.staticValue
          ? String(phRes.staticValue)
          : item.propMappings?.placeholder || "Pick a date";

      const modeRes = ctx.resolveBindingExpr(item, "calendarMode");
      const rawMode =
        modeRes.isStatic && modeRes.staticValue
          ? String(modeRes.staticValue)
          : item.propMappings?.calendarMode || "single";
      const mode = rawMode === "range" || rawMode === "multiple" ? rawMode : "single";

      const captionRes = ctx.resolveBindingExpr(item, "captionLayout");
      const rawCaption =
        captionRes.isStatic && captionRes.staticValue
          ? String(captionRes.staticValue)
          : item.propMappings?.captionLayout || "label";
      const captionAttr =
        rawCaption === "dropdown" ||
        rawCaption === "dropdown-months" ||
        rawCaption === "dropdown-years"
          ? ` captionLayout="${rawCaption}"`
          : "";
      const weekRes = ctx.resolveBindingExpr(item, "showWeekNumber");
      const showWeekNumber =
        item.propMappings?.showWeekNumber !== undefined
          ? Boolean(item.propMappings.showWeekNumber)
          : weekRes.isStatic
            ? Boolean(weekRes.staticValue)
            : false;
      const weekAttr = showWeekNumber ? " showWeekNumber" : "";
      const outsideRes = ctx.resolveBindingExpr(item, "showOutsideDays");
      const showOutsideDays =
        item.propMappings?.showOutsideDays !== undefined
          ? item.propMappings.showOutsideDays !== false
          : outsideRes.isStatic
            ? outsideRes.staticValue !== false
            : true;
      const outsideAttr = showOutsideDays ? "" : " showOutsideDays={false}";
      const btnVarRes = ctx.resolveBindingExpr(item, "buttonVariant");
      const rawBtnVar =
        btnVarRes.isStatic && btnVarRes.staticValue
          ? String(btnVarRes.staticValue)
          : item.propMappings?.buttonVariant || "ghost";
      const btnVarAttr =
        rawBtnVar === "outline" || rawBtnVar === "default" || rawBtnVar === "secondary"
          ? ` buttonVariant="${rawBtnVar}"`
          : "";
      const valProps =
        valExpr && setterVar
          ? ` selected={${valExpr} ? new Date(String(${valExpr})) : undefined} onSelect={(d) => ${setterVar}(d ? d.toISOString() : "")}`
          : "";

      const triggerJsx = isInputVariant
        ? `<div className="relative flex items-center w-full"><Input placeholder=${JSON.stringify(placeholder)} value={${valExpr ? `${valExpr} ? format(new Date(String(${valExpr})), ${JSON.stringify(dateFormat)}) : ""` : `""`}} readOnly${disabledAttr} className="pr-8" /><PopoverTrigger asChild><Button type="button" variant="ghost" size="icon"${disabledAttr} className="absolute right-1 size-7"><CalendarIcon className="size-4" /></Button></PopoverTrigger></div>`
        : `<PopoverTrigger asChild><Button variant="outline"${disabledAttr} className="w-full justify-start text-left font-normal"><CalendarIcon className="mr-2 size-4" />{${valExpr ? `${valExpr} ? format(new Date(String(${valExpr})), ${JSON.stringify(dateFormat)}) : <span>${placeholder}</span>` : `<span>${placeholder}</span>`}}</Button></PopoverTrigger>`;

      return `<Popover>${triggerJsx}<PopoverContent className="w-auto p-0"><Calendar mode="${mode}"${captionAttr}${weekAttr}${outsideAttr}${btnVarAttr}${valProps}${disabledAttr} /></PopoverContent></Popover>`;
    }
    case "questionnaire": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["Questionnaire"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      const shortcutsRes = ctx.resolveBindingExpr(item, "shortcuts");
      const shortcuts =
        item.propMappings?.shortcuts || (shortcutsRes.isStatic && Boolean(shortcutsRes.staticValue));
      return `<Questionnaire${shortcuts ? " shortcuts" : ""}${disabledAttr}>${content}</Questionnaire>`;
    }
    case "questionnaire-progress": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireProgress"]);
      return `<QuestionnaireProgress />`;
    }
    case "questionnaire-item": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireItem"]);
      const nameRes = ctx.resolveBindingExpr(item, "value");
      const itemName =
        nameRes.isStatic && nameRes.staticValue
          ? String(nameRes.staticValue)
          : item.propMappings?.value || labelText || "step";
      const reqRes = ctx.resolveBindingExpr(item, "required");
      const isRequired =
        item.propMappings?.required || (reqRes.isStatic && Boolean(reqRes.staticValue));
      const multRes = ctx.resolveBindingExpr(item, "multiple");
      const isMultiple =
        item.propMappings?.multiple || (multRes.isStatic && Boolean(multRes.staticValue));
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<QuestionnaireItem name=${JSON.stringify(itemName)}${isRequired ? " required" : ""}${isMultiple ? " multiple" : ""}${disabledAttr}>${content}</QuestionnaireItem>`;
    }
    case "questionnaire-title": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireTitle"]);
      return `<QuestionnaireTitle>${labelJsx}</QuestionnaireTitle>`;
    }
    case "questionnaire-description": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireDescription"]);
      return `<QuestionnaireDescription>${labelJsx}</QuestionnaireDescription>`;
    }
    case "questionnaire-choices": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireChoices"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<QuestionnaireChoices>${content}</QuestionnaireChoices>`;
    }
    case "questionnaire-choice": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireChoice"]);
      const valRes = ctx.resolveBindingExpr(item, "value");
      const choiceVal =
        valRes.isStatic && valRes.staticValue
          ? String(valRes.staticValue)
          : item.propMappings?.value || labelText || "option";
      const descText = ctx.renderTextSlotContent(
        item,
        "description",
        item.propMappings?.descriptionBinding || "",
      );
      return `<QuestionnaireChoice value=${JSON.stringify(choiceVal)}${disabledAttr}><span className="font-medium">${labelJsx}</span>${descText ? `<span className="text-muted-foreground">${descText}</span>` : ""}</QuestionnaireChoice>`;
    }
    case "questionnaire-input": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireInput"]);
      const phRes = ctx.resolveBindingExpr(item, "placeholder");
      const ph =
        phRes.isStatic && phRes.staticValue
          ? String(phRes.staticValue)
          : item.propMappings?.placeholder || "Type another answer...";
      return `<QuestionnaireInput aria-label=${JSON.stringify(labelText || "Another answer")} placeholder=${JSON.stringify(ph)}${disabledAttr} />`;
    }
    case "questionnaire-error": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireError"]);
      return `<QuestionnaireError />`;
    }
    case "questionnaire-actions": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireActions"]);
      const content = ctx.renderSlotChildrenJsx(item, "content", depth + 1);
      return `<QuestionnaireActions>${content}</QuestionnaireActions>`;
    }
    case "questionnaire-previous": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnairePrevious"]);
      return `<QuestionnairePrevious${disabledAttr} />`;
    }
    case "questionnaire-skip": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireSkip"]);
      return `<QuestionnaireSkip${disabledAttr} />`;
    }
    case "questionnaire-next": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireNext"]);
      return `<QuestionnaireNext${disabledAttr} />`;
    }
    case "questionnaire-submit": {
      ctx.addShadcnImport("@workspace/ui/components/questionnaire", ["QuestionnaireSubmit"]);
      return `<QuestionnaireSubmit${disabledAttr} />`;
    }
    case "field": {
      ctx.addShadcnImport("@workspace/ui/components/field", [
        "Field",
        "FieldDescription",
        "FieldError",
        "FieldLabel",
      ]);
      const descText = ctx.renderTextSlotContent(item, "description", "");
      const errRes = ctx.resolveBindingExpr(item, "error");
      const controlJsx = ctx.renderSlotChildrenJsx(item, "control", depth + 1);
      const errJsx =
        !errRes.isStatic && errRes.expr
          ? `{${errRes.expr} && <FieldError>{String(${errRes.expr})}</FieldError>}`
          : errRes.staticValue
            ? `<FieldError>${String(errRes.staticValue)}</FieldError>`
            : "";
      return `<Field><FieldLabel>${labelJsx}</FieldLabel>${controlJsx}${descText ? `<FieldDescription>${descText}</FieldDescription>` : ""}${errJsx}</Field>`;
    }
    default:
      return null;
  }
}
