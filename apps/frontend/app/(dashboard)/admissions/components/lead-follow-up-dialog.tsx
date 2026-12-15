'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { MessageSquarePlus, Phone, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

export interface LeadFollowUpEntry {
  id: string;
  notes: string;
  contactMethod: string;
  outcome?: string | null;
  nextFollowUpDate?: string | null;
  createdAt?: string;
}

export interface LeadFollowUpTarget {
  id: string;
  name: string;
  phone: string;
  status: string;
  followUps?: LeadFollowUpEntry[];
}

const LEAD_STATUS_LABEL_MAP = new Map<string, string>([
  ['NEW', 'New'],
  ['CONTACTED', 'Contacted'],
  ['DEMO_SCHEDULED', 'Demo Scheduled'],
  ['COUNSELED', 'Counseled'],
  ['ADMISSION_PENDING', 'Admission Pending'],
  ['CONVERTED', 'Converted'],
  ['LOST', 'Lost'],
]);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

interface LeadFollowUpDialogProps {
  lead: LeadFollowUpTarget | null;
  onClose: () => void;
  onConvertToStudent: (lead: LeadFollowUpTarget) => void;
}

export function LeadFollowUpDialog({
  lead,
  onClose,
  onConvertToStudent,
}: LeadFollowUpDialogProps) {
  const queryClient = useQueryClient();
  const [contactMethod, setContactMethod] = useState('PHONE');
  const [notes, setNotes] = useState('');
  const [notesError, setNotesError] = useState('');

  useEffect(() => {
    if (lead) {
      setContactMethod('PHONE');
      setNotes('');
      setNotesError('');
    }
  }, [lead]);

  const followUpHistory = useMemo(() => {
    if (!lead?.followUps?.length) return [];
    return [...lead.followUps].sort((a, b) => {
      const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tB - tA;
    });
  }, [lead?.followUps]);

  const logFollowUpMutation = useMutation({
    mutationFn: async ({
      id,
      noteText,
      method,
    }: {
      id: string;
      noteText: string;
      method: string;
    }) => {
      await apiClient.post(`/admissions/leads/${id}/follow-up`, {
        notes: noteText,
        contactMethod: method,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'kpis'] });
      toast.success('Follow-up logged');
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to log follow-up note.'));
    },
  });

  return (
    <Dialog
      open={Boolean(lead)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {lead && (
        <DialogContent className="w-[95vw] sm:max-w-2xl">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10 rounded-xl border border-border">
                <AvatarFallback className="rounded-xl bg-primary-subtle text-sm font-semibold text-primary">
                  {getInitials(lead.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 text-left">
                <DialogTitle className="truncate">Follow-up: {lead.name}</DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="numeric inline-flex items-center gap-1">
                    <Phone className="h-3 w-3" aria-hidden="true" />
                    {lead.phone}
                  </span>
                  <span>·</span>
                  <span>{LEAD_STATUS_LABEL_MAP.get(lead.status) ?? lead.status}</span>
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            {followUpHistory.length > 0 && (
              <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Recent follow-up history
                </p>
                <ul className="max-h-36 space-y-2 overflow-y-auto pr-1">
                  {followUpHistory.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-lg border border-border/70 bg-card px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {item.contactMethod}
                        </Badge>
                        {item.createdAt && (
                          <time
                            className="numeric text-[10px] text-muted-foreground"
                            dateTime={item.createdAt}
                          >
                            {format(new Date(item.createdAt), 'dd MMM yyyy, HH:mm')}
                          </time>
                        )}
                      </div>
                      <p className="mt-1.5 leading-relaxed text-foreground">{item.notes}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="followup-method">
                Contact Method <span className="text-destructive">*</span>
              </Label>
              <Select value={contactMethod} onValueChange={setContactMethod}>
                <SelectTrigger id="followup-method">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PHONE">Phone Call</SelectItem>
                  <SelectItem value="EMAIL">Email</SelectItem>
                  <SelectItem value="IN_PERSON">In Person</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="followup-notes">
                Notes <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="followup-notes"
                placeholder="Summarize counseling conversation, fee discussion, or next steps…"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  if (notesError && e.target.value.trim()) {
                    setNotesError('');
                  }
                }}
                aria-invalid={Boolean(notesError)}
                rows={4}
              />
              {notesError && (
                <p className="text-[12px] font-medium text-destructive">{notesError}</p>
              )}
            </div>
          </div>

          <DialogFooter className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              {lead.status !== 'CONVERTED' && lead.status !== 'LOST' && (
                <Button
                  type="button"
                  variant="success"
                  onClick={() => onConvertToStudent(lead)}
                  className="w-full sm:w-auto"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Convert to Student
                </Button>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                isLoading={logFollowUpMutation.isPending}
                onClick={() => {
                  if (!notes.trim()) {
                    setNotesError('Please enter non-empty follow-up notes.');
                    return;
                  }
                  logFollowUpMutation.mutate({
                    id: lead.id,
                    noteText: notes.trim(),
                    method: contactMethod,
                  });
                }}
              >
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                {logFollowUpMutation.isPending ? 'Saving Follow-up…' : 'Save Follow-up'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
