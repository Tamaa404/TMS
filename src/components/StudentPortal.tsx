import React, { useState } from 'react';

interface AssessmentItem {
  title: string;
  categoryName: string;
  kind: 'TASK' | 'DAILY_EXAM';
  tpCode: string | null;
  maxScore: number;
  passingScore: number;
  rawScore: number | null;
  remedialScore: number | null;
  finalScore: number | null;
  isRemedial: boolean;
}

interface TpMasteryItem {
  tpCode: string;
  tpElement: string | null;
  tpDescription: string;
  kktp: number;
  average: number | null;
  scoredCount: number;
  totalAssessments: number;
  status: 'TUNTAS' | 'BELUM_TUNTAS' | 'BELUM_DINILAI';
}

interface AttendanceException {
  meetingDate: string;
  status: 'S' | 'I' | 'A';
  note: string;
}

interface QuizItem {
  assignmentCode: string;
  title: string;
  isRemedial: boolean;
  isActive: boolean;
  expiresAt: number | null;
  submitted: boolean;
  gradingStatus: 'AUTO_GRADED' | 'PENDING_AI' | 'GRADED' | null;
  finalScore: number | null;
}

interface EnrollmentPayload {
  classroomName: string;
  gradeLevel: number;
  subject: string;
  teacherName: string;
  semesterName: string;
  academicYearName: string;
  attendanceNumber: number;
  assessments: AssessmentItem[];
  tpMastery: TpMasteryItem[];
  semesterAverage: number | null;
  pendingRemedialCount: number;
  attendance: {
    summary: {
      totalMeetings: number;
      H: number;
      S: number;
      I: number;
      A: number;
    };
    exceptions: AttendanceException[];
  };
  latestLog: {
    meetingDate: string;
    tpCode: string | null;
    topicCovered: string;
    activeAssignmentNote: string | null;
  } | null;
  quizzes: QuizItem[];
}

interface LookupResponse {
  student: {
    nis: string;
    name: string;
  };
  enrollments: EnrollmentPayload[];
}

