import React, { useEffect, useState } from 'react';
import type { PublicQuizQuestion } from '../lib/quiz';

interface StudentQuizRunnerProps {
  assignmentCode: string;
  initialTitle: string | null;
  initialClassroomName: string | null;
  initialIsClosed: boolean;
}

interface SubmissionResult {
  gradingStatus: 'AUTO_GRADED' | 'PENDING_AI' | 'GRADED';
  finalScore: number | null;
  objectiveScore: number;
  alreadySubmitted?: boolean;
}

function getDraftKey(code: string, nis: string): string {
  return `tms_quiz_${code}_${nis.trim()}`;
}

export const StudentQuizRunner: React.FC<StudentQuizRunnerProps> = ({
  assignmentCode,
  initialTitle,
  initialClassroomName,
  initialIsClosed,
}) => {
  const [stage, setStage] = useState<'entry' | 'quiz' | 'done'>('entry');

  // Gate credentials (kept in memory for re-verification on submit)
  const [nis, setNis] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [entering, setEntering] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);

  // Detect any saved draft for this quiz code on entry screen (without storing credentials)
  useEffect(() => {
    if (stage !== 'entry') return;
    const prefix = `tms_quiz_${assignmentCode}_`;
    try {
      let found = false;
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith(prefix)) continue;
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
          found = true;
          break;
        }
      }
      setHasSavedDraft(found);
    } catch {
      setHasSavedDraft(false);
    }
  }, [stage, assignmentCode]);

  // Active quiz state
  const [quizTitle, setQuizTitle] = useState(initialTitle ?? 'Kuis');
  const [classroomName, setClassroomName] = useState(initialClassroomName ?? '');
  const [studentName, setStudentName] = useState('');
  const [questions, setQuestions] = useState<PublicQuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [draftRestored, setDraftRestored] = useState(false);

  // Submission & Wi-Fi resilience state
  const [submitting, setSubmitting] = useState(false);
  const [retryStatus, setRetryStatus] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmissionResult | null>(null);

  // Auto-save answers draft to localStorage while taking the quiz
  useEffect(() => {
    if (stage !== 'quiz' || !nis.trim()) return;
    try {
      window.localStorage.setItem(
        getDraftKey(assignmentCode, nis),
        JSON.stringify(answers),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [stage, assignmentCode, nis, answers]);

  const handleEnter = async (e: React.FormEvent) => {
    e.preventDefault();
    setEntryError(null);
    setEntering(true);
    try {
      const res = await fetch(`/api/public/quiz/${encodeURIComponent(assignmentCode)}/enter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nis: nis.trim(),
          birthDate: birthDate.trim(),
          accessToken: accessToken.trim().toUpperCase(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEntryError(data.message || data.error || 'Gagal masuk ke kuis. Periksa kembali data Anda.');
        return;
      }

      if (data.student?.name) setStudentName(data.student.name);
      if (data.assignment?.title) setQuizTitle(data.assignment.title);
      if (data.assignment?.classroomName) setClassroomName(data.assignment.classroomName);

      if (data.alreadySubmitted) {
        setResult({
          alreadySubmitted: true,
          gradingStatus: data.gradingStatus,
          finalScore: data.finalScore,
          objectiveScore: data.objectiveScore,
        });
        setStage('done');
        return;
      }

      setQuestions(data.questions ?? []);

      // Restore draft from localStorage if available
      try {
        const saved = window.localStorage.getItem(getDraftKey(assignmentCode, nis));
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            setAnswers(parsed);
            setDraftRestored(Object.keys(parsed).length > 0);
          }
        }
      } catch {
        // Ignore corrupted draft
      }

      setStage('quiz');
    } catch {
      setEntryError('Koneksi bermasalah. Pastikan terhubung ke internet lalu coba lagi.');
    } finally {
      setEntering(false);
    }
  };

  const clearDraft = () => {
    try {
      window.localStorage.removeItem(getDraftKey(assignmentCode, nis));
    } catch {
      // Ignore storage errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setRetryStatus(null);
    setSubmitting(true);

    const payload = JSON.stringify({
      nis: nis.trim(),
      birthDate: birthDate.trim(),
      accessToken: accessToken.trim().toUpperCase(),
      answers,
    });

    const maxAttempts = 3;
    let lastError = 'Gagal mengirim jawaban. Periksa koneksi Wi-Fi lalu tekan Kirim lagi.';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (attempt > 1) {
          setRetryStatus(`Koneksi terganggu. Mengirim ulang... (percobaan ${attempt}/${maxAttempts})`);
        }
        const res = await fetch(`/api/public/quiz/${encodeURIComponent(assignmentCode)}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });

        // Clear localStorage ONLY after confirmed 200 or 409
        if (res.status === 200) {
          const data = await res.json();
          clearDraft();
          setResult({
            gradingStatus: data.gradingStatus,
            finalScore: data.finalScore,
            objectiveScore: data.objectiveScore,
          });
          setRetryStatus(null);
          setSubmitting(false);
          setStage('done');
          return;
        }

        if (res.status === 409) {
          clearDraft();
          setResult({
            alreadySubmitted: true,
            gradingStatus: 'AUTO_GRADED',
            finalScore: null,
            objectiveScore: 0,
          });
          setRetryStatus(null);
          setSubmitting(false);
          setStage('done');
          return;
        }

        // Client errors (4xx except 409) are NOT transient — do not retry
        if (res.status >= 400 && res.status < 500) {
          const data = await res.json().catch(() => ({}));
          setSubmitError(data.message || data.error || 'Pengiriman ditolak oleh server.');
          setRetryStatus(null);
          setSubmitting(false);
          return;
        }

        // 5xx server errors: retry with exponential backoff
        lastError = `Server sedang sibuk (${res.status}).`;
      } catch {
        lastError = 'Koneksi internet terputus saat mengirim jawaban.';
      }

      if (attempt < maxAttempts) {
        const delayMs = 1000 * Math.pow(2, attempt - 1); // 1s, 2s
        await new Promise((resolve) => window.setTimeout(resolve, delayMs));
      }
    }

    setRetryStatus(null);
    setSubmitError(
      `${lastError} Jawaban Anda tetap tersimpan aman di perangkat ini. Silakan tekan "Kirim Jawaban" lagi.`,
    );
    setSubmitting(false);
  };

  const isAnswered = (q: PublicQuizQuestion): boolean => {
    const val = answers[q.id];
    if (q.type === 'mc') return typeof val === 'string' && val !== '';
    if (q.type === 'ms') return Array.isArray(val) && val.length > 0;
    if (q.type === 'matching') {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
      const obj = val as Record<string, string>;
      return q.leftItems.every((l) => typeof obj[l.id] === 'string' && obj[l.id] !== '');
    }
    return typeof val === 'string' && val.trim() !== '';
  };

  const answeredCount = questions.filter(isAnswered).length;

  // Entry Screen
  if (stage === 'entry') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="bg-indigo-600 text-white px-6 py-5 flex items-start gap-3.5">
            <div className="shrink-0 rounded-xl bg-white/95 p-1.5 shadow-sm">
              <img
                src="/logo-smpn1kuta.png"
                alt="Logo SMP Negeri 1 Kuta"
                className="h-12 w-12 object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-100">
                {classroomName ? `Kelas ${classroomName}` : 'Kuis Siswa'}
              </div>
              <h1 className="text-xl font-extrabold mt-1 leading-snug">
                {initialTitle ?? 'Kuis tidak ditemukan'}
              </h1>
              <div className="text-xs font-mono text-indigo-200 mt-1">Kode: {assignmentCode}</div>
            </div>
          </div>

          {!initialTitle ? (
            <div className="p-6 text-center text-sm text-slate-600">
              Tautan kuis tidak valid atau sudah dihapus. Silakan periksa kode kuis dari guru Anda.
            </div>
          ) : initialIsClosed ? (
            <div className="p-6 text-center space-y-2">
              <div className="text-3xl">🔒</div>
              <h2 className="text-base font-bold text-slate-900">Sesi Kuis Ditutup</h2>
              <p className="text-sm text-slate-500">
                Sesi kuis ini sedang tidak dibuka atau sudah melewati batas waktu. Hubungi guru Anda.
              </p>
            </div>
          ) : (
            <form onSubmit={handleEnter} className="p-6 space-y-4">
              {hasSavedDraft && (
                <div className="px-3.5 py-2.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-xs font-medium">
                  Ada draf tersimpan di perangkat ini — masukkan kembali NIS, Tanggal Lahir, dan Token untuk melanjutkan.
                </div>
              )}

              {entryError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {entryError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  NIS (Nomor Induk Siswa)
                </label>
                <input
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
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tanggal Lahir (DDMMYYYY)
                </label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  placeholder="Contoh: 15082012"
                  className="w-full text-base border border-slate-300 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Format: 2 digit tanggal + 2 digit bulan + 4 digit tahun
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Token Sesi (dari layar proyektor)
                </label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value.toUpperCase())}
                  placeholder="Contoh: AB12CD"
                  className="w-full text-base font-mono font-bold uppercase tracking-[0.2em] placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:font-normal border border-slate-300 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={entering}
                className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-sm transition"
              >
                {entering ? 'Memverifikasi...' : 'Mulai Kuis →'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Done / Submitted Screen
  if (stage === 'done' && result) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 text-3xl flex items-center justify-center mx-auto">
            ✓
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">
            {result.alreadySubmitted ? 'Jawaban Sudah Tercatat' : 'Jawaban Berhasil Dikirim!'}
          </h1>
          <p className="text-sm text-slate-600">
            {studentName ? `Terima kasih, ${studentName}. ` : ''}
            Pekerjaan Anda untuk <strong>{quizTitle}</strong> telah tersimpan dengan aman.
          </p>

          {result.gradingStatus === 'PENDING_AI' ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900 space-y-1">
              <div className="font-bold">Menunggu Penilaian Isian Singkat</div>
              <div className="text-xs text-amber-800">
                Nilai akhir akan muncul setelah guru memeriksa jawaban uraian Anda.
              </div>
              <div className="text-xs pt-1 text-amber-700">
                Skor sementara (bagian objektif): <strong>{result.objectiveScore}</strong>
              </div>
            </div>
          ) : result.finalScore !== null ? (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                Nilai Akhir Anda
              </div>
              <div className="text-5xl font-black text-indigo-700 mt-1 tabular-nums">
                {result.finalScore}
              </div>
            </div>
          ) : null}

          <p className="text-xs text-slate-400 pt-2">
            Anda dapat menutup halaman ini sekarang.
          </p>
        </div>
      </div>
    );
  }

  // Quiz Runner Screen
  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Sticky Mobile Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 shadow-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo-smpn1kuta.png"
              alt="Logo SMP Negeri 1 Kuta"
              className="h-8 w-8 object-contain shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-slate-900 truncate">{quizTitle}</div>
              <div className="text-[11px] text-slate-500 truncate">
                {studentName} • {classroomName}
              </div>
            </div>
          </div>
          <div className="shrink-0 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold tabular-nums">
            {answeredCount}/{questions.length}
          </div>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="max-w-2xl mx-auto px-4 py-5 space-y-5">
        {draftRestored && (
          <div className="px-3.5 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs font-medium">
            Draf jawaban sebelumnya berhasil dipulihkan otomatis dari perangkat ini.
          </div>
        )}

        {questions.map((q, idx) => (
          <section
            key={q.id}
            className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <p className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
                  {q.prompt}
                </p>
              </div>
              <span className="shrink-0 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                {q.points} poin
              </span>
            </div>

            {/* Multiple Choice (Radio Cards) */}
            {q.type === 'mc' && (
              <div className="space-y-2.5">
                {q.options.map((opt) => {
                  const selected = answers[q.id] === opt.id;
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-3 p-3.5 rounded-xl border-2 cursor-pointer transition ${
                        selected
                          ? 'border-indigo-600 bg-indigo-50/70'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q_${q.id}`}
                        value={opt.id}
                        checked={selected}
                        onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                        className="w-4 h-4 text-indigo-600 shrink-0"
                      />
                      <span className="text-sm text-slate-800">{opt.text}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* Multiple Select (Checkbox Cards) */}
            {q.type === 'ms' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-500 font-medium">
                  Pilih satu atau lebih jawaban yang benar.
                </p>
                {q.options.map((opt) => {
                  const currentList = Array.isArray(answers[q.id])
                    ? (answers[q.id] as string[])
                    : [];
                  const checked = currentList.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-3 p-3.5 rounded-xl border-2 cursor-pointer transition ${
                        checked
                          ? 'border-violet-600 bg-violet-50/70'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setAnswers((prev) => {
                            const list = Array.isArray(prev[q.id])
                              ? (prev[q.id] as string[])
                              : [];
                            const next = e.target.checked
                              ? Array.from(new Set([...list, opt.id]))
                              : list.filter((id) => id !== opt.id);
                            return { ...prev, [q.id]: next };
                          });
                        }}
                        className="w-4 h-4 rounded text-violet-600 shrink-0"
                      />
                      <span className="text-sm text-slate-800">{opt.text}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* Matching (Mobile-friendly Left-to-Right Dropdown Pairing) */}
            {q.type === 'matching' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 font-medium">
                  Cocokkan setiap pernyataan di kiri dengan pilihan yang tepat.
                </p>
                {q.leftItems.map((left) => {
                  const map =
                    answers[q.id] && typeof answers[q.id] === 'object' && !Array.isArray(answers[q.id])
                      ? (answers[q.id] as Record<string, string>)
                      : {};
                  return (
                    <div
                      key={left.id}
                      className="border border-slate-200 rounded-xl p-3 bg-slate-50/60 space-y-2"
                    >
                      <div className="text-sm font-medium text-slate-800">{left.text}</div>
                      <select
                        value={map[left.id] ?? ''}
                        onChange={(e) => {
                          const selectedRight = e.target.value;
                          setAnswers((prev) => {
                            const prevMap =
                              prev[q.id] &&
                              typeof prev[q.id] === 'object' &&
                              !Array.isArray(prev[q.id])
                                ? (prev[q.id] as Record<string, string>)
                                : {};
                            return {
                              ...prev,
                              [q.id]: { ...prevMap, [left.id]: selectedRight },
                            };
                          });
                        }}
                        className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2.5 bg-white"
                      >
                        <option value="">-- Pilih pasangan --</option>
                        {q.rightItems.map((right) => (
                          <option key={right.id} value={right.id}>
                            {right.text}
                          </option>
                        ))}
                      </select>
                      {map[left.id] && (() => {
                        const selectedRight = q.rightItems.find((r) => r.id === map[left.id]);
                        return selectedRight ? (
                          <div className="sm:hidden text-xs text-indigo-900 bg-indigo-50/70 border border-indigo-200 rounded-lg px-2.5 py-1.5 leading-snug">
                            <span className="font-semibold">Dipilih:</span> {selectedRight.text}
                          </div>
                        ) : null;
                      })()}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Short Answer */}
            {q.type === 'short_answer' && (
              <textarea
                rows={4}
                value={typeof answers[q.id] === 'string' ? (answers[q.id] as string) : ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder="Tuliskan jawaban Anda dengan jelas..."
                className="w-full text-sm border border-slate-300 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            )}
          </section>
        ))}

        {retryStatus && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span>{retryStatus}</span>
          </div>
        )}

        {submitError && (
          <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            {submitError}
          </div>
        )}

        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-base font-extrabold rounded-2xl shadow-md transition"
          >
            {submitting
              ? retryStatus
                ? 'Mengirim ulang...'
                : 'Mengirim Jawaban...'
              : 'Kirim Jawaban'}
          </button>
          <p className="text-[11px] text-center text-slate-400 mt-2">
            Jawaban otomatis tersimpan sementara di perangkat ini jika sinyal Wi-Fi terputus.
          </p>
        </div>
      </form>
    </div>
  );
};
