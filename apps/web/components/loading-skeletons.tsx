"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { BrandMark } from "@/components/brand-logo";

const PROJECT_CARD_SKELETON_COUNT = 8;

/**
 * Grid of project card skeletons matching `ProjectsGrid` and `ProjectCard`.
 */
export function ProjectsGridSkeleton({
  count = PROJECT_CARD_SKELETON_COUNT,
  columnsClassName = "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 p-8 w-full",
}: {
  count?: number;
  columnsClassName?: string;
}) {
  return (
    <div
      className={columnsClassName}
      aria-label="Loading projects"
      aria-busy="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-zinc-200/80 dark:border-zinc-700/50 bg-zinc-100/80 dark:bg-zinc-800/45 overflow-hidden"
        >
          <div className="relative aspect-video w-full bg-zinc-200/60 dark:bg-zinc-300/12 flex items-center justify-center">
          </div>
          <div className="p-4 bg-white/80 dark:bg-zinc-900/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-2 w-3/5" />
              <Skeleton className="h-4 w-16 rounded-full" />
            </div>
            <Skeleton className="h-2 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Full-screen canvas editor skeleton shown while authenticating or hydrating `/project/[projectId]`.
 */
export function CanvasWorkspaceSkeleton({
  statusLabel,
}: {
  statusLabel?: string;
} = {}) {
  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground"
      aria-label="Loading canvas workspace"
      aria-busy="true"
    >
      {/* Top toolbar */}
      <header className="h-12 shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-4 flex items-center justify-between bg-zinc-100/70 dark:bg-zinc-900/70">
        <div className="flex items-center gap-3">
          <BrandMark size="sm" />
          <Skeleton className="h-4 w-28" />
          {statusLabel ? (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-zinc-300 dark:border-zinc-700 bg-zinc-200/70 dark:bg-zinc-800/80 px-2.5 py-0.5 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {statusLabel}
            </span>
          ) : (
            <Skeleton className="h-5 w-16 rounded-full hidden sm:block" />
          )}
        </div>
        <div className="hidden md:flex items-center gap-1.5">
          <Skeleton className="h-7 w-20 rounded-md" />
          <Skeleton className="h-7 w-20 rounded-md" />
          <Skeleton className="h-7 w-20 rounded-md" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-20 rounded-md" />
          <Skeleton className="h-7 w-7 rounded-full" />
        </div>
      </header>

      {/* Canvas + side inspector */}
      <div className="flex flex-1 min-h-0">
        <div
          className="relative flex-1 overflow-hidden p-8"
          style={{
            backgroundImage:
              "radial-gradient(rgba(161, 161, 170, 0.22) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        >
          <div className="mx-auto mt-10 max-w-3xl grid grid-cols-1 sm:grid-cols-3 gap-6 items-start">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-zinc-200 dark:border-zinc-700/60 bg-zinc-100/90 dark:bg-zinc-800/60 p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-center gap-2.5">
                  <Skeleton className="h-7 w-7 rounded-md" />
                  <Skeleton className="h-4 w-24" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="hidden lg:flex w-80 shrink-0 border-l border-zinc-200 dark:border-zinc-800 bg-zinc-100/60 dark:bg-zinc-900/50 p-4 flex-col gap-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-6 w-6 rounded-md" />
          </div>
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="mt-auto h-10 w-full rounded-lg" />
        </aside>
      </div>
    </div>
  );
}

/**
 * Full-screen IDE compiler skeleton matching `/project/[projectId]/compiler`.
 */
export function IdeWorkspaceSkeleton({
  statusLabel,
}: {
  statusLabel?: string;
} = {}) {
  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground"
      aria-label="Loading IDE workspace"
      aria-busy="true"
    >
      <header className="h-12 shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-4 flex items-center justify-between bg-zinc-100/70 dark:bg-zinc-900/70">
        <div className="flex items-center gap-3">
          <BrandMark size="sm" />
          <Skeleton className="h-4 w-32" />
          {statusLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 dark:border-zinc-700 bg-zinc-200/70 dark:bg-zinc-800/80 px-2.5 py-0.5 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {statusLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="h-7 w-20 rounded-md" />
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* File Explorer */}
        <aside className="hidden md:flex w-60 shrink-0 border-r border-zinc-200 dark:border-zinc-800 bg-zinc-100/50 dark:bg-zinc-900/40 p-3 flex-col gap-2.5">
          <Skeleton className="h-4 w-24 mb-1" />
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Skeleton className="h-3.5 w-3.5 rounded-sm" />
              <Skeleton
                className="h-3"
                style={{ width: `${55 + ((idx * 17) % 35)}%` }}
              />
            </div>
          ))}
        </aside>

        {/* Code Editor + Bottom Terminal */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-9 border-b border-zinc-200 dark:border-zinc-800 px-3 flex items-center gap-2">
            <Skeleton className="h-5 w-28 rounded" />
            <Skeleton className="h-5 w-24 rounded" />
          </div>
          <div className="flex-1 p-5 space-y-3 overflow-hidden">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-4">
                <Skeleton className="h-3 w-6 shrink-0 opacity-60" />
                <Skeleton
                  className="h-3"
                  style={{ width: `${28 + ((idx * 23) % 58)}%` }}
                />
              </div>
            ))}
          </div>
          <div className="h-40 shrink-0 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-100/50 dark:bg-zinc-900/40 p-3 space-y-2">
            <div className="flex items-center gap-3">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-14" />
            </div>
            <Skeleton className="h-3 w-72" />
            <Skeleton className="h-3 w-52" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Full-screen workspace app-shell skeleton used during session hydration/auth checks.
 */