const MASTERY_BADGE: Record<TpMasteryItem['status'], { label: string; className: string }> = {
  TUNTAS: { label: 'Tuntas', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  BELUM_TUNTAS: { label: 'Belum Tuntas', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  BELUM_DINILAI: { label: 'Belum Dinilai', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const ATTENDANCE_BADGE: Record<'S' | 'I' | 'A', { label: string; className: string }> = {
  S: { label: 'Sakit', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  I: { label: 'Izin', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  A: { label: 'Alpa', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

function formatDateId(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  const mIdx = Number(parts[1]) - 1;
  return `${Number(parts[2])} ${months[mIdx] ?? parts[1]} ${parts[0]}`;
}

export const StudentPortal: React.FC = () => {
  // Held strictly in React memory — NEVER written to localStorage or sessionStorage
  const [nis, setNis] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LookupResponse | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<'grades' | 'attendance' | 'quizzes'>('grades');

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/public/student-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nis: nis.trim(),
          birthDate: birthDate.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message || json.error || 'Gagal memuat data siswa. Periksa kembali NIS dan Tanggal Lahir.');
        return;
      }
      setData(json as LookupResponse);
      setSelectedIdx(0);
      setActiveTab('grades');
    } catch {
      setError('Koneksi bermasalah. Pastikan terhubung ke internet lalu coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setData(null);
    setNis('');
    setBirthDate('');
    setError(null);
    setSelectedIdx(0);
    setActiveTab('grades');
  };

  // Entry gate view
  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
        <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="bg-indigo-600 text-white px-6 py-6 text-center">
              <div className="inline-flex items-center justify-center rounded-2xl bg-white/95 p-1.5 shadow-sm mx-auto mb-3">
                <img
                  src="/logo-smpn1kuta.png"
                  alt="Logo SMP Negeri 1 Kuta"
                  className="h-12 w-12 object-contain"
                />
              </div>
              <h1 className="text-xl font-extrabold tracking-tight">Portal Nilai &amp; Absensi Siswa</h1>
              <p className="text-xs text-indigo-100 mt-1">
                Cek nilai tugas, capaian TP, kehadiran, dan kuis Anda secara pribadi.
              </p>
            </div>

            <form onSubmit={handleLookup} className="p-6 space-y-4">
              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="portal-nis" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  NIS (Nomor Induk Siswa)
                </label>
                <input
                  id="portal-nis"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  value={nis}
                  onChange={(e) => setNis(e.target.value)}
                  placeholder="Contoh: 12345"
                  className="w-full text-base border border-slate-300 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="portal-dob" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tanggal Lahir
                </label>
                <input
                  id="portal-dob"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  placeholder="DDMMYYYY, contoh: 15082012"
                  className="w-full text-base border border-slate-300 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Format: 2 digit tanggal + 2 digit bulan + 4 digit tahun (DDMMYYYY).
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl shadow-sm transition"
              >
                {loading ? 'Memeriksa Data...' : 'Lihat Nilai & Absensi'}
              </button>

              <p className="text-[11px] text-slate-400 text-center pt-1">
                Demi privasi, data hanya ditampilkan untuk NIS Anda sendiri dan tidak disimpan di perangkat.
              </p>
            </form>
          </div>
        </main>

        <footer className="py-5 text-center text-xs text-slate-400 border-t border-slate-200 bg-white">
          Portal Siswa •{' '}
          <a href="/login" className="text-slate-500 hover:text-indigo-600 font-medium underline-offset-2 hover:underline">
            Login Guru
          </a>
        </footer>
      </div>
    );
  }

  const current = data.enrollments[selectedIdx] ?? null;
  const now = Date.now();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Identity Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-3xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo-smpn1kuta.png"
              alt="Logo SMP Negeri 1 Kuta"
              className="h-8 w-8 object-contain shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {data.student.name}
              </div>
              <div className="text-xs text-slate-500 truncate">
                NIS {data.student.nis}
                {current ? ` • ${current.classroomName} • ${current.subject}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="shrink-0 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition"
          >
            Keluar / Ganti Siswa
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5 space-y-5">
        {data.enrollments.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
            <h2 className="text-base font-bold text-slate-900">Belum Ada Kelas Aktif</h2>
            <p className="text-sm text-slate-500">
              Data kelas Anda untuk semester aktif belum terdaftar. Silakan hubungi guru Informatika.
            </p>
          </div>
        ) : current && (
          <>
            {/* Multiple classroom selector */}
            {data.enrollments.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {data.enrollments.map((enr, idx) => (
                  <button
                    key={`${enr.classroomName}_${enr.subject}_${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedIdx(idx);
                      setActiveTab('grades');
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                      idx === selectedIdx
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {enr.classroomName} — {enr.subject}
                  </button>
                ))}
              </div>
            )}

            {/* Classroom & Teacher Info Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-indigo-600 uppercase tracking-wider">
                  {current.academicYearName} • Semester {current.semesterName}
                </div>
                <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                  Kelas {current.classroomName} — {current.subject}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Guru Pengampu: <strong className="text-slate-700">{current.teacherName}</strong>
                  {' • '}No. Absen: <strong className="text-slate-700">{current.attendanceNumber}</strong>
                </div>
              </div>
            </div>

            {/* Top KPI Strip */}
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 text-center">
                <div className="text-[11px] font-semibold text-slate-500">Rata-rata Nilai</div>
                <div className="text-2xl sm:text-3xl font-black text-indigo-700 mt-1 tabular-nums">
                  {current.semesterAverage !== null ? current.semesterAverage : '-'}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 text-center">
                <div className="text-[11px] font-semibold text-slate-500">Kehadiran</div>
                <div className="text-2xl sm:text-3xl font-black text-emerald-700 mt-1 tabular-nums">
                  {current.attendance.summary.H}
                  <span className="text-sm font-bold text-slate-400">
                    /{current.attendance.summary.totalMeetings}
                  </span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 text-center">
                <div className="text-[11px] font-semibold text-slate-500">Perlu Remedial</div>
                <div
                  className={`text-2xl sm:text-3xl font-black mt-1 tabular-nums ${
                    current.pendingRemedialCount > 0 ? 'text-rose-600' : 'text-slate-400'
                  }`}
                >
                  {current.pendingRemedialCount}
                </div>
              </div>
            </div>

            {/* Active Homework Banner */}
            {current.latestLog?.activeAssignmentNote && current.latestLog.activeAssignmentNote.trim() !== '' && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-amber-800">
                    📌 Tugas / Info Terbaru
                  </span>
                  <span className="text-[11px] font-medium text-amber-700">
                    {formatDateId(current.latestLog.meetingDate)}
                    {current.latestLog.tpCode ? ` • ${current.latestLog.tpCode}` : ''}
                  </span>
                </div>
                <p className="text-sm font-semibold text-amber-950 leading-relaxed">
                  {current.latestLog.activeAssignmentNote}
                </p>
                <p className="text-xs text-amber-800">
                  Materi: {current.latestLog.topicCovered}
                </p>
              </div>
            )}

            {/* Mobile-Friendly Tabs */}
            <div className="grid grid-cols-3 bg-slate-200/70 p-1 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('grades')}
                className={`py-2 text-xs font-bold rounded-lg transition ${
                  activeTab === 'grades' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Nilai &amp; TP
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('attendance')}
                className={`py-2 text-xs font-bold rounded-lg transition ${
                  activeTab === 'attendance' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Absensi
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('quizzes')}
                className={`py-2 text-xs font-bold rounded-lg transition ${
                  activeTab === 'quizzes' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Kuis ({current.quizzes.length})
              </button>
            </div>

            {/* Tab 1: Nilai & TP */}
            {activeTab === 'grades' && (
              <div className="space-y-5">
                {/* Per-TP Mastery Cards */}
                <section className="space-y-2.5">
                  <h2 className="text-sm font-extrabold text-slate-800">Capaian Tujuan Pembelajaran (TP)</h2>
                  {current.tpMastery.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                      Belum ada penilaian yang ditautkan ke TP.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {current.tpMastery.map((tp) => {
                        const badge = MASTERY_BADGE[tp.status];
                        return (
                          <div key={tp.tpCode} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-xs font-extrabold text-slate-900">
                                  {tp.tpCode}
                                  {tp.tpElement ? (
                                    <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                      {tp.tpElement}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                                  {tp.tpDescription}
                                </p>
                              </div>
                              <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}>
                                {badge.label}
                              </span>
                            </div>
                            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                              <span className="text-slate-500">KKTP: <strong>{tp.kktp}</strong></span>
                              <span className="font-extrabold text-slate-900 tabular-nums">
                                Rata-rata: {tp.average !== null ? tp.average : '-'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Itemized Assessments */}
                <section className="space-y-2.5">
                  <h2 className="text-sm font-extrabold text-slate-800">Rincian Nilai</h2>
                  {current.assessments.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                      Belum ada nilai yang dicatat pada semester ini.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {current.assessments.map((asm, idx) => {
                        const displayScore = asm.finalScore !== null ? asm.finalScore : asm.rawScore;
                        const needsRemedial = asm.isRemedial && asm.remedialScore === null;
                        return (
                          <div
                            key={`${asm.title}_${idx}`}
                            className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-sm text-slate-900">{asm.title}</span>
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${
                                    asm.kind === 'DAILY_EXAM'
                                      ? 'bg-violet-50 text-violet-700 border-violet-200'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {asm.kind === 'DAILY_EXAM' ? 'UH' : 'Tugas'}
                                </span>
                                {needsRemedial && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-rose-50 text-rose-700 border border-rose-200">
                                    Perlu Remedial
                                  </span>
                                )}
                                {asm.isRemedial && asm.remedialScore !== null && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Remedial Selesai
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 flex flex-wrap gap-x-2 gap-y-0.5">
                                <span>{asm.categoryName}</span>
                                {asm.tpCode && (
                                  <span>
                                    • {/^TP/i.test(asm.tpCode) ? asm.tpCode : `TP ${asm.tpCode}`}
                                  </span>
                                )}
                                <span>• KKTP {asm.passingScore}</span>
                                {asm.remedialScore !== null && (
                                  <span>
                                    • Asli {asm.rawScore ?? '-'}, Remedial {asm.remedialScore}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`text-xl font-black tabular-nums ${needsRemedial ? 'text-rose-600' : 'text-slate-900'}`}>
                                {displayScore !== null ? displayScore : '-'}
                              </div>
                              <div className="text-[10px] text-slate-400">/{asm.maxScore}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* Tab 2: Absensi */}
            {activeTab === 'attendance' && (
              <div className="space-y-4">
                <div className="grid grid-cols-4 gap-2.5">
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-center">
                    <div className="text-[11px] font-bold text-emerald-700">Hadir (H)</div>
                    <div className="text-2xl font-black text-emerald-800 mt-0.5 tabular-nums">
                      {current.attendance.summary.H}
                    </div>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-center">
                    <div className="text-[11px] font-bold text-amber-800">Sakit (S)</div>
                    <div className="text-2xl font-black text-amber-900 mt-0.5 tabular-nums">
                      {current.attendance.summary.S}
                    </div>
                  </div>
                  <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-center">
                    <div className="text-[11px] font-bold text-sky-700">Izin (I)</div>
                    <div className="text-2xl font-black text-sky-800 mt-0.5 tabular-nums">
                      {current.attendance.summary.I}
                    </div>
                  </div>
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-center">
                    <div className="text-[11px] font-bold text-rose-700">Alpa (A)</div>
                    <div className="text-2xl font-black text-rose-800 mt-0.5 tabular-nums">
                      {current.attendance.summary.A}
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 text-xs font-extrabold text-slate-700">
                    Catatan Ketidakhadiran ({current.attendance.summary.totalMeetings} total pertemuan)
                  </div>
                  {current.attendance.exceptions.length === 0 ? (
                    <div className="p-6 text-center text-sm text-emerald-700 font-medium">
                      Tidak ada catatan Sakit, Izin, atau Alpa. Pertahankan kehadiran Anda!
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {current.attendance.exceptions.map((exc, idx) => {
                        const badge = ATTENDANCE_BADGE[exc.status];
                        return (
                          <li key={`${exc.meetingDate}_${idx}`} className="px-4 py-3 flex items-start justify-between gap-3">
                            <div>
                              <div className="text-sm font-bold text-slate-900">
                                {formatDateId(exc.meetingDate)}
                              </div>
                              {exc.note && (
                                <div className="text-xs text-slate-500 mt-0.5">{exc.note}</div>
                              )}
                            </div>
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${badge.className}`}>
                              {badge.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: Kuis */}
            {activeTab === 'quizzes' && (
              <div className="space-y-2.5">
                {current.quizzes.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
                    Belum ada kuis aktif untuk kelas ini.
                  </div>
                ) : (
                  current.quizzes.map((q) => {
                    const isExpired = q.expiresAt !== null && q.expiresAt <= now;
                    const canTake = !q.submitted && q.isActive && !isExpired;
                    return (
                      <div
                        key={q.assignmentCode}
                        className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-sm text-slate-900">{q.title}</span>
                            {q.isRemedial && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                                Remedial
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            {q.submitted ? (
                              q.gradingStatus === 'PENDING_AI' ? (
                                <span className="text-amber-700 font-semibold">Menunggu Penilaian Guru</span>
                              ) : (
                                <span className="text-emerald-700 font-semibold">
                                  Selesai{q.finalScore !== null ? ` • Skor: ${q.finalScore}` : ''}
                                </span>
                              )
                            ) : canTake ? (
                              <span className="text-indigo-600 font-semibold">Belum Dikerjakan</span>
                            ) : (
                              <span className="text-slate-400 font-medium">Sesi Ditutup</span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {canTake ? (
                            <a
                              href={`/quiz/${q.assignmentCode}`}
                              className="inline-block px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition"
                            >
                              Kerjakan →
                            </a>
                          ) : q.submitted ? (
                            <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {q.gradingStatus === 'PENDING_AI'
                                ? 'Menunggu'
                                : q.finalScore !== null
                                  ? q.finalScore
                                  : 'Selesai'}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </>
        )}
      </main>

      <footer className="py-5 mt-8 text-center text-xs text-slate-400 border-t border-slate-200 bg-white">
        Portal Siswa •{' '}
        <a href="/login" className="text-slate-500 hover:text-indigo-600 font-medium underline-offset-2 hover:underline">
          Login Guru
        </a>
      </footer>
    </div>
  );
};
