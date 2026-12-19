import React, { useState } from 'react';

export interface RosterEnrollment {
  id: number;
  student_id: number;
  attendance_number: number;
  nis: string;
  name: string;
  birth_date: string | null;
}

interface RosterTableProps {
  enrollments: RosterEnrollment[];
  isArchived: boolean;
}

export const RosterTable: React.FC<RosterTableProps> = ({ enrollments, isArchived }) => {
  const [rows, setRows] = useState<RosterEnrollment[]>(enrollments);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftDob, setDraftDob] = useState('');
  const [rowError, setRowError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const startEdit = (row: RosterEnrollment) => {
    setEditingId(row.id);
    setDraftName(row.name);
    setDraftDob(row.birth_date ?? '');
    setRowError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setRowError(null);
  };

  const saveEdit = async (row: RosterEnrollment) => {
    setRowError(null);
    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setRowError('Name cannot be empty.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/students/${row.student_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          birthDate: draftDob.trim() === '' ? null : draftDob.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update student');
      }
      setRows((prev) =>
        prev.map((r) =>
          r.student_id === row.student_id
            ? { ...r, name: data.name, birth_date: data.birth_date ?? null }
            : r,
        ),
      );
      setEditingId(null);
    } catch (err: any) {
      setRowError(err?.message ?? 'Failed to update student');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (enr: RosterEnrollment) => {
    if (!confirm(`Remove "${enr.name}" from this classroom roster?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/enrollments/${enr.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete enrollment');
      }
      setRows((prev) => prev.filter((r) => r.id !== enr.id));
    } catch (err: any) {
      alert(err?.message ?? 'Failed to remove student');
    }
  };

  const missingDobCount = rows.filter((r) => !r.birth_date).length;

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900">
          Current Enrolled Students ({rows.length})
        </h2>
        {missingDobCount > 0 && (
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
            ⚠️ {missingDobCount} Belum ada Tgl Lahir
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="p-8 text-center text-slate-500 text-sm">
          No students currently enrolled. Use the TSV import tool above to paste your roster.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4 w-16">No</th>
                <th className="py-3 px-4 w-32">NIS</th>
                <th className="py-3 px-4">Student Name</th>
                <th className="py-3 px-4 w-48">Tanggal Lahir</th>
                {!isArchived && <th className="py-3 px-4 text-right w-40">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((enr) => {
                const isEditing = editingId === enr.id;
                return (
                  <tr key={enr.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-600">
                      {enr.attendance_number}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{enr.nis}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          className="w-full px-2.5 py-1 text-sm border border-indigo-300 rounded outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      ) : (
                        enr.name
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {isEditing ? (
                        <div className="space-y-1">
                          <input
                            type="text"
                            value={draftDob}
                            onChange={(e) => setDraftDob(e.target.value)}
                            placeholder="DDMMYYYY / DD/MM/YYYY"
                            className="w-full px-2.5 py-1 text-xs font-mono border border-indigo-300 rounded outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          {rowError && (
                            <div className="text-[11px] text-red-600 font-medium">{rowError}</div>
                          )}
                        </div>
                      ) : enr.birth_date ? (
                        <span className="font-mono text-xs text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                          {enr.birth_date}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                          Belum ada Tgl Lahir
                        </span>
                      )}
                    </td>
                    {!isArchived && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => saveEdit(enr)}
                              className="text-xs px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-semibold disabled:opacity-50"
                            >
                              {saving ? '...' : 'Save'}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={cancelEdit}
                              className="text-xs px-2 py-1 text-slate-600 hover:bg-slate-200 rounded font-medium"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(enr)}
                              className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemove(enr)}
                              className="text-xs text-red-600 hover:text-red-800 font-medium"
                            >
                              Remove
                            </button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
