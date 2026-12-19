import React, { useState } from 'react';
import { parseTSV, type ImportRow, type RowError } from '../lib/tsv';

export interface TSVImportDialogProps {
  classroomId: number;
  isOpen?: boolean;
  onClose?: () => void;
  onSuccess?: () => void;
}

export const TSVImportDialog: React.FC<TSVImportDialogProps> = ({
  classroomId,
  isOpen = true,
  onClose,
  onSuccess,
}) => {
  const [rawText, setRawText] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ImportRow[]>([]);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [importResult, setImportResult] = useState<{
    created: number;
    updated: number;
    skipped: number;
    errors: { line: number; reason: string }[];
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleTextChange = (text: string) => {
    setRawText(text);
    setImportResult(null);
    setErrorMessage(null);

    if (text.trim() === '') {
      setParsedRows([]);
      setRowErrors([]);
      return;
    }

    const { valid, errors } = parseTSV(text);
    setParsedRows(valid);
    setRowErrors(errors);
  };

  const handleImport = async () => {
    if (parsedRows.length === 0) return;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch('/api/enrollments/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroom_id: classroomId,
          rows: parsedRows,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Import failed');
      }

      setImportResult(data);
      if (onSuccess) {
        onSuccess();
      }
    } catch (err: any) {
      setErrorMessage(err?.message ?? 'Failed to import roster');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between pb-4 border-b border-slate-200">
        <div>
          <h3 className="text-lg font-bold text-slate-900">Bulk Roster Import (TSV Paste)</h3>
          <p className="text-sm text-slate-500">
            Paste copied rows directly from Excel or Google Sheets. Accepts 3-column (<code>No</code> | <code>No Induk</code> | <code>Nama Siswa</code>) or 4-column (+ <code>Tanggal Lahir</code> in <code>DDMMYYYY</code>, <code>DD/MM/YYYY</code>, <code>DD-MM-YYYY</code>, or <code>YYYY-MM-DD</code>).
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 font-bold text-xl px-2"
          >
            ×
          </button>
        )}
      </div>

      {errorMessage && (
        <div className="mt-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">
          ⚠️ {errorMessage}
        </div>
      )}

      {importResult && (
        <div className="mt-4 p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg">
          <div className="font-bold flex items-center gap-2">
            <span>✅ Import Completed Successfully</span>
          </div>
          <div className="mt-2 text-sm space-x-4">
            <span className="font-medium text-emerald-800">Created: {importResult.created}</span>
            <span className="font-medium text-blue-800">Updated: {importResult.updated}</span>
            <span className="font-medium text-amber-800">Skipped: {importResult.skipped}</span>
          </div>
          {importResult.errors && importResult.errors.length > 0 && (
            <div className="mt-3 text-xs text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
              <div className="font-semibold mb-1">Warnings / Skipped rows:</div>
              <ul className="list-disc list-inside space-y-0.5">
                {importResult.errors.map((err, i) => (
                  <li key={i}>{err.reason} (line {err.line})</li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={`/classrooms/${classroomId}`}
              className="inline-block px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-sm rounded-lg transition-colors shadow-sm"
            >
              Return to Grade Ledger →
            </a>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-block px-4 py-2 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 font-medium text-sm rounded-lg transition-colors"
            >
              Refresh Roster
            </button>
          </div>
        </div>
      )}

      {!importResult && (
        <>
          <div className="mt-5">
            <label className="block text-sm font-semibold text-slate-700 mb-1">
              Paste TSV Data:
            </label>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder={"No\tNo Induk\tNama Siswa\tTanggal Lahir\n1\t100234\tBudi Santoso\t15/08/2012\n2\t100235\tSiti Nurhaliza\t2012-03-21\n3\t100236\tAndi Wijaya\t05112011"}
              className="w-full font-mono text-xs p-3 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none"
            />
          </div>

          {/* Validation summary */}
          {rawText.trim() !== '' && (
            <div className="mt-4 flex items-center justify-between text-xs">
              <div className="flex gap-4">
                <span className="text-emerald-700 font-semibold">✓ {parsedRows.length} valid rows</span>
                {rowErrors.length > 0 && (
                  <span className="text-red-600 font-semibold">⚠️ {rowErrors.length} errors found</span>
                )}
              </div>
            </div>
          )}

          {/* Error messages */}
          {rowErrors.length > 0 && (
            <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-lg max-h-32 overflow-y-auto text-xs text-red-700">
              <div className="font-semibold mb-1">Issues in pasted TSV:</div>
              {rowErrors.map((err, idx) => (
                <div key={idx}>Line {err.line}: {err.reason}</div>
              ))}
            </div>
          )}

          {/* Live Preview Table */}
          {parsedRows.length > 0 && (
            <div className="mt-5">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Preview ({parsedRows.length} rows to import)
              </h4>
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-3 font-semibold w-12">No</th>
                      <th className="py-2 px-3 font-semibold w-28">NIS</th>
                      <th className="py-2 px-4 font-semibold">Student Name</th>
                      <th className="py-2 px-3 font-semibold w-40">Tanggal Lahir (DDMMYYYY)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.slice(0, 50).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="py-1.5 px-3 font-mono text-slate-600">{row.no}</td>
                        <td className="py-1.5 px-3 font-mono text-slate-600">{row.nis}</td>
                        <td className="py-1.5 px-4 font-medium text-slate-900">{row.name}</td>
                        <td className="py-1.5 px-3 font-mono text-slate-600">
                          {row.birthDate ? (
                            <span className="text-emerald-700 font-medium">{row.birthDate}</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={handleImport}
              disabled={parsedRows.length === 0 || isSubmitting}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-sm rounded-lg transition shadow-sm flex items-center gap-2"
            >
              {isSubmitting ? 'Importing Roster...' : `Import ${parsedRows.length} Students`}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
