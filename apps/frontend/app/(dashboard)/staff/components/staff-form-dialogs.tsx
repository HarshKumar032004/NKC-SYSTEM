'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CredentialEmailDeliveryResult } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { getRoleDisplayName } from '@/lib/rbac';
import { RoleSidebarAccessPreview } from '@/components/staff/role-access-preview';
import { SmartPasswordField } from '@/components/staff/smart-password-field';
import type { CreatedStaffCredentialsSummary } from '@/components/staff/credentials-confirmation-dialog';
import { isStrongPassword } from '@/components/auth/password-strength';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface StaffRoleOption {
  id: string;
  name: string;
}

export interface StaffBranchOption {
  id: string;
  name: string;
  code: string;
  isActive?: boolean;
}

export interface StaffModalUser {
  id: string;
  name?: string | null;
  phone?: string | null;
  designation?: string | null;
  email: string;
  branchId: string;
  role?: StaffRoleOption | null;
  branch?: { id: string; name: string; code: string } | null;
}

const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CreateStaffDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated?: (summary: CreatedStaffCredentialsSummary) => void;
  roles: StaffRoleOption[];
  activeBranches: StaffBranchOption[];
  isCallerSuperAdmin: boolean;
  defaultBranchId: string;
  assignedBranchLabel: string;
}

