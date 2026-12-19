import React, { useState } from 'react';
import {
  GRADE_LEVELS,
  GRADE_ROMAN,
  TP_ELEMENTS,
  TP_ELEMENT_LABELS,
  type TpElement,
} from '../lib/tp';

export interface TpSemesterOption {
  id: number;
  name: string;
  academicYearName: string;
  isActive: boolean;
}

export interface TpItem {
  id: number;
  semester_id: number;
  grade_level: number;
  code: string;
  element: TpElement;
  description: string;
  kktp: number;
  created_by: string;
}

interface TpBankManagerProps {
  canEdit: boolean;
  semesters: TpSemesterOption[];
  initialSemesterId: number | null;
  initialTps: TpItem[];
}

export const TpBankManager: React.FC<TpBankManagerProps> = ({
  canEdit,
  semesters,
  initialSemesterId,
  initialTps,
}) => {
  const [selectedSemesterId, setSelectedSemesterId] = useState<number | null>(initialSemesterId);
  const [gradeFilter, setGradeFilter] = useState<string>('');
  const [elementFilter, setElementFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [items, setItems] = useState<TpItem[]>(initialTps);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create / Edit modal state
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<TpItem | null>(null);
  const [formGrade, setFormGrade] = useState<number>(8);
  const [formCode, setFormCode] = useState('');
  const [formElement, setFormElement] = useState<TpElement>('BK');
  const [formDescription, setFormDescription] = useState('');
  const [formKktp, setFormKktp] = useState<string>('75');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedSemester = semesters.find((s) => s.id === selectedSemesterId) ?? null;
  const isArchived = selectedSemester ? !selectedSemester.isActive : false;
  const allowWrite = canEdit && Boolean(selectedSemester) && !isArchived;

  const fetchTps = async (semId: number | null, grade: string, elem: string) => {
    if (!semId) {
      setItems([]);
      return;
    }
    setLoading(true);
    setBanner(null);
    try {
      const params = new URLSearchParams({ semesterId: String(semId) });
      if (grade) params.set('gradeLevel', grade);
      if (elem) params.set('element', elem);
      const res = await fetch(`/api/tps?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to load learning objectives');
      }
      setItems(data);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Failed to load learning objectives' });
    } finally {
      setLoading(false);
    }
  };

  const handleSemesterChange = (val: string) => {
    const next = val ? Number(val) : null;
    setSelectedSemesterId(next);
    fetchTps(next, gradeFilter, elementFilter);
  };

  const handleGradeChange = (val: string) => {
    setGradeFilter(val);
    fetchTps(selectedSemesterId, val, elementFilter);
  };

  const handleElementChange = (val: string) => {
    setElementFilter(val);
    fetchTps(selectedSemesterId, gradeFilter, val);
  };

  const openCreate = () => {
    setEditing(null);
    setFormGrade(gradeFilter ? Number(gradeFilter) : 8);
    setFormCode('');
    setFormElement((elementFilter as TpElement) || 'BK');
    setFormDescription('');
    setFormKktp('75');
    setFormError(null);
    setShowModal(true);
  };

  const openEdit = (tp: TpItem) => {
    setEditing(tp);
    setFormGrade(tp.grade_level);
    setFormCode(tp.code);
    setFormElement(tp.element);
    setFormDescription(tp.description);
    setFormKktp(String(tp.kktp));
    setFormError(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSemesterId) return;
    setFormError(null);
    setBanner(null);

    const kktpNum = Number(formKktp);
    if (!Number.isFinite(kktpNum) || kktpNum < 1 || kktpNum > 100) {
      setFormError('KKTP must be a number between 1 and 100.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        semesterId: selectedSemesterId,
        gradeLevel: formGrade,
        code: formCode.trim(),
        element: formElement,
        description: formDescription.trim(),
        kktp: kktpNum,
      };
      const res = await fetch(editing ? `/api/tps/${editing.id}` : '/api/tps', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to save TP');
      }
      setShowModal(false);
      await fetchTps(selectedSemesterId, gradeFilter, elementFilter);
      setBanner({
        type: 'success',
        text: editing ? `Updated TP "${data.code}".` : `Created TP "${data.code}".`,
      });
    } catch (err: any) {
      setFormError(err?.message ?? 'Failed to save TP');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tp: TpItem) => {
    if (!confirm(`Delete TP "${tp.code}"? This cannot be undone.`)) {
      return;
    }
    setBanner(null);
    try {
      const res = await fetch(`/api/tps/${tp.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to delete TP');
      }
      setItems((prev) => prev.filter((item) => item.id !== tp.id));
      setBanner({ type: 'success', text: `Deleted TP "${tp.code}".` });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Failed to delete TP' });
    }
  };

  const normalizedSearch = search.trim().toLowerCase();
  const visibleItems = normalizedSearch
    ? items.filter(
        (tp) =>
          tp.code.toLowerCase().includes(normalizedSearch) ||
          tp.description.toLowerCase().includes(normalizedSearch) ||
          tp.element.toLowerCase().includes(normalizedSearch),
      )
    : items;

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Semester
            </label>
            <select
              value={selectedSemesterId ?? ''}
              onChange={(e) => handleSemesterChange(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {semesters.length === 0 && <option value="">No semesters</option>}
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.academicYearName} • {s.name} {s.isActive ? '(Active)' : '(Archived)'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Kelas (Grade)
            </label>
            <select
              value={gradeFilter}
              onChange={(e) => handleGradeChange(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Semua Kelas</option>
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={String(g)}>
                  {GRADE_ROMAN[g]} ({g})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Elemen
            </label>
            <select
              value={elementFilter}
              onChange={(e) => handleElementChange(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Semua Elemen</option>
              {TP_ELEMENTS.map((el) => (
                <option key={el} value={el}>
                  {el} — {TP_ELEMENT_LABELS[el]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide mb-1">
              Cari
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Kode atau deskripsi..."
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {allowWrite && (
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-lg shadow-sm transition whitespace-nowrap"
          >
            + Tambah TP
          </button>
        )}
      </div>

      {canEdit && isArchived && selectedSemester && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-xs font-medium">
          🔒 Selected semester is archived (read-only). Learning objectives cannot be added, edited, or deleted.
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

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-600">
          <span className="font-semibold">
            {loading ? 'Loading...' : `${visibleItems.length} Tujuan Pembelajaran`}
          </span>
          {!canEdit && (
            <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-semibold">
              Read-Only Reference
            </span>
          )}
        </div>

        {visibleItems.length === 0 ? (
          <div className="p-10 text-center text-slate-500 text-sm">
            No learning objectives found for the selected filters.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4 w-28">Kode</th>
                <th className="py-3 px-4 w-20">Kelas</th>
                <th className="py-3 px-4 w-44">Elemen</th>
                <th className="py-3 px-4">Deskripsi TP</th>
                <th className="py-3 px-4 w-20 text-center">KKTP</th>
                {allowWrite && <th className="py-3 px-4 w-32 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleItems.map((tp) => (
                <tr key={tp.id} className="hover:bg-slate-50 align-top">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-indigo-700">
                    {tp.code}
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-flex px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-bold">
                      {GRADE_ROMAN[tp.grade_level] ?? tp.grade_level}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-flex px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 text-xs font-bold">
                      {tp.element}
                    </span>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {TP_ELEMENT_LABELS[tp.element]}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-800 leading-relaxed">{tp.description}</td>
                  <td className="py-3 px-4 text-center font-mono text-xs font-semibold text-slate-700">
                    {tp.kktp}
                  </td>
                  {allowWrite && (
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openEdit(tp)}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(tp)}
                        className="text-xs font-medium text-red-600 hover:text-red-800"
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">
                {editing ? `Edit TP: ${editing.code}` : 'Tambah Tujuan Pembelajaran'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold"
              >
                ×
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas *</label>
                <select
                  value={formGrade}
                  onChange={(e) => setFormGrade(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value={7}>VII (7)</option>
                  <option value={8}>VIII (8)</option>
                  <option value={9}>IX (9)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode TP *</label>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  placeholder="e.g. TP-8.1"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">KKTP *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={100}
                  step="any"
                  value={formKktp}
                  onChange={(e) => setFormKktp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Elemen *</label>
              <select
                value={formElement}
                onChange={(e) => setFormElement(e.target.value as TpElement)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {TP_ELEMENTS.map((el) => (
                  <option key={el} value={el}>
                    {el} — {TP_ELEMENT_LABELS[el]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Deskripsi Tujuan Pembelajaran *
              </label>
              <textarea
                required
                rows={4}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Peserta didik mampu memahami konsep..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {formError && (
              <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
                {formError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create TP'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
