import { roundPercentage } from '../../common/utils/grading.util';
import type {
  BatchExamAnalyticsResponse,
  BatchExamProgressionItem,
  BatchRankLeaderboardEntry,
  BatchSessionComparisonItem,
  CsvMarksPreviewRow,
  StudentExamPerformanceResponse,
  StudentExamTimelinePoint,
  StudentSubjectBreakdownItem,
} from '@nkc/shared-types';

/**
 * Returns today's calendar date in IST (Asia/Kolkata, UTC+05:30) anchored at
 * 00:00:00.000Z so comparisons against PostgreSQL `@db.Date` columns remain exact.
 */
export function getIstTodayStartAsUtcDate(now = new Date()): Date {
  const istMs = now.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (FORMULA_PREFIX_REGEX.test(str)) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateMarksCsvTemplate(params: {
  exam: {
    id: string;
    name: string;
    subjects: Array<{ id: string; name: string; maxMarks: number }>;
  };
  students: Array<{
    id: string;
    rollOrder: number;
    firstName: string;
    lastName: string;
    enrollmentNumber: string;
    results?: Record<
      string,
      { marksObtained: number; isAbsent?: boolean; remarks?: string | null }
    >;
  }>;
  subjectId?: string;
}): string {
  const { exam, students, subjectId } = params;
  const targetSubjects = subjectId
    ? exam.subjects.filter((s) => s.id === subjectId)
    : exam.subjects;
  const includeSubjectColumn = targetSubjects.length > 1;

  const headers = includeSubjectColumn
    ? [
        'enrollment_no',
        'roll_no',
        'student_name',
        'subject',
        'marks_obtained',
        'max_marks',
        'absent',
        'remarks',
      ]
    : [
        'enrollment_no',
        'roll_no',
        'student_name',
        'marks_obtained',
        'max_marks',
        'absent',
        'remarks',
      ];

  const lines = [headers.join(',')];

  for (const stu of students) {
    const fullName = `${stu.firstName} ${stu.lastName}`.trim();
    for (const sub of targetSubjects) {
      const existing = stu.results?.[sub.id];
      const marksStr = existing
        ? existing.isAbsent
          ? '0'
          : String(existing.marksObtained)
        : '';
      const absentStr = existing ? (existing.isAbsent ? 'YES' : 'NO') : 'NO';
      const remarksStr = existing?.remarks ?? '';

      const rowValues = includeSubjectColumn
        ? [
            stu.enrollmentNumber,
            stu.rollOrder,
            fullName,
            sub.name,
            marksStr,
            sub.maxMarks,
            absentStr,
            remarksStr,
          ]
        : [
            stu.enrollmentNumber,
            stu.rollOrder,
            fullName,
            marksStr,
            sub.maxMarks,
            absentStr,
            remarksStr,
          ];

      lines.push(rowValues.map(sanitizeCsvCell).join(','));
    }
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function parseCsvMatrix(rawCsv: string): string[][] {
  const cleaned = rawCsv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) {
    rows.push(row);
  }

  return rows;
}

function normalizeHeaderName(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const ABSENT_TRUTHY = new Set(['yes', 'true', '1', 'ab', 'absent', 'a']);
const ABSENT_FALSY = new Set(['', 'no', 'false', '0', 'present', 'p']);

export interface ParsedCsvMarksValidationResult {
  previewRows: CsvMarksPreviewRow[];
  validEntries: Array<{
    studentId: string;
    subjectId: string;
    marksObtained: number;
    isAbsent: boolean;
    remarks?: string;
  }>;
  validCount: number;
  errorCount: number;
}

export function validateAndMapCsvMarksRows(params: {
  csvContent: string;
  subjects: Array<{ id: string; name: string; maxMarks: number }>;
  rosterStudents: Array<{
    id: string;
    rollOrder: number;
    firstName: string;
    lastName: string;
    enrollmentNumber: string;
  }>;
  explicitSubjectId?: string;
}): ParsedCsvMarksValidationResult {
  const { csvContent, subjects, rosterStudents, explicitSubjectId } = params;
  const matrix = parseCsvMatrix(csvContent);
  if (matrix.length < 2) {
    return {
      previewRows: [
        {
          rowNumber: 1,
          studentId: null,
          enrollmentNo: '',
          studentName: '',
          subjectId: null,
          subjectName: null,
          marksObtained: 0,
          maxMarks: subjects[0]?.maxMarks ?? 0,
          isAbsent: false,
          remarks: null,
          valid: false,
          error: 'CSV file must contain a header row and at least one student marks row.',
        },
      ],
      validEntries: [],
      validCount: 0,
      errorCount: 1,
    };
  }

  const headerCols = matrix[0].map(normalizeHeaderName);
  const findCol = (aliases: string[]) => headerCols.findIndex((h) => aliases.includes(h));

  const enrollCol = findCol([
    'enrollmentno',
    'enrollmentnumber',
    'enrolno',
    'enrolmentno',
    'regno',
  ]);
  const studentIdCol = findCol(['studentid', 'id']);
  const rollCol = findCol(['rollno', 'rollnumber', 'roll']);
  const nameCol = findCol(['studentname', 'name']);
  const subjectCol = findCol(['subject', 'subjectname']);
  const subjectIdCol = findCol(['subjectid']);
  const marksCol = findCol(['marksobtained', 'marks', 'score', 'obtained']);
  const absentCol = findCol(['absent', 'isabsent', 'status']);
  const remarksCol = findCol(['remarks', 'remark', 'note', 'notes']);

  if (marksCol === -1 && absentCol === -1) {
    return {
      previewRows: [
        {
          rowNumber: 1,
          studentId: null,
          enrollmentNo: '',
          studentName: '',
          subjectId: null,
          subjectName: null,
          marksObtained: 0,
          maxMarks: subjects[0]?.maxMarks ?? 0,
          isAbsent: false,
          remarks: null,
          valid: false,
          error: 'CSV header must include a "marks_obtained" (or "marks") column.',
        },
      ],
      validEntries: [],
      validCount: 0,
      errorCount: 1,
    };
  }

  const byEnrollment = new Map<string, (typeof rosterStudents)[number]>();
  const byStudentId = new Map<string, (typeof rosterStudents)[number]>();
  const byRollNo = new Map<string, (typeof rosterStudents)[number]>();

  for (const stu of rosterStudents) {
    byEnrollment.set(stu.enrollmentNumber.trim().toLowerCase(), stu);
    byStudentId.set(stu.id.toLowerCase(), stu);
    byRollNo.set(String(stu.rollOrder), stu);
  }

  const subjectById = new Map(subjects.map((s) => [s.id.toLowerCase(), s]));
  const subjectByName = new Map(subjects.map((s) => [s.name.trim().toLowerCase(), s]));
  const explicitSubject = explicitSubjectId
    ? subjectById.get(explicitSubjectId.toLowerCase()) ?? null
    : null;

  const seenPairs = new Set<string>();
  const previewRows: CsvMarksPreviewRow[] = [];
  const validEntries: ParsedCsvMarksValidationResult['validEntries'] = [];

  for (let i = 1; i < matrix.length; i += 1) {
    const cols = matrix[i];
    const rowNumber = i + 1;

    const rawEnroll = enrollCol >= 0 ? (cols[enrollCol] ?? '').replace(/^'/, '') : '';
    const rawStuId = studentIdCol >= 0 ? (cols[studentIdCol] ?? '') : '';
    const rawRoll = rollCol >= 0 ? (cols[rollCol] ?? '').replace(/^'/, '') : '';
    const rawName = nameCol >= 0 ? (cols[nameCol] ?? '').replace(/^'/, '') : '';
    const rawSubjectId = subjectIdCol >= 0 ? (cols[subjectIdCol] ?? '') : '';
    const rawSubjectName = subjectCol >= 0 ? (cols[subjectCol] ?? '').replace(/^'/, '') : '';
    const rawMarks = marksCol >= 0 ? (cols[marksCol] ?? '').replace(/^'/, '') : '';
    const rawAbsent = absentCol >= 0 ? (cols[absentCol] ?? '').replace(/^'/, '') : '';
    const rawRemarks = remarksCol >= 0 ? (cols[remarksCol] ?? '').replace(/^'/, '') : '';

    // 1. Resolve student in exam roster
    const matchedStudent =
      (rawStuId && byStudentId.get(rawStuId.toLowerCase())) ||
      (rawEnroll && byEnrollment.get(rawEnroll.trim().toLowerCase())) ||
      (rawRoll && byRollNo.get(rawRoll.trim())) ||
      null;

    // 2. Resolve subject
    const matchedSubject =
      explicitSubject ||
      (rawSubjectId && subjectById.get(rawSubjectId.toLowerCase())) ||
      (rawSubjectName && subjectByName.get(rawSubjectName.trim().toLowerCase())) ||
      (subjects.length === 1 ? subjects[0] : null);

    const displayName = matchedStudent
      ? `${matchedStudent.firstName} ${matchedStudent.lastName}`.trim()
      : rawName || 'Unknown Student';
    const displayEnroll = matchedStudent?.enrollmentNumber || rawEnroll || rawRoll || '—';

    if (!matchedStudent) {
      previewRows.push({
        rowNumber,
        studentId: null,
        enrollmentNo: displayEnroll,
        studentName: displayName,
        subjectId: matchedSubject?.id ?? null,
        subjectName: matchedSubject?.name ?? (rawSubjectName || null),
        marksObtained: 0,
        maxMarks: matchedSubject?.maxMarks ?? 0,
        isAbsent: false,
        remarks: rawRemarks || null,
        valid: false,
        error: `Student "${displayEnroll}" not found in this exam batch roster.`,
      });
      continue;
    }

    if (!matchedSubject) {
      previewRows.push({
        rowNumber,
        studentId: matchedStudent.id,
        enrollmentNo: displayEnroll,
        studentName: displayName,
        subjectId: null,
        subjectName: rawSubjectName || null,
        marksObtained: 0,
        maxMarks: 0,
        isAbsent: false,
        remarks: rawRemarks || null,
        valid: false,
        error: rawSubjectName
          ? `Subject "${rawSubjectName}" does not belong to this exam.`
          : 'Subject column missing for multi-subject exam.',
      });
      continue;
    }

    const dedupeKey = `${matchedStudent.id}:${matchedSubject.id}`;
    if (seenPairs.has(dedupeKey)) {
      previewRows.push({
        rowNumber,
        studentId: matchedStudent.id,
        enrollmentNo: displayEnroll,
        studentName: displayName,
        subjectId: matchedSubject.id,
        subjectName: matchedSubject.name,
        marksObtained: 0,
        maxMarks: matchedSubject.maxMarks,
        isAbsent: false,
        remarks: rawRemarks || null,
        valid: false,
        error: `Duplicate entry for ${displayEnroll} (${matchedSubject.name}).`,
      });
      continue;
    }
    seenPairs.add(dedupeKey);

    const normAbsent = rawAbsent.trim().toLowerCase();
    const marksLower = rawMarks.trim().toLowerCase();
    let isAbsent = false;
    if (ABSENT_TRUTHY.has(normAbsent) || marksLower === 'ab' || marksLower === 'absent') {
      isAbsent = true;
    } else if (normAbsent && !ABSENT_FALSY.has(normAbsent)) {
      previewRows.push({
        rowNumber,
        studentId: matchedStudent.id,
        enrollmentNo: displayEnroll,
        studentName: displayName,
        subjectId: matchedSubject.id,
        subjectName: matchedSubject.name,
        marksObtained: 0,
        maxMarks: matchedSubject.maxMarks,
        isAbsent: false,
        remarks: rawRemarks || null,
        valid: false,
        error: `Invalid absent value "${rawAbsent}". Use YES or NO.`,
      });
      continue;
    }

    let marksObtained = 0;
    if (!isAbsent) {
      if (rawMarks.trim() === '') {
        previewRows.push({
          rowNumber,
          studentId: matchedStudent.id,
          enrollmentNo: displayEnroll,
          studentName: displayName,
          subjectId: matchedSubject.id,
          subjectName: matchedSubject.name,
          marksObtained: 0,
          maxMarks: matchedSubject.maxMarks,
          isAbsent: false,
          remarks: rawRemarks || null,
          valid: false,
          error: 'Marks obtained is required when student is not absent.',
        });
        continue;
      }
      const numeric = Number(rawMarks.trim());
      if (!Number.isFinite(numeric) || numeric < 0 || numeric > matchedSubject.maxMarks) {
        previewRows.push({
          rowNumber,
          studentId: matchedStudent.id,
          enrollmentNo: displayEnroll,
          studentName: displayName,
          subjectId: matchedSubject.id,
          subjectName: matchedSubject.name,
          marksObtained: Number.isFinite(numeric) ? numeric : 0,
          maxMarks: matchedSubject.maxMarks,
          isAbsent: false,
          remarks: rawRemarks || null,
          valid: false,
          error: `Marks (${rawMarks}) must be between 0 and ${matchedSubject.maxMarks}.`,
        });
        continue;
      }
      marksObtained = Math.round(numeric * 100) / 100;
    }

    previewRows.push({
      rowNumber,
      studentId: matchedStudent.id,
      enrollmentNo: displayEnroll,
      studentName: displayName,
      subjectId: matchedSubject.id,
      subjectName: matchedSubject.name,
      marksObtained,
      maxMarks: matchedSubject.maxMarks,
      isAbsent,
      remarks: rawRemarks || null,
      valid: true,
    });

    validEntries.push({
      studentId: matchedStudent.id,
      subjectId: matchedSubject.id,
      marksObtained,
      isAbsent,
      ...(rawRemarks ? { remarks: rawRemarks } : {}),
    });
  }

  return {
    previewRows,
    validEntries,
    validCount: validEntries.length,
    errorCount: previewRows.filter((r) => !r.valid).length,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeStudentExamPerformanceSummary(
  studentId: string,
  exams: Array<{
    id: string;
    name: string;
    examDate: Date | string;
    totalMarks: number;
    session?: { name: string } | null;
    batch?: { name: string } | null;
    subjects: Array<{ id: string; name: string; maxMarks: number }>;
  }>,
  allResults: Array<{
    examId: string;
    studentId: string;
    subjectId: string;
    marksObtained: number;
    isAbsent?: boolean;
    subject?: { id: string; name: string; maxMarks: number };
  }>,
): StudentExamPerformanceResponse {
  const sortedExams = [...exams].sort(
    (a, b) => new Date(a.examDate).getTime() - new Date(b.examDate).getTime(),
  );

  const resultsByExam = new Map<string, typeof allResults>();
  for (const r of allResults) {
    const arr = resultsByExam.get(r.examId) ?? [];
    arr.push(r);
    resultsByExam.set(r.examId, arr);
  }

  const overallTimeline: StudentExamTimelinePoint[] = [];
  const subjectGroups = new Map<
    string,
    {
      subjectName: string;
      history: StudentSubjectBreakdownItem['history'];
    }
  >();

  for (const exam of sortedExams) {
    const examResults = resultsByExam.get(exam.id) ?? [];
    const totalMax = exam.subjects.reduce((s, sub) => s + sub.maxMarks, 0) || exam.totalMarks;

    // Group per student for overall exam ranking
    const perStudent = new Map<string, number>();
    const perSubjectStudent = new Map<string, Map<string, { score: number; isAbsent: boolean }>>();

    for (const r of examResults) {
      const obtained = r.isAbsent ? 0 : Number(r.marksObtained ?? 0);
      perStudent.set(r.studentId, (perStudent.get(r.studentId) ?? 0) + obtained);

      const subMap = perSubjectStudent.get(r.subjectId) ?? new Map();
      subMap.set(r.studentId, { score: obtained, isAbsent: Boolean(r.isAbsent) });
      perSubjectStudent.set(r.subjectId, subMap);
    }

    const targetTotal = perStudent.get(studentId);
    if (targetTotal === undefined) continue;

    const peerTotals = Array.from(perStudent.values());
    const totalStudents = peerTotals.length;
    const rank = 1 + peerTotals.filter((t) => t > targetTotal).length;
    const batchAveragePercent =
      totalStudents > 0
        ? round1(
            peerTotals.reduce((acc, t) => acc + roundPercentage(t, totalMax), 0) /
              totalStudents,
          )
        : 0;
    const percentage = roundPercentage(targetTotal, totalMax);

    const examIso = new Date(exam.examDate).toISOString();
    const sessionName = exam.session?.name || 'Unassigned';
    const batchName = exam.batch?.name || 'Batch';

    overallTimeline.push({
      examId: exam.id,
      examTitle: exam.name,
      examDate: examIso,
      sessionName,
      batchName,
      subjectName: exam.subjects.map((s) => s.name).join(', '),
      marksObtained: Math.round(targetTotal * 100) / 100,
      maxMarks: totalMax,
      percentage,
      rank,
      totalStudents,
      batchAveragePercent,
    });

    for (const sub of exam.subjects) {
      const subPeers = perSubjectStudent.get(sub.id);
      if (!subPeers) continue;
      const targetSub = subPeers.get(studentId);
      if (!targetSub) continue;

      const subScores = Array.from(subPeers.values()).map((v) => v.score);
      const subRank = 1 + subScores.filter((sc) => sc > targetSub.score).length;
      const subAvg =
        subScores.length > 0
          ? round1(
              subScores.reduce((acc, sc) => acc + roundPercentage(sc, sub.maxMarks), 0) /
                subScores.length,
            )
          : 0;

      const key = sub.name.trim().toLowerCase();
      const group = subjectGroups.get(key) ?? { subjectName: sub.name, history: [] };
      group.history.push({
        examId: exam.id,
        examTitle: exam.name,
        examDate: examIso,
        sessionName,
        percentage: roundPercentage(targetSub.score, sub.maxMarks),
        marksObtained: Math.round(targetSub.score * 100) / 100,
        maxMarks: sub.maxMarks,
        isAbsent: targetSub.isAbsent,
        rank: subRank,
        totalStudents: subScores.length,
        batchAveragePercent: subAvg,
      });
      subjectGroups.set(key, group);
    }
  }

  const subjectBreakdown: StudentSubjectBreakdownItem[] = Array.from(
    subjectGroups.values(),
  ).map((g) => {
    const avg =
      g.history.length > 0
        ? round1(g.history.reduce((s, h) => s + h.percentage, 0) / g.history.length)
        : 0;
    const latest = g.history[g.history.length - 1]?.percentage ?? 0;
    const first = g.history[0]?.percentage ?? 0;
    const bestRank = Math.min(...g.history.map((h) => h.rank));
    return {
      subjectName: g.subjectName,
      examCount: g.history.length,
      averagePercent: avg,
      latestPercent: latest,
      improvementDelta: g.history.length >= 2 ? round1(latest - first) : 0,
      bestRank,
      history: g.history,
    };
  });

  const overallAveragePercent =
    overallTimeline.length > 0
      ? round1(
          overallTimeline.reduce((s, t) => s + t.percentage, 0) / overallTimeline.length,
        )
      : 0;
  const bestRank =
    overallTimeline.length > 0 ? Math.min(...overallTimeline.map((t) => t.rank)) : null;
  const overallImprovementDelta =
    overallTimeline.length >= 2
      ? round1(
          overallTimeline[overallTimeline.length - 1].percentage -
            overallTimeline[0].percentage,
        )
      : 0;

  return {
    summary: {
      totalExams: overallTimeline.length,
      overallAveragePercent,
      bestRank,
      overallImprovementDelta,
    },
    overallTimeline,
    subjectBreakdown,
  };
}

export function computeBatchExamAnalytics(params: {
  allBatches: Array<{ id: string; name: string }>;
  exams: Array<{
    id: string;
    name: string;
    examDate: Date | string;
    totalMarks: number;
    sessionId: string | null;
    batchId: string;
    session?: { id: string; name: string; startDate?: Date | string } | null;
    batch?: { id: string; name: string } | null;
    subjects: Array<{ id: string; name: string; maxMarks: number; passingMarks: number }>;
    results: Array<{
      studentId: string;
      subjectId: string;
      marksObtained: number;
      isAbsent?: boolean;
      student?: {
        id: string;
        firstName: string;
        lastName: string;
        enrollmentNumber: string;
      };
    }>;
  }>;
  subjectFilter?: string;
  selectedExamId?: string;
}): BatchExamAnalyticsResponse {
  const { allBatches, exams, subjectFilter, selectedExamId } = params;

  const batchMap = new Map<string, string[]>();
  for (const b of allBatches) {
    const key = b.name.trim();
    const ids = batchMap.get(key) ?? [];
    ids.push(b.id);
    batchMap.set(key, ids);
  }
  const availableBatches = Array.from(batchMap.entries())
    .map(([batchName, batchIds]) => ({ batchName, batchIds }))
    .sort((a, b) => a.batchName.localeCompare(b.batchName));

  const subjectSet = new Set<string>();
  for (const exam of exams) {
    for (const s of exam.subjects) {
      subjectSet.add(s.name.trim());
    }
  }
  const availableSubjects = Array.from(subjectSet).sort((a, b) => a.localeCompare(b));

  const sortedExams = [...exams].sort(
    (a, b) => new Date(a.examDate).getTime() - new Date(b.examDate).getTime(),
  );

  const normalizedSubjectFilter = subjectFilter?.trim().toLowerCase() || null;

  const examProgression: BatchExamProgressionItem[] = [];
  const examsList: BatchExamAnalyticsResponse['examsList'] = [];
  const sessionAgg = new Map<
    string,
    {
      sessionId: string | null;
      sessionName: string;
      startOrder: number;
      batchIds: Set<string>;
      batchNames: Set<string>;
      examCount: number;
      studentIds: Set<string>;
      pctSum: number;
      submissionCount: number;
      passCount: number;
      top10PctSum: number;
      top10Count: number;
      highestPercent: number;
    }
  >();

  const perExamRankedLists = new Map<string, BatchRankLeaderboardEntry[]>();

  for (const exam of sortedExams) {
    const relevantSubjects = normalizedSubjectFilter
      ? exam.subjects.filter((s) => s.name.trim().toLowerCase() === normalizedSubjectFilter)
      : exam.subjects;

    if (relevantSubjects.length === 0) continue;

    const subjectIdSet = new Set(relevantSubjects.map((s) => s.id));
    const maxMarks = relevantSubjects.reduce((sum, s) => sum + s.maxMarks, 0);
    const passingBySub = new Map(relevantSubjects.map((s) => [s.id, s.passingMarks]));

    const sessionId = exam.sessionId ?? exam.session?.id ?? null;
    const sessionName = exam.session?.name || 'Unassigned';
    const batchName = exam.batch?.name || 'Batch';
    const examIso = new Date(exam.examDate).toISOString();

    examsList.push({
      examId: exam.id,
      examTitle: exam.name,
      examDate: examIso,
      sessionName,
      batchName,
    });

    const studentAgg = new Map<
      string,
      {
        studentId: string;
        studentName: string;
        enrollmentNo: string;
        marksObtained: number;
        passed: boolean;
      }
    >();

    for (const r of exam.results) {
      if (!subjectIdSet.has(r.subjectId)) continue;
      const isAbsent = Boolean(r.isAbsent);
      const obtained = isAbsent ? 0 : Number(r.marksObtained ?? 0);
      const passMark = passingBySub.get(r.subjectId) ?? 0;
      const cur = studentAgg.get(r.studentId) ?? {
        studentId: r.studentId,
        studentName: r.student
          ? `${r.student.firstName} ${r.student.lastName}`.trim()
          : 'Student',
        enrollmentNo: r.student?.enrollmentNumber ?? '—',
        marksObtained: 0,
        passed: true,
      };
      cur.marksObtained += obtained;
      if (isAbsent || obtained < passMark) {
        cur.passed = false;
      }
      studentAgg.set(r.studentId, cur);
    }

    const entries = Array.from(studentAgg.values()).sort(
      (a, b) => b.marksObtained - a.marksObtained,
    );

    const rankedEntries: BatchRankLeaderboardEntry[] = entries.map((e, _idx, arr) => {
      const rank = 1 + arr.filter((p) => p.marksObtained > e.marksObtained).length;
      return {
        rank,
        studentId: e.studentId,
        studentName: e.studentName,
        enrollmentNo: e.enrollmentNo,
        sessionName,
        batchName,
        examId: exam.id,
        examTitle: exam.name,
        marksObtained: Math.round(e.marksObtained * 100) / 100,
        maxMarks,
        percentage: roundPercentage(e.marksObtained, maxMarks),
      };
    });

    perExamRankedLists.set(exam.id, rankedEntries);

    const appearedCount = rankedEntries.length;
    const avgPercent =
      appearedCount > 0
        ? round1(rankedEntries.reduce((s, r) => s + r.percentage, 0) / appearedCount)
        : 0;
    const top10Slice = rankedEntries.slice(0, 10);
    const top10AvgPercent =
      top10Slice.length > 0
        ? round1(top10Slice.reduce((s, r) => s + r.percentage, 0) / top10Slice.length)
        : 0;
    const highestScore = rankedEntries[0]?.marksObtained ?? 0;
    const highestPct = rankedEntries[0]?.percentage ?? 0;

    let top10 = 0;
    let rank11To25 = 0;
    let rank26To50 = 0;
    let above50 = 0;
    for (const r of rankedEntries) {
      if (r.rank <= 10) top10 += 1;
      else if (r.rank <= 25) rank11To25 += 1;
      else if (r.rank <= 50) rank26To50 += 1;
      else above50 += 1;
    }

    examProgression.push({
      examId: exam.id,
      examTitle: exam.name,
      examDate: examIso,
      sessionId,
      sessionName,
      batchId: exam.batchId,
      batchName,
      subjectName: relevantSubjects.map((s) => s.name).join(', '),
      appearedCount,
      averagePercent: avgPercent,
      top10AveragePercent: top10AvgPercent,
      highestScore,
      maxMarks,
      rankTiers: { top10, rank11To25, rank26To50, above50 },
    });

    const sessKey = `${sessionId ?? 'UNASSIGNED'}::${batchName.toLowerCase()}`;
    const sessBucket = sessionAgg.get(sessKey) ?? {
      sessionId,
      sessionName,
      startOrder: exam.session?.startDate
        ? new Date(exam.session.startDate).getTime()
        : Number.MAX_SAFE_INTEGER,
      batchIds: new Set<string>(),
      batchNames: new Set<string>(),
      examCount: 0,
      studentIds: new Set<string>(),
      pctSum: 0,
      submissionCount: 0,
      passCount: 0,
      top10PctSum: 0,
      top10Count: 0,
      highestPercent: 0,
    };

    sessBucket.batchIds.add(exam.batchId);
    sessBucket.batchNames.add(batchName);
    sessBucket.examCount += 1;
    for (const r of rankedEntries) {
      sessBucket.studentIds.add(r.studentId);
      sessBucket.pctSum += r.percentage;
      sessBucket.submissionCount += 1;
    }
    for (const e of entries) {
      if (e.passed) sessBucket.passCount += 1;
    }
    for (const top of top10Slice) {
      sessBucket.top10PctSum += top.percentage;
      sessBucket.top10Count += 1;
    }
    if (highestPct > sessBucket.highestPercent) {
      sessBucket.highestPercent = highestPct;
    }
    sessionAgg.set(sessKey, sessBucket);
  }

  const sessionComparison: BatchSessionComparisonItem[] = Array.from(sessionAgg.values())
    .sort((a, b) => a.startOrder - b.startOrder || a.sessionName.localeCompare(b.sessionName))
    .map((s) => ({
      sessionId: s.sessionId,
      sessionName: s.sessionName,
      batchId: s.batchIds.size === 1 ? Array.from(s.batchIds)[0] : null,
      batchName: Array.from(s.batchNames).join(', '),
      examCount: s.examCount,
      studentCount: s.studentIds.size,
      averagePercent:
        s.submissionCount > 0 ? round1(s.pctSum / s.submissionCount) : 0,
      top10AveragePercent:
        s.top10Count > 0 ? round1(s.top10PctSum / s.top10Count) : 0,
      highestPercent: round1(s.highestPercent),
      passPercent:
        s.submissionCount > 0 ? round1((s.passCount / s.submissionCount) * 100) : 0,
    }));

  // Resolve leaderboard for selectedExamId OR latest evaluated exam
  let targetLeaderboardExamId = selectedExamId;
  if (!targetLeaderboardExamId || !perExamRankedLists.has(targetLeaderboardExamId)) {
    const withResults = [...examProgression]
      .reverse()
      .find((e) => e.appearedCount > 0);
    targetLeaderboardExamId = withResults?.examId ?? examProgression[examProgression.length - 1]?.examId;
  }

  const rankLeaderboard = targetLeaderboardExamId
    ? (perExamRankedLists.get(targetLeaderboardExamId) ?? []).slice(0, 50)
    : [];

  return {
    availableBatches,
    availableSubjects,
    examsList: [...examsList].reverse(),
    sessionComparison,
    examProgression,
    rankLeaderboard,
  };
}
