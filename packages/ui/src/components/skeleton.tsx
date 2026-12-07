import { cn } from "@workspace/ui/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "rounded-md animate-pulse bg-zinc-200/90 dark:bg-zinc-300/25",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
