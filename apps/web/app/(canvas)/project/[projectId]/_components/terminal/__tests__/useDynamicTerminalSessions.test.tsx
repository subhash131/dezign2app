import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, act } from "@testing-library/react";

const memoryStorage = vi.hoisted(() => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: mockStorage,
    });
  }
  return store;
});

import { useDynamicTerminalSessions } from "../hooks/useDynamicTerminalSessions";
import {
  useTerminalSessionStore,
  getLogBuffer,
  clearLogBuffer,
} from "../stores/terminalSessionStore";

describe("useDynamicTerminalSessions Electron lifecycle", () => {
  const projectId = "proj-electron-lifecycle";

  beforeEach(() => {
    vi.useFakeTimers();
    memoryStorage.clear();
    useTerminalSessionStore.setState({
      sessionsByProject: {},
      activeSessionIdByProject: {},
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete window.electronAPI;
  });

  it("does not spawn a background terminal while closed and never sends Ctrl+C (\\x03) on outputDir change", async () => {
    const mockCreate = vi.fn().mockResolvedValue({ success: true });
    const mockWrite = vi.fn();
    let exitCb: ((code: number) => void) | null = null;

    window.electronAPI = {
      isElectron: true,
      terminal: {
        create: mockCreate,
        write: mockWrite,
        resize: vi.fn(),
        kill: vi.fn(),
        onData: vi.fn(() => vi.fn()),
        onExit: vi.fn((_id: string, cb: (code: number) => void) => {
          exitCb = cb;
          return vi.fn();
        }),
      },
    };

    let hookApi: ReturnType<typeof useDynamicTerminalSessions> | null = null;
    function Harness({
      outputDir,
      isOpen,
    }: {
      outputDir: string;
      isOpen: boolean;
    }) {
      hookApi = useDynamicTerminalSessions({
        projectId,
        outputDir,
        isOpen,
      });
      return null;
    }

    const { rerender } = render(<Harness outputDir="" isOpen={false} />);

    // Changing outputDir while closed should NOT spawn a background PTY
    rerender(<Harness outputDir="D:\initial-dir" isOpen={false} />);
    expect(mockCreate).not.toHaveBeenCalled();

    // Open drawer and spawn Main Terminal (explicitly PowerShell)
    rerender(<Harness outputDir="D:\initial-dir" isOpen={true} />);
    let createdId = "";
    await act(async () => {
      createdId = await hookApi!.createTerminal({
        type: "powershell",
        title: "Main Terminal",
      });
    });

    expect(mockCreate).toHaveBeenCalledTimes(1);

    // Changing outputDir right after spawn waits for startup and never sends \x03
    rerender(<Harness outputDir="D:\prod test" isOpen={true} />);
    expect(mockWrite).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1300);
    });

    expect(mockWrite).toHaveBeenCalledTimes(1);
    const written = mockWrite.mock.calls[0]?.[1] as string;
    expect(written).not.toContain("\x03");
    expect(written).toContain("Set-Location -LiteralPath 'D:\\prod test'");

    // Exiting while terminal viewport is unmounted still buffers the exit notice
    act(() => {
      exitCb?.(-1073741510);
    });

    const buffered = getLogBuffer(createdId).join("");
    expect(buffered).toContain("[Process exited with code -1073741510]");
    expect(
      useTerminalSessionStore.getState().getSessions(projectId)[0]?.status,
    ).toBe("stopped");

    clearLogBuffer(createdId);
  });
});
