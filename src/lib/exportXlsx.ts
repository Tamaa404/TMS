/**
 * Client-side multi-sheet Excel (.xlsx) export for the unified Grade Ledger & Rapor.
 * Dynamically imports `write-excel-file/browser` so SSR / Cloudflare Workers never pull browser code.
 */

import type { Row, Sheet, CellObject } from 'write-excel-file/browser';
import {
  neutralizeSpreadsheetFormula,
  type ExportStudent,
  type ExportAssessment,
  type ExportScore,
} from './exportCsv';
import {
  computeClassroomMastery,
  getActiveClassroomTps,
  type MasteryTp,
} from './tpMastery';

export interface XlsxExportAssessment extends ExportAssessment {
  category_weight?: number;
  tpId?: number | null;
  kind?: 'TASK' | 'DAILY_EXAM';
  tpCode?: string | null;
  tpElement?: string | null;
  tpDescription?: string | null;
  tpKktp?: number | null;
}

export interface ExportClassroomXlsxInput {
  classroomId: number;
  classroomName: string;
  subject: string;
  academicYear?: string;
  semester?: string;
  students: ExportStudent[];
  assessments: XlsxExportAssessment[];
  scores: Record<string, ExportScore>;
  tps: MasteryTp[];
}

function headerCell(text: string): CellObject {
  return {
    type: String,
    value: neutralizeSpreadsheetFormula(text),
    fontWeight: 'bold',
    backgroundColor: '#E2E8F0',
    textColor: '#0F172A',
    align: 'center',
    alignVertical: 'center',
    wrap: true,
    borderStyle: 'thin',
    borderColor: '#CBD5E1',
  };
}

function numberCell(value: number, options?: Partial<CellObject>): CellObject {
  return {
    type: Number,
    value,
    align: 'center',
    alignVertical: 'center',
    borderStyle: 'thin',
    borderColor: '#E2E8F0',
    ...options,
  } as CellObject;
}

function textCell(value: string, options?: Partial<CellObject>): CellObject {
  return {
    type: String,
    value: neutralizeSpreadsheetFormula(value),
    alignVertical: 'center',
    borderStyle: 'thin',
    borderColor: '#E2E8F0',
    ...options,
  } as CellObject;
}

function formatAssessmentHeader(asm: XlsxExportAssessment): string {
  const kindLabel = asm.kind === 'DAILY_EXAM' ? 'UH' : 'Tugas';
  const meta = asm.tpCode ? `${asm.tpCode} • ${kindLabel}` : kindLabel;
  return `${asm.title} [${meta}]`;
}

/**
 * Builds the two Excel sheets:
 * - Sheet 1: `Nilai Detail`
 * - Sheet 2: `Rekap TP & Rapor`
 */
