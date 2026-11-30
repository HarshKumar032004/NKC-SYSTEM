import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold leading-4 transition-colors tracking-wide",
  {
    variants: {
      variant: {
        // Neutral
        default:     "border-transparent bg-muted text-secondary-foreground hover:bg-secondary",
        secondary:   "border-transparent bg-muted text-content-muted hover:bg-secondary",
        outline:     "border-border text-content-muted bg-transparent",
        success:     "border-success/25 bg-success-subtle text-success",
        error:       "border-destructive/25 bg-destructive-subtle text-destructive",
        destructive: "border-destructive/25 bg-destructive-subtle text-destructive",
        warning:     "border-warning/25 bg-warning-subtle text-warning",
        info:        "border-info/25 bg-info-subtle text-info",
        pending:     "border-warning/25 bg-warning-subtle text-warning",
        inactive:    "border-border bg-muted text-content-muted",
        primary:     "border-primary/20 bg-primary-subtle text-primary-hover",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

// Maps variant → dot color for colorblind-accessible indicators
const dotColorMap: Record<string, string> = {
  success:     "bg-emerald-500",
  error:       "bg-red-500",
  destructive: "bg-red-500",
  warning:     "bg-amber-500",
  info:        "bg-sky-500",
  pending:     "bg-orange-400",
  primary:     "bg-indigo-500",
  // neutral variants — no dot
}

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  /** Show a colored dot indicator before the label (improves colorblind accessibility) */
  showDot?: boolean
}

function Badge({ className, variant, showDot, ...props }: BadgeProps) {
  const dotColor = variant ? dotColorMap[variant] : undefined

  return (
    <span
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    >
      {showDot && dotColor && (
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotColor)} aria-hidden="true" />
      )}
      {props.children}
    </span>
  )
}

/** Map common IMS status strings to the correct badge variant */
export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
    // Student statuses
    ENROLLED:          { label: "Enrolled",      variant: "success"  },
    ACTIVE:            { label: "Active",         variant: "success"  },
    ALUMNI:            { label: "Alumni",         variant: "info"     },
    SUSPENDED:         { label: "Suspended",      variant: "warning"  },
    TRANSFERRED:       { label: "Transferred",    variant: "warning"  },
    WITHDRAWN:         { label: "Withdrawn",      variant: "inactive" },
    DROPPED:           { label: "Dropped",        variant: "inactive" },
    INACTIVE:          { label: "Inactive",       variant: "inactive" },
    // Fee statuses
    PAID:              { label: "Paid",           variant: "success"  },
    FULLY_PAID:        { label: "Fully Paid",     variant: "success"  },
    PARTIALLY_PAID:    { label: "Partial",        variant: "warning"  },
    OVERDUE:           { label: "Overdue",        variant: "error"    },
    PENDING:           { label: "Pending",        variant: "pending"  },
    // Exam statuses
    SCHEDULED:         { label: "Scheduled",      variant: "info"     },
    MARKING:           { label: "Marking",        variant: "warning"  },
    PUBLISHED:         { label: "Published",      variant: "success"  },
    // Admission statuses
    NEW:               { label: "New",            variant: "info"     },
    CONTACTED:         { label: "Contacted",      variant: "primary"  },
    DEMO_SCHEDULED:    { label: "Demo Sched.",    variant: "warning"  },
    COUNSELED:         { label: "Counseled",      variant: "warning"  },
    ADMISSION_PENDING: { label: "Adm. Pending",   variant: "pending"  },
    CONVERTED:         { label: "Converted",      variant: "success"  },
    // Generic
    ARCHIVED:          { label: "Archived",       variant: "inactive" },
    APPROVED:          { label: "Approved",       variant: "success"  },
    REJECTED:          { label: "Rejected",       variant: "error"    },
  }

  const config = map[status] ?? { label: status, variant: "default" as const }
  return (
    <Badge variant={config.variant} showDot role="status" aria-label={`Status: ${config.label}`}>
      {config.label}
    </Badge>
  )
}

export { Badge, badgeVariants }
