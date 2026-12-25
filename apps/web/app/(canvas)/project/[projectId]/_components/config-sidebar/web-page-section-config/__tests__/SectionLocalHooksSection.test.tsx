import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent, act } from "@testing-library/react";
import { SectionLocalHooksSection } from "../SectionLocalHooksSection";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, PageSection } from "@workspace/canvas/types";

vi.mock("../../TypeCombobox", () => ({
  TypeCombobox: ({
    value,
    onValueChange,
  }: {
    value: string;
    onValueChange: (val: string) => void;
  }) => (
    <select
      data-testid="type-combobox"
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="string">string</option>
      <option value="number">number</option>
      <option value="boolean">boolean</option>
    </select>
  ),
}));

describe("SectionLocalHooksSection", () => {
  const baseSection: PageSection = {
    id: "sec-1",
    name: "Main Content",
    renderMode: "client",
    loadStrategy: "eager",
    actions: [],
    localHooks: [
      {
        id: "h-email",
        name: "email",
        setterName: "setEmail",
        hookType: "useState",
        valueType: "string",
        initialValue: '""',
      },
      {
        id: "h-name",
        name: "name",
        setterName: "setName",
        hookType: "useState",
        valueType: "string",
        initialValue: "",
      },
      {
        id: "h-error",
        name: "error",
        setterName: "setError",
        hookType: "useState",
        valueType: "string",
        initialValue: '""',
      },
    ],
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "page-1",
          type: "webPage",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: {
            label: "/signup",
            sections: [baseSection],
          },
        } as BackendNode,
      ],
      edges: [],
      endpoints: [],
      activeConfigItem: {
        type: "pageSection",
        id: "sec-1",
        nodeId: "page-1",
        initialTab: "hooks",
        selectedHookId: "h-error",
      },
    });
  });

  it("keeps the newly selected state var expanded when typing in its initial value field", () => {
    const Wrapper: React.FC = () => {
      const [section, setSection] = React.useState<PageSection>(baseSection);
      return (
        <SectionLocalHooksSection
          nodeId="page-1"
          section={section}
          onUpdateSection={(changes) =>
            setSection((prev) => ({ ...prev, ...changes }))
          }
        />
      );
    };

    const { getByText, getByPlaceholderText, queryByDisplayValue } = render(
      <Wrapper />,
    );

    // Initially expanded hook is the one clicked on WebPageNode ("error")
    expect(queryByDisplayValue("setError")).toBeTruthy();

    // User selects a different state var ("name")
    fireEvent.click(getByText("name"));
    expect(queryByDisplayValue("setName")).toBeTruthy();
    expect(queryByDisplayValue("setError")).toBeNull();

    // User types into the Initial Value field of "name"
    const initInput = getByPlaceholderText('""') as HTMLInputElement;
    fireEvent.change(initInput, { target: { value: '"a"' } });

    // "name" must stay selected/expanded instead of reverting to "error"
    expect(queryByDisplayValue("setName")).toBeTruthy();
    expect(queryByDisplayValue("setError")).toBeNull();
    expect((getByPlaceholderText('""') as HTMLInputElement).value).toBe('"a"');
  });

  it("switches expanded hook when a hook chip is clicked again on WebPageNode", () => {
    const { queryByDisplayValue, getByText } = render(
      <SectionLocalHooksSection
        nodeId="page-1"
        section={baseSection}
        onUpdateSection={vi.fn()}
      />,
    );

    expect(queryByDisplayValue("setError")).toBeTruthy();

    // Switch locally to "name"
    fireEvent.click(getByText("name"));
    expect(queryByDisplayValue("setName")).toBeTruthy();

    // Simulate clicking "error" hook chip on WebPageNode again (new activeConfigItem object)
    act(() => {
      useBackendCanvasStore.setState({
        activeConfigItem: {
          type: "pageSection",
          id: "sec-1",
          nodeId: "page-1",
          initialTab: "hooks",
          selectedHookId: "h-error",
        },
      });
    });

    expect(queryByDisplayValue("setError")).toBeTruthy();
    expect(queryByDisplayValue("setName")).toBeNull();
  });
});
