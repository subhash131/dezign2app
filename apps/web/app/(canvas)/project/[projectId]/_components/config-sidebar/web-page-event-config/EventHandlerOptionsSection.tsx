"use client";

import React, { useState } from "react";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Label } from "@workspace/ui/components/label";
import { Input } from "@workspace/ui/components/input";
import { Badge } from "@workspace/ui/components/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import { Info, ShieldCheck, SlidersHorizontal, Crosshair } from "lucide-react";
import type { EventHandlerConfig } from "@workspace/canvas/types";
import type { EventTargetRef } from "@workspace/types";
import { EVENT_TARGET_REF_OPTIONS } from "./action-flow/eventTargetProps";

export interface EventHandlerOptionsSectionProps {
  eventType: string;
  config: EventHandlerConfig;
  onChange: (next: EventHandlerConfig) => void;
}

const KEY_PRESETS = [
  "Enter",
  "Escape",
  " ",
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Backspace",
];

const KEY_LABELS: Record<string, string> = {
  " ": "Space",
};

const MODIFIER_ITEMS: Array<{ key: "ctrl" | "meta" | "shift" | "alt"; label: string }> = [
  { key: "ctrl", label: "Ctrl" },
  { key: "meta", label: "Cmd / Meta" },
  { key: "shift", label: "Shift" },
  { key: "alt", label: "Alt" },
];

