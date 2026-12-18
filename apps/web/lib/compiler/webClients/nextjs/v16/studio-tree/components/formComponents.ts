import { StudioComponentNode } from "@workspace/canvas";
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
  } = attrs;

  switch (item.componentType) {
    case "button": {
      ctx.addShadcnImport("@workspace/ui/components/button", ["Button"]);
      const sizeResolved = ctx.resolveBindingExpr(item, "buttonSize");
      const btnSize =
        sizeResolved.isStatic && sizeResolved.staticValue
          ? String(sizeResolved.staticValue)
          : item.propMappings?.buttonSize || "default";
      const loadingResolved = ctx.resolveBindingExpr(item, "loading");
      const spinnerJsx =
        !loadingResolved.isStatic && loadingResolved.expr
          ? `{Boolean(${loadingResolved.expr}) && <Spinner className="size-3 mr-1" />}`
          : "";
      if (spinnerJsx) {
        ctx.addShadcnImport("@workspace/ui/components/spinner", ["Spinner"]);
      }
      const iconSym = ctx.resolveOptionalLucideIconSym(item);
      const posRes = ctx.resolveBindingExpr(item, "iconPosition");
      const iconPos =
        posRes.isStatic && posRes.staticValue
          ? String(posRes.staticValue)
          : item.propMappings?.iconPosition || "left";
      const iconJsx = iconSym ? `<${iconSym} className="size-4 shrink-0" />` : "";
      const isIconOnly = btnSize === "icon" && Boolean(iconSym);
      const innerJsx = isIconOnly
        ? `${spinnerJsx}${iconJsx}`
        : iconPos === "right"
          ? `${spinnerJsx}${labelJsx}${iconJsx}`
          : `${spinnerJsx}${iconJsx}${labelJsx}`;
      return `<Button variant="${item.variant || "default"}" size="${btnSize}"${disabledAttr}${clickAttr} className="cursor-pointer gap-1.5">${innerJsx}</Button>`;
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
        item.propMappings?.placeholder || item.placeholder || labelText,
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
    case "input-otp": {
      ctx.addShadcnImport("@workspace/ui/components/input-otp", ["InputOTP"]);
      const maxLenResolved = ctx.resolveBindingExpr(item, "maxLength");
      const maxLen =
        maxLenResolved.isStatic && maxLenResolved.staticValue
          ? Number(maxLenResolved.staticValue) || 6
          : 6;
      const valProps =
        valExpr && setterVar
          ? ` value={String(${valExpr} ?? "")} onChange={(v) => ${setterVar}(v)}`
          : "";
      return `<InputOTP maxLength={${maxLen}}${valProps}${disabledAttr} />`;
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
      const valProps =
        valExpr && setterVar
          ? ` selected={${valExpr} ? new Date(String(${valExpr})) : undefined} onSelect={(d) => ${setterVar}(d ? d.toISOString() : "")}`
          : "";
      return `<Calendar mode="single"${valProps} />`;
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
