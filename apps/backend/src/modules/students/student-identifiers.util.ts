import { PrismaService } from '../../prisma/prisma.service';

export interface GeneratedStudentIdentifiers {
  enrollmentNumber: string;
  rollNumber: string;
  breakdown: {
    yy: string;
    mm: string;
    cc: string;
    yyyy: string;
    o: string;
    registrationSerial: number;
    rollSerial: number;
  };
}

/**
 * Converts a Date (or string) to IST calendar year & month without timezone drift.
 */
function resolveAdmissionYearMonth(inputDate?: Date | string | null): {
  yy: string;
  mm: string;
} {
  let baseDate: Date;
  if (inputDate instanceof Date && !Number.isNaN(inputDate.getTime())) {
    baseDate = inputDate;
  } else if (typeof inputDate === 'string' && inputDate.trim()) {
    const parsed = new Date(inputDate);
    baseDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  } else {
    baseDate = new Date();
  }

  // Shift UTC midnight/instant into IST (+05:30)
  const ist = new Date(baseDate.getTime() + 330 * 60 * 1000);
  const fullYear = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  return {
    yy: String(fullYear).slice(-2).padStart(2, '0'),
    mm: String(month).padStart(2, '0'),
  };
}

/**
 * Resolves 4-digit Academic Session code (e.g. "2027-28" -> "2728", "2026-27" -> "2627").
 */
export function resolveSessionYearCode(session?: {
  name?: string | null;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
} | null): string {
  const name = session?.name?.trim() || '';

  // Match "2027-28" or "2027-2028" or "27-28"
  const rangeMatch = /(?:20)?(\d{2})\s*[-/]\s*(?:20)?(\d{2})/.exec(name);
  if (rangeMatch) {
    return `${rangeMatch[1]}${rangeMatch[2]}`;
  }

  // Match exact 4-digit compact session code like "2728"
  const compactMatch = /\b(2[0-9]{3})\b/.exec(name);
  if (compactMatch && !name.startsWith('20')) {
    return compactMatch[1];
  }

  if (session?.startDate && session?.endDate) {
    const start = new Date(session.startDate);
    const end = new Date(session.endDate);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      const startIst = new Date(start.getTime() + 330 * 60 * 1000);
      const endIst = new Date(end.getTime() + 330 * 60 * 1000);
      return `${String(startIst.getUTCFullYear()).slice(-2)}${String(endIst.getUTCFullYear()).slice(-2)}`;
    }
  }

  // Fallback to current Indian academic cycle Apr -> Mar
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth() + 1;
  const startYear = m >= 4 ? y : y - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

/**
 * Resolves:
 * - CC: 06..12 for classes 6th..12th, 13 for JEE/NEET target/dropper
 * - O:  0 for classes 6th..10th, 1 for 11th JEE/NEET, 2 for 12th JEE/NEET or JEE/NEET
 */
export function resolveClassAndOlympiadCode(batchName?: string | null): {
  cc: string;
  o: string;
} {
  const raw = (batchName || '').trim();
  if (!raw) {
    return { cc: '13', o: '2' };
  }

  // Prefer explicit class numbers 6..12 (excluding 4-digit years like 2026)
  const classMatch =
    /(?:^|[\s\-_/(])(?:class\s*|std\.?\s*|grade\s*)?(1[0-2]|0?[6-9])(?:th)?(?=$|[\s\-_/):])/i.exec(
      raw,
    );
  if (classMatch) {
    const num = Number.parseInt(classMatch[1], 10);
    if (num >= 6 && num <= 10) {
      return { cc: String(num).padStart(2, '0'), o: '0' };
    }
    if (num === 11) {
      return { cc: '11', o: '1' };
    }
    if (num === 12) {
      return { cc: '12', o: '2' };
    }
  }

  // Check Roman numerals carefully (longest match first)
  if (/\bXII\b/i.test(raw)) return { cc: '12', o: '2' };
  if (/\bXI\b/i.test(raw)) return { cc: '11', o: '1' };
  if (/\bIX\b/i.test(raw)) return { cc: '09', o: '0' };
  if (/\bVIII\b/i.test(raw)) return { cc: '08', o: '0' };
  if (/\bVII\b/i.test(raw)) return { cc: '07', o: '0' };
  if (/\bVI\b/i.test(raw)) return { cc: '06', o: '0' };
  if (/\bX\b/i.test(raw)) return { cc: '10', o: '0' };

  // Target / Dropper JEE / NEET fallback
  return { cc: '13', o: '2' };
}

