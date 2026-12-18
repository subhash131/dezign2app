"use client";

import * as React from "react";

const PortalContainerContext = React.createContext<HTMLElement | null>(null);

/**
 * Provides a scoped DOM container for overlay portals (AlertDialog, Dialog, Sheet)
 * so overlays render inside a preview frame instead of document.body.
 */
function PortalContainerProvider({
  container,
  children,
}: {
  container: HTMLElement | null;
  children: React.ReactNode;
}) {
  return (
    <PortalContainerContext.Provider value={container}>
      {children}
    </PortalContainerContext.Provider>
  );
}

/**
 * Resolves the portal container from an explicit prop or the nearest PortalContainerProvider.
 */
function usePortalContainer(explicit?: HTMLElement | null): HTMLElement | null {
  const fromContext = React.useContext(PortalContainerContext);
  return explicit !== undefined ? explicit : fromContext;
}

export { PortalContainerContext, PortalContainerProvider, usePortalContainer };