export const EventHandlerOptionsSection: React.FC<EventHandlerOptionsSectionProps> = ({
  eventType,
  config,
  onChange,
}) => {
  const [customKey, setCustomKey] = useState("");
  const lower = eventType.toLowerCase();
  const isSubmit = lower === "submit";
  const isKeyboard = lower === "keydown" || lower === "keyup";
  const isClick = lower === "click" || lower === "dblclick" || lower === "doubleclick";
  const isNonBubblingHover = lower === "mouseenter" || lower === "mouseleave";
  const supportsPassive =
    lower === "scroll" || lower === "wheel" || lower.startsWith("touch");
  const supportsModifiers = isClick || isKeyboard;
  const supportsComposing = isKeyboard || lower === "change" || lower === "input";

  const update = (patch: Partial<EventHandlerConfig>) => {
    onChange({ ...config, ...patch });
  };

  const toggleKey = (key: string) => {
    const current = config.keyFilter || [];
    const next = current.includes(key)
      ? current.filter((k) => k !== key)
      : [...current, key];
    update({ keyFilter: next.length > 0 ? next : undefined });
  };

  const toggleModifier = (mod: "ctrl" | "meta" | "shift" | "alt" | "exact") => {
    const current = config.modifiers || {};
    const next = { ...current, [mod]: !current[mod] };
    const hasAny = Object.values(next).some(Boolean);
    update({ modifiers: hasAny ? next : undefined });
  };

  const defaultTargetRef: EventTargetRef = config.defaultTargetRef || "currentTarget";
  const preventDefaultChecked = config.passive
    ? false
    : config.preventDefault ?? isSubmit;

  return (
    <div className="space-y-4">
      {/* 1. Default Target Reference */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <Crosshair size={12} className="text-violet-500" />
          <span>Default Element Reference</span>
        </div>
        <Select
          value={defaultTargetRef}
          onValueChange={(val: EventTargetRef) => update({ defaultTargetRef: val })}
        >
          <SelectTrigger className="h-8 text-xs bg-background font-mono">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EVENT_TARGET_REF_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value} className="text-xs">
                <div className="flex flex-col">
                  <span className="font-mono font-medium">{opt.label}</span>
                  <span className="text-[10px] text-muted-foreground">{opt.description}</span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[10.5px] text-muted-foreground leading-relaxed">
          Pre-selected when adding a <span className="font-medium text-foreground">This Element / Event (e)</span> mapping in pipeline steps. Values are captured synchronously before any <code className="font-mono">await</code> or debounce.
        </p>
      </div>

      {/* 2. Event Control & Listener Options */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <SlidersHorizontal size={12} className="text-sky-500" />
          <span>Event Control &amp; Listener Options</span>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <label
            className={cn(
              "flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 transition-colors",
              config.passive ? "opacity-55 cursor-not-allowed" : "cursor-pointer hover:bg-secondary/30",
            )}
          >
            <Checkbox
              checked={preventDefaultChecked}
              disabled={Boolean(config.passive)}
              onCheckedChange={(checked) => update({ preventDefault: Boolean(checked) })}
              className="mt-0.5"
            />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <span>Prevent Default</span>
                <code className="text-[10px] font-mono text-muted-foreground">e.preventDefault()</code>
                {isSubmit && (
                  <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4">
                    default
                  </Badge>
                )}
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-snug">
                {config.passive
                  ? "Disabled while Passive listener is enabled (browsers disallow both)."
                  : isSubmit
                    ? "Prevents full-page form submission reload."
                    : "Cancels the browser's default action (e.g. link navigation, context menu)."}
              </p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
            <Checkbox
              checked={Boolean(config.stopPropagation)}
              onCheckedChange={(checked) => update({ stopPropagation: Boolean(checked) })}
              className="mt-0.5"
            />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <span>Stop Propagation</span>
                <code className="text-[10px] font-mono text-muted-foreground">e.stopPropagation()</code>
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-snug">
                Stops the event from bubbling up to parent cards, rows, or containers.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
            <Checkbox
              checked={Boolean(config.stopImmediatePropagation)}
              onCheckedChange={(checked) =>
                update({ stopImmediatePropagation: Boolean(checked) })
              }
              className="mt-0.5"
            />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground flex items-center gap-1.5 flex-wrap">
                <span>Stop Immediate</span>
                <code className="text-[10px] font-mono text-muted-foreground">
                  e.nativeEvent.stopImmediatePropagation()
                </code>
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-snug">
                Prevents other listeners on the same element from firing (uses native DOM event in React).
              </p>
            </div>
          </label>

          {!isNonBubblingHover && (
            <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
              <Checkbox
                checked={Boolean(config.capture)}
                onCheckedChange={(checked) => update({ capture: Boolean(checked) })}
                className="mt-0.5"
              />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <span>Capture Phase</span>
                  <code className="text-[10px] font-mono text-muted-foreground">on*Capture</code>
                </div>
                <p className="text-[10.5px] text-muted-foreground leading-snug">
                  Runs top-down during the capture phase before target/bubbling handlers.
                </p>
              </div>
            </label>
          )}

          {supportsPassive && (
            <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
              <Checkbox
                checked={Boolean(config.passive)}
                onCheckedChange={(checked) => {
                  const nextPassive = Boolean(checked);
                  update({
                    passive: nextPassive,
                    ...(nextPassive ? { preventDefault: false } : {}),
                  });
                }}
                className="mt-0.5"
              />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <span>Passive Listener</span>
                  <code className="text-[10px] font-mono text-muted-foreground">
                    &#123; passive: true &#125;
                  </code>
                </div>
                <p className="text-[10.5px] text-muted-foreground leading-snug">
                  Improves scroll/touch smoothness. Compiled with <code className="font-mono">ref</code> + <code className="font-mono">addEventListener</code> because React JSX props do not accept passive.
                </p>
              </div>
            </label>
          )}

          <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
            <Checkbox
              checked={Boolean(config.once)}
              onCheckedChange={(checked) => update({ once: Boolean(checked) })}
              className="mt-0.5"
            />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <span>Fire Once</span>
                <code className="text-[10px] font-mono text-muted-foreground">
                  &#123; once: true &#125;
                </code>
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-snug">
                Executes at most once per mount lifecycle and ignores subsequent triggers.
              </p>
            </div>
          </label>
        </div>
      </div>

      {/* 3. Guards & Filters */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <ShieldCheck size={12} className="text-emerald-500" />
          <span>Execution Guards &amp; Filters</span>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
            <Checkbox
              checked={Boolean(config.onlySelf)}
              onCheckedChange={(checked) => update({ onlySelf: Boolean(checked) })}
              className="mt-0.5"
            />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <span>Exact Target Only</span>
                <code className="text-[10px] font-mono text-muted-foreground">
                  e.target === e.currentTarget
                </code>
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-snug">
                Only runs when triggered directly on this element (ignores clicks on nested children).
              </p>
            </div>
          </label>

          {isClick && (
            <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
              <Checkbox
                checked={Boolean(config.primaryButtonOnly)}
                onCheckedChange={(checked) =>
                  update({ primaryButtonOnly: Boolean(checked) })
                }
                className="mt-0.5"
              />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <span>Primary Button Only</span>
                  <code className="text-[10px] font-mono text-muted-foreground">e.button === 0</code>
                </div>
                <p className="text-[10.5px] text-muted-foreground leading-snug">
                  Ignores middle-click and right-click interactions.
                </p>
              </div>
            </label>
          )}

          <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
            <Checkbox
              checked={Boolean(config.ignoreWhilePending)}
              onCheckedChange={(checked) =>
                update({ ignoreWhilePending: Boolean(checked) })
              }
              className="mt-0.5"
            />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground">
                Ignore While Pending
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-snug">
                Prevents duplicate triggers / double-submits while async pipeline steps are still running.
              </p>
            </div>
          </label>

          {supportsComposing && (
            <label className="flex items-start gap-2.5 p-2 rounded-lg border bg-background/80 cursor-pointer hover:bg-secondary/30 transition-colors">
              <Checkbox
                checked={Boolean(config.ignoreComposing)}
                onCheckedChange={(checked) =>
                  update({ ignoreComposing: Boolean(checked) })
                }
                className="mt-0.5"
              />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <span>Ignore IME Composing</span>
                  <code className="text-[10px] font-mono text-muted-foreground">
                    e.nativeEvent.isComposing
                  </code>
                </div>
                <p className="text-[10.5px] text-muted-foreground leading-snug">
                  Skips firing while composing CJK / IME text so pressing Enter confirms the character instead of submitting.
                </p>
              </div>
            </label>
          )}
        </div>

        {/* Key Filter (for keydown / keyup) */}
        {isKeyboard && (
          <div className="p-2.5 rounded-lg border bg-background/80 space-y-2">
            <Label className="text-[11px] font-medium text-foreground">
              Key Filter <span className="text-muted-foreground font-normal">(empty = any key)</span>
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {KEY_PRESETS.map((k) => {
                const active = (config.keyFilter || []).includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => toggleKey(k)}
                    className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer",
                      active
                        ? "bg-primary text-primary-foreground border-primary font-semibold"
                        : "bg-background hover:bg-secondary border-border text-muted-foreground",
                    )}
                  >
                    {KEY_LABELS[k] || k}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-1.5">
              <Input
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customKey.trim()) {
                    e.preventDefault();
                    toggleKey(customKey.trim());
                    setCustomKey("");
                  }
                }}
                placeholder="Add custom key (e.g. s, Delete, /)"
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
          </div>
        )}

        {/* Modifier Keys (for click / dblclick / keydown / keyup) */}
        {supportsModifiers && (
          <div className="p-2.5 rounded-lg border bg-background/80 space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[11px] font-medium text-foreground">
                Required Modifier Keys
              </Label>
              <label className="flex items-center gap-1.5 text-[10px] text-muted-foreground cursor-pointer">
                <Checkbox
                  checked={Boolean(config.modifiers?.exact)}
                  onCheckedChange={() => toggleModifier("exact")}
                  className="size-3.5"
                />
                <span>Exact match</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MODIFIER_ITEMS.map(({ key, label }) => {
                const active = Boolean(config.modifiers?.[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleModifier(key)}
                    className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer",
                      active
                        ? "bg-sky-500 text-white border-sky-500 font-semibold"
                        : "bg-background hover:bg-secondary border-border text-muted-foreground",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Helpful React vs DOM footnote */}
      <div className="flex items-start gap-2 px-2.5 py-2 rounded-lg bg-secondary/40 border border-border/50 text-[10.5px] text-muted-foreground leading-relaxed">
        <Info size={13} className="text-sky-500 shrink-0 mt-0.5" />
        <span>
          In React, <code className="font-mono text-foreground">onChange</code> fires on every keystroke like DOM <code className="font-mono">input</code>. Use <code className="font-mono">blur</code> when you want commit-on-leave semantics.
        </span>
      </div>
    </div>
  );
};
