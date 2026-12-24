import type { EventTargetRef } from "@workspace/types";
import type { ComboboxOption } from "./ActionFlowCombobox";

export const EVENT_TARGET_REF_OPTIONS: Array<{
  value: EventTargetRef;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "currentTarget",
    label: "e.currentTarget (Bound Element)",
    shortLabel: "e.currentTarget",
    description:
      "The element this handler is attached to. Safe when clicking icons or spans inside a button.",
  },
  {
    value: "target",
    label: "e.target (Hit Element)",
    shortLabel: "e.target",
    description:
      "The deepest element that actually received the event (may be a child node).",
  },
  {
    value: "event",
    label: "e (Event Object)",
    shortLabel: "e",
    description:
      "Properties on the React SyntheticEvent itself (e.key, e.clientX, e.shiftKey, etc.).",
  },
];

const BASE_ELEMENT_PROPS: ComboboxOption[] = [
  { value: "value", label: "value", type: "string", description: "Form control value" },
  { value: "id", label: "id", type: "string", description: "Element id attribute" },
  { value: "name", label: "name", type: "string", description: "Element name attribute" },
  { value: "dataset.id", label: "dataset.id", type: "string", description: "data-id attribute" },
  { value: "textContent", label: "textContent", type: "string", description: "Text inside element" },
  { value: "innerText", label: "innerText", type: "string", description: "Rendered text content" },
  { value: "className", label: "className", type: "string", description: "CSS class list string" },
  { value: "disabled", label: "disabled", type: "boolean", description: "Disabled state" },
  { value: "checked", label: "checked", type: "boolean", description: "Checkbox / radio checked state" },
  { value: "tabIndex", label: "tabIndex", type: "number", description: "Tab index" },
  { value: "role", label: "role", type: "string", description: "ARIA role" },
  { value: "aria-label", label: "aria-label", type: "string", description: "Accessible label" },
];

const BASE_EVENT_PROPS: ComboboxOption[] = [
  { value: "type", label: "type", type: "string", description: "DOM event type name" },
  { value: "timeStamp", label: "timeStamp", type: "number", description: "Timestamp in ms" },
  { value: "isTrusted", label: "isTrusted", type: "boolean", description: "True if user-initiated" },
  { value: "bubbles", label: "bubbles", type: "boolean", description: "Whether event bubbles" },
  { value: "cancelable", label: "cancelable", type: "boolean", description: "Whether preventDefault works" },
  { value: "defaultPrevented", label: "defaultPrevented", type: "boolean", description: "True if prevented" },
  { value: "eventPhase", label: "eventPhase", type: "number", description: "1=capture, 2=target, 3=bubble" },
];

const MOUSE_ELEMENT_PROPS: ComboboxOption[] = [
  { value: "dataset.id", label: "dataset.id", type: "string", description: "data-id attribute" },
  { value: "dataset.value", label: "dataset.value", type: "string", description: "data-value attribute" },
  { value: "id", label: "id", type: "string", description: "Element id attribute" },
  { value: "name", label: "name", type: "string", description: "Element name attribute" },
  { value: "value", label: "value", type: "string", description: "Button value attribute" },
  { value: "href", label: "href", type: "string", description: "Anchor href attribute" },
  { value: "textContent", label: "textContent", type: "string", description: "Text inside element" },
  { value: "aria-expanded", label: "aria-expanded", type: "string", description: "Expanded ARIA state" },
  { value: "aria-pressed", label: "aria-pressed", type: "string", description: "Pressed ARIA state" },
];

