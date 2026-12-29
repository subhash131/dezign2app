import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { SectionHooksStrip } from "../SectionHooksStrip";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, PageSection } from "@/types/canvas";

vi.mock("@xyflow/react", () => ({
  Handle: ({
    id,
    className,
    style,
    title,
    type,
    position,
  }: {
    id?: string;
    className?: string;
    style?: React.CSSProperties;
    title?: string;
    type?: string;
    position?: string;
  }) => (
    <div
      data-testid={`handle-${id}`}
      data-handle-type={type}
      data-handle-position={position}
      className={className}
      style={style}
      title={title}
    />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children, open }: { children?: React.ReactNode; open?: boolean }) => (
    <div data-testid="popover-root" data-open={String(Boolean(open))}>
      {children}
    </div>
  ),
  PopoverTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
    <div data-testid="popover-content" className={className}>
      {children}
    </div>
  ),
  PopoverHeader: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  PopoverTitle: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  PopoverDescription: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
    <p className={className}>{children}</p>
  ),
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  SelectValue: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

describe("SectionHooksStrip", () => {
  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "page-1",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "Login Page",
            parentId: "app-1",
            zoneId: "zone-auth",
          },
        } as BackendNode,
      ],
      edges: [],
      activeConfigItem: null,
    });
  });

  it("adds named hooks via the quick-add input without duplicating local hooks inside the popover", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Login Form",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      localHooks: [
        { id: "h-email", name: "email", hookType: "useState" },
      ],
    };
    const updateSections = vi.fn();

    const { getByLabelText, queryByText } = render(
      <SectionHooksStrip
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={updateSections}
      />,
    );

    expect(queryByText(/Section-Local/i)).toBeNull();
    expect(queryByText("Shared App / Zone Hooks")).toBeNull();

    const nameInput = getByLabelText("New hook name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "rememberMe" } });
    fireEvent.keyDown(nameInput, { key: "Enter" });

    expect(updateSections).toHaveBeenCalledTimes(1);
    const updatedSections = updateSections.mock.calls[0]?.[0] as PageSection[];
    expect(updatedSections[0]?.localHooks).toHaveLength(2);
    expect(updatedSections[0]?.localHooks?.[1]).toMatchObject({
      name: "rememberMe",
      hookType: "useState",
    });
  });

  it("supports preset quick-add, clicking a hook chip to edit in sidebar, and deleting from the chip", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Login Form",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      localHooks: [
        { id: "h-email", name: "email", hookType: "useState" },
      ],
    };
    const updateSections = vi.fn();

    const { getByTitle, getByLabelText, getByText } = render(
      <SectionHooksStrip
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={updateSections}
      />,
    );

    // Preset quick-add (useMemo)
    fireEvent.click(getByTitle("Quick add useMemo"));
    expect(updateSections).toHaveBeenCalledTimes(1);
    const afterPreset = updateSections.mock.calls[0]?.[0] as PageSection[];
    expect(afterPreset[0]?.localHooks?.[1]).toMatchObject({
      name: "memoValue2",
      hookType: "useMemo",
    });

    // Clicking local hook chip opens sidebar focused on that hook
    fireEvent.click(getByText("email"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "pageSection",
      id: "sec-1",
      nodeId: "page-1",
      initialTab: "hooks",
      selectedHookId: "h-email",
    });

    // Deleting from the chip removes the hook
    fireEvent.click(getByLabelText("Delete local hook email"));
    expect(updateSections).toHaveBeenCalledTimes(2);
    const afterDelete = updateSections.mock.calls[1]?.[0] as PageSection[];
    expect(afterDelete[0]?.localHooks).toHaveLength(0);
  });

  it("shows and toggles shared App/Zone HookNode items when available", () => {
    const sharedHookNode: BackendNode = {
      id: "hook-zone-1",
      type: "hook",
      position: { x: -100, y: 0 },
      data: {
        label: "Auth Hooks",
        scope: "zone",
        targetWebAppId: "app-1",
        zoneId: "zone-auth",
        reactHooks: [
          { id: "hk-auth", name: "useAuthForm", hookType: "custom" },
        ],
      },
    } as BackendNode;

    useBackendCanvasStore.setState((s) => ({
      nodes: [...s.nodes, sharedHookNode],
    }));

    const section: PageSection = {
      id: "sec-1",
      name: "Login Form",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      localHooks: [],
      hookRefs: [],
    };
    const updateSections = vi.fn();

    const { getByText } = render(
      <SectionHooksStrip
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={updateSections}
      />,
    );

    expect(getByText("Shared App / Zone Hooks")).toBeTruthy();
    fireEvent.click(getByText("useAuthForm"));
    expect(updateSections).toHaveBeenCalledTimes(1);
    const updated = updateSections.mock.calls[0]?.[0] as PageSection[];
    expect(updated[0]?.hookRefs).toEqual([
      {
        hookNodeId: "hook-zone-1",
        hookId: "hk-auth",
        hookName: "useAuthForm",
        hookType: "custom",
        hookScope: "zone",
      },
    ]);
  });
});