export function WorkspaceLoadingSkeleton() {
  const pathname = usePathname();

  if (pathname?.startsWith("/project/")) {
    if (pathname.includes("/compiler")) {
      return <IdeWorkspaceSkeleton />;
    }
    return <CanvasWorkspaceSkeleton />;
  }

  return (
    <div
      className="flex min-h-screen w-full bg-background text-foreground"
      aria-label="Loading workspace"
      aria-busy="true"
    >
      {/* Sidebar skeleton matching ProtectedSidebar */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-900/60">
        <div className="flex items-center gap-2 px-3 py-3 border-b border-zinc-200 dark:border-zinc-800">
          <BrandMark size="sm" />
          <span className="font-mono text-xs font-semibold tracking-tight text-foreground/80">
            dezign2app
          </span>
        </div>

        <div className="p-3">
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>

        <div className="px-3 py-2 space-y-2">
          <Skeleton className="h-3 w-12 mb-2" />
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-2.5 px-2 py-1.5">
              <Skeleton className="h-4 w-4 rounded" />
              <Skeleton className="h-3.5 flex-1" />
            </div>
          ))}
        </div>

        <div className="px-3 py-3 space-y-2">
          <Skeleton className="h-3 w-16 mb-2" />
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-2.5 px-2 py-1.5">
              <Skeleton className="h-4 w-4 rounded" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
          ))}
        </div>

        <div className="mt-auto p-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
          <Skeleton className="h-8 w-8 rounded-full shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-2.5 w-32" />
          </div>
        </div>
      </aside>

      {/* Main content skeleton matching ProjectsListView */}
      <main className="flex-1 flex flex-col min-w-0">
        <div className="w-full flex items-center justify-between px-10 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/40">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-9 w-32 rounded-md" />
        </div>
        <ProjectsGridSkeleton />
      </main>
    </div>
  );
}

/**
 * Three-column Kanban board skeleton matching `KanbanBoard`.
 */
