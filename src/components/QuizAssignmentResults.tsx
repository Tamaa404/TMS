import React, { useState } from 'react';
import { escapeCsvCell } from '../lib/exportCsv';
import type { QuizQuestion, ShortAnswerQuestion } from '../lib/quiz';

export interface AssignmentDetails {
  id: number;
  assignmentCode: string;
  templateId: number;
  templateTitle: string;
  hasShortAnswer: boolean;
  gradeLevel: number;
  classroomId: number;
  classroomName: string;
  classroomSubject: string;
  assessmentId: number | null;
  assessmentTitle: string | null;
  maxScore: number;
  passingScore: number | null;
  accessToken: string;
  isRemedial: boolean;
  maxScoreCap: number | null;
  expiresAt: number | null;
  isActive: boolean;
}

export interface AssignmentStats {
  enrolledCount: number;
  totalAttempts: number;
  autoGradedCount: number;
  pendingCount: number;
  gradedCount: number;
  notSubmittedCount: number;
  averageScore: number | null;
}

export interface AssignmentResultRow {
  studentId: number;
  attendanceNumber: number;
  nis: string;
  name: string;
  attempt: {
    id: number;
    answers: Record<string, unknown>;
    objectiveScore: number;
    aiScore: number;
    finalScore: number | null;
    gradingStatus: 'AUTO_GRADED' | 'PENDING_AI' | 'GRADED';
    feedback: {
      note?: string;
      shortAnswerScores?: Record<string, number>;
    } | null;
    submittedAt: number;
    gradedAt: number | null;
  } | null;
}

interface QuizAssignmentResultsProps {
  initialAssignment: AssignmentDetails;
  questions: QuizQuestion[];
  initialStats: AssignmentStats;
  initialRows: AssignmentResultRow[];
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  AUTO_GRADED: { label: 'Otomatis Dinilai', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PENDING_AI: { label: 'Perlu Dinilai', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  GRADED: { label: 'Sudah Dinilai', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
};

export const QuizAssignmentResults: React.FC<QuizAssignmentResultsProps> = ({
  initialAssignment,
  questions,
  initialStats,
  initialRows,
}) => {
  const [assignment, setAssignment] = useState<AssignmentDetails>(initialAssignment);
  const [stats, setStats] = useState<AssignmentStats>(initialStats);
  const [rows, setRows] = useState<AssignmentResultRow[]>(initialRows);
  const [refreshing, setRefreshing] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Grading Drawer state
  const [gradingRow, setGradingRow] = useState<AssignmentResultRow | null>(null);
  const [saScores, setSaScores] = useState<Record<string, string>>({});
  const [saFeedback, setSaFeedback] = useState<string>('');
  const [savingGrade, setSavingGrade] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const shortQuestions = questions.filter(
    (q): q is ShortAnswerQuestion => q.type === 'short_answer',
  );

  const refreshResults = async () => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/quizzes/assignments/${assignment.id}/results`);
      if (res.ok) {
        const data = await res.json();
        setAssignment(data.assignment);
        setStats(data.stats);
        setRows(data.rows);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleActive = async () => {
    setToggling(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/quizzes/assignments/${assignment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !assignment.isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.message || 'Gagal memperbarui status sesi.' });
        return;
      }
      setAssignment((prev) => ({ ...prev, isActive: Boolean(data.isActive) }));
      setBanner({
        type: 'success',
        text: data.isActive ? 'Sesi kuis dibuka kembali.' : 'Sesi kuis ditutup.',
      });
    } finally {
      setToggling(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'No',
      'NIS',
      'Nama Siswa',
      'Status',
      'Skor Objektif',
      'Skor Isian',
      'Nilai Akhir',
      'Waktu Kumpul',
    ];
    const lines = [header.map(escapeCsvCell).join(',')];

    for (const row of rows) {
      const att = row.attempt;
      const statusLabel = att ? (STATUS_BADGE[att.gradingStatus]?.label ?? att.gradingStatus) : 'Belum Mengerjakan';
      const submittedStr = att ? new Date(att.submittedAt).toLocaleString('id-ID') : '-';
      lines.push(
        [
          row.attendanceNumber,
          row.nis,
          row.name,
          statusLabel,
          att ? att.objectiveScore : '',
          att ? att.aiScore : '',
          att && att.finalScore !== null ? att.finalScore : '',
          submittedStr,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Kuis_${assignment.assignmentCode}_${assignment.classroomName}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const openGradingDrawer = (row: AssignmentResultRow) => {
    if (!row.attempt) return;
    const initialScores: Record<string, string> = {};
    for (const q of shortQuestions) {
      const prev = row.attempt.feedback?.shortAnswerScores?.[q.id];
      initialScores[q.id] = prev !== undefined ? String(prev) : '';
    }
    setGradingRow(row);
    setSaScores(initialScores);
    setSaFeedback(row.attempt.feedback?.note ?? '');
    setGradeError(null);
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingRow?.attempt) return;
    setGradeError(null);
    setSavingGrade(true);
    try {
      const parsed: Record<string, number> = {};
      for (const q of shortQuestions) {
        const val = saScores[q.id];
        const num = Number(val);
        if (val === '' || !Number.isFinite(num) || num < 0 || num > q.points) {
          setGradeError(`Skor untuk soal "${q.prompt.slice(0, 40)}" harus antara 0 dan ${q.points}.`);
          setSavingGrade(false);
          return;
        }
        parsed[q.id] = num;
      }

      const res = await fetch(`/api/quizzes/attempts/${gradingRow.attempt.id}/grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shortAnswerScores: parsed,
          feedback: saFeedback.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGradeError(data.message || data.error || 'Gagal menyimpan penilaian.');
        return;
      }
      await refreshResults();
      setGradingRow(null);
      setBanner({
        type: 'success',
        text: `Nilai untuk ${gradingRow.name} berhasil disimpan (Nilai Akhir: ${data.finalScore})${data.ledgerSynced ? ' dan disinkronkan ke ledger nilai.' : '.'}`,
      });
    } catch {
      setGradeError('Terjadi kesalahan jaringan saat menyimpan nilai.');
    } finally {
      setSavingGrade(false);
    }
  };

