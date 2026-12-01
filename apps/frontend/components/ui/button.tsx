import * as React from "react"
import { Slot, Slottable } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium " +
  "transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-150 select-none " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background " +
  "disabled:pointer-events-none disabled:opacity-50 " +
  "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "border border-primary/90 bg-primary text-primary-foreground shadow-xs " +
          "hover:border-primary-hover hover:bg-primary-hover hover:shadow-sm " +
          "active:scale-[0.98]",
        destructive:
          "border border-destructive bg-destructive text-destructive-foreground shadow-xs " +
          "hover:bg-destructive/90 active:scale-[0.98]",
        outline:
          "border border-border bg-card text-foreground shadow-xs " +
          "hover:bg-muted/70 hover:border-border-strong active:scale-[0.98]",
        secondary:
          "border border-transparent bg-secondary text-secondary-foreground " +
          "hover:bg-muted active:scale-[0.98]",
        ghost:
          "text-muted-foreground hover:bg-muted/80 hover:text-foreground active:scale-[0.98]",
        link:
          "h-auto p-0 text-primary underline-offset-4 shadow-none hover:underline",
        success:
          "border border-success bg-success text-success-foreground shadow-xs " +
          "hover:bg-success/90 active:scale-[0.98]",
        warning:
          "border border-warning bg-warning text-warning-foreground shadow-xs " +
          "hover:bg-warning/90 active:scale-[0.98]",
      },
      size: {
        default:   "h-9 px-4 py-2",
        sm:        "h-8 rounded-md px-3 text-xs",
        lg:        "h-10 rounded-md px-6",
        icon:      "h-9 w-9",
        "icon-sm": "h-7 w-7 rounded-md text-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  isLoading?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, isLoading = false, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={isLoading || disabled}
        {...props}
      >
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <Slottable>{children}</Slottable>
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
