export interface GradeScaleEntry {
  minPercentage: number;
  maxPercentage: number;
  grade: string;
  remarks?: string | null;
}

export function resolveGradeFromPercentage(
  percentage: number,
  gradeScales?: GradeScaleEntry[],
): string {
  const safePct = Number.isFinite(percentage) ? percentage : 0;
  if (gradeScales && gradeScales.length > 0) {
    const sorted = [...gradeScales].sort((a, b) => b.minPercentage - a.minPercentage);
    const match = sorted.find((s) => safePct >= s.minPercentage && safePct <= s.maxPercentage);
    if (match) return match.grade;
  }

  if (safePct >= 90) return 'A+';
  if (safePct >= 80) return 'A';
  if (safePct >= 70) return 'B+';
  if (safePct >= 60) return 'B';
  if (safePct >= 50) return 'C';
  if (safePct >= 40) return 'D';
  return 'F';
}

export function roundPercentage(obtained: number, maxMarks: number): number {
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) return 0;
  const pct = (obtained / maxMarks) * 100;
  return Math.round(pct * 10) / 10;
}

export interface RawStudentExamResult {
  id: string;
  examId: string;
  subjectId?: string;
  marksObtained: number;
  isAbsent?: boolean;
  remarks?: string | null;
  exam: {
    id?: string;
    name: string;
    examDate: Date | string;
    totalMarks?: number;
    status?: string;
    session?: { id: string; name: string; isCurrent?: boolean } | null;
    batch?: {
      id: string;
      name: string;
      course?: { id?: string; name: string; code?: string | null } | null;
    } | null;
    room?: {
      id: string;
      name: string;
      roomType?: string;
      floor?: string | null;
      building?: string | null;
      capacity?: number;
    } | null;
  };
  subject: {
    id?: string;
    name: string;
    maxMarks: number;
    passingMarks?: number | null;
  };
}

export interface StudentSubjectResultSummary {
  id: string;
  subjectId: string | null;
  subjectName: string;
  marksObtained: number;
  maxMarks: number;
  passingMarks: number;
  isAbsent: boolean;
  remarks: string | null;
  passed: boolean;
  percentage: number;
}

export interface StudentExamSummary {
  examId: string;
  examName: string;
  examDate: string;
  status: string;
  session: { id: string; name: string; isCurrent?: boolean } | null;
  batch: { id: string; name: string } | null;
  course: { id?: string; name: string; code?: string | null } | null;
  room: {
    id: string;
    name: string;
    roomType?: string;
    floor?: string | null;
    building?: string | null;
    capacity?: number;
  } | null;
  totalObtained: number;
  totalMaxMarks: number;
  percentage: number;
  grade: string;
  passed: boolean;
  subjects: StudentSubjectResultSummary[];
}

export interface StudentPerformanceSummary {
  examsAttempted: number;
  examsPassed: number;
  averagePercentage: number;
  highestPercentage: number | null;
  latestPercentage: number | null;
}

export function buildStudentExamHistory(
  examResults: RawStudentExamResult[],
  gradeScales?: GradeScaleEntry[],
): { exams: StudentExamSummary[]; summary: StudentPerformanceSummary } {
  const grouped = new Map<
    string,
    {
      meta: RawStudentExamResult['exam'];
      subjects: StudentSubjectResultSummary[];
    }
  >();

  for (const r of examResults) {
    const existing = grouped.get(r.examId) ?? { meta: r.exam, subjects: [] };
    const isAbsent = Boolean(r.isAbsent);
    const marksObtained = isAbsent ? 0 : Number(r.marksObtained ?? 0);
    const maxMarks = Number(r.subject?.maxMarks ?? 0);
    const passingMarks = Number(r.subject?.passingMarks ?? 0);

    existing.subjects.push({
      id: r.id,
      subjectId: r.subjectId ?? r.subject?.id ?? null,
      subjectName: r.subject?.name ?? 'Subject',
      marksObtained,
      maxMarks,
      passingMarks,
      isAbsent,
      remarks: r.remarks ?? null,
      passed: !isAbsent && marksObtained >= passingMarks,
      percentage: roundPercentage(marksObtained, maxMarks),
    });

    grouped.set(r.examId, existing);
  }

  const exams: StudentExamSummary[] = [];

  for (const [examId, entry] of grouped.entries()) {
    const totalObtained = entry.subjects.reduce((sum, s) => sum + (s.isAbsent ? 0 : s.marksObtained), 0);
    const subjectMaxSum = entry.subjects.reduce((sum, s) => sum + s.maxMarks, 0);
    const totalMaxMarks =
      subjectMaxSum > 0 ? subjectMaxSum : Number(entry.meta.totalMarks ?? 0);
    const percentage = roundPercentage(totalObtained, totalMaxMarks);
    const grade = resolveGradeFromPercentage(percentage, gradeScales);
    const passed = entry.subjects.length > 0 && entry.subjects.every((s) => s.passed);
    const examDateIso =
      entry.meta.examDate instanceof Date
        ? entry.meta.examDate.toISOString()
        : String(entry.meta.examDate);

    exams.push({
      examId,
      examName: entry.meta.name,
      examDate: examDateIso,
      status: entry.meta.status ?? 'SCHEDULED',
      session: entry.meta.session ?? null,
      batch: entry.meta.batch
        ? { id: entry.meta.batch.id, name: entry.meta.batch.name }
        : null,
      course: entry.meta.batch?.course ?? null,
      room: entry.meta.room ?? null,
      totalObtained: Math.round(totalObtained * 100) / 100,
      totalMaxMarks,
      percentage,
      grade,
      passed,
      subjects: entry.subjects,
    });
  }

  exams.sort((a, b) => new Date(b.examDate).getTime() - new Date(a.examDate).getTime());

  const examsAttempted = exams.length;
  const examsPassed = exams.filter((e) => e.passed).length;
  const averagePercentage =
    examsAttempted > 0
      ? Math.round((exams.reduce((sum, e) => sum + e.percentage, 0) / examsAttempted) * 10) / 10
      : 0;
  const highestPercentage =
    examsAttempted > 0 ? Math.max(...exams.map((e) => e.percentage)) : null;
  const latestPercentage = examsAttempted > 0 ? exams[0].percentage : null;

  return {
    exams,
    summary: {
      examsAttempted,
      examsPassed,
      averagePercentage,
      highestPercentage,
      latestPercentage,
    },
  };
}
