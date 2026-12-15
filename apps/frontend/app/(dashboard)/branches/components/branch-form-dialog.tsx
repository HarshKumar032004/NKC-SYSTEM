'use client';

import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  BRANCH_ACADEMIC_LEVELS,
  BRANCH_ACADEMIC_LEVEL_LABELS,
  CreateBranchSchema,
  UpdateBranchSchema,
  type BranchAcademicLevel,
} from '@nkc/shared-types';
import type { Resolver } from 'react-hook-form';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const LEVEL_LABELS = new Map<BranchAcademicLevel, string>(
  Object.entries(BRANCH_ACADEMIC_LEVEL_LABELS) as [BranchAcademicLevel, string][],
);

export interface BranchRecord {
  id: string;
  name: string;
  receiptDisplayName?: string | null;
  academicLevel?: BranchAcademicLevel | null;
  code: string;
  address: string;
  contactPhone: string;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  managerName?: string | null;
  hostelFee?: number | null;
  messFee?: number | null;
  isActive: boolean;
}

type BranchFormInput = z.input<typeof CreateBranchSchema>;
type CreateBranchOutput = z.infer<typeof CreateBranchSchema>;
type UpdateBranchOutput = z.infer<typeof UpdateBranchSchema>;

const EMPTY_BRANCH_VALUES: BranchFormInput = {
  name: '',
  receiptDisplayName: '',
  academicLevel: 'SENIOR',
  code: '',
  address: '',
  contactPhone: '',
  email: '',
  city: '',
  state: '',
  zipCode: '',
  managerName: '',
  hostelFee: 0,
  messFee: 0,
  isActive: true,
};

function toBranchFormValues(branch: BranchRecord): BranchFormInput {
  return {
    name: branch.name,
    receiptDisplayName: branch.receiptDisplayName || '',
    academicLevel: branch.academicLevel === 'JUNIOR' ? 'JUNIOR' : 'SENIOR',
    code: branch.code,
    address: branch.address,
    contactPhone: branch.contactPhone,
    email: branch.email || '',
    city: branch.city || '',
    state: branch.state || '',
    zipCode: branch.zipCode || '',
    managerName: branch.managerName || '',
    hostelFee: branch.hostelFee || 0,
    messFee: branch.messFee || 0,
    isActive: branch.isActive,
  };
}

interface BranchFormDialogProps {
  mode: 'create' | 'edit';
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  branch?: BranchRecord | null;
}

export function BranchFormDialog({
  mode,
  isOpen,
  onOpenChange,
  branch,
}: BranchFormDialogProps) {
  const queryClient = useQueryClient();
  const isEdit = mode === 'edit';

  const form = useForm<BranchFormInput>({
    resolver: (isEdit
      ? zodResolver(UpdateBranchSchema)
      : zodResolver(CreateBranchSchema)) as unknown as Resolver<BranchFormInput>,
    defaultValues: EMPTY_BRANCH_VALUES,
  });

  useEffect(() => {
    if (!isOpen) return;
    if (isEdit && branch) {
      form.reset(toBranchFormValues(branch));
    } else if (!isEdit) {
      form.reset(EMPTY_BRANCH_VALUES);
    }
  }, [branch, form, isEdit, isOpen]);

  const mutation = useMutation({
    mutationFn: async (raw: BranchFormInput): Promise<void> => {
      if (isEdit) {
        if (!branch) {
          throw new Error('No branch selected for editing.');
        }
        const payload: UpdateBranchOutput = UpdateBranchSchema.parse(raw);
        await apiClient.patch(`/branches/${branch.id}`, payload);
        return;
      }
      const payload: CreateBranchOutput = CreateBranchSchema.parse(raw);
      await apiClient.post('/branches', payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      onOpenChange(false);
      if (!isEdit) {
        form.reset(EMPTY_BRANCH_VALUES);
      }
      toast.success(isEdit ? 'Branch updated.' : 'Branch created.');
    },
    onError: (error: unknown) => {
      toast.error(
        getApiErrorMessage(error, isEdit ? 'Failed to update branch.' : 'Failed to create branch.'),
      );
    },
  });

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && mutation.isPending) return;
        onOpenChange(open);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Branch' : 'Add New Branch'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update campus details, boarding rates, and status.'
              : 'Create a new branch or campus. Hostel and mess fees are configured in annual ₹.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit((data) => mutation.mutate(data))}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Name <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="Main Campus" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="receiptDisplayName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Receipt Display Name (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="e.g., Senior Branch / Junior Branch"
                        {...field}
                        value={field.value || ''}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="academicLevel"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Branch Academic Level <span className="text-destructive">*</span>
                    </FormLabel>
                    <Select
                      value={field.value || 'SENIOR'}
                      onValueChange={(val) => field.onChange(val as BranchAcademicLevel)}
                    >
                      <FormControl>
                        <SelectTrigger aria-label="Branch Academic Level">
                          <SelectValue placeholder="Select Junior / Senior" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {BRANCH_ACADEMIC_LEVELS.map((lvl) => (
                          <SelectItem key={lvl} value={lvl}>
                            {LEVEL_LABELS.get(lvl) ?? lvl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Branch Code <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="BR-01" className="numeric uppercase" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="contactPhone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Contact Phone <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input placeholder="+91 98765 43210" className="numeric" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="contact@branch.com"
                        {...field}
                        value={field.value || ''}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="city"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>City</FormLabel>
                    <FormControl>
                      <Input placeholder="Mumbai" {...field} value={field.value || ''} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="state"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>State</FormLabel>
                    <FormControl>
                      <Input placeholder="Maharashtra" {...field} value={field.value || ''} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="zipCode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Zip/Postal Code</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="400001"
                        className="numeric"
                        {...field}
                        value={field.value || ''}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="managerName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Branch Manager / Principal</FormLabel>
                    <FormControl>
                      <Input placeholder="Dr. Rajesh Sharma" {...field} value={field.value || ''} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="hostelFee"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Hostel Fee (₹/year)</FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        placeholder="50000"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={
                          field.value === undefined || field.value === null
                            ? ''
                            : (field.value as string | number)
                        }
                        onValueChange={(value) => field.onChange(value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="messFee"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mess Fee (₹/year)</FormLabel>
                    <FormControl>
                      <NumericInput
                        allowDecimal
                        maxDecimals={2}
                        placeholder="30000"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={
                          field.value === undefined || field.value === null
                            ? ''
                            : (field.value as string | number)
                        }
                        onValueChange={(value) => field.onChange(value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="address"
                render={({ field }) => (
                  <FormItem className="md:col-span-2">
                    <FormLabel>
                      Full Address <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Textarea placeholder="123 Education St." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-xl border border-border bg-muted/35 p-4 md:col-span-2">
                    <div className="space-y-0.5">
                      <FormLabel>Active Branch</FormLabel>
                      <DialogDescription>
                        Operational branches accept new enrollments and staff assignments.
                      </DialogDescription>
                    </div>
                    <FormControl>
                      <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>
            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={mutation.isPending}>
                {mutation.isPending ? 'Saving…' : isEdit ? 'Save Changes' : 'Save Branch'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
