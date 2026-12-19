import React, { useEffect, useState } from 'react';

interface QuizProjectorViewProps {
  assignmentId: number;
  assignmentCode: string;
  templateTitle: string;
  classroomName: string;
  classroomSubject: string;
  joinUrl: string;
  qrSvg: string;
  initialAccessToken: string;
  initialIsActive: boolean;
  initialTotalAttempts: number;
  initialEnrolledCount: number;
  initialPendingCount: number;
  isRemedial: boolean;
}

export const QuizProjectorView: React.FC<QuizProjectorViewProps> = ({
  assignmentId,
  assignmentCode,
  templateTitle,
  classroomName,
  classroomSubject,
  joinUrl,
  qrSvg,
  initialAccessToken,
  initialIsActive,
  initialTotalAttempts,
  initialEnrolledCount,
  initialPendingCount,
  isRemedial,
}) => {
  const [isActive, setIsActive] = useState(initialIsActive);
  const [accessToken, setAccessToken] = useState(initialAccessToken);
  const [totalAttempts, setTotalAttempts] = useState(initialTotalAttempts);
  const [enrolledCount, setEnrolledCount] = useState(initialEnrolledCount);
  const [pendingCount, setPendingCount] = useState(initialPendingCount);
  const [toggling, setToggling] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/quizzes/assignments/${assignmentId}/results`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        setTotalAttempts(data.stats?.totalAttempts ?? 0);
        setEnrolledCount(data.stats?.enrolledCount ?? 0);
        setPendingCount(data.stats?.pendingCount ?? 0);
        if (typeof data.assignment?.isActive === 'boolean') {
          setIsActive(data.assignment.isActive);
        }
        if (typeof data.assignment?.accessToken === 'string') {
          setAccessToken(data.assignment.accessToken);
        }
        setLastUpdated(new Date().toLocaleTimeString('id-ID'));
      } catch {
        // Silently ignore transient polling hiccups on classroom Wi-Fi
      }
    };

    setLastUpdated(new Date().toLocaleTimeString('id-ID'));
    const timer = window.setInterval(poll, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [assignmentId]);

  const handleToggleActive = async () => {
    setToggling(true);
    setError(null);
    try {
      const res = await fetch(`/api/quizzes/assignments/${assignmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || data.error || 'Gagal mengubah status sesi');
        return;
      }
      setIsActive(Boolean(data.isActive));
    } catch {
      setError('Gagal menghubungi server');
    } finally {
      setToggling(false);
    }
  };

  const handleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const progressPct =
    enrolledCount > 0 ? Math.min(100, Math.round((totalAttempts / enrolledCount) * 100)) : 0;

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between p-6 sm:p-10">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-xl bg-white/95 p-1.5 shadow-sm">
            <img
              src="/logo-smpn1kuta.png"
              alt="Logo SMP Negeri 1 Kuta"
              className="h-10 w-10 sm:h-12 sm:w-12 object-contain"
            />
          </div>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                {classroomName} • {classroomSubject}
              </span>
              {isRemedial && (
                <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  Remedial
                </span>
              )}
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 ${
                  isActive
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${isActive ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`}
                />
                {isActive ? 'Sesi Dibuka' : 'Sesi Ditutup'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-2 text-white">
              {templateTitle}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleActive}
            disabled={toggling}
            className={`px-5 py-2.5 rounded-xl text-sm font-bold transition shadow-lg disabled:opacity-50 ${
              isActive
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {toggling ? 'Menyimpan...' : isActive ? 'Tutup Sesi' : 'Buka Sesi'}
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
          >
            Layar Penuh
          </button>
          <a
            href={`/quizzes/assignments/${assignmentId}`}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
          >
            Lihat Hasil
          </a>
        </div>
      </div>

      {error && (
        <div className="mt-4 px-4 py-2 rounded-lg bg-rose-900/60 border border-rose-500/40 text-rose-200 text-sm text-center">
          {error}
        </div>
      )}

      {/* Main Projector Body */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center py-8 max-w-6xl w-full mx-auto">
        {/* QR Code Card */}
        <div className="lg:col-span-6 flex flex-col items-center">
          <div
            className="bg-white p-5 sm:p-6 rounded-3xl shadow-2xl w-full max-w-[400px] aspect-square flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <p className="mt-5 text-slate-300 text-base sm:text-lg font-medium text-center">
            Pindai QR code atau buka tautan:
          </p>
          <div className="mt-2 px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 font-mono text-sm sm:text-base text-sky-300 break-all text-center">
            {joinUrl}
          </div>
        </div>

        {/* Giant Token & Live Counter */}
        <div className="lg:col-span-6 flex flex-col items-stretch gap-6">
          <div className="bg-slate-900 border-2 border-indigo-500/50 rounded-3xl p-8 text-center shadow-2xl">
            <div className="text-sm sm:text-base font-bold uppercase tracking-[0.2em] text-indigo-300">
              Token Sesi
            </div>
            <div className="mt-3 text-5xl sm:text-7xl font-mono font-black tracking-[0.2em] text-white select-all">
              {accessToken}
            </div>
            <div className="mt-4 text-xs sm:text-sm text-slate-400">
              Kode Kuis: <span className="font-mono text-slate-200">{assignmentCode}</span>
              {' • '}Masukkan NIS, Tanggal Lahir (DDMMYYYY), &amp; Token di atas
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-7 shadow-xl space-y-4">
            <div className="flex items-end justify-between">
              <div>
                <div className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">
                  Siswa Sudah Mengumpulkan
                </div>
                <div className="text-4xl sm:text-6xl font-black text-emerald-400 mt-1 tabular-nums">
                  {totalAttempts}
                  <span className="text-2xl sm:text-3xl text-slate-500 font-bold">
                    {' '}/ {enrolledCount}
                  </span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                  {progressPct}%
                </div>
                {pendingCount > 0 && (
                  <div className="text-xs font-semibold text-amber-400 mt-1">
                    {pendingCount} menunggu nilai
                  </div>
                )}
              </div>
            </div>
            <div className="w-full h-3.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Diperbarui otomatis setiap 5 detik</span>
              <span>{lastUpdated ? `Terakhir: ${lastUpdated}` : ''}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="text-center text-xs text-slate-600 pt-2">
        Teacher Management System • Mode Proyektor Kelas
      </div>
    </div>
  );
};
