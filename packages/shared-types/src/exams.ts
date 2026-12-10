import { z } from 'zod';

export const EXAM_STATUSES = [
  'SCHEDULED',
  'DONE',
  'MARKING',
  'PUBLISHED',
] as const;

export type ExamStatusValue = (typeof EXAM_STATUSES)[number];

export const EXAM_STATUS_LABELS: Record<ExamStatusValue, string> = {
  SCHEDULED: 'Scheduled',
  DONE: 'Done',
  MARKING: 'Marking',
  PUBLISHED: 'Published',
};

export const UploadCsvMarksSchema = z.object({
  csvContent: z
    .string()
    .min(1, 'CSV file content cannot be empty')
    .max(2 * 1024 * 1024, 'CSV payload exceeds 2 MB limit'),
  dryRun: z.boolean().default(true),
  skipInvalid: z.boolean().default(false),
  subjectId: z.string().uuid().optional(),
  fileName: z.string().max(255).optional(),
});

export type UploadCsvMarksDto = z.infer<typeof UploadCsvMarksSchema>;

export interface CsvMarksPreviewRow {
  rowNumber: number;
  studentId: string | null;
  enrollmentNo: string;
  studentName: string;
  subjectId: string | null;
  subjectName: string | null;
  marksObtained: number;
  maxMarks: number;
  isAbsent: boolean;
  remarks: string | null;
  valid: boolean;
  error?: string;
}

export interface CsvMarksUploadResponse {
  examId: string;
  examTitle: string;
  maxMarks: number;
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  committedCount: number;
  status: string;
  previewRows: CsvMarksPreviewRow[];
}

export interface StudentExamTimelinePoint {
  examId: string;
  examTitle: string;
  examDate: string;
  sessionName: string;
  batchName: string;
  subjectName: string;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
  rank: number;
  totalStudents: number;
  batchAveragePercent: number;
}

export interface StudentSubjectHistoryPoint {
  examId: string;
  examTitle: string;
  examDate: string;
  sessionName: string;
  percentage: number;
  marksObtained: number;
  maxMarks: number;
  isAbsent: boolean;
  rank: number;
  totalStudents: number;
  batchAveragePercent: number;
}

export interface StudentSubjectBreakdownItem {
  subjectName: string;
  examCount: number;
  averagePercent: number;
  latestPercent: number;
  improvementDelta: number;
  bestRank: number;
  history: StudentSubjectHistoryPoint[];
}

export interface StudentExamPerformanceResponse {
  summary: {
    totalExams: number;
    overallAveragePercent: number;
    bestRank: number | null;
    overallImprovementDelta: number;
  };
  overallTimeline: StudentExamTimelinePoint[];
  subjectBreakdown: StudentSubjectBreakdownItem[];
}

export interface BatchSessionComparisonItem {
  sessionId: string | null;
  sessionName: string;
  batchId: string | null;
  batchName: string;
  examCount: number;
  studentCount: number;
  averagePercent: number;
  top10AveragePercent: number;
  highestPercent: number;
  passPercent: number;
}

export interface BatchExamProgressionItem {
  examId: string;
  examTitle: string;
  examDate: string;
  sessionId: string | null;
  sessionName: string;
  batchId: string;
  batchName: string;
  subjectName: string;
  appearedCount: number;
  averagePercent: number;
  top10AveragePercent: number;
  highestScore: number;
  maxMarks: number;
  rankTiers: {
    top10: number;
    rank11To25: number;
    rank26To50: number;
    above50: number;
  };
}

export interface BatchRankLeaderboardEntry {
  rank: number;
  studentId: string;
  studentName: string;
  enrollmentNo: string;
  sessionName: string;
  batchName: string;
  examId: string;
  examTitle: string;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
}

export interface BatchExamAnalyticsResponse {
  availableBatches: Array<{ batchName: string; batchIds: string[] }>;
  availableSubjects: string[];
  examsList: Array<{
    examId: string;
    examTitle: string;
    examDate: string;
    sessionName: string;
    batchName: string;
  }>;
  sessionComparison: BatchSessionComparisonItem[];
  examProgression: BatchExamProgressionItem[];
  rankLeaderboard: BatchRankLeaderboardEntry[];
}