const MOUSE_EVENT_PROPS: ComboboxOption[] = [
  { value: "clientX", label: "clientX", type: "number", description: "Viewport X coordinate" },
  { value: "clientY", label: "clientY", type: "number", description: "Viewport Y coordinate" },
  { value: "pageX", label: "pageX", type: "number", description: "Document X coordinate" },
  { value: "pageY", label: "pageY", type: "number", description: "Document Y coordinate" },
  { value: "screenX", label: "screenX", type: "number", description: "Screen X coordinate" },
  { value: "screenY", label: "screenY", type: "number", description: "Screen Y coordinate" },
  { value: "button", label: "button", type: "number", description: "0=left, 1=middle, 2=right" },
  { value: "buttons", label: "buttons", type: "number", description: "Pressed button bitmask" },
  { value: "detail", label: "detail", type: "number", description: "Click count" },
  { value: "ctrlKey", label: "ctrlKey", type: "boolean", description: "Ctrl held" },
  { value: "metaKey", label: "metaKey", type: "boolean", description: "Cmd/Meta held" },
  { value: "shiftKey", label: "shiftKey", type: "boolean", description: "Shift held" },
  { value: "altKey", label: "altKey", type: "boolean", description: "Alt/Option held" },
  { value: "relatedTarget", label: "relatedTarget", type: "Element", description: "Element entered from / left to" },
];

const INPUT_ELEMENT_PROPS: ComboboxOption[] = [
  { value: "value", label: "value", type: "string", description: "Current input/select/textarea value" },
  { value: "valueAsNumber", label: "valueAsNumber", type: "number", description: "Numeric input value" },
  { value: "checked", label: "checked", type: "boolean", description: "Checkbox / radio checked state" },
  { value: "indeterminate", label: "indeterminate", type: "boolean", description: "Checkbox indeterminate state" },
  { value: "name", label: "name", type: "string", description: "Field name attribute" },
  { value: "id", label: "id", type: "string", description: "Element id attribute" },
  { value: "files", label: "files", type: "FileList", description: "Selected files on <input type='file'>" },
  { value: "files[0]", label: "files[0]", type: "File", description: "First selected file" },
  { value: "files[0].name", label: "files[0].name", type: "string", description: "First selected file name" },
  { value: "files[0].size", label: "files[0].size", type: "number", description: "First selected file size (bytes)" },
  { value: "files[0].type", label: "files[0].type", type: "string", description: "First selected file MIME type" },
  { value: "selectedIndex", label: "selectedIndex", type: "number", description: "Selected <select> option index" },
  { value: "validity.valid", label: "validity.valid", type: "boolean", description: "HTML5 constraint validity" },
  { value: "validationMessage", label: "validationMessage", type: "string", description: "Browser validation message" },
  { value: "selectionStart", label: "selectionStart", type: "number", description: "Cursor / selection start" },
  { value: "selectionEnd", label: "selectionEnd", type: "number", description: "Cursor / selection end" },
];

const SUBMIT_ELEMENT_PROPS: ComboboxOption[] = [
  { value: "formData.email", label: "formData.email", type: "string", description: "new FormData(el).get('email')" },
  { value: "formData.name", label: "formData.name", type: "string", description: "new FormData(el).get('name')" },
  { value: "id", label: "id", type: "string", description: "Form id attribute" },
  { value: "name", label: "name", type: "string", description: "Form name attribute" },
  { value: "action", label: "action", type: "string", description: "Form action URL" },
  { value: "method", label: "method", type: "string", description: "Form HTTP method" },
  { value: "noValidate", label: "noValidate", type: "boolean", description: "Form noValidate flag" },
];

const SUBMIT_EVENT_PROPS: ComboboxOption[] = [
  { value: "nativeEvent.submitter.name", label: "nativeEvent.submitter.name", type: "string", description: "Submit button name" },
  { value: "nativeEvent.submitter.value", label: "nativeEvent.submitter.value", type: "string", description: "Submit button value" },
];

