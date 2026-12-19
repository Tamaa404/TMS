import React, { useState } from 'react';
import type { TeachingLogItem } from '../lib/teachingLogs';
import type { TpElement } from '../lib/tp';

export interface JournalTpOption {
  id: number;
  code: string;
  element: TpElement;
  description: string;
}

interface TeachingJournalManagerProps {
  classroomId: number;
  isArchived: boolean;
  defaultDate: string;
  tpOptions: JournalTpOption[];
  initialLogs: TeachingLogItem[];
}

export const TeachingJournalManager: React.FC<TeachingJournalManagerProps> = ({
  classroomId,
  isArchived,
  defaultDate,
  tpOptions,
  initialLogs,
}) => {
  const [logs, setLogs] = useState<TeachingLogItem[]>(initialLogs);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [meetingDate, setMeetingDate] = useState(defaultDate);
  const [tpId, setTpId] = useState<string>('');
  const [topicCovered, setTopicCovered] = useState('');
  const [activeAssignmentNote, setActiveAssignmentNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setMeetingDate(defaultDate);
    setTpId('');
    setTopicCovered('');
    setActiveAssignmentNote('');
  };

  const sortLogs = (list: TeachingLogItem[]) =>
    [...list].sort((a, b) => {
      if (a.meetingDate !== b.meetingDate) {
        return b.meetingDate.localeCompare(a.meetingDate);
      }
      return b.id - a.id;
    });

  const handleEdit = (log: TeachingLogItem) => {
    setEditingId(log.id);
    setMeetingDate(log.meetingDate);
    setTpId(log.tpId ? String(log.tpId) : '');
    setTopicCovered(log.topicCovered);
    setActiveAssignmentNote(log.activeAssignmentNote ?? '');
    setBanner(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchived) return;
    setBanner(null);

    if (!topicCovered.trim()) {
      setBanner({ type: 'error', text: 'Materi / topik yang diajarkan wajib diisi.' });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        classroomId,
        meetingDate,
        tpId: tpId ? Number(tpId) : null,
        topicCovered: topicCovered.trim(),
        activeAssignmentNote: activeAssignmentNote.trim() || null,
      };

      const res = await fetch(
        editingId ? `/api/teaching-logs/${editingId}` : '/api/teaching-logs',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Gagal menyimpan jurnal mengajar.');
      }

      if (editingId) {
        setLogs((prev) => sortLogs(prev.map((item) => (item.id === editingId ? data : item))));
        setBanner({ type: 'success', text: `Jurnal ${data.meetingDate} berhasil diperbarui.` });
      } else {
        setLogs((prev) => sortLogs([data, ...prev]));
        setBanner({ type: 'success', text: `Jurnal ${data.meetingDate} berhasil ditambahkan.` });
      }
      resetForm();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal menyimpan jurnal mengajar.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (log: TeachingLogItem) => {
    if (isArchived) return;
    if (!confirm(`Hapus jurnal tanggal ${log.meetingDate}?`)) {
      return;
    }
    setBanner(null);
    setDeletingId(log.id);
    try {
      const res = await fetch(`/api/teaching-logs/${log.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Gagal menghapus jurnal.');
      }
      setLogs((prev) => prev.filter((item) => item.id !== log.id));
      if (editingId === log.id) {
        resetForm();
      }
      setBanner({ type: 'success', text: `Jurnal ${log.meetingDate} berhasil dihapus.` });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Gagal menghapus jurnal.' });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {isArchived ? (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-xs font-medium">
          🔒 Semester ini sudah diarsipkan (read-only). Jurnal mengajar tidak dapat ditambah atau diubah.
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-800">
              {editingId ? 'Edit Jurnal Mengajar' : 'Catat Pertemuan Baru'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Batal Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Tanggal Pertemuan (WITA) *
              </label>
              <input
                type="date"
                required
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Tujuan Pembelajaran (TP)
              </label>
              <select
                value={tpId}
                onChange={(e) => setTpId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">-- Tanpa TP --</option>
                {tpOptions.map((tp) => (
                  <option key={tp.id} value={String(tp.id)}>
                    {tp.code} [{tp.element}] —{' '}
                    {tp.description.length > 90
                      ? `${tp.description.slice(0, 90)}…`
                      : tp.description}
                  </option>
                ))}
              </select>
              {tpOptions.length === 0 && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Belum ada TP untuk semester dan tingkat kelas ini di Bank TP.
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Materi / Topik yang Diajarkan *
            </label>
            <textarea
              required
              rows={2}
              value={topicCovered}
              onChange={(e) => setTopicCovered(e.target.value)}
              placeholder="Contoh: Pengenalan algoritma percabangan dan latihan studi kasus flowchart..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Catatan Tugas / PR Aktif (Opsional)
            </label>
            <input
              type="text"
              value={activeAssignmentNote}
              onChange={(e) => setActiveAssignmentNote(e.target.value)}
              placeholder="Contoh: LKPD 2 dikumpulkan pertemuan berikutnya..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Batal
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm transition"
            >
              {saving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : '+ Simpan Jurnal'}
            </button>
          </div>
        </form>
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

      {/* Chronological Log List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">
            Riwayat Jurnal Mengajar ({logs.length} Pertemuan)
          </h3>
        </div>

        {logs.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Belum ada catatan jurnal untuk kelas ini.
          </div>
        ) : (
          <div className="space-y-3">
            {logs.map((log) => (
              <article
                key={log.id}
                className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 border border-slate-200">
                      {log.meetingDate}
                    </span>
                    {log.tpCode && (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-xs font-bold"
                        title={log.tpDescription ?? undefined}
                      >
                        <span>{log.tpCode}</span>
                        {log.tpElement && <span className="opacity-75">• {log.tpElement}</span>}
                      </span>
                    )}
                    {log.teacherName && (
                      <span className="text-[11px] text-slate-500">👤 {log.teacherName}</span>
                    )}
                  </div>

                  {!isArchived && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => handleEdit(log)}
                        className="font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === log.id}
                        onClick={() => handleDelete(log)}
                        className="font-medium text-rose-600 hover:text-rose-800 disabled:opacity-50"
                      >
                        {deletingId === log.id ? '...' : 'Hapus'}
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                  {log.topicCovered}
                </p>

                {log.activeAssignmentNote && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                    <span>📌</span>
                    <div>
                      <span className="font-bold">Tugas Aktif: </span>
                      <span>{log.activeAssignmentNote}</span>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
