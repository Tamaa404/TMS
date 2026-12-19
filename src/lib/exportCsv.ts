/**
 * Utility for exporting classroom grade records to CSV with UTF-8 BOM,
 * RFC 4180 compliant escaping, and formula injection mitigation.
 */

export interface ExportStudent {
  id: number;
  nis: string;
  name: string;
  attendance_number: number;
}

export interface ExportAssessment {
  id: number;
  title: string;
  category_name?: string;
  passing_score: number;
  max_score: number;
}

export interface ExportScore {
  raw_score: number | null;
  remedial_score: number | null;
  final_score: number | null;
  is_remedial: boolean;
}

/**
 * Neutralizes spreadsheet formula injection (Excel/Calc/Sheets DDE attacks).
 * Prefixes a single quote when a string starts with optional whitespace followed by
 * `=`, `+`, `-`, `@`, `|`, or starts directly with `\t`, `\r`, or `\n`.
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  if (/^(?:[ \t\r\n]*[=+\-@|]|[\t\r\n])/.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Escapes a cell value according to RFC 4180 and protects against formula injection.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }

  // Keep valid numeric values (including negative scores) untouched
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  const str = neutralizeSpreadsheetFormula(String(value));

  // RFC 4180: If string contains double-quote, comma, or newline, enclose in quotes and double quotes
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

/**
 * Generates and triggers client-side download of the grade ledger CSV.
 */
export function exportClassroomGradesToCsv({
  classroomId,
  classroomName,
  subject,
  academicYear,
  semester,
  students,
  assessments,
  scores,
}: {
  classroomId: number;
  classroomName: string;
  subject: string;
  academicYear?: string;
  semester?: string;
  students: ExportStudent[];
  assessments: ExportAssessment[];
  scores: Record<string, ExportScore>; // Key: `${studentId}_${assessmentId}`
}): void {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const timeStr = now.toTimeString().slice(0, 8); // HH:MM:SS

  const lines: string[] = [];

  // Metadata headers
  lines.push([escapeCsvCell(`Kelas: ${classroomName}`), escapeCsvCell(`Mata Pelajaran: ${subject}`)].join(','));
  if (academicYear || semester) {
    lines.push(
      [
        escapeCsvCell(`Tahun Ajaran: ${academicYear || '-'}`),
        escapeCsvCell(`Semester: ${semester || '-'}`),
      ].join(',')
    );
  }
  lines.push([escapeCsvCell(`Tanggal Export: ${dateStr} ${timeStr}`)].join(','));
  lines.push(''); // Blank separator row

  // Table header row
  const headerCols: string[] = ['No', 'NIS', 'Nama Siswa'];
  for (const asm of assessments) {
    const asmMeta = `KKM: ${asm.passing_score} / Max: ${asm.max_score}`;
    headerCols.push(escapeCsvCell(`${asm.title} - Nilai Akhir (${asmMeta})`));
    headerCols.push(escapeCsvCell(`${asm.title} - Nilai Asli`));
    headerCols.push(escapeCsvCell(`${asm.title} - Nilai Remedial`));
    headerCols.push(escapeCsvCell(`${asm.title} - Status`));
  }
  lines.push(headerCols.join(','));

  // Data rows
  for (const student of students) {
    const rowCols: string[] = [
      escapeCsvCell(student.attendance_number),
      escapeCsvCell(student.nis),
      escapeCsvCell(student.name),
    ];

    for (const asm of assessments) {
      const key = `${student.id}_${asm.id}`;
      const score = scores[key];

      if (!score || score.raw_score === null) {
        rowCols.push(escapeCsvCell('-'));
        rowCols.push(escapeCsvCell('-'));
        rowCols.push(escapeCsvCell('-'));
        rowCols.push(escapeCsvCell('Belum Ada Nilai'));
      } else {
        const finalVal = score.final_score !== null ? score.final_score : score.raw_score;
        rowCols.push(escapeCsvCell(finalVal));
        rowCols.push(escapeCsvCell(score.raw_score));
        rowCols.push(escapeCsvCell(score.remedial_score !== null ? score.remedial_score : '-'));

        let statusText = 'Lulus';
        if (score.is_remedial) {
          statusText = score.remedial_score !== null ? 'Remedial Selesai' : 'Perlu Remedial';
        }
        rowCols.push(escapeCsvCell(statusText));
      }
    }

    lines.push(rowCols.join(','));
  }

  // Construct CSV content with UTF-8 BOM
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const filename = `${classroomId}_Nilai_${dateStr}.csv`;

  // Trigger browser download
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