  const formatStudentAnswer = (q: QuizQuestion, ans: unknown): string => {
    if (ans === undefined || ans === null) return '(Tidak dijawab)';
    if (q.type === 'mc') {
      const opt = q.options.find((o) => o.id === ans);
      return opt ? `${opt.text}${ans === q.correctOptionId ? ' ✓' : ' ✗'}` : String(ans);
    }
    if (q.type === 'ms') {
      const correctSet = new Set(q.correctOptionIds);
      const pickedIds = Array.isArray(ans)
        ? Array.from(new Set(ans.filter((v): v is string => typeof v === 'string')))
        : [];
      const pickedSet = new Set(pickedIds);
      const missed = q.correctOptionIds
        .filter((id) => !pickedSet.has(id))
        .map((id) => q.options.find((o) => o.id === id)?.text ?? id);
      if (pickedIds.length === 0) {
        return missed.length > 0
          ? `(Tidak dijawab) | Terlewat: ${missed.join(', ')}`
          : '(Tidak dijawab)';
      }
      const pickedText = pickedIds
        .map((id) => {
          const label = q.options.find((o) => o.id === id)?.text ?? String(id);
          return `${label}${correctSet.has(id) ? ' ✓' : ' ✗'}`;
        })
        .join(', ');
      return missed.length > 0 ? `${pickedText} | Terlewat: ${missed.join(', ')}` : pickedText;
    }
    if (q.type === 'matching') {
      if (typeof ans !== 'object' || Array.isArray(ans)) return '(Tidak dijawab)';
      const map = ans as Record<string, unknown>;
      return q.leftItems
        .map((l) => {
          const picked = q.rightItems.find((r) => r.id === map[l.id])?.text ?? '-';
          const ok = map[l.id] === q.correctPairs[l.id] ? '✓' : '✗';
          return `${l.text} → ${picked} ${ok}`;
        })
        .join(' | ');
    }
    return String(ans || '(Kosong)');
  };

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <a href="/quizzes" className="text-xs font-semibold text-indigo-600 hover:underline">
            ← Kembali ke Bank Kuis
          </a>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
            {assignment.templateTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">{assignment.classroomName}</span>
            <span>•</span>
            <span>Token: <strong className="font-mono tracking-widest text-indigo-700">{assignment.accessToken}</strong></span>
            <span>•</span>
            <span>Kode: <strong className="font-mono">{assignment.assignmentCode}</strong></span>
            {assignment.assessmentTitle && (
              <>
                <span>•</span>
                <span>Sync Nilai: <strong>{assignment.assessmentTitle}</strong></span>
              </>
            )}
            {assignment.isRemedial && (
              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                Remedial{assignment.maxScoreCap ? ` (Cap ${assignment.maxScoreCap})` : ''}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleActive}
            disabled={toggling}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition ${
              assignment.isActive
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {assignment.isActive ? 'Tutup Sesi' : 'Buka Sesi'}
          </button>
          <a
            href={`/quizzes/assignments/${assignment.id}/projector`}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
          >
            Proyektor QR
          </a>
          <button
            type="button"
            onClick={refreshResults}
            disabled={refreshing}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg"
          >
            {refreshing ? 'Memuat...' : 'Muat Ulang'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg"
          >
            Export CSV
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-lg text-sm font-medium border flex items-center justify-between ${
            banner.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs opacity-70">
            Tutup
          </button>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Status Sesi</div>
          <div className={`text-lg font-extrabold mt-1 ${assignment.isActive ? 'text-emerald-600' : 'text-slate-500'}`}>
            {assignment.isActive ? 'Dibuka' : 'Ditutup'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Mengumpulkan</div>
          <div className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
            {stats.totalAttempts} / {stats.enrolledCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Belum Kumpul</div>
          <div className="text-lg font-extrabold text-slate-600 mt-1 tabular-nums">
            {stats.notSubmittedCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Perlu Dinilai</div>
          <div className={`text-lg font-extrabold mt-1 tabular-nums ${stats.pendingCount > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
            {stats.pendingCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 font-medium">Rata-rata Nilai</div>
          <div className="text-lg font-extrabold text-indigo-700 mt-1 tabular-nums">
            {stats.averageScore !== null ? stats.averageScore : '-'}
          </div>
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 font-semibold w-12">No</th>
                <th className="px-4 py-3 font-semibold">NIS</th>
                <th className="px-4 py-3 font-semibold">Nama Siswa</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Objektif</th>
                <th className="px-4 py-3 font-semibold text-right">Isian</th>
                <th className="px-4 py-3 font-semibold text-right">Nilai Akhir</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500 text-sm">
                    Belum ada siswa terdaftar di kelas ini.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const att = row.attempt;
                  return (
                    <tr key={row.studentId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-slate-500 tabular-nums">{row.attendanceNumber}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{row.nis}</td>
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{row.name}</td>
                      <td className="px-4 py-3">
                        {att ? (
                          <span
                            className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${STATUS_BADGE[att.gradingStatus]?.className ?? ''}`}
                          >
                            {STATUS_BADGE[att.gradingStatus]?.label ?? att.gradingStatus}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Belum mengerjakan</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {att ? att.objectiveScore : '-'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {att ? (att.gradingStatus === 'PENDING_AI' ? '...' : att.aiScore) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">
                        {att && att.finalScore !== null ? att.finalScore : '-'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {att && (
                          <button
                            type="button"
                            onClick={() => openGradingDrawer(row)}
                            className={`px-3 py-1 text-xs font-semibold rounded-lg border transition ${
                              att.gradingStatus === 'PENDING_AI'
                                ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500'
                                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            {att.gradingStatus === 'PENDING_AI' ? 'Nilai Sekarang' : 'Lihat Jawaban'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Grading Drawer */}
      {gradingRow && gradingRow.attempt && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex justify-end">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between sticky top-0 z-10">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">{gradingRow.name}</h2>
                <p className="text-xs text-slate-500">
                  NIS {gradingRow.nis} • Skor Objektif: {gradingRow.attempt.objectiveScore}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGradingRow(null)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold px-2 py-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveGrade} className="p-6 space-y-5 flex-1">
              {gradeError && (
                <div className="px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {gradeError}
                </div>
              )}

              <div className="space-y-4">
                {questions.map((q, idx) => {
                  const ans = gradingRow.attempt?.answers?.[q.id];
                  return (
                    <div
                      key={q.id}
                      className={`border rounded-xl p-4 space-y-2 ${
                        q.type === 'short_answer'
                          ? 'border-amber-200 bg-amber-50/30'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700">Soal {idx + 1}</span>
                        <span className="text-slate-500 font-semibold">Maks {q.points} poin</span>
                      </div>
                      <p className="text-sm text-slate-900 font-medium">{q.prompt}</p>
                      <div className="text-xs bg-white border border-slate-200 rounded-lg p-2.5 text-slate-800">
                        <span className="font-semibold text-slate-500 block mb-0.5">Jawaban Siswa:</span>
                        {formatStudentAnswer(q, ans)}
                      </div>

                      {q.type === 'short_answer' && (
                        <div className="space-y-2 pt-1">
                          {q.rubric && (
                            <div className="text-xs text-amber-900 bg-amber-100/60 border border-amber-200 rounded-lg p-2">
                              <span className="font-semibold">Rubrik: </span>
                              {q.rubric}
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-semibold text-slate-700">
                              Skor Guru (0–{q.points}):
                            </label>
                            <input
                              type="number"
                              required
                              min={0}
                              max={q.points}
                              step="any"
                              value={saScores[q.id] ?? ''}
                              onChange={(e) =>
                                setSaScores((prev) => ({ ...prev, [q.id]: e.target.value }))
                              }
                              className="w-24 text-sm font-semibold border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {shortQuestions.length > 0 && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan / Umpan Balik Guru (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      value={saFeedback}
                      onChange={(e) => setSaFeedback(e.target.value)}
                      placeholder="Tambahkan umpan balik singkat untuk siswa..."
                      className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setGradingRow(null)}
                      className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={savingGrade}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
                    >
                      {savingGrade ? 'Menyimpan...' : 'Simpan Nilai & Sinkronkan'}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
