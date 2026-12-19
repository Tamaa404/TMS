/**
 * TSV (Tab-Separated Values) parser and serializer for student roster import/export.
 * Used by TSVImportDialog and the enrollment import API route.
 */

export interface ImportRow {
  no: number;         // attendance number (positive integer)
  nis: string;        // student NIS (≤20 chars, non-empty)
  name: string;       // student name (≤100 chars)
  birthDate?: string; // canonical 8-digit DDMMYYYY (optional)
}

export interface RowError {
  line: number;   // 1-indexed line number in the original input
  reason: string; // human-readable error message
}

export interface EnrollmentRow {
  attendance_number: number;
  nis: string;
  name: string;
  birth_date?: string | null;
}

/**
 * Parses and validates a birth date string in DDMMYYYY, DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD
 * format, returning the canonical 8-digit DDMMYYYY string or null if invalid.
 */
export function parseBirthDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  let day: number;
  let month: number;
  let year: number;

  const compactMatch = /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  const dashMatch = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(trimmed);
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);

  if (compactMatch) {
    day = Number(compactMatch[1]);
    month = Number(compactMatch[2]);
    year = Number(compactMatch[3]);
  } else if (slashMatch) {
    day = Number(slashMatch[1]);
    month = Number(slashMatch[2]);
    year = Number(slashMatch[3]);
  } else if (dashMatch) {
    day = Number(dashMatch[1]);
    month = Number(dashMatch[2]);
    year = Number(dashMatch[3]);
  } else if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    return null;
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }

  return (
    String(day).padStart(2, '0') +
    String(month).padStart(2, '0') +
    String(year).padStart(4, '0')
  );
}

/**
 * Parses a raw TSV string into valid ImportRows and RowErrors.
 *
 * Rules:
 * - Splits on newlines; strips trailing \r; skips empty lines.
 * - The first non-empty line is treated as a header and skipped.
 * - Each data row must have 3 or 4 tab-separated columns: No, NIS, Name[, Tanggal Lahir].
 * - `No` must parse as a positive integer (> 0).
 * - NIS must be non-empty and ≤ 20 characters.
 * - Name must be non-empty and ≤ 100 characters.
 * - Optional 4th column (Tanggal Lahir), when non-empty, must be a valid calendar date
 *   in DDMMYYYY, DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD format and is normalized to DDMMYYYY.
 * - First-occurrence-wins NIS deduplication: subsequent rows with the same NIS
 *   are skipped and added to errors with reason "duplicate NIS".
 */
export function parseTSV(raw: string): { valid: ImportRow[]; errors: RowError[] } {
  const valid: ImportRow[] = [];
  const errors: RowError[] = [];
  const seenNIS = new Set<string>();

  const lines = raw.split('\n');
  let headerSkipped = false;
  let firstNonEmptyLineIndex = -1;

  // Identify the index of the first non-empty line (the header).
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].replace(/\r$/, '').trim() !== '') {
      firstNonEmptyLineIndex = i;
      break;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const lineNoCr = lines[i].replace(/\r$/, '');

    // Skip empty lines entirely.
    if (lineNoCr.trim() === '') continue;

    // Skip the header row (first non-empty line).
    if (!headerSkipped && i === firstNonEmptyLineIndex) {
      headerSkipped = true;
      continue;
    }

    // 1-indexed line number in original input.
    const lineNum = i + 1;
    const cols = lineNoCr.split('\t');

    // Must have 3 or 4 columns.
    if (cols.length !== 3 && cols.length !== 4) {
      errors.push({
        line: lineNum,
        reason: `expected 3 or 4 columns, got ${cols.length}`,
      });
      continue;
    }

    const [rawNo, rawNIS, rawName, rawDobCell] = cols;

    // Validate No: must be a positive integer.
    const noTrimmed = rawNo.trim();
    const noParsed = Number(noTrimmed);
    if (
      noTrimmed === '' ||
      !Number.isInteger(noParsed) ||
      noParsed <= 0 ||
      String(noParsed) !== noTrimmed
    ) {
      errors.push({
        line: lineNum,
        reason: `"No" must be a positive integer, got "${rawNo.trim()}"`,
      });
      continue;
    }

    // Validate NIS: non-empty, ≤ 20 chars.
    const nisTrimmed = rawNIS.trim();
    if (nisTrimmed === '') {
      errors.push({ line: lineNum, reason: 'NIS must not be empty' });
      continue;
    }
    if (nisTrimmed.length > 20) {
      errors.push({
        line: lineNum,
        reason: `NIS must be ≤ 20 characters, got ${nisTrimmed.length}`,
      });
      continue;
    }

    // Validate Name: non-empty, ≤ 100 chars.
    const nameTrimmed = rawName.trim();
    if (nameTrimmed === '') {
      errors.push({ line: lineNum, reason: 'name must not be empty' });
      continue;
    }
    if (nameTrimmed.length > 100) {
      errors.push({
        line: lineNum,
        reason: `name must be ≤ 100 characters, got ${nameTrimmed.length}`,
      });
      continue;
    }

    // Validate optional 4th column (birth date).
    let birthDate: string | undefined;
    if (cols.length === 4) {
      const rawDob = (rawDobCell ?? '').trim();
      if (rawDob !== '') {
        const normalizedDob = parseBirthDate(rawDob);
        if (!normalizedDob) {
          errors.push({
            line: lineNum,
            reason: `invalid birth date "${rawDob}"`,
          });
          continue;
        }
        birthDate = normalizedDob;
      }
    }

    // Deduplicate by NIS: first occurrence wins.
    if (seenNIS.has(nisTrimmed)) {
      errors.push({ line: lineNum, reason: 'duplicate NIS' });
      continue;
    }
    seenNIS.add(nisTrimmed);

    const row: ImportRow = { no: noParsed, nis: nisTrimmed, name: nameTrimmed };
    if (birthDate !== undefined) {
      row.birthDate = birthDate;
    }
    valid.push(row);
  }

  return { valid, errors };
}

/**
 * Serializes a list of enrollment records to a TSV string.
 *
 * Output format:
 *   If any row contains a non-empty birth_date:
 *     No\tNIS\tNama\tTanggal Lahir
 *     <attendance_number>\t<nis>\t<name>\t<birth_date>
 *   Otherwise (legacy 3-column):
 *     No\tNIS\tNama
 *     <attendance_number>\t<nis>\t<name>
 *
 * Rows are joined with newlines (no trailing newline).
 */
export function serializeEnrollmentsToTSV(enrollments: EnrollmentRow[]): string {
  const hasBirthDate = enrollments.some(
    (e) => typeof e.birth_date === 'string' && e.birth_date.trim() !== '',
  );

  if (hasBirthDate) {
    const header = 'No\tNIS\tNama\tTanggal Lahir';
    const rows = enrollments.map(
      (e) => `${e.attendance_number}\t${e.nis}\t${e.name}\t${e.birth_date ?? ''}`,
    );
    return [header, ...rows].join('\n');
  }

  const header = 'No\tNIS\tNama';
  const rows = enrollments.map(
    (e) => `${e.attendance_number}\t${e.nis}\t${e.name}`,
  );
  return [header, ...rows].join('\n');
}