export function buildClassroomXlsxSheets({
  classroomName,
  subject,
  academicYear,
  semester,
  students,
  assessments,
  scores,
  tps,
}: Omit<ExportClassroomXlsxInput, 'classroomId'>): Sheet<unknown>[] {
  const masteryMap = computeClassroomMastery(students, assessments, scores, tps);
  const activeTps = getActiveClassroomTps(tps, assessments);

  const metaLine = neutralizeSpreadsheetFormula(
    [
      `Kelas: ${classroomName}`,
      `Mapel: ${subject}`,
      academicYear ? `TA: ${academicYear}` : null,
      semester ? `Semester: ${semester}` : null,
    ]
      .filter(Boolean)
      .join(' | '),
  );

  // ── Sheet 1: Nilai Detail ──────────────────────────────────────────────────
  const detailHeader: Row = [
    headerCell('No'),
    headerCell('NIS'),
    headerCell('Nama Siswa'),
    ...assessments.map((asm) => headerCell(formatAssessmentHeader(asm))),
    headerCell('Rata-rata'),
  ];

  const detailRows: Row[] = students.map((student) => {
    const summary = masteryMap[student.id];
    const asmCells = assessments.map((asm) => {
      const score = scores[`${student.id}_${asm.id}`];
      if (!score || score.raw_score === null || score.raw_score === undefined) {
        return textCell('', { align: 'center' });
      }
      const finalVal =
        score.final_score !== null && score.final_score !== undefined
          ? score.final_score
          : score.raw_score;

      if (score.is_remedial) {
        const marker =
          score.remedial_score !== null && score.remedial_score !== undefined
            ? `${finalVal} (R)`
            : `${finalVal} (Perlu Remidi)`;
        const bg =
          score.remedial_score !== null && score.remedial_score !== undefined
            ? '#FEF3C7'
            : '#FEF9C3';
        return textCell(marker, { align: 'center', backgroundColor: bg });
      }
      return numberCell(finalVal);
    });

    const avgCell =
      summary?.semesterAverage !== null && summary?.semesterAverage !== undefined
        ? numberCell(summary.semesterAverage, { fontWeight: 'bold' })
        : textCell('', { align: 'center' });

    return [
      numberCell(student.attendance_number),
      textCell(student.nis, { align: 'center' }),
      textCell(student.name, { align: 'left' }),
      ...asmCells,
      avgCell,
    ];
  });

  const detailData: Row[] = [
    [{ type: String, value: metaLine, fontWeight: 'bold', columnSpan: detailHeader.length }],
    [],
    detailHeader,
    ...detailRows,
  ];

  const detailColumns = [
    { width: 6 },
    { width: 14 },
    { width: 30 },
    ...assessments.map(() => ({ width: 20 })),
    { width: 13 },
  ];

  // ── Sheet 2: Rekap TP & Rapor ──────────────────────────────────────────────
  const raporHeader: Row = [
    headerCell('No'),
    headerCell('NIS'),
    headerCell('Nama Siswa'),
    ...activeTps.map((tp) => headerCell(`${tp.code} (KKTP ${tp.kktp})`)),
    headerCell('Rata-rata'),
    headerCell('Draft Deskripsi Rapor'),
  ];

  const raporRows: Row[] = students.map((student) => {
    const summary = masteryMap[student.id];
    const tpCells = activeTps.map((tp) => {
      const m = summary?.tpMasteries.find((item) => item.tpId === tp.id);
      if (!m || m.status === 'BELUM_DINILAI' || m.average === null) {
        return textCell('Belum Dinilai', {
          align: 'center',
          textColor: '#64748B',
        });
      }
      if (m.status === 'TUNTAS') {
        return textCell(`${m.average} (Tuntas)`, {
          align: 'center',
          backgroundColor: '#DCFCE7',
          textColor: '#166534',
        });
      }
      return textCell(`${m.average} (Belum Tuntas)`, {
        align: 'center',
        backgroundColor: '#FFE4E6',
        textColor: '#9F1239',
      });
    });

    const avgCell =
      summary?.semesterAverage !== null && summary?.semesterAverage !== undefined
        ? numberCell(summary.semesterAverage, { fontWeight: 'bold' })
        : textCell('', { align: 'center' });

    return [
      numberCell(student.attendance_number),
      textCell(student.nis, { align: 'center' }),
      textCell(student.name, { align: 'left' }),
      ...tpCells,
      avgCell,
      textCell(summary?.draftDescription ?? '', {
        align: 'left',
        wrap: true,
      }),
    ];
  });

  const raporData: Row[] = [
    [{ type: String, value: metaLine, fontWeight: 'bold', columnSpan: raporHeader.length }],
    [],
    raporHeader,
    ...raporRows,
  ];

  const raporColumns = [
    { width: 6 },
    { width: 14 },
    { width: 30 },
    ...activeTps.map(() => ({ width: 22 })),
    { width: 13 },
    { width: 55 },
  ];

  return [
    {
      sheet: 'Nilai Detail',
      data: detailData,
      columns: detailColumns,
    },
    {
      sheet: 'Rekap TP & Rapor',
      data: raporData,
      columns: raporColumns,
    },
  ];
}

/**
 * Generates and downloads a multi-sheet `.xlsx` file in the browser.
 */
export async function exportClassroomGradesToXlsx(
  input: ExportClassroomXlsxInput,
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sheets = buildClassroomXlsxSheets(input);
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `${input.classroomId}_Nilai_Rapor_${dateStr}.xlsx`;

  await writeXlsxFile(sheets, {
    fontFamily: 'Calibri',
    fontSize: 11,
  }).toFile(fileName);
}
