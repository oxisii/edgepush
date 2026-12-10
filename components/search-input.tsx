import * as React from "react"
import { Search } from "lucide-react"

import { cn } from "@/lib/utils"

function SearchInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <div
      className={cn(
        "relative flex h-10 w-full items-center gap-2 rounded-xl border border-kumo-hairline bg-card px-3 transition-colors",
        "focus-within:border-foreground focus-within:ring-2 focus-within:ring-ring/20",
        "sm:max-w-sm",
        className
      )}
    >
      <Search aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
      <input
        className="h-full w-full min-w-0 border-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        {...props}
      />
    </div>
  )
}

export { SearchInput }
