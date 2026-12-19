import React, { useState } from 'react';
import { DAY_NAMES_ID, SCHEDULE_DAYS } from '../lib/date';
import { GRADE_ROMAN } from '../lib/tp';

export interface ScheduleItem {
  id: number;
  classroomId: number;
  teacherId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  name: string;
  gradeLevel: number;
  subject: string;
  semesterId: number;
  displayName: string | null;
}

export interface ScheduleClassroomOption {
  id: number;
  name: string;
  gradeLevel: number;
  subject: string;
  teacherName: string | null;
}

export interface ScheduleTeacherOption {
  id: string;
  displayName: string;
}

interface ScheduleManagerProps {
  initialSchedules: ScheduleItem[];
  classrooms: ScheduleClassroomOption[];
  teachers: ScheduleTeacherOption[];
  isAdmin: boolean;
  hasActiveSemester: boolean;
  todayDow: number;
}

export const ScheduleManager: React.FC<ScheduleManagerProps> = ({
  initialSchedules,
  classrooms,
  teachers,
  isAdmin,
  hasActiveSemester,
  todayDow,
}) => {
  const [items, setItems] = useState<ScheduleItem[]>(initialSchedules);
  const [teacherFilter, setTeacherFilter] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const [classroomId, setClassroomId] = useState<string>(
    classrooms[0] ? String(classrooms[0].id) : '',
  );
  const [dayOfWeek, setDayOfWeek] = useState<number>(
    todayDow >= 1 && todayDow <= 6 ? todayDow : 1,
  );
  const [startTime, setStartTime] = useState('07:30');
  const [endTime, setEndTime] = useState('09:00');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchSchedules = async (nextTeacherId: string) => {
    setLoading(true);
    setBanner(null);
    try {
      const params = new URLSearchParams();
      if (isAdmin && nextTeacherId) {
        params.set('teacherId', nextTeacherId);
      }
      const query = params.toString();
      const res = await fetch(query ? `/api/schedules?${query}` : '/api/schedules');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Gagal memuat jadwal.');
      }
      setItems(data);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal memuat jadwal.' });
    } finally {
      setLoading(false);
    }
  };

  const handleTeacherFilterChange = (val: string) => {
    setTeacherFilter(val);
    fetchSchedules(val);
  };

  const sortSchedules = (list: ScheduleItem[]) =>
    [...list].sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
      return a.id - b.id;
    });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);

    if (!classroomId) {
      setBanner({ type: 'error', text: 'Pilih kelas terlebih dahulu.' });
      return;
    }
    if (startTime >= endTime) {
      setBanner({ type: 'error', text: 'Jam mulai harus lebih awal dari jam selesai.' });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroomId: Number(classroomId),
          dayOfWeek,
          startTime,
          endTime,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Gagal menambahkan jadwal.');
      }

      if (!teacherFilter || data.teacherId === teacherFilter) {
        setItems((prev) => sortSchedules([...prev, data]));
      } else {
        await fetchSchedules(teacherFilter);
      }

      setBanner({
        type: 'success',
        text: `Jadwal ${data.name} (${DAY_NAMES_ID[data.dayOfWeek]} ${data.startTime}–${data.endTime}) berhasil ditambahkan.`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal menambahkan jadwal.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: ScheduleItem) => {
    if (!confirm(`Hapus jadwal ${item.name} (${DAY_NAMES_ID[item.dayOfWeek]} ${item.startTime}–${item.endTime})?`)) {
      return;
    }
    setBanner(null);
    setDeletingId(item.id);
    try {
      const res = await fetch(`/api/schedules/${item.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Gagal menghapus jadwal.');
      }
      setItems((prev) => prev.filter((s) => s.id !== item.id));
      setBanner({ type: 'success', text: `Jadwal ${item.name} berhasil dihapus.` });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal menghapus jadwal.' });
    } finally {
      setDeletingId(null);
    }
  };

  if (!hasActiveSemester) {
    return (
      <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
        <p className="font-semibold text-slate-700">Belum ada semester aktif.</p>
        <p className="text-sm mt-1">
          Aktifkan tahun ajaran dan semester terlebih dahulu untuk mengelola jadwal mengajar.
        </p>
        <a
          href="/academic-years"
          className="inline-block mt-4 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition"
        >
          Buka Academic Years →
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Quick Add Form */}
      <form
        onSubmit={handleAdd}
        className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-800">Tambah Jadwal Mengajar</h2>
          {isAdmin && teachers.length > 0 && (
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Filter Guru:
              </label>
              <select
                value={teacherFilter}
                onChange={(e) => handleTeacherFilterChange(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Semua Guru</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {classrooms.length === 0 ? (
          <p className="text-xs text-slate-500">
            Anda belum memiliki kelas pada semester aktif ini.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Kelas
              </label>
              <select
                value={classroomId}
                onChange={(e) => setClassroomId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {classrooms.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} ({GRADE_ROMAN[c.gradeLevel] ?? c.gradeLevel})
                    {isAdmin && c.teacherName ? ` — ${c.teacherName}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Hari
              </label>
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {SCHEDULE_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {DAY_NAMES_ID[d]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Jam Mulai
              </label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Jam Selesai
              </label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm transition whitespace-nowrap"
            >
              {saving ? 'Menyimpan...' : '+ Tambah Jadwal'}
            </button>
          </div>
        )}
      </form>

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

      {/* Mon–Sat Schedule Grid */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Memuat jadwal...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {SCHEDULE_DAYS.map((day) => {
            const dayItems = items.filter((s) => s.dayOfWeek === day);
            const isToday = day === todayDow;
            return (
              <div
                key={day}
                className={`bg-white rounded-xl border shadow-sm overflow-hidden flex flex-col ${
                  isToday ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200'
                }`}
              >
                <div
                  className={`px-4 py-3 border-b flex items-center justify-between ${
                    isToday
                      ? 'bg-indigo-50 border-indigo-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <h3
                      className={`text-sm font-bold ${
                        isToday ? 'text-indigo-800' : 'text-slate-800'
                      }`}
                    >
                      {DAY_NAMES_ID[day]}
                    </h3>
                    {isToday && (
                      <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-indigo-600 text-white">
                        Hari Ini
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    {dayItems.length} sesi
                  </span>
                </div>

                <div className="p-3 space-y-2.5 flex-1">
                  {dayItems.length === 0 ? (
                    <p className="text-xs text-slate-400 italic text-center py-6">
                      Tidak ada jadwal
                    </p>
                  ) : (
                    dayItems.map((slot) => (
                      <div
                        key={slot.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono text-xs font-bold text-indigo-700">
                              {slot.startTime} – {slot.endTime}
                            </span>
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="text-sm font-bold text-slate-900">
                                {slot.name}
                              </span>
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-200 text-slate-700">
                                {GRADE_ROMAN[slot.gradeLevel] ?? slot.gradeLevel}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500">{slot.subject}</p>
                            {isAdmin && slot.displayName && (
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                👤 {slot.displayName}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={deletingId === slot.id}
                            onClick={() => handleDelete(slot)}
                            title="Hapus jadwal"
                            className="text-xs text-slate-400 hover:text-rose-600 px-1.5 py-0.5 rounded hover:bg-rose-50 transition disabled:opacity-50"
                          >
                            {deletingId === slot.id ? '...' : 'Hapus'}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/70">
                          <a
                            href={`/classrooms/${slot.classroomId}/attendance`}
                            className="flex-1 text-center px-2 py-1 text-[11px] font-semibold rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"
                          >
                            Absensi
                          </a>
                          <a
                            href={`/classrooms/${slot.classroomId}/journal`}
                            className="flex-1 text-center px-2 py-1 text-[11px] font-semibold rounded bg-white hover:bg-indigo-50 text-indigo-700 border border-slate-200 hover:border-indigo-200 transition"
                          >
                            Jurnal
                          </a>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
