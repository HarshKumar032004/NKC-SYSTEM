'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CsvMarksUploadResponse } from '@nkc/shared-types';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface SubjectDef {
  id: string;
  name: string;
  maxMarks: number;
}

interface CsvMarksUploadDialogProps {
  isOpen: boolean;
  onClose: () => void;
  examId: string;
  examName: string;
  subjects: SubjectDef[];
}

export function CsvMarksUploadDialog({
  isOpen,
  onClose,
  examId,
  examName,
  subjects,
}: CsvMarksUploadDialogProps) {
  const queryClient = useQueryClient();

  const [selectedSubjectId, setSelectedSubjectId] = useState('ALL');
  const [fileName, setFileName] = useState('');
  const [csvContent, setCsvContent] = useState('');
  const [preview, setPreview] = useState<CsvMarksUploadResponse | null>(null);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [publishOnSave, setPublishOnSave] = useState(false);
  const [parseError, setParseError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedSubjectId(subjects.length === 1 ? subjects[0].id : 'ALL');
    setFileName('');
    setCsvContent('');
    setPreview(null);
    setSkipInvalid(false);
    setPublishOnSave(false);
    setParseError('');
  }, [isOpen, subjects]);

  const previewMutation = useMutation({
    mutationFn: async (params: { rawCsv: string; name: string; subjId: string }) => {
      const { data } = await apiClient.post<CsvMarksUploadResponse>(
        `/exams/${examId}/marks/upload-csv`,
        {
          csvContent: params.rawCsv,
          fileName: params.name,
          dryRun: true,
          ...(params.subjId !== 'ALL' ? { subjectId: params.subjId } : {}),
        },
      );
      return data;
    },
    onSuccess: (data) => {
      setPreview(data);
      setParseError('');
    },
    onError: (err: unknown) => {
      const msg = getApiErrorMessage(err, 'Failed to validate CSV file.');
      setParseError(msg);
      setPreview(null);
      toast.error(msg);
    },
  });

  const commitMutation = useMutation({
    mutationFn: async () => {
      const { data } = await apiClient.post<CsvMarksUploadResponse>(
        `/exams/${examId}/marks/upload-csv`,
        {
          csvContent,
          fileName: fileName || 'marks.csv',
          dryRun: false,
          skipInvalid,
          publish: publishOnSave,
          ...(selectedSubjectId !== 'ALL' ? { subjectId: selectedSubjectId } : {}),
        },
      );
      return data;
    },
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['exam-marks-roster', examId] }),
        queryClient.invalidateQueries({ queryKey: ['exam-rankings', examId] }),
        queryClient.invalidateQueries({ queryKey: ['exams'] }),
        queryClient.invalidateQueries({ queryKey: ['academic-performance'] }),
        queryClient.invalidateQueries({ queryKey: ['batch-exam-performance'] }),
        queryClient.invalidateQueries({ queryKey: ['student'] }),
      ]);
      toast.success(
        `Saved ${res.committedCount} marks entry row(s) from ${fileName || 'CSV'}.`,
      );
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to commit uploaded CSV marks.'));
    },
  });

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv')) {
      setParseError('Please select a valid .csv file.');
      toast.error('Please select a valid .csv file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setParseError('CSV file size exceeds the 2 MB limit.');
      toast.error('CSV file size exceeds the 2 MB limit.');
      return;
    }

    try {
      const text = await file.text();
      setFileName(file.name);
      setCsvContent(text);
      setParseError('');
      previewMutation.mutate({ rawCsv: text, name: file.name, subjId: selectedSubjectId });
    } catch {
      setParseError('Unable to read CSV file contents.');
      toast.error('Unable to read CSV file contents.');
    }
  };

  const canCommit =
    Boolean(preview) &&
    (preview?.validCount ?? 0) > 0 &&
    ((preview?.errorCount ?? 0) === 0 || skipInvalid);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !commitMutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Upload Bulk Marks CSV</DialogTitle>
          <DialogDescription>
            Validate and import marks for {examName}. First-row preview checks enrollment numbers and score bounds before saving.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {subjects.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="csv-subject-select">Target Subject Scope</Label>
              <Select
                value={selectedSubjectId}
                onValueChange={(val) => {
                  setSelectedSubjectId(val);
                  if (csvContent) {
                    previewMutation.mutate({
                      rawCsv: csvContent,
                      name: fileName || 'marks.csv',
                      subjId: val,
                    });
                  }
                }}
              >
                <SelectTrigger id="csv-subject-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Subjects (CSV uses Subject column)</SelectItem>
                  {subjects.map((sub) => (
                    <SelectItem key={sub.id} value={sub.id}>
                      {sub.name} (Max {sub.maxMarks})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-muted/25 px-4 py-6 text-center transition-colors hover:border-primary/50 hover:bg-muted/40">
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => void handleFilePick(e.target.files?.[0])}
            />
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-subtle text-primary">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="text-xs">
              <p className="font-semibold text-foreground">
                {fileName ? `Selected: ${fileName}` : 'Click to choose a .csv marks sheet (max 2 MB)'}
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Columns: enrollment_no, roll_no, student_name, marks_obtained, max_marks, absent, remarks
              </p>
            </div>
          </label>

          {parseError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {parseError}
            </div>
          )}

          {previewMutation.isPending && (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Validating rows against batch enrollment roster…
            </div>
          )}

          {preview && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 text-xs">
                <Badge variant="outline" className="numeric">
                  {preview.totalRows} Total Rows
                </Badge>
                <Badge variant="success" className="numeric gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {preview.validCount} Valid
                </Badge>
                <Badge
                  variant={preview.errorCount > 0 ? 'destructive' : 'secondary'}
                  className="numeric gap-1"
                >
                  <AlertCircle className="h-3.5 w-3.5" />
                  {preview.errorCount} Error(s)
                </Badge>
              </div>

              <div className="max-h-64 overflow-auto rounded-xl border border-border">
                <Table aria-label="CSV marks validation preview">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">Row</TableHead>
                      <TableHead>Enrol. No.</TableHead>
                      <TableHead>Student</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead className="text-right">Marks</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.previewRows.slice(0, 120).map((r) => (
                      <TableRow
                        key={`${r.rowNumber}-${r.enrollmentNo}-${r.subjectId ?? ''}`}
                        className={cn(!r.valid && 'bg-destructive/5')}
                      >
                        <TableCell className="numeric text-xs text-muted-foreground">
                          {r.rowNumber}
                        </TableCell>
                        <TableCell className="numeric text-xs">{r.enrollmentNo}</TableCell>
                        <TableCell className="text-xs font-medium text-foreground">
                          {r.studentName}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {r.subjectName || '—'}
                        </TableCell>
                        <TableCell className="numeric text-right text-xs font-semibold">
                          {r.isAbsent ? (
                            <Badge variant="warning" className="text-[10px]">
                              AB
                            </Badge>
                          ) : (
                            `${r.marksObtained}/${r.maxMarks}`
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.valid ? (
                            <Badge variant="success" className="text-[10px]">
                              Valid
                            </Badge>
                          ) : (
                            <span className="font-medium text-destructive">{r.error}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3 text-xs">
                {preview.errorCount > 0 && preview.validCount > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                    <Checkbox
                      checked={skipInvalid}
                      onChange={(e) => setSkipInvalid(e.target.checked)}
                    />
                    Skip {preview.errorCount} invalid row(s) and save {preview.validCount} valid row(s)
                  </label>
                )}
                <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                  <Checkbox
                    checked={publishOnSave}
                    onChange={(e) => setPublishOnSave(e.target.checked)}
                  />
                  Mark exam results as Published immediately after saving
                </label>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={commitMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canCommit || commitMutation.isPending}
            isLoading={commitMutation.isPending}
            onClick={() => commitMutation.mutate()}
          >
            {!commitMutation.isPending && <Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            {commitMutation.isPending ? 'Saving Marks…' : 'Apply & Save Marks'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
