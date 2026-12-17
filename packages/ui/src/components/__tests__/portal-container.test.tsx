import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PortalContainerProvider } from "@workspace/ui/components/portal-container";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@workspace/ui/components/sheet";

function ScopedFrame({ children }: { children: React.ReactNode }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  return (
    <div className="relative">
      <PortalContainerProvider container={container}>
        {children}
      </PortalContainerProvider>
      <div
        ref={setContainer}
        data-testid="scoped-portal"
        className="pointer-events-none absolute inset-0"
      />
    </div>
  );
}

describe("PortalContainerProvider", () => {
  it("portals AlertDialog into the scoped container with absolute positioning", () => {
    render(
      <ScopedFrame>
        <AlertDialog>
          <AlertDialogTrigger>Open Alert</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Alert Title</AlertDialogTitle>
            <AlertDialogDescription>Alert Desc</AlertDialogDescription>
          </AlertDialogContent>
        </AlertDialog>
      </ScopedFrame>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Alert" }));
    const portal = screen.getByTestId("scoped-portal");
    const overlay = portal.querySelector('[data-slot="alert-dialog-overlay"]') as HTMLElement | null;
    const content = portal.querySelector('[data-slot="alert-dialog-content"]') as HTMLElement | null;
    expect(overlay).not.toBeNull();
    expect(content).not.toBeNull();
    expect(overlay!.className).toContain("absolute");
    expect(overlay!.className).toContain("pointer-events-auto");
    expect(content!.className).toContain("absolute");
    expect(content!.className).toContain("pointer-events-auto");
  });

  it("portals Dialog into the scoped container with absolute positioning", () => {
    render(
      <ScopedFrame>
        <Dialog>
          <DialogTrigger>Open Dialog</DialogTrigger>
          <DialogContent>
            <DialogTitle>Dialog Title</DialogTitle>
            <DialogDescription>Dialog Desc</DialogDescription>
          </DialogContent>
        </Dialog>
      </ScopedFrame>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Dialog" }));
    const portal = screen.getByTestId("scoped-portal");
    const overlay = portal.querySelector('[data-slot="dialog-overlay"]') as HTMLElement | null;
    const content = portal.querySelector('[data-slot="dialog-content"]') as HTMLElement | null;
    expect(overlay).not.toBeNull();
    expect(content).not.toBeNull();
    expect(overlay!.className).toContain("absolute");
    expect(overlay!.className).toContain("pointer-events-auto");
    expect(content!.className).toContain("absolute");
    expect(content!.className).toContain("pointer-events-auto");
  });

  it("portals Sheet into the scoped container with absolute positioning", () => {
    render(
      <ScopedFrame>
        <Sheet>
          <SheetTrigger>Open Sheet</SheetTrigger>
          <SheetContent>
            <SheetTitle>Sheet Title</SheetTitle>
            <SheetDescription>Sheet Desc</SheetDescription>
          </SheetContent>
        </Sheet>
      </ScopedFrame>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Sheet" }));
    const portal = screen.getByTestId("scoped-portal");
    const overlay = portal.querySelector('[data-slot="sheet-overlay"]') as HTMLElement | null;
    const content = portal.querySelector('[data-slot="sheet-content"]') as HTMLElement | null;
    expect(overlay).not.toBeNull();
    expect(content).not.toBeNull();
    expect(overlay!.className).toContain("absolute");
    expect(overlay!.className).toContain("pointer-events-auto");
    expect(content!.className).toContain("absolute");
    expect(content!.className).toContain("pointer-events-auto");
  });
});