const KEYBOARD_EVENT_PROPS: ComboboxOption[] = [
  { value: "key", label: "key", type: "string", description: "Key value (e.g. Enter, Escape, a)" },
  { value: "code", label: "code", type: "string", description: "Physical key code (e.g. KeyA, Space)" },
  { value: "repeat", label: "repeat", type: "boolean", description: "True if key is held down" },
  { value: "ctrlKey", label: "ctrlKey", type: "boolean", description: "Ctrl held" },
  { value: "metaKey", label: "metaKey", type: "boolean", description: "Cmd/Meta held" },
  { value: "shiftKey", label: "shiftKey", type: "boolean", description: "Shift held" },
  { value: "altKey", label: "altKey", type: "boolean", description: "Alt/Option held" },
  { value: "nativeEvent.isComposing", label: "nativeEvent.isComposing", type: "boolean", description: "IME composition active" },
];

const FOCUS_EVENT_PROPS: ComboboxOption[] = [
  { value: "relatedTarget.id", label: "relatedTarget.id", type: "string", description: "ID of previous/next focused element" },
  { value: "relatedTarget.name", label: "relatedTarget.name", type: "string", description: "Name of previous/next focused element" },
];

const DRAG_EVENT_PROPS: ComboboxOption[] = [
  { value: "clientX", label: "clientX", type: "number", description: "Viewport X coordinate" },
  { value: "clientY", label: "clientY", type: "number", description: "Viewport Y coordinate" },
  { value: "dataTransfer.files", label: "dataTransfer.files", type: "FileList", description: "Dropped files" },
  { value: "ctrlKey", label: "ctrlKey", type: "boolean", description: "Ctrl held" },
  { value: "shiftKey", label: "shiftKey", type: "boolean", description: "Shift held" },
  { value: "altKey", label: "altKey", type: "boolean", description: "Alt/Option held" },
];

const SCROLL_ELEMENT_PROPS: ComboboxOption[] = [
  { value: "scrollTop", label: "scrollTop", type: "number", description: "Vertical scroll offset (px)" },
  { value: "scrollLeft", label: "scrollLeft", type: "number", description: "Horizontal scroll offset (px)" },
  { value: "scrollHeight", label: "scrollHeight", type: "number", description: "Total scrollable height (px)" },
  { value: "scrollWidth", label: "scrollWidth", type: "number", description: "Total scrollable width (px)" },
  { value: "clientHeight", label: "clientHeight", type: "number", description: "Visible inner height (px)" },
  { value: "clientWidth", label: "clientWidth", type: "number", description: "Visible inner width (px)" },
];

function dedupeOptions(lists: Array<{ group?: string; items: ComboboxOption[] }>): ComboboxOption[] {
  const seen = new Set<string>();
  const out: ComboboxOption[] = [];
  for (const { group, items } of lists) {
    for (const opt of items) {
      if (!seen.has(opt.value)) {
        seen.add(opt.value);
        out.push(group && !opt.group ? { ...opt, group } : opt);
      }
    }
  }
  return out;
}

/**
 * Returns real-world HTML/DOM/React property suggestions tailored to the
 * action's trigger event type and selected target reference.
 */
