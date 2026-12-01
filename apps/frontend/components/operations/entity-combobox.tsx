'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber: string;
  enrollments?: Array<{
    status: string;
    batch?: { id: string; name: string } | null;
  }>;
}

interface BatchOption {
  id: string;
  name: string;
  capacity?: number | null;
}

function getStudentBatchLabel(student: StudentOption): string {
  const active =
    student.enrollments?.find((e) => e.status === 'ACTIVE') ?? student.enrollments?.[0];
  return active?.batch?.name ?? 'No batch';
}

export function StudentSearchCombobox({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = 'Search student by name or admission no...',
}: {
  id?: string;
  value: string;
  onChange: (studentId: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedLabel, setSelectedLabel] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!value) {
      setSelectedLabel('');
    }
  }, [value]);

  const { data, isFetching } = useQuery<{ data: StudentOption[] }>({
    queryKey: ['student-selector', activeBranchId, debouncedSearch],
    queryFn: async () => {
      const res = await apiClient.get<{ data: StudentOption[] }>('/students', {
        params: {
          branchId: activeBranchId,
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
        },
      });
      return res.data;
    },
    enabled: !!activeBranchId && (open || !!value),
  });

  const students = data?.data ?? [];
  const matchedInList = students.find((s) => s.id === value);
  const triggerText = matchedInList
    ? `${matchedInList.firstName} ${matchedInList.lastName} (${matchedInList.enrollmentNumber})`
    : selectedLabel || placeholder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled || !activeBranchId}
          className="w-full justify-between font-normal"
        >
          <span className={cn('truncate', !value && 'text-muted-foreground')}>
            {triggerText}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground opacity-70" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Type student name or ID..."
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {isFetching ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
                Searching students...
              </div>
            ) : students.length === 0 ? (
              <CommandEmpty>No matching students found.</CommandEmpty>
            ) : (
              <CommandGroup>
                {students.map((student) => {
                  const fullName = `${student.firstName} ${student.lastName}`;
                  const batchName = getStudentBatchLabel(student);
                  const isSelected = value === student.id;
                  return (
                    <CommandItem
                      key={student.id}
                      value={student.id}
                      onSelect={() => {
                        onChange(student.id);
                        setSelectedLabel(`${fullName} (${student.enrollmentNumber})`);
                        setOpen(false);
                      }}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Check
                          className={cn(
                            'h-4 w-4 shrink-0 text-primary',
                            isSelected ? 'opacity-100' : 'opacity-0',
                          )}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{fullName}</p>
                          <p className="numeric truncate text-xs text-muted-foreground">
                            {student.enrollmentNumber}
                          </p>
                        </div>
                      </div>
                      <Badge variant="outline" className="shrink-0 text-[10px]">
                        {batchName}
                      </Badge>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function BatchSearchCombobox({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = 'Select a batch...',
}: {
  id?: string;
  value: string;
  onChange: (batchId: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [open, setOpen] = useState(false);

  const { data: batches = [], isFetching } = useQuery<BatchOption[]>({
    queryKey: ['batch-selector', activeBranchId],
    queryFn: async () =>
      (
        await apiClient.get<BatchOption[]>('/operations/batches', {
          params: { branchId: activeBranchId },
        })
      ).data,
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const selectedBatch = batches.find((b) => b.id === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled || !activeBranchId}
          className="w-full justify-between font-normal"
        >
          <span className={cn('truncate', !selectedBatch && 'text-muted-foreground')}>
            {selectedBatch ? selectedBatch.name : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground opacity-70" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Filter batches..." />
          <CommandList>
            {isFetching && batches.length === 0 ? (
              <div className="space-y-1.5 p-2" aria-busy="true" aria-label="Loading batches">
                <Skeleton className="h-7 w-full rounded-md" />
                <Skeleton className="h-7 w-full rounded-md" />
                <Skeleton className="h-7 w-4/5 rounded-md" />
              </div>
            ) : (
              <>
                <CommandEmpty>No batches found.</CommandEmpty>
                <CommandGroup>
                  {batches.map((batch) => {
                    const isSelected = value === batch.id;
                    return (
                      <CommandItem
                        key={batch.id}
                        value={batch.name}
                        onSelect={() => {
                          onChange(batch.id);
                          setOpen(false);
                        }}
                        className="flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <Check
                            className={cn(
                              'h-4 w-4 shrink-0 text-primary',
                              isSelected ? 'opacity-100' : 'opacity-0',
                            )}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-medium text-foreground">{batch.name}</span>
                        </div>
                        {typeof batch.capacity === 'number' && (
                          <span className="numeric text-xs text-muted-foreground">
                            Cap: {batch.capacity}
                          </span>
                        )}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
