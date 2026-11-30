'use client';

import { useState } from 'react';
import { IdCard, Download, Loader2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { apiClient } from '@/lib/api/client';
import {
  BatchSearchCombobox,
  StudentSearchCombobox,
} from '@/components/operations/entity-combobox';

export default function IdCardPrintCenterPage() {
  const [studentId, setStudentId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [isGeneratingSingle, setIsGeneratingSingle] = useState(false);
  const [isGeneratingBulk, setIsGeneratingBulk] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleDownload = async (
    url: string,
    filename: string,
    setLoader: (val: boolean) => void,
    successMessage: string,
  ) => {
    setLoader(true);
    setErrorMsg('');
    try {
      const response = await apiClient.get(url, { responseType: 'blob' });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
      toast.success(successMessage);
    } catch (err: any) {
      let message = 'Failed to generate ID card PDF.';
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.message) {
            message = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
          }
        } catch {
          // Use fallback message
        }
      } else if (err?.response?.data?.message) {
        message = Array.isArray(err.response.data.message)
          ? err.response.data.message.join(', ')
          : err.response.data.message;
      }
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setLoader(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <IdCard className="h-7 w-7 text-primary" aria-hidden="true" />
          ID Card Print Center
        </h1>
        <p className="text-sm text-content-muted">
          Generate print-ready PDF identity cards for individual students or full batches.
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive-subtle p-4 text-sm text-destructive"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Single Student Generation */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IdCard className="h-5 w-5 text-content-muted" aria-hidden="true" />
              Single ID Card
            </CardTitle>
            <CardDescription>Search and select a student to generate their ID card.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="id-card-student-select">Student</Label>
              <StudentSearchCombobox
                id="id-card-student-select"
                value={studentId}
                onChange={setStudentId}
                disabled={isGeneratingSingle}
              />
            </div>
            <Button
              className="w-full"
              disabled={!studentId || isGeneratingSingle}
              onClick={() =>
                handleDownload(
                  `/operations/id-cards/student/${studentId}`,
                  `id_card_${studentId}.pdf`,
                  setIsGeneratingSingle,
                  'Student ID card PDF downloaded',
                )
              }
            >
              {isGeneratingSingle ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Generating PDF...
                </>
              ) : (
                <>
                  <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                  Download PDF
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {/* Bulk Batch Generation */}
        <Card className="border-primary/20 bg-primary-subtle/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-primary">
              <Users className="h-5 w-5" aria-hidden="true" />
              Batch Bulk Generation
            </CardTitle>
            <CardDescription>
              Generate a combined print-ready A4 PDF for an entire batch (4 cards per page).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="id-card-batch-select">Batch</Label>
              <BatchSearchCombobox
                id="id-card-batch-select"
                value={batchId}
                onChange={setBatchId}
                disabled={isGeneratingBulk}
              />
            </div>
            <Button
              className="w-full"
              disabled={!batchId || isGeneratingBulk}
              onClick={() =>
                handleDownload(
                  `/operations/id-cards/batch/${batchId}`,
                  `batch_${batchId}_ids.pdf`,
                  setIsGeneratingBulk,
                  'Batch ID cards PDF downloaded',
                )
              }
            >
              {isGeneratingBulk ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Compiling Pages...
                </>
              ) : (
                <>
                  <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                  Generate Batch PDFs
                </>
              )}
            </Button>

            <div className="mt-4 rounded-md border border-border bg-surface p-4 text-sm text-content-muted">
              <p className="font-semibold text-foreground">Print Instructions</p>
              <ul className="mt-2 list-inside list-disc space-y-1">
                <li>Paper Size: A4 (210 × 297 mm)</li>
                <li>Scale: Actual Size / 100% (Do not fit to page)</li>
                <li>Cut lines are included around each 240×350pt card.</li>
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