async function computeNextSerialsWithClient(
  db: any,
  regPrefix: string,
  rollPrefix: string,
  acquireLocks: boolean,
): Promise<{ registrationSerial: number; rollSerial: number }> {
  if (db && typeof db.$queryRawUnsafe === 'function') {
    let prevBypass: string | null = null;
    let toggledBypass = false;

    try {
      if (acquireLocks) {
        if (typeof db.$executeRawUnsafe === 'function') {
          await db.$executeRawUnsafe(
            `SELECT pg_advisory_xact_lock(hashtext('student_reg'), hashtext($1)), pg_advisory_xact_lock(hashtext('student_roll'), hashtext($2))`,
            regPrefix,
            rollPrefix,
          );
        } else {
          await db.$queryRawUnsafe(
            `SELECT pg_advisory_xact_lock(hashtext('student_reg'), hashtext($1))::text AS l1, pg_advisory_xact_lock(hashtext('student_roll'), hashtext($2))::text AS l2`,
            regPrefix,
            rollPrefix,
          );
        }
      }

      const stateRows = (await db.$queryRawUnsafe(
        `SELECT current_setting('app.bypass_rls', true) AS bypass`,
      )) as Array<{ bypass: string | null }>;
      prevBypass = stateRows?.[0]?.bypass === 'true' ? 'true' : 'false';
      if (prevBypass !== 'true') {
        await db.$queryRawUnsafe(`SELECT set_config('app.bypass_rls', 'true', true)`);
        toggledBypass = true;
      }

      const regRegex = `^${regPrefix}[0-9]{4}$`;
      const rollRegex = `^${rollPrefix}[0-9]{3}$`;

      const [regRows, rollRows] = await Promise.all([
        db.$queryRawUnsafe(
          `SELECT COALESCE(MAX(CAST(SUBSTRING("enrollment_number" FROM 7 FOR 4) AS INTEGER)), 0) AS max_seq
           FROM "students"
           WHERE "enrollment_number" ~ $1`,
          regRegex,
        ) as Promise<Array<{ max_seq: number | bigint | null }>>,
        db.$queryRawUnsafe(
          `SELECT COALESCE(MAX(CAST(SUBSTRING("roll_number" FROM 8 FOR 3) AS INTEGER)), 0) AS max_seq
           FROM "students"
           WHERE "roll_number" ~ $1`,
          rollRegex,
        ) as Promise<Array<{ max_seq: number | bigint | null }>>,
      ]);

      const maxReg = Number(regRows?.[0]?.max_seq ?? 0);
      const maxRoll = Number(rollRows?.[0]?.max_seq ?? 0);

      return {
        registrationSerial: maxReg + 1,
        rollSerial: maxRoll + 1,
      };
    } finally {
      if (toggledBypass && prevBypass !== null) {
        try {
          await db.$queryRawUnsafe(
            `SELECT set_config('app.bypass_rls', $1, true)`,
            prevBypass,
          );
        } catch {
          // Best-effort restore
        }
      }
    }
  }

  // Fallback for mocked unit tests without $queryRawUnsafe
  let maxReg = 0;
  let maxRoll = 0;

  if (typeof db?.student?.findMany === 'function') {
    const [existingReg, existingRoll] = await Promise.all([
      db.student.findMany({
        where: { enrollmentNumber: { startsWith: regPrefix } },
        select: { enrollmentNumber: true },
        take: 500,
      }),
      db.student.findMany({
        where: { rollNumber: { startsWith: rollPrefix } },
        select: { rollNumber: true },
        take: 500,
      }),
    ]);

    if (Array.isArray(existingReg)) {
      for (const row of existingReg) {
        const val = String(row?.enrollmentNumber || '');
        if (new RegExp(`^${regPrefix}\\d{4}$`).test(val)) {
          maxReg = Math.max(maxReg, Number.parseInt(val.slice(6, 10), 10));
        }
      }
    }
    if (Array.isArray(existingRoll)) {
      for (const row of existingRoll) {
        const val = String(row?.rollNumber || '');
        if (new RegExp(`^${rollPrefix}\\d{3}$`).test(val)) {
          maxRoll = Math.max(maxRoll, Number.parseInt(val.slice(7, 10), 10));
        }
      }
    }
  }

  return {
    registrationSerial: maxReg + 1,
    rollSerial: maxRoll + 1,
  };
}

export async function generateNextStudentIdentifiersInTx(
  tx: any,
  params: {
    admissionDate?: Date | string | null;
    batchName?: string | null;
    session?: { name?: string | null; startDate?: Date | string | null; endDate?: Date | string | null } | null;
  },
): Promise<GeneratedStudentIdentifiers> {
  const { yy, mm } = resolveAdmissionYearMonth(params.admissionDate);
  const { cc, o } = resolveClassAndOlympiadCode(params.batchName);
  const yyyy = resolveSessionYearCode(params.session);

  const regPrefix = `${yy}${mm}${cc}`; // 6 digits
  const rollPrefix = `${yyyy}${cc}${o}`; // 7 digits

  const { registrationSerial, rollSerial } = await computeNextSerialsWithClient(
    tx,
    regPrefix,
    rollPrefix,
    true,
  );

  return {
    enrollmentNumber: `${regPrefix}${String(registrationSerial).padStart(4, '0')}`,
    rollNumber: `${rollPrefix}${String(rollSerial).padStart(3, '0')}`,
    breakdown: {
      yy,
      mm,
      cc,
      yyyy,
      o,
      registrationSerial,
      rollSerial,
    },
  };
}

export async function previewNextStudentIdentifiers(
  prisma: PrismaService | any,
  params: {
    admissionDate?: Date | string | null;
    batchName?: string | null;
    session?: { name?: string | null; startDate?: Date | string | null; endDate?: Date | string | null } | null;
  },
): Promise<GeneratedStudentIdentifiers> {
  const { yy, mm } = resolveAdmissionYearMonth(params.admissionDate);
  const { cc, o } = resolveClassAndOlympiadCode(params.batchName);
  const yyyy = resolveSessionYearCode(params.session);

  const regPrefix = `${yy}${mm}${cc}`;
  const rollPrefix = `${yyyy}${cc}${o}`;

  const { registrationSerial, rollSerial } = await computeNextSerialsWithClient(
    prisma,
    regPrefix,
    rollPrefix,
    false,
  );

  return {
    enrollmentNumber: `${regPrefix}${String(registrationSerial).padStart(4, '0')}`,
    rollNumber: `${rollPrefix}${String(rollSerial).padStart(3, '0')}`,
    breakdown: {
      yy,
      mm,
      cc,
      yyyy,
      o,
      registrationSerial,
      rollSerial,
    },
  };
}
