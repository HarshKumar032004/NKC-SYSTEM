import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-4 tracking-wide transition-colors",
  {
    variants: {
      variant: {
        // Neutral / Stone
        default:     "border-border/80 bg-muted text-secondary-foreground",
        secondary:   "border-transparent bg-secondary text-muted-foreground",
        outline:     "border-border bg-transparent text-muted-foreground",
        inactive:    "border-border bg-muted/70 text-muted-foreground",
        // Semantic soft-tinted variants (Light + Dark safe)
        success:     "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300",
        error:       "border-rose-500/25 bg-rose-500/10 text-rose-800 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-300",
        destructive: "border-rose-500/25 bg-rose-500/10 text-rose-800 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-300",
        warning:     "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-300",
        pending:     "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-300",
        info:        "border-teal-500/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/25 dark:bg-teal-500/15 dark:text-teal-300",
        primary:     "border-primary/25 bg-primary-subtle text-primary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

// Maps variant → dot color for colorblind-accessible indicators
const dotColorMap = new Map<string, string>([
  ["success",     "bg-emerald-500"],
  ["error",       "bg-rose-500"],
  ["destructive", "bg-rose-500"],
  ["warning",     "bg-amber-500"],
  ["pending",     "bg-amber-500"],
  ["info",        "bg-teal-500"],
  ["primary",     "bg-primary"],
])

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  /** Show a colored dot indicator before the label (improves colorblind accessibility) */
  showDot?: boolean
}

function Badge({ className, variant, showDot, ...props }: BadgeProps) {
  const dotColor = variant ? dotColorMap.get(variant) : undefined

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
const STATUS_BADGE_MAP = new Map<string, { label: string; variant: BadgeProps["variant"] }>([
  // Student statuses
  ["ENROLLED",          { label: "Enrolled",      variant: "success"  }],
  ["ACTIVE",            { label: "Active",        variant: "success"  }],
  ["ALUMNI",            { label: "Alumni",        variant: "info"     }],
  ["SUSPENDED",         { label: "Suspended",     variant: "warning"  }],
  ["TRANSFERRED",       { label: "Transferred",   variant: "warning"  }],
  ["WITHDRAWN",         { label: "Withdrawn",     variant: "inactive" }],
  ["DROPPED",           { label: "Dropped",       variant: "inactive" }],
  ["INACTIVE",          { label: "Inactive",      variant: "inactive" }],
  // Fee statuses
  ["PAID",              { label: "Paid",          variant: "success"  }],
  ["FULLY_PAID",        { label: "Fully Paid",    variant: "success"  }],
  ["PARTIALLY_PAID",    { label: "Partial",       variant: "warning"  }],
  ["OVERDUE",           { label: "Overdue",       variant: "error"    }],
  ["PENDING",           { label: "Pending",       variant: "pending"  }],
  ["WAIVED",            { label: "Waived",        variant: "info"     }],
  // Hostel & Fines/Complaints
  ["OPEN",              { label: "Open",          variant: "warning"  }],
  ["RESOLVED",          { label: "Resolved",      variant: "success"  }],
  ["ACTIVE_HOSTELER",   { label: "Hosteler",      variant: "primary"  }],
  ["LEFT_TO_DAY_SCHOLAR", { label: "Day Scholar", variant: "secondary" }],
  ["COMPLETED",         { label: "Completed",     variant: "inactive" }],
  // Exam statuses
  ["SCHEDULED",         { label: "Scheduled",     variant: "info"     }],
  ["DONE",              { label: "Done",          variant: "primary"  }],
  ["MARKING",           { label: "Marking",       variant: "warning"  }],
  ["PUBLISHED",         { label: "Published",     variant: "success"  }],
  // Admission statuses
  ["NEW",               { label: "New",           variant: "info"     }],
  ["CONTACTED",         { label: "Contacted",     variant: "primary"  }],
  ["DEMO_SCHEDULED",    { label: "Demo Sched.",   variant: "warning"  }],
  ["COUNSELED",         { label: "Counseled",     variant: "warning"  }],
  ["ADMISSION_PENDING", { label: "Adm. Pending",  variant: "pending"  }],
  ["CONVERTED",         { label: "Converted",     variant: "success"  }],
  // Generic
  ["ARCHIVED",          { label: "Archived",      variant: "inactive" }],
  ["APPROVED",          { label: "Approved",      variant: "success"  }],
  ["REJECTED",          { label: "Rejected",      variant: "error"    }],
  // WhatsApp delivery & template statuses
  ["DRAFT",             { label: "Draft",         variant: "inactive" }],
  ["QUEUED",            { label: "Queued",        variant: "pending"  }],
  ["SENT",              { label: "Sent",          variant: "info"     }],
  ["DELIVERED",         { label: "Delivered",     variant: "success"  }],
  ["READ",              { label: "Read",          variant: "primary"  }],
  ["FAILED",            { label: "Failed",        variant: "error"    }],
])

export function StatusBadge({ status }: { status: string }) {
  const config = STATUS_BADGE_MAP.get(status) ?? { label: status, variant: "default" as const }
  return (
    <Badge variant={config.variant} showDot role="status" aria-label={`Status: ${config.label}`}>
      {config.label}
    </Badge>
  )
}

export { Badge, badgeVariants }
