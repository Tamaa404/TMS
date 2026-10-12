/**
 * TSV (Tab-Separated Values) parser and serializer for student roster import/export.
 * Used by TSVImportDialog and the enrollment import API route.
 */

export interface ImportRow {
  no: number;    // attendance number (positive integer)
  nis: string;   // student NIS (≤20 chars, non-empty)
  name: string;  // student name (≤100 chars)
}

export interface RowError {
  line: number;  // 1-indexed line number in the original input
  reason: string; // human-readable error message
}

export interface EnrollmentRow {
  attendance_number: number;
  nis: string;
  name: string;
}

/**
 * Detects whether a line looks like a header row.
 * Checks case-insensitively for common header tokens: "No", "NIS", or "Nama".
 */
function isHeaderLine(line: string): boolean {
  const lower = line.toLowerCase();
  return lower.includes('no') || lower.includes('nis') || lower.includes('nama');
}

/**
 * Parses a raw TSV string into valid ImportRows and RowErrors.
 *
 * Rules:
 * - Splits on newlines; trims each line; skips empty lines.
 * - The first non-empty line is treated as a header and skipped
 *   (detected heuristically or always skipped as header).
 * - Each data row must have exactly 3 tab-separated columns: No, NIS, Name.
 * - `No` must parse as a positive integer (> 0).
 * - NIS must be non-empty and ≤ 20 characters.
 * - Name must be non-empty and ≤ 100 characters.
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

  // Identify the 1-indexed position of the first non-empty line (the header).
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== '') {
      firstNonEmptyLineIndex = i;
      break;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    // Skip empty lines entirely (do not count toward line numbers for errors).
    if (trimmed === '') continue;

    // Skip the header row (first non-empty line).
    if (!headerSkipped && i === firstNonEmptyLineIndex) {
      headerSkipped = true;
      continue;
    }

    // 1-indexed line number in original input.
    const lineNum = i + 1;
    const cols = trimmed.split('\t');

    // Must have exactly 3 columns.
    if (cols.length !== 3) {
      errors.push({
        line: lineNum,
        reason: `expected 3 columns, got ${cols.length}`,
      });
      continue;
    }

    const [rawNo, rawNIS, rawName] = cols;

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

    // Deduplicate by NIS: first occurrence wins.
    if (seenNIS.has(nisTrimmed)) {
      errors.push({ line: lineNum, reason: 'duplicate NIS' });
      continue;
    }
    seenNIS.add(nisTrimmed);

    valid.push({ no: noParsed, nis: nisTrimmed, name: nameTrimmed });
  }

  return { valid, errors };
}

/**
 * Serializes a list of enrollment records to a TSV string.
 *
 * Output format:
 *   No\tNIS\tNama
 *   <attendance_number>\t<nis>\t<name>
 *   ...
 *
 * Rows are joined with newlines (no trailing newline).
 */
export function serializeEnrollmentsToTSV(enrollments: EnrollmentRow[]): string {
  const header = 'No\tNIS\tNama';
  const rows = enrollments.map(
    (e) => `${e.attendance_number}\t${e.nis}\t${e.name}`,
  );
  return [header, ...rows].join('\n');
}