export function getEventTargetPropSuggestions(
  eventType?: string,
  targetRef: EventTargetRef = "currentTarget",
): ComboboxOption[] {
  const evt = (eventType || "click").toLowerCase();
  const suggestedGroup = `Suggested (${eventType || "click"})`;

  if (targetRef === "event") {
    if (evt === "keydown" || evt === "keyup") {
      return dedupeOptions([
        { group: suggestedGroup, items: KEYBOARD_EVENT_PROPS },
        { group: "Event Meta", items: BASE_EVENT_PROPS },
      ]);
    }
    if (evt === "submit") {
      return dedupeOptions([
        { group: suggestedGroup, items: SUBMIT_EVENT_PROPS },
        { group: "Event Meta", items: BASE_EVENT_PROPS },
      ]);
    }
    if (evt === "focus" || evt === "blur") {
      return dedupeOptions([
        { group: suggestedGroup, items: FOCUS_EVENT_PROPS },
        { group: "Event Meta", items: BASE_EVENT_PROPS },
      ]);
    }
    if (evt === "drag") {
      return dedupeOptions([
        { group: suggestedGroup, items: DRAG_EVENT_PROPS },
        { group: "Event Meta", items: BASE_EVENT_PROPS },
      ]);
    }
    if (evt === "change" || evt === "input") {
      return dedupeOptions([
        {
          group: suggestedGroup,
          items: [
            { value: "nativeEvent.data", label: "nativeEvent.data", type: "string", description: "Inserted character/data" },
            { value: "nativeEvent.inputType", label: "nativeEvent.inputType", type: "string", description: "Input edit type" },
            { value: "nativeEvent.isComposing", label: "nativeEvent.isComposing", type: "boolean", description: "IME composition active" },
          ],
        },
        { group: "Event Meta", items: BASE_EVENT_PROPS },
      ]);
    }
    if (
      evt === "click" ||
      evt === "dblclick" ||
      evt === "doubleclick" ||
      evt === "hover" ||
      evt === "mouseenter" ||
      evt === "mouseleave"
    ) {
      return dedupeOptions([
        { group: suggestedGroup, items: MOUSE_EVENT_PROPS },
        { group: "Event Meta", items: BASE_EVENT_PROPS },
      ]);
    }
    return dedupeOptions([{ group: "Event Meta", items: BASE_EVENT_PROPS }]);
  }

  if (evt === "change" || evt === "input") {
    return dedupeOptions([
      { group: suggestedGroup, items: INPUT_ELEMENT_PROPS },
      { group: "Element & DOM", items: BASE_ELEMENT_PROPS },
    ]);
  }
  if (evt === "submit") {
    return dedupeOptions([
      { group: suggestedGroup, items: SUBMIT_ELEMENT_PROPS },
      { group: "Input & Form", items: INPUT_ELEMENT_PROPS },
      { group: "Element & DOM", items: BASE_ELEMENT_PROPS },
    ]);
  }
  if (evt === "scroll") {
    return dedupeOptions([
      { group: suggestedGroup, items: SCROLL_ELEMENT_PROPS },
      { group: "Element & DOM", items: BASE_ELEMENT_PROPS },
    ]);
  }
  if (evt === "keydown" || evt === "keyup" || evt === "focus" || evt === "blur") {
    return dedupeOptions([
      {
        group: suggestedGroup,
        items: [
          { value: "value", label: "value", type: "string", description: "Current field value" },
          { value: "name", label: "name", type: "string", description: "Field name attribute" },
          { value: "id", label: "id", type: "string", description: "Element id attribute" },
          { value: "dataset.id", label: "dataset.id", type: "string", description: "data-id attribute" },
        ],
      },
      { group: "Element & DOM", items: BASE_ELEMENT_PROPS },
    ]);
  }
  return dedupeOptions([
    { group: suggestedGroup, items: MOUSE_ELEMENT_PROPS },
    { group: "Element & DOM", items: BASE_ELEMENT_PROPS },
    { group: "Input & Form", items: INPUT_ELEMENT_PROPS },
    { group: "Scroll", items: SCROLL_ELEMENT_PROPS },
  ]);
}

export function getDefaultEventTargetProp(
  eventType?: string,
  targetRef: EventTargetRef = "currentTarget",
): string {
  const evt = (eventType || "click").toLowerCase();
  if (targetRef === "event") {
    if (evt === "keydown" || evt === "keyup") return "key";
    if (evt === "click" || evt === "dblclick" || evt === "doubleclick" || evt === "drag") return "clientX";
    return "type";
  }
  if (evt === "change" || evt === "input") return "value";
  if (evt === "submit") return "formData.email";
  if (evt === "scroll") return "scrollTop";
  return "dataset.id";
}

export function formatEventTargetExpr(
  targetRef: EventTargetRef = "currentTarget",
  propPath = "value",
): string {
  const cleanProp = (propPath || "").trim() || "value";
  if (targetRef === "event") {
    return `e.${cleanProp}`;
  }
  return `e.${targetRef}.${cleanProp}`;
}
