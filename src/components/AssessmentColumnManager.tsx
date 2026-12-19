import React, { useState, useEffect } from 'react';

export interface CategoryOption {
  id: number;
  name: string;
  weight: number;
}

export interface TpOption {
  id: number;
  code: string;
  element: string;
  description: string;
  kktp: number;
}

export interface AssessmentItem {
  id: number;
  title: string;
  category_id: number;
  category_name?: string;
  category_weight?: number;
  passing_score: number;
  max_score: number;
  order_index: number;
  tpId?: number | null;
  kind?: 'TASK' | 'DAILY_EXAM';
  tpCode?: string | null;
  tpElement?: string | null;
  tpDescription?: string | null;
  tpKktp?: number | null;
}

export interface AssessmentColumnManagerProps {
  classroomId: number;
  isArchived: boolean;
  categories: CategoryOption[];
  initialAssessments: AssessmentItem[];
  tps?: TpOption[];
}

export const AssessmentColumnManager: React.FC<AssessmentColumnManagerProps> = ({
  classroomId,
  isArchived,
  categories,
  initialAssessments,
  tps = [],
}) => {
  const [assessments, setAssessments] = useState<AssessmentItem[]>(initialAssessments);
  const [categoryList, setCategoryList] = useState<CategoryOption[]>(categories);
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  // Form states
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<number>(categories[0]?.id || 0);
  const [passingScore, setPassingScore] = useState<number>(75.0);
  const [maxScore, setMaxScore] = useState<number>(100.0);
  const [tpId, setTpId] = useState<number | null>(null);
  const [kind, setKind] = useState<'TASK' | 'DAILY_EXAM'>('TASK');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Category Modal states
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatWeight, setNewCatWeight] = useState<number>(25);
  const [catError, setCatError] = useState<string | null>(null);
  const [isSavingCat, setIsSavingCat] = useState(false);

  // Auto-select category if list updates and current categoryId is invalid
  useEffect(() => {
    if (categoryList.length > 0 && (!categoryId || !categoryList.some((c) => c.id === categoryId))) {
      setCategoryId(categoryList[0].id);
    }
  }, [categoryList, categoryId]);

  const existingDailyExam =
    kind === 'DAILY_EXAM' && tpId !== null
      ? assessments.find(
          (a) => a.kind === 'DAILY_EXAM' && a.tpId === tpId && a.id !== editingId,
        )
      : undefined;

  const resetForm = () => {
    setTitle('');
    setCategoryId(categoryList[0]?.id || 0);
    setPassingScore(75.0);
    setMaxScore(100.0);
    setTpId(null);
    setKind('TASK');
    setErrorMsg(null);
    setIsAdding(false);
    setEditingId(null);
  };

  const handleCreateCategory = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newCatName.trim()) {
      setCatError('Category name is required (e.g. Tugas, Ulangan Harian, UTS, UAS)');
      return;
    }
    const weightNum = Number(newCatWeight);
    if (isNaN(weightNum) || weightNum <= 0 || weightNum > 100) {
      setCatError('Weight must be a percentage between 0.01 and 100.00%');
      return;
    }

    setIsSavingCat(true);
    setCatError(null);

    try {
      const res = await fetch('/api/assessment-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newCatName.trim(),
          weight: weightNum,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create category');
      }

      setCategoryList((prev) => [...prev, data]);
      setCategoryId(data.id);
      setNewCatName('');
      setNewCatWeight(25);
      setErrorMsg(null);
    } catch (err: any) {
      setCatError(err.message);
    } finally {
      setIsSavingCat(false);
    }
  };

  const handleSeedDefaultCategories = async () => {
    setIsSavingCat(true);
    setCatError(null);
    const defaults = [
      { name: 'Tugas', weight: 25 },
      { name: 'Ulangan Harian', weight: 25 },
      { name: 'UTS', weight: 25 },
      { name: 'UAS', weight: 25 },
    ];

    try {
      const created: CategoryOption[] = [];
      for (const item of defaults) {
        if (categoryList.some((c) => c.name.toLowerCase() === item.name.toLowerCase())) {
          continue;
        }
        const res = await fetch('/api/assessment-categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
        });
        if (res.ok) {
          const data = await res.json();
          created.push(data);
        }
      }
      const updated = [...categoryList, ...created];
      setCategoryList(updated);
      if (updated.length > 0) {
        setCategoryId(updated[0].id);
      }
      setErrorMsg(null);
    } catch (err: any) {
      setCatError(err.message);
    } finally {
      setIsSavingCat(false);
    }
  };

  const handleDeleteCategory = async (id: number) => {
    if (!confirm('Are you sure you want to delete this category?')) return;
    try {
      const res = await fetch(`/api/assessment-categories/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete category');
      }
      setCategoryList((prev) => prev.filter((c) => c.id !== id));
      if (categoryId === id) {
        const remaining = categoryList.filter((c) => c.id !== id);
        setCategoryId(remaining[0]?.id || 0);
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchived) return;

    if (categoryList.length === 0 || !categoryId) {
      setErrorMsg('Please create or select an assessment category first.');
      return;
    }

    if (!title.trim()) {
      setErrorMsg('Title is required');
      return;
    }
    if (maxScore <= 0) {
      setErrorMsg('Max score must be greater than 0');
      return;
    }
    if (passingScore < 0 || passingScore > maxScore) {
      setErrorMsg(`Passing score must be between 0 and max score (${maxScore})`);
      return;
    }

    if (kind === 'DAILY_EXAM' && tpId === null) {
      setErrorMsg('Ulangan Harian wajib memilih Tujuan Pembelajaran (TP).');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroom_id: classroomId,
          category_id: categoryId,
          title: title.trim(),
          passing_score: passingScore,
          max_score: maxScore,
          tpId,
          kind,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to create assessment');
      }

      const catName = categoryList.find((c) => c.id === categoryId)?.name;
      const selectedTp = tps.find((t) => t.id === tpId);
      setAssessments((prev) => [
        ...prev,
        {
          ...data,
          category_name: catName,
          tpId,
          kind,
          tpCode: selectedTp?.code ?? null,
          tpElement: selectedTp?.element ?? null,
          tpDescription: selectedTp?.description ?? null,
          tpKktp: selectedTp?.kktp ?? null,
        },
      ]);
      resetForm();
      window.location.reload();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdate = async (id: number) => {
    if (isArchived) return;

    if (!title.trim()) {
      setErrorMsg('Title is required');
      return;
    }
    if (maxScore <= 0) {
      setErrorMsg('Max score must be greater than 0');
      return;
    }
    if (passingScore < 0 || passingScore > maxScore) {
      setErrorMsg(`Passing score must be between 0 and max score (${maxScore})`);
      return;
    }
    if (kind === 'DAILY_EXAM' && tpId === null) {
      setErrorMsg('Ulangan Harian wajib memilih Tujuan Pembelajaran (TP).');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/assessments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          category_id: categoryId,
          passing_score: passingScore,
          max_score: maxScore,
          tpId,
          kind,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update assessment');
      }

      const catName = categoryList.find((c) => c.id === categoryId)?.name;
      const selectedTp = tps.find((t) => t.id === tpId);
      setAssessments((prev) =>
        prev.map((a) =>
          a.id === id
            ? {
                ...data,
                category_name: catName,
                tpId,
                kind,
                tpCode: selectedTp?.code ?? null,
                tpElement: selectedTp?.element ?? null,
                tpDescription: selectedTp?.description ?? null,
                tpKktp: selectedTp?.kktp ?? null,
              }
            : a
        )
      );
      resetForm();
      window.location.reload();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (isArchived) return;
    if (!confirm('Are you sure you want to delete this assessment column? Associated grades will be removed.')) {
      return;
    }

    try {
      const res = await fetch(`/api/assessments/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete assessment');
      }
      setAssessments((prev) => prev.filter((a) => a.id !== id));
      window.location.reload();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleMove = async (index: number, direction: 'left' | 'right') => {
    if (isArchived) return;
    const targetIndex = direction === 'left' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= assessments.length) return;

    const reordered = [...assessments];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    const orderedIds = reordered.map((a) => a.id);
    setAssessments(reordered);

    try {
      const res = await fetch(`/api/assessments/${classroomId}/reorder`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ordered_ids: orderedIds }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to reorder assessments');
      }
      window.location.reload();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mb-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h3 className="text-base font-bold text-slate-900">Assessment Columns</h3>
          <p className="text-xs text-slate-500">
            Configure grade ledger columns (KKM, max scores, and order).
          </p>
        </div>
        {!isArchived && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCategoryModalOpen(true)}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 transition flex items-center gap-1.5"
            >
              <span>🏷️</span>
              <span>Categories ({categoryList.length})</span>
            </button>
            {!isAdding && (
              <button
                type="button"
                onClick={() => {
                  setIsAdding(true);
                  setEditingId(null);
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition"
              >
                + Add Assessment
              </button>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="mt-3 p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center justify-between">
          <span>⚠️ {errorMsg}</span>
          {categoryList.length === 0 && (
            <button
              type="button"
              onClick={() => setIsCategoryModalOpen(true)}
              className="underline font-semibold ml-2 text-indigo-700"
            >
              Create Category Now
            </button>
          )}
        </div>
      )}

      {/* Add / Edit Form */}
      {(isAdding || editingId !== null) && !isArchived && (
        <form onSubmit={editingId !== null ? (e) => { e.preventDefault(); handleUpdate(editingId); } : handleCreate} className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-lg">
          <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-3">
            {editingId !== null ? 'Edit Assessment Column' : 'New Assessment Column'}
          </h4>

          {/* Missing Category Banner */}
          {categoryList.length === 0 && (
            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <strong className="font-bold">No categories exist yet.</strong>
                <p className="text-[11px] text-amber-700 mt-0.5">Every assessment must belong to a category (e.g. Tugas, Ulangan Harian, UTS, UAS).</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSeedDefaultCategories}
                  disabled={isSavingCat}
                  className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded font-medium text-xs shadow-sm transition"
                >
                  ✨ Quick Add Standard Categories
                </button>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="px-2.5 py-1.5 bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 rounded font-medium text-xs transition"
                >
                  + Custom Category
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Tugas 1 or Ulangan Harian"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium text-slate-700">Category *</label>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold"
                >
                  + New Category
                </button>
              </div>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:ring-1 focus:ring-indigo-500"
              >
                {categoryList.length === 0 ? (
                  <option value={0}>-- No Category (Click + New Category) --</option>
                ) : (
                  categoryList.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name} ({cat.weight}%)
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">KKM (Passing Score)</label>
              <input
                type="number"
                step="any"
                value={passingScore}
                onChange={(e) => setPassingScore(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Max Score</label>
              <input
                type="number"
                step="any"
                value={maxScore}
                onChange={(e) => setMaxScore(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                TP (Tujuan Pembelajaran) {kind === 'DAILY_EXAM' && <span className="text-rose-600">*</span>}
              </label>
              <select
                value={tpId ?? ''}
                onChange={(e) => setTpId(e.target.value ? Number(e.target.value) : null)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="">-- Tanpa TP --</option>
                {tps.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.code} [{tp.element}] — {tp.description} (KKTP {tp.kktp})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jenis</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'TASK' | 'DAILY_EXAM')}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="TASK">Tugas / Formatif</option>
                <option value="DAILY_EXAM">Ulangan Harian</option>
              </select>
            </div>
          </div>

          {kind === 'DAILY_EXAM' && tpId === null && (
            <div className="mt-2.5 p-2 bg-amber-50 border border-amber-200 text-amber-800 text-[11px] rounded">
              ⚠️ Ulangan Harian wajib memilih Tujuan Pembelajaran (TP).
            </div>
          )}

          {existingDailyExam && (
            <div className="mt-2.5 p-2 bg-rose-50 border border-rose-200 text-rose-800 text-[11px] rounded">
              ⚠️ TP ini sudah memiliki Ulangan Harian di kelas ini (<strong>{existingDailyExam.title}</strong>). Pilih jenis <em>Tugas / Formatif</em> atau pilih TP lain.
            </div>
          )}

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 text-xs text-slate-600 hover:bg-slate-200 rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading || categoryList.length === 0}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs rounded transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? 'Saving...' : editingId !== null ? 'Update Column' : 'Save Column'}
            </button>
          </div>
        </form>
      )}

      {/* List of current columns */}
      <div className="mt-4 flex flex-wrap gap-2">
        {assessments.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No assessment columns configured.</p>
        ) : (
          assessments.map((asm, idx) => (
            <div
              key={asm.id}
              className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-lg text-xs"
            >
              <div className="font-semibold text-slate-800">{asm.title}</div>
              {asm.tpCode && (
                <span
                  className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-100 text-indigo-700 border border-indigo-200"
                  title={asm.tpDescription ?? asm.tpCode}
                >
                  {asm.tpCode}
                </span>
              )}
              {asm.kind === 'DAILY_EXAM' && (
                <span
                  className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-rose-100 text-rose-700 border border-rose-200"
                  title="Ulangan Harian"
                >
                  UH
                </span>
              )}
              <div className="text-[11px] text-slate-500">
                ({asm.category_name || 'Category'} • KKM: {asm.passing_score} / Max: {asm.max_score})
              </div>
              {!isArchived && (
                <div className="flex items-center gap-1 ml-2">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, 'left')}
                    className="p-0.5 text-slate-500 hover:text-slate-800 disabled:opacity-30"
                    title="Move Left"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    disabled={idx === assessments.length - 1}
                    onClick={() => handleMove(idx, 'right')}
                    className="p-0.5 text-slate-500 hover:text-slate-800 disabled:opacity-30"
                    title="Move Right"
                  >
                    ▶
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(asm.id);
                      setTitle(asm.title);
                      setCategoryId(asm.category_id);
                      setPassingScore(asm.passing_score);
                      setMaxScore(asm.max_score);
                      setTpId(asm.tpId ?? null);
                      setKind(asm.kind ?? 'TASK');
                      setErrorMsg(null);
                      setIsAdding(false);
                    }}
                    className="text-indigo-600 hover:text-indigo-800 ml-1 font-medium"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(asm.id)}
                    className="text-red-500 hover:text-red-700 ml-1"
                    title="Delete"
                  >
                    🗑
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Categories Management Modal */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-xl">🏷️</span>
                <h3 className="text-base font-bold text-slate-900">Assessment Categories</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCategoryModalOpen(false);
                  setCatError(null);
                }}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ×
              </button>
            </div>

            {catError && (
              <div className="mt-3 p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg">
                ⚠️ {catError}
              </div>
            )}

            {/* Existing Categories List */}
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                Current Categories ({categoryList.length})
              </h4>
              {categoryList.length === 0 ? (
                <div className="p-4 bg-slate-50 rounded-xl text-center border border-dashed border-slate-200">
                  <p className="text-xs text-slate-500">No categories created yet.</p>
                  <button
                    type="button"
                    onClick={handleSeedDefaultCategories}
                    disabled={isSavingCat}
                    className="mt-2.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium shadow-sm transition"
                  >
                    ✨ Add Standard Categories (Tugas, Ulangan, UTS, UAS)
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {categoryList.map((cat) => (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800">{cat.name}</span>
                        <span className="text-slate-400 font-mono text-[11px]">({cat.weight}%)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="text-red-500 hover:text-red-700 text-xs px-2 py-0.5 rounded hover:bg-red-50 transition"
                        title="Delete category"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Form to Add New Category */}
            <form onSubmit={handleCreateCategory} className="mt-5 pt-4 border-t border-slate-100">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
                + Add New Category
              </h4>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Name *</label>
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="e.g. Tugas or Praktik"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Weight (%) *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={newCatWeight}
                    onChange={(e) => setNewCatWeight(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                {categoryList.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSeedDefaultCategories}
                    disabled={isSavingCat}
                    className="text-[11px] text-slate-500 hover:text-indigo-600 font-medium"
                  >
                    ✨ Add Standard Defaults
                  </button>
                )}
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCategoryModalOpen(false);
                      setCatError(null);
                    }}
                    className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg transition"
                  >
                    Done
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCat}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs rounded-lg shadow-sm transition disabled:opacity-50"
                  >
                    {isSavingCat ? 'Adding...' : 'Add Category'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
