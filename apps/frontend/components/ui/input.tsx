import * as React from "react"
import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          // Base layout
          "flex h-9 w-full rounded-md border border-input bg-surface px-3 py-1 text-sm text-foreground",
          // Placeholder
          "placeholder:text-content-subtle",
          // Hover
          "hover:border-border-strong",
          // Focus — custom ring instead of outline (see globals.css override)
          "focus-visible:outline-none focus-visible:border-primary",
          "focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-0",
          // Transitions
          "transition-[border-color,box-shadow] duration-150",
          // File input
          "file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
          // Shadow
          "shadow-xs",
          // Disabled
          "disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-muted",
          "aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive/20",
          // Error state — apply via parent or className
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
