import React, { useMemo, useState } from 'react';
import {
  ATTENDANCE_STATUSES,
  type AttendanceStatus,
  type ClassroomAttendancePayload,
} from '../lib/attendance';

interface AttendanceManagerProps {
  classroomId: number;
  isArchived: boolean;
  witaToday: string;
  initialData: ClassroomAttendancePayload;
}

const STATUS_META: Record<
  AttendanceStatus,
  { label: string; activeClass: string; badgeClass: string }
> = {
  H: {
    label: 'Hadir',
    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  S: {
    label: 'Sakit',
    activeClass: 'bg-amber-500 text-white border-amber-500 shadow-sm',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  I: {
    label: 'Izin',
    activeClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  A: {
    label: 'Alpha',
    activeClass: 'bg-rose-600 text-white border-rose-600 shadow-sm',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export const AttendanceManager: React.FC<AttendanceManagerProps> = ({
  classroomId,
  isArchived,
  witaToday,
  initialData,
}) => {
  const [data, setData] = useState<ClassroomAttendancePayload>(initialData);
  const [selectedDate, setSelectedDate] = useState<string>(initialData.date);
  const [entries, setEntries] = useState<
    Record<number, { status: AttendanceStatus; note: string }>
  >(() => {
    const map: Record<number, { status: AttendanceStatus; note: string }> = {};
    for (const row of initialData.roster) {
      map[row.studentId] = { status: row.status, note: row.note };
    }
    return map;
  });
  const [showSummary, setShowSummary] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const hydrateFromPayload = (payload: ClassroomAttendancePayload) => {
    setData(payload);
    setSelectedDate(payload.date);
    const nextEntries: Record<number, { status: AttendanceStatus; note: string }> = {};
    for (const row of payload.roster) {
      nextEntries[row.studentId] = { status: row.status, note: row.note };
    }
    setEntries(nextEntries);
    setDirty(false);
  };

  const loadDate = async (date: string, keepBanner = false) => {
    if (!date) return;
    setLoading(true);
    if (!keepBanner) setBanner(null);
    try {
      const res = await fetch(
        `/api/classrooms/${classroomId}/attendance?date=${encodeURIComponent(date)}`,
      );
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.message || payload.error || 'Gagal memuat absensi.');
      }
      hydrateFromPayload(payload);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal memuat absensi.' });
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = (studentId: number, status: AttendanceStatus) => {
    if (isArchived) return;
    setEntries((prev) => ({
      ...prev,
      [studentId]: {
        status,
        note: prev[studentId]?.note ?? '',
      },
    }));
    setDirty(true);
  };

  const handleNoteChange = (studentId: number, note: string) => {
    if (isArchived) return;
    setEntries((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status ?? 'H',
        note,
      },
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (isArchived) return;
    setSaving(true);
    setBanner(null);
    try {
      const records = data.roster.map((stu) => {
        const entry = entries[stu.studentId] ?? { status: 'H' as AttendanceStatus, note: '' };
        return {
          studentId: stu.studentId,
          status: entry.status,
          note: entry.status === 'H' ? null : entry.note.trim() || null,
        };
      });

      const res = await fetch(`/api/classrooms/${classroomId}/attendance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingDate: selectedDate,
          records,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.message || result.error || 'Gagal menyimpan absensi.');
      }

      await loadDate(selectedDate, true);
      setBanner({
        type: 'success',
        text: `Absensi ${selectedDate} tersimpan (${result.savedExceptions} pengecualian S/I/A, selebihnya Hadir).`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal menyimpan absensi.' });
    } finally {
      setSaving(false);
    }
  };

  const liveCounts = useMemo(() => {
    const counts = { H: 0, S: 0, I: 0, A: 0 };
    for (const stu of data.roster) {
      const st = entries[stu.studentId]?.status ?? 'H';
      counts[st] += 1;
    }
    return counts;
  }, [data.roster, entries]);

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Tanggal Pertemuan (WITA)
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => loadDate(e.target.value)}
                className="px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={() => loadDate(witaToday)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition"
            >
              Hari Ini ({witaToday})
            </button>

            <button
              type="button"
              onClick={() => setShowSummary((prev) => !prev)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                showSummary
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {showSummary ? '✓ Rekap Semester' : 'Rekap Semester'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {ATTENDANCE_STATUSES.map((st) => (
                <span
                  key={st}
                  className={`px-2 py-1 rounded border font-mono ${STATUS_META[st].badgeClass}`}
                  title={STATUS_META[st].label}
                >
                  {st}: {liveCounts[st]}
                </span>
              ))}
            </div>

            {!isArchived && (
              <button
                type="button"
                disabled={saving || loading || data.roster.length === 0}
                onClick={handleSave}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm transition whitespace-nowrap"
              >
                {saving ? 'Menyimpan...' : dirty ? 'Simpan Absensi *' : 'Simpan Absensi'}
              </button>
            )}
          </div>
        </div>

        {/* Quick-jump past recorded dates */}
        {data.recordedDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">
              Riwayat Tanggal ({data.totalMeetings}):
            </span>
            {data.recordedDates.slice(0, 12).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => loadDate(d)}
                className={`px-2 py-0.5 text-[11px] font-mono rounded border transition ${
                  d === selectedDate
                    ? 'bg-indigo-600 text-white border-indigo-600 font-semibold'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        )}
      </div>

      {isArchived && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-xs font-medium">
          🔒 Semester ini sudah diarsipkan (read-only). Data absensi tidak dapat diubah.
        </div>
      )}

      {banner && (
        <div
          className={`p-3 rounded-lg text-sm border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {banner.type === 'success' ? '✓ ' : '⚠️ '}
          {banner.text}
        </div>
      )}

      {/* Roster Attendance List (Cards on mobile, Table on md+) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Memuat data absensi...</div>
        ) : data.roster.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Belum ada siswa terdaftar di kelas ini. Tambahkan siswa lewat tab{' '}
            <a href={`/classrooms/${classroomId}/roster`} className="text-indigo-600 underline">
              Siswa
            </a>
            .
          </div>
        ) : (
          <>
            {/* Mobile Stacked Cards (<md) */}
            <div className="md:hidden divide-y divide-slate-200">
              {data.roster.map((stu) => {
                const entry = entries[stu.studentId] ?? {
                  status: 'H' as AttendanceStatus,
                  note: '',
                };
                const isAbsent = entry.status !== 'H';
                return (
                  <div
                    key={stu.studentId}
                    className={`p-4 space-y-3 transition ${
                      isAbsent ? 'bg-amber-50/40' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900">
                          <span className="font-mono text-xs text-slate-400 mr-1.5">
                            {stu.attendanceNumber}.
                          </span>
                          {stu.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          NIS: {stu.nis}
                        </div>
                      </div>
                      {showSummary && (
                        <div className="flex flex-wrap justify-end gap-1 font-mono text-[10px] font-semibold shrink-0">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700" title="Hadir">
                            H:{stu.summary.H}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700" title="Sakit">
                            S:{stu.summary.S}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700" title="Izin">
                            I:{stu.summary.I}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700" title="Alpha">
                            A:{stu.summary.A}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {ATTENDANCE_STATUSES.map((st) => {
                        const active = entry.status === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            disabled={isArchived}
                            title={STATUS_META[st].label}
                            onClick={() => handleStatusChange(stu.studentId, st)}
                            className={`py-2 text-xs font-bold rounded-lg border transition ${
                              active
                                ? STATUS_META[st].activeClass
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            } disabled:cursor-not-allowed`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      disabled={isArchived || !isAbsent}
                      value={isAbsent ? entry.note : ''}
                      onChange={(e) => handleNoteChange(stu.studentId, e.target.value)}
                      placeholder={isAbsent ? 'Catatan / keterangan singkat...' : 'Catatan (aktif jika S / I / A)'}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white disabled:bg-slate-50 disabled:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="py-3 px-4 w-12 text-center">No</th>
                    <th className="py-3 px-4 min-w-[200px]">Nama Siswa</th>
                    <th className="py-3 px-4 w-48">Status (Default H)</th>
                    <th className="py-3 px-4 min-w-[180px]">Catatan</th>
                    {showSummary && (
                      <th className="py-3 px-4 w-44 text-center">
                        Rekap Semester ({data.totalMeetings}x)
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.roster.map((stu) => {
                    const entry = entries[stu.studentId] ?? {
                      status: 'H' as AttendanceStatus,
                      note: '',
                    };
                    const isAbsent = entry.status !== 'H';
                    return (
                      <tr
                        key={stu.studentId}
                        className={`transition ${
                          isAbsent ? 'bg-amber-50/30 hover:bg-amber-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 text-center font-mono text-xs text-slate-500">
                          {stu.attendanceNumber}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{stu.name}</div>
                          <div className="text-[11px] font-mono text-slate-400">NIS: {stu.nis}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5">
                            {ATTENDANCE_STATUSES.map((st) => {
                              const active = entry.status === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={isArchived}
                                  title={STATUS_META[st].label}
                                  onClick={() => handleStatusChange(stu.studentId, st)}
                                  className={`w-9 py-1 text-xs font-bold rounded-md border transition ${
                                    active
                                      ? STATUS_META[st].activeClass
                                      : 'bg-transparent border-transparent text-slate-500 hover:bg-white hover:text-slate-800'
                                  } disabled:cursor-not-allowed`}
                                >
                                  {st}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="text"
                            disabled={isArchived || !isAbsent}
                            value={isAbsent ? entry.note : ''}
                            onChange={(e) => handleNoteChange(stu.studentId, e.target.value)}
                            placeholder={isAbsent ? 'Keterangan singkat...' : '—'}
                            className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50 disabled:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </td>
                        {showSummary && (
                          <td className="py-2.5 px-4 text-center">
                            <div className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700" title="Hadir">
                                H:{stu.summary.H}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700" title="Sakit">
                                S:{stu.summary.S}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700" title="Izin">
                                I:{stu.summary.I}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700" title="Alpha">
                                A:{stu.summary.A}
                              </span>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {!isArchived && data.roster.length > 0 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-xs text-slate-500">
              Mode hemat data: hanya siswa berstatus S, I, atau A yang disimpan ke database.
            </span>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm transition whitespace-nowrap shrink-0 self-end sm:self-auto"
            >
              {saving ? 'Menyimpan...' : 'Simpan Absensi'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