export function KanbanBoardSkeleton() {
  return (
    <div
      className="grid grid-cols-1 md:grid-cols-3 gap-6 p-8 w-full"
      aria-label="Loading dashboard tasks"
      aria-busy="true"
    >
      {Array.from({ length: 3 }).map((_, colIdx) => (
        <div
          key={colIdx}
          className="rounded-xl border border-zinc-200/80 dark:border-zinc-700/50 bg-zinc-100/70 dark:bg-zinc-800/40 p-4 space-y-3"
        >
          <div className="flex items-center justify-between pb-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-2.5 w-2.5 rounded-full" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="h-5 w-7 rounded-full" />
          </div>
          {Array.from({ length: 3 }).map((_, cardIdx) => (
            <div
              key={cardIdx}
              className="rounded-lg border border-zinc-200/70 dark:border-zinc-700/50 bg-white/80 dark:bg-zinc-900/60 p-3.5 space-y-2"
            >
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Grid of workflow card skeletons matching `WorkflowsGrid`.
 */
export function WorkflowsGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-6 p-8 md:grid-cols-2 xl:grid-cols-3 w-full"
      aria-label="Loading workflows"
      aria-busy="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-zinc-200/80 dark:border-zinc-700/50 bg-zinc-100/80 dark:bg-zinc-800/45 p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-3.5 w-full" />
            </div>
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-zinc-200/70 dark:border-zinc-700/50">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-20 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Full-height workflow editor skeleton matching `WorkflowEditor`.
 */
export function WorkflowEditorSkeleton() {
  return (
    <div
      className="h-[100dvh] flex flex-col overflow-hidden bg-background text-foreground"
      aria-label="Loading workflow editor"
      aria-busy="true"
    >
      <header className="h-12 shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-4 flex items-center justify-between bg-zinc-100/70 dark:bg-zinc-900/70">
        <div className="flex items-center gap-3">
          <Skeleton className="h-7 w-7 rounded-md" />
          <Skeleton className="h-4 w-36" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-20 rounded-md" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
      </header>
      <div className="flex flex-1 min-h-0">
        <aside className="hidden md:flex w-64 shrink-0 border-r border-zinc-200 dark:border-zinc-800 bg-zinc-100/50 dark:bg-zinc-900/40 p-3 flex-col gap-2.5">
          <Skeleton className="h-8 w-full rounded-md" />
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-11 w-full rounded-lg" />
          ))}
        </aside>
        <div
          className="flex-1 p-8"
          style={{
            backgroundImage:
              "radial-gradient(rgba(161, 161, 170, 0.22) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        >
          <div className="mx-auto mt-12 max-w-xl flex flex-col items-center gap-6">
            <Skeleton className="h-20 w-64 rounded-xl" />
            <Skeleton className="h-20 w-64 rounded-xl" />
          </div>
        </div>
        <aside className="hidden lg:flex w-72 shrink-0 border-l border-zinc-200 dark:border-zinc-800 bg-zinc-100/50 dark:bg-zinc-900/40 p-4 flex-col gap-3">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </aside>
      </div>
    </div>
  );
}

/**
 * Organization / billing section skeleton.
 */
export function OrgSectionSkeleton() {
  return (
    <div
      className="container max-w-4xl py-10 px-4 space-y-6"
      aria-label="Loading organization details"
      aria-busy="true"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-xl" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        </div>
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Skeleton className="h-36 w-full rounded-xl" />
        <Skeleton className="h-36 w-full rounded-xl" />
      </div>
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  );
}

/**
 * Centered auth card skeleton matching SignInView / SignUpView / OrgSelectionView.
 */
export function AuthCardSkeleton() {
  return (
    <div
      className="flex w-full items-center justify-center p-4 min-h-[400px]"
      aria-label="Loading authentication"
      aria-busy="true"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-700/60 bg-zinc-50 dark:bg-zinc-900/90 p-6 shadow-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <BrandMark size="lg" />
          <Skeleton className="h-5 w-32 rounded-full" />
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-3.5 w-64" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-10 w-full rounded-md" />
          <div className="grid grid-cols-2 gap-2.5">
            <Skeleton className="h-9 w-full rounded-md" />
            <Skeleton className="h-9 w-full rounded-md" />
          </div>
        </div>
      </div>
    </div>
  );
}
