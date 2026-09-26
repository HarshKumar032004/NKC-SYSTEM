'use client';

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  Settings,
  User,
  LayoutDashboard,
  Users,
  GraduationCap,
  IndianRupee,
  Activity,
  FileText,
  Calendar,
  Building,
  Wrench,
  BookOpen
} from "lucide-react"

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"

export function CommandPalette() {
  const [open, setOpen] = React.useState(false)
  const router = useRouter()

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((open) => !open)
      }
    }

    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  const runCommand = React.useCallback((command: () => unknown) => {
    setOpen(false)
    command()
  }, [])

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Type a command or search..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        
        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => runCommand(() => router.push("/"))}>
            <LayoutDashboard className="mr-2 h-4 w-4" />
            <span>Dashboard</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/reports"))}>
            <Activity className="mr-2 h-4 w-4" />
            <span>Reports</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/admissions"))}>
            <GraduationCap className="mr-2 h-4 w-4" />
            <span>Admissions</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/students"))}>
            <Users className="mr-2 h-4 w-4" />
            <span>Students</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/fees"))}>
            <IndianRupee className="mr-2 h-4 w-4" />
            <span>Fees</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/timetable"))}>
            <Calendar className="mr-2 h-4 w-4" />
            <span>Timetable</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/hr"))}>
            <Users className="mr-2 h-4 w-4" />
            <span>Staff Directory</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/operations/inventory"))}>
            <BookOpen className="mr-2 h-4 w-4" />
            <span>Inventory</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/branches"))}>
            <Building className="mr-2 h-4 w-4" />
            <span>Branches</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/settings"))}>
            <Settings className="mr-2 h-4 w-4" />
            <span>Settings</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Quick Actions">
          <CommandItem onSelect={() => runCommand(() => router.push("/students/new"))}>
            <User className="mr-2 h-4 w-4" />
            <span>Add New Student</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/admissions"))}>
            <FileText className="mr-2 h-4 w-4" />
            <span>Create New Lead</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push("/maintenance"))}>
            <Wrench className="mr-2 h-4 w-4" />
            <span>Report Maintenance Issue</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