export function CreateStaffDialog({
  isOpen,
  onClose,
  onCreated,
  roles,
  activeBranches,
  isCallerSuperAdmin,
  defaultBranchId,
  assignedBranchLabel,
}: CreateStaffDialogProps) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    designation: '',
    email: '',
    password: '',
    roleId: '',
    branchId: defaultBranchId,
    sendCredentialsEmail: true,
  });
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    phone?: string;
    email?: string;
    roleId?: string;
    branchId?: string;
    password?: string;
  }>({});

  useEffect(() => {
    setFormErrors({});
    setFormData({
      name: '',
      phone: '',
      designation: '',
      email: '',
      password: '',
      roleId: '',
      branchId: defaultBranchId,
      sendCredentialsEmail: true,
    });
  }, [isOpen, defaultBranchId]);

  const selectedCreateRoleName = useMemo(
    () => roles.find((r) => r.id === formData.roleId)?.name ?? null,
    [formData.roleId, roles],
  );

  const selectedCreateBranchName = useMemo(
    () =>
      isCallerSuperAdmin
        ? (activeBranches.find((b) => b.id === formData.branchId)?.name ?? null)
        : assignedBranchLabel,
    [activeBranches, assignedBranchLabel, formData.branchId, isCallerSuperAdmin],
  );

  const createMutation = useMutation({
    mutationFn: async (payload: {
      name: string;
      phone: string;
      designation?: string;
      email: string;
      password: string;
      roleId: string;
      branchId?: string;
      sendCredentialsEmail: boolean;
    }) =>
      apiClient.post<{
        email: string;
        name?: string | null;
        role?: StaffRoleOption | null;
        branch?: { id: string; name: string; code: string } | null;
        credentialEmail?: CredentialEmailDeliveryResult;
      }>('/users', payload),
    onSuccess: (response, variables) => {
      queryClient.invalidateQueries({ queryKey: ['staff-users'] });

      const recipient = response.data?.email || variables.email;
      const credentialEmail: CredentialEmailDeliveryResult = response.data?.credentialEmail ?? {
        attempted: variables.sendCredentialsEmail,
        sent: false,
        recipient,
      };

      if (credentialEmail.sent) {
        toast.success(`Staff account created and login credentials sent to ${credentialEmail.recipient}.`);
      } else if (credentialEmail.attempted) {
        toast.warning(
          'Staff account created, but email delivery failed. Please copy and share the credentials manually.',
        );
      } else {
        toast.success('Staff account created. Please copy and share the credentials manually.');
      }

      const roleName =
        response.data?.role?.name ??
        roles.find((r) => r.id === variables.roleId)?.name ??
        'STAFF';
      const branchName =
        response.data?.branch?.name ?? selectedCreateBranchName ?? null;
      const loginUrl =
        typeof window !== 'undefined' ? `${window.location.origin}/login` : '/login';

      const summary: CreatedStaffCredentialsSummary = {
        name: response.data?.name || variables.name,
        email: recipient,
        roleLabel: getRoleDisplayName(roleName),
        branchName,
        temporaryPassword: variables.password,
        loginUrl,
        credentialEmail,
      };

      setFormData((prev) => ({ ...prev, password: '' }));
      onClose();
      onCreated?.(summary);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to create staff account.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: typeof formErrors = {};
    const trimmedName = formData.name.trim();
    const trimmedPhone = formData.phone.trim();
    const trimmedEmail = formData.email.trim();
    const resolvedBranchId = isCallerSuperAdmin
      ? formData.branchId || defaultBranchId
      : defaultBranchId;

    if (trimmedName.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    }
    if (
      !trimmedPhone ||
      !PHONE_REGEX.test(trimmedPhone) ||
      trimmedPhone.replace(/\D/g, '').length < 7
    ) {
      errors.phone = 'Enter a valid phone number.';
    }
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!formData.roleId) {
      errors.roleId = 'Please assign a staff role.';
    }
    if (!resolvedBranchId) {
      errors.branchId = 'Please assign an active branch.';
    }
    if (!isStrongPassword(formData.password)) {
      errors.password =
        'Password must be at least 12 characters with uppercase, lowercase, number, symbol, and no spaces.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      return;
    }

    setFormErrors({});
    createMutation.mutate({
      name: trimmedName,
      phone: trimmedPhone,
      designation: formData.designation.trim() || undefined,
      email: trimmedEmail,
      password: formData.password,
      roleId: formData.roleId,
      branchId: resolvedBranchId,
      sendCredentialsEmail: formData.sendCredentialsEmail,
    });
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !createMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Create Staff Account</DialogTitle>
          <DialogDescription>
            Every staff account requires verified contact details, role assignment, and a branch scope.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4 pt-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="staff-name">
                Full Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="staff-name"
                name="create-staff-name"
                autoComplete="off"
                required
                aria-invalid={!!formErrors.name}
                value={formData.name}
                onChange={(e) => {
                  setFormErrors((prev) => ({ ...prev, name: undefined }));
                  setFormData({ ...formData, name: e.target.value });
                }}
                placeholder="Priya Sharma"
              />
              {formErrors.name && (
                <p className="text-xs font-medium text-destructive">{formErrors.name}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="staff-phone">
                Phone Number <span className="text-destructive">*</span>
              </Label>
              <Input
                id="staff-phone"
                type="tel"
                required
                aria-invalid={!!formErrors.phone}
                className="numeric"
                value={formData.phone}
                onChange={(e) => {
                  setFormErrors((prev) => ({ ...prev, phone: undefined }));
                  setFormData({ ...formData, phone: e.target.value });
                }}
                placeholder="+91 9876543210"
              />
              {formErrors.phone && (
                <p className="text-xs font-medium text-destructive">{formErrors.phone}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="staff-email">
                Email Address <span className="text-destructive">*</span>
              </Label>
              <Input
                id="staff-email"
                name="create-staff-email"
                type="email"
                autoComplete="off"
                required
                aria-invalid={!!formErrors.email}
                value={formData.email}
                onChange={(e) => {
                  setFormErrors((prev) => ({ ...prev, email: undefined }));
                  setFormData({ ...formData, email: e.target.value });
                }}
                placeholder="staff@nkcinstitute.in"
              />
              {formErrors.email && (
                <p className="text-xs font-medium text-destructive">{formErrors.email}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="staff-designation">Designation (Optional)</Label>
              <Input
                id="staff-designation"
                value={formData.designation}
                onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                placeholder="e.g. Admissions Counselor"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="staff-role">
                Assign Role <span className="text-destructive">*</span>
              </Label>
              <Select
                value={formData.roleId}
                onValueChange={(value) => {
                  setFormErrors((prev) => ({ ...prev, roleId: undefined }));
                  setFormData({ ...formData, roleId: value });
                }}
              >
                <SelectTrigger
                  id="staff-role"
                  aria-label="Assign role"
                  aria-invalid={!!formErrors.roleId}
                >
                  <SelectValue placeholder="Select role…" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => {
                    const restrictedSuperAdmin =
                      role.name === 'SUPER_ADMIN' && !isCallerSuperAdmin;
                    return (
                      <SelectItem
                        key={role.id}
                        value={role.id}
                        disabled={restrictedSuperAdmin}
                      >
                        {getRoleDisplayName(role.name)}
                        {restrictedSuperAdmin ? ' (Super Admin only)' : ''}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              {formErrors.roleId && (
                <p className="text-xs font-medium text-destructive">{formErrors.roleId}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="staff-branch">
                Assigned Branch <span className="text-destructive">*</span>
              </Label>
              {isCallerSuperAdmin ? (
                <Select
                  value={formData.branchId}
                  onValueChange={(value) => {
                    setFormErrors((prev) => ({ ...prev, branchId: undefined }));
                    setFormData({ ...formData, branchId: value });
                  }}
                >
                  <SelectTrigger
                    id="staff-branch"
                    aria-label="Assigned branch"
                    aria-invalid={!!formErrors.branchId}
                  >
                    <SelectValue placeholder="Select branch…" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeBranches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id}>
                        {branch.name} ({branch.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/50 px-3 text-xs text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate font-medium text-foreground">
                    {assignedBranchLabel}
                  </span>
                </div>
              )}
              {formErrors.branchId && (
                <p className="text-xs font-medium text-destructive">{formErrors.branchId}</p>
              )}
            </div>
          </div>

          <RoleSidebarAccessPreview
            roleName={selectedCreateRoleName}
            branchName={selectedCreateBranchName}
          />

          <SmartPasswordField
            id="staff-password"
            password={formData.password}
            onPasswordChange={(nextPassword) => {
              setFormErrors((prev) => ({ ...prev, password: undefined }));
              setFormData((prev) => ({ ...prev, password: nextPassword }));
            }}
            email={formData.email}
            error={formErrors.password}
            sendCredentialsEmail={formData.sendCredentialsEmail}
            onSendCredentialsEmailChange={(checked) =>
              setFormData((prev) => ({ ...prev, sendCredentialsEmail: checked }))
            }
          />

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              {createMutation.isPending ? 'Creating…' : 'Create Account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface EditStaffDialogProps {
  editingUser: StaffModalUser | null;
  onClose: () => void;
  roles: StaffRoleOption[];
  activeBranches: StaffBranchOption[];
  isCallerSuperAdmin: boolean;
  currentUserId?: string;
  assignedBranchLabel: string;
}

export function EditStaffDialog({
  editingUser,
  onClose,
  roles,
  activeBranches,
  isCallerSuperAdmin,
  currentUserId,
  assignedBranchLabel,
}: EditStaffDialogProps) {
  const queryClient = useQueryClient();
  const editingIsSelf = editingUser?.id === currentUserId;

  const [editData, setEditData] = useState({
    name: '',
    phone: '',
    designation: '',
    roleId: '',
    branchId: '',
  });
  const [editErrors, setEditErrors] = useState<{
    name?: string;
    phone?: string;
    roleId?: string;
    branchId?: string;
  }>({});

  useEffect(() => {
    if (!editingUser) return;
    setEditErrors({});
    setEditData({
      name: editingUser.name ?? '',
      phone: editingUser.phone ?? '',
      designation: editingUser.designation ?? '',
      roleId: editingUser.role?.id ?? '',
      branchId: editingUser.branchId,
    });
  }, [editingUser]);

  const selectedEditRoleName = useMemo(
    () => roles.find((r) => r.id === editData.roleId)?.name ?? editingUser?.role?.name ?? null,
    [editData.roleId, editingUser?.role?.name, roles],
  );

  const selectedEditBranchName = useMemo(
    () =>
      isCallerSuperAdmin && editingUser?.id !== currentUserId
        ? (activeBranches.find((b) => b.id === editData.branchId)?.name ??
          editingUser?.branch?.name ??
          null)
        : (editingUser?.branch?.name ?? assignedBranchLabel),
    [
      activeBranches,
      assignedBranchLabel,
      currentUserId,
      editData.branchId,
      editingUser?.branch?.name,
      editingUser?.id,
      isCallerSuperAdmin,
    ],
  );

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        name: string;
        phone: string;
        designation?: string;
        roleId?: string;
        branchId?: string;
      };
    }) => apiClient.patch(`/users/${id}`, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff-users'] });
      toast.success('Staff member details updated.');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update staff member.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    const errors: typeof editErrors = {};
    const trimmedName = editData.name.trim();
    const trimmedPhone = editData.phone.trim();

    if (trimmedName.length < 2) {
      errors.name = 'Full name must be at least 2 characters.';
    }
    if (
      !trimmedPhone ||
      !PHONE_REGEX.test(trimmedPhone) ||
      trimmedPhone.replace(/\D/g, '').length < 7
    ) {
      errors.phone = 'Enter a valid phone number.';
    }
    if (!editingIsSelf && !editData.roleId) {
      errors.roleId = 'Please select a staff role.';
    }
    if (isCallerSuperAdmin && !editingIsSelf && !editData.branchId) {
      errors.branchId = 'Please select an active branch.';
    }

    if (Object.keys(errors).length > 0) {
      setEditErrors(errors);
      toast.error(Object.values(errors)[0] ?? 'Please fix the highlighted fields.');
      return;
    }

    setEditErrors({});
    updateMutation.mutate({
      id: editingUser.id,
      payload: {
        name: trimmedName,
        phone: trimmedPhone,
        designation: editData.designation.trim(),
        ...(!editingIsSelf && editData.roleId ? { roleId: editData.roleId } : {}),
        ...(isCallerSuperAdmin && !editingIsSelf && editData.branchId
          ? { branchId: editData.branchId }
          : {}),
      },
    });
  };

  return (
    <Dialog
      open={Boolean(editingUser)}
      onOpenChange={(open) => {
        if (!open && !updateMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto w-[95vw] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit Staff Member</DialogTitle>
          <DialogDescription>
            Update profile details, contact information, role, or branch assignment for{' '}
            {editingUser?.email}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-staff-name">
                Full Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="edit-staff-name"
                required
                aria-invalid={!!editErrors.name}
                value={editData.name}
                onChange={(e) => {
                  setEditErrors((prev) => ({ ...prev, name: undefined }));
                  setEditData({ ...editData, name: e.target.value });
                }}
              />
              {editErrors.name && (
                <p className="text-xs font-medium text-destructive">{editErrors.name}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-staff-phone">
                Phone Number <span className="text-destructive">*</span>
              </Label>
              <Input
                id="edit-staff-phone"
                type="tel"
                required
                aria-invalid={!!editErrors.phone}
                className="numeric"
                value={editData.phone}
                onChange={(e) => {
                  setEditErrors((prev) => ({ ...prev, phone: undefined }));
                  setEditData({ ...editData, phone: e.target.value });
                }}
              />
              {editErrors.phone && (
                <p className="text-xs font-medium text-destructive">{editErrors.phone}</p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-staff-designation">Designation (Optional)</Label>
            <Input
              id="edit-staff-designation"
              value={editData.designation}
              onChange={(e) => setEditData({ ...editData, designation: e.target.value })}
              placeholder="e.g. Senior Accountant"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-staff-role">Role</Label>
              <Select
                value={editData.roleId}
                disabled={editingIsSelf}
                onValueChange={(value) => {
                  setEditErrors((prev) => ({ ...prev, roleId: undefined }));
                  setEditData({ ...editData, roleId: value });
                }}
              >
                <SelectTrigger
                  id="edit-staff-role"
                  aria-label="Edit staff role"
                  aria-invalid={!!editErrors.roleId}
                >
                  <SelectValue placeholder="Select role…" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => {
                    const restrictedSuperAdmin =
                      role.name === 'SUPER_ADMIN' && !isCallerSuperAdmin;
                    return (
                      <SelectItem
                        key={role.id}
                        value={role.id}
                        disabled={restrictedSuperAdmin}
                      >
                        {getRoleDisplayName(role.name)}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              {editingIsSelf && (
                <p className="text-[11px] text-muted-foreground">
                  Your own role cannot be changed here.
                </p>
              )}
              {editErrors.roleId && (
                <p className="text-xs font-medium text-destructive">{editErrors.roleId}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-staff-branch">Assigned Branch</Label>
              {isCallerSuperAdmin && !editingIsSelf ? (
                <Select
                  value={editData.branchId}
                  onValueChange={(value) => {
                    setEditErrors((prev) => ({ ...prev, branchId: undefined }));
                    setEditData({ ...editData, branchId: value });
                  }}
                >
                  <SelectTrigger
                    id="edit-staff-branch"
                    aria-label="Edit assigned branch"
                    aria-invalid={!!editErrors.branchId}
                  >
                    <SelectValue placeholder="Select branch…" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeBranches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id}>
                        {branch.name} ({branch.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/50 px-3 text-xs text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate font-medium text-foreground">
                    {editingUser?.branch?.name ?? assignedBranchLabel}
                  </span>
                </div>
              )}
              {editErrors.branchId && (
                <p className="text-xs font-medium text-destructive">{editErrors.branchId}</p>
              )}
            </div>
          </div>

          <RoleSidebarAccessPreview
            roleName={selectedEditRoleName}
            branchName={selectedEditBranchName}
          />

          <DialogFooter className="border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={updateMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
