"use client";

import dynamic from "next/dynamic";

export const XTermTerminal = dynamic(
  () => import("./XTermTerminal").then((m) => m.XTermTerminal),
  { ssr: false },
);
export type { XTermTerminalHandle, XTermTerminalProps } from "./XTermTerminal";
export * from "./terminalUtils";
