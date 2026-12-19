import { describe, test, expect } from 'vitest';
import { escapeCsvCell, neutralizeSpreadsheetFormula } from './exportCsv';
import { buildClassroomXlsxSheets } from './exportXlsx';

describe('escapeCsvCell', () => {
  test('handles null and undefined', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  test('escapes numbers and plain strings without quotes', () => {
    expect(escapeCsvCell(42)).toBe('42');
    expect(escapeCsvCell('Budi')).toBe('Budi');
  });

  test('encloses in quotes when comma or newline is present', () => {
    expect(escapeCsvCell('Hello, World')).toBe('"Hello, World"');
    expect(escapeCsvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
  });

  test('doubles internal quotes per RFC 4180', () => {
    expect(escapeCsvCell('Say "Hello"')).toBe('"Say ""Hello"""');
  });

  test('mitigates CSV formula injection by prepending single quote', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCsvCell('+SUM(A1:B1)')).toBe("'+SUM(A1:B1)");
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('-2')).toBe("'-2");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('@foo')).toBe("'@foo");
    expect(escapeCsvCell('\tfoo')).toBe("'\tfoo");
    expect(escapeCsvCell('\rfoo')).toBe('"\'\rfoo"');
  });

  test('keeps valid numeric scores including negative numbers untouched', () => {
    expect(escapeCsvCell(0)).toBe('0');
    expect(escapeCsvCell(85.5)).toBe('85.5');
    expect(escapeCsvCell(-10)).toBe('-10');
    expect(escapeCsvCell(-2.5)).toBe('-2.5');
  });

  test('neutralizes leading whitespace, newlines, and pipe formula prefixes', () => {
    expect(neutralizeSpreadsheetFormula(' =SUM(1,1)')).toBe("' =SUM(1,1)");
    expect(neutralizeSpreadsheetFormula('   +cmd')).toBe("'   +cmd");
    expect(neutralizeSpreadsheetFormula('\n=1+1')).toBe("'\n=1+1");
    expect(neutralizeSpreadsheetFormula('\nplain')).toBe("'\nplain");
    expect(neutralizeSpreadsheetFormula('|cmd')).toBe("'|cmd");
    expect(neutralizeSpreadsheetFormula(' |cmd')).toBe("' |cmd");
    expect(escapeCsvCell(' =SUM(1,1)')).toBe('"\' =SUM(1,1)"');
    expect(escapeCsvCell('\n=1+1')).toBe('"\'\n=1+1"');
    expect(escapeCsvCell('|cmd')).toBe("'|cmd");
  });
});

describe('buildClassroomXlsxSheets formula neutralization', () => {
  test('neutralizes header, text, and meta string cells while preserving numeric cells', () => {
    const sheets = buildClassroomXlsxSheets({
      classroomName: '8A',
      subject: 'Informatika',
      students: [
        { id: 1, attendance_number: 1, nis: '|cmd', name: '\n=1+1' },
      ],
      assessments: [
        { id: 10, title: ' =SUM(1,1)', passing_score: 75, max_score: 100, kind: 'TASK' },
      ],
      scores: {
        '1_10': { raw_score: 88, remedial_score: null, final_score: 88, is_remedial: false },
      },
      tps: [],
    });

    const detailSheet = sheets[0];
    const headerRow = detailSheet.data[2] as Array<{ type: unknown; value: unknown }>;
    const studentRow = detailSheet.data[3] as Array<{ type: unknown; value: unknown }>;

    expect(headerRow[3].value).toBe("' =SUM(1,1) [Tugas]");
    expect(studentRow[0].type).toBe(Number);
    expect(studentRow[0].value).toBe(1);
    expect(studentRow[1].value).toBe("'|cmd");
    expect(studentRow[2].value).toBe("'\n=1+1");
    expect(studentRow[3].type).toBe(Number);
    expect(studentRow[3].value).toBe(88);
    expect(typeof (detailSheet.data[0] as Array<{ value: unknown }>)[0].value).toBe('string');

    // Sheet 2 (Rekap TP & Rapor) also neutralizes string cells
    const raporSheet = sheets[1];
    const raporStudentRow = raporSheet.data[3] as Array<{ value: unknown }>;
    expect(raporStudentRow[1].value).toBe("'|cmd");
    expect(raporStudentRow[2].value).toBe("'\n=1+1");
  });
});
