import { cn } from "@/lib/utils"

export function RowMeta({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "mt-1 flex min-h-[2.125rem] min-w-0 flex-wrap content-start items-center gap-x-2 gap-y-0.5 text-xs font-normal text-muted-foreground lg:hidden",
        className,
      )}
    >
      {children}
    </div>
  )
}
