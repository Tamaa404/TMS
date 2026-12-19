import React, { useState } from 'react';
import { GRADE_LEVELS, GRADE_ROMAN } from '../lib/tp';

export interface SemesterOption {
  id: number;
  name: string;
  academicYearName: string;
  isActive: boolean;
}

export interface TeacherOption {
  id: string;
  username: string;
  displayName: string | null;
  role: 'ADMIN' | 'TEACHER';
  isActive: boolean;
}

export interface ClassroomItem {
  id: number;
  semester_id: number;
  name: string;
  subject: string;
  grade_level: number;
  teacher_id: string | null;
  studentCount: number;
}

interface AdminClassroomsManagerProps {
  semesters: SemesterOption[];
  selectedSemesterId: number | null;
  isArchived: boolean;
  initialClassrooms: ClassroomItem[];
  teachers: TeacherOption[];
}

export const AdminClassroomsManager: React.FC<AdminClassroomsManagerProps> = ({
  semesters,
  selectedSemesterId,
  isArchived,
  initialClassrooms,
  teachers,
}) => {
  const [classroomList, setClassroomList] = useState<ClassroomItem[]>(initialClassrooms);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [reassigningId, setReassigningId] = useState<number | null>(null);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSubject, setNewSubject] = useState('Informatika');
  const [newGradeLevel, setNewGradeLevel] = useState<number>(8);
  const [newTeacherId, setNewTeacherId] = useState<string>('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<ClassroomItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editGradeLevel, setEditGradeLevel] = useState<number>(8);
  const [editTeacherId, setEditTeacherId] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  const teacherMap = new Map(teachers.map((t) => [t.id, t]));

  const handleSemesterChange = (semId: string) => {
    window.location.href = `/admin/classrooms?semesterId=${encodeURIComponent(semId)}`;
  };

  const handleQuickReassign = async (cls: ClassroomItem, teacherId: string) => {
    setBanner(null);
    setReassigningId(cls.id);
    try {
      const res = await fetch(`/api/classrooms/${cls.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherId: teacherId || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to reassign teacher');
      }
      setClassroomList((prev) =>
        prev.map((c) => (c.id === cls.id ? { ...c, teacher_id: data.teacher_id } : c)),
      );
      const t = data.teacher_id ? teacherMap.get(data.teacher_id) : null;
      setBanner({
        type: 'success',
        text: `Updated teacher for ${cls.name} to ${t ? t.displayName || t.username : 'Unassigned'}.`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Failed to reassign teacher' });
    } finally {
      setReassigningId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSemesterId) return;
    setCreateError(null);
    setBanner(null);
    setCreateBusy(true);

    try {
      const res = await fetch('/api/classrooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          semesterId: selectedSemesterId,
          name: newName.trim(),
          subject: newSubject.trim() || 'Informatika',
          gradeLevel: newGradeLevel,
          teacherId: newTeacherId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to create classroom');
      }
      setClassroomList((prev) => [
        ...prev,
        {
          id: data.id,
          semester_id: data.semester_id,
          name: data.name,
          subject: data.subject,
          grade_level: data.grade_level,
          teacher_id: data.teacher_id ?? null,
          studentCount: 0,
        },
      ]);
      setShowCreate(false);
      setNewName('');
      setNewSubject('Informatika');
      setNewGradeLevel(8);
      setNewTeacherId('');
      setBanner({ type: 'success', text: `Created classroom "${data.name}".` });
    } catch (err: any) {
      setCreateError(err?.message ?? 'Failed to create classroom');
    } finally {
      setCreateBusy(false);
    }
  };

  const openEdit = (cls: ClassroomItem) => {
    setEditing(cls);
    setEditName(cls.name);
    setEditSubject(cls.subject);
    setEditGradeLevel(cls.grade_level);
    setEditTeacherId(cls.teacher_id ?? '');
    setEditError(null);
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError(null);
    setBanner(null);
    setEditBusy(true);

    try {
      const res = await fetch(`/api/classrooms/${editing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          subject: editSubject.trim(),
          gradeLevel: editGradeLevel,
          teacherId: editTeacherId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update classroom');
      }
      setClassroomList((prev) =>
        prev.map((c) =>
          c.id === editing.id
            ? {
                ...c,
                name: data.name,
                subject: data.subject,
                grade_level: data.grade_level,
                teacher_id: data.teacher_id ?? null,
              }
            : c,
        ),
      );
      setEditing(null);
      setBanner({ type: 'success', text: `Saved changes for classroom "${data.name}".` });
    } catch (err: any) {
      setEditError(err?.message ?? 'Failed to update classroom');
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">Semester:</label>
          <select
            value={selectedSemesterId ?? ''}
            onChange={(e) => handleSemesterChange(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {semesters.length === 0 && <option value="">No semesters available</option>}
            {semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.academicYearName} • {s.name} {s.isActive ? '(Active)' : '(Archived)'}
              </option>
            ))}
          </select>
        </div>

        {selectedSemesterId && !isArchived && (
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreate(true);
            }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-lg shadow-sm transition"
          >
            + New Classroom
          </button>
        )}
      </div>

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

      {/* Grouped by Grade Level: VII, VIII, IX */}
      <div className="space-y-8">
        {GRADE_LEVELS.map((grade) => {
          const items = classroomList
            .filter((c) => c.grade_level === grade)
            .sort((a, b) => a.name.localeCompare(b.name));

          return (
            <section key={grade} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <span className="px-2.5 py-0.5 text-xs font-extrabold rounded-md bg-indigo-100 text-indigo-800">
                    {GRADE_ROMAN[grade]}
                  </span>
                  <span>Kelas {GRADE_ROMAN[grade]} (Grade {grade})</span>
                </h2>
                <span className="text-xs text-slate-500 font-medium">{items.length} classes</span>
              </div>

              {items.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                  No classrooms assigned to Grade {GRADE_ROMAN[grade]} in this semester.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {items.map((cls) => {
                    const assignedTeacher = cls.teacher_id ? teacherMap.get(cls.teacher_id) : null;
                    return (
                      <div
                        key={cls.id}
                        className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="px-2 py-0.5 text-xs font-semibold rounded bg-slate-100 text-slate-700">
                              {cls.subject}
                            </span>
                            <span className="text-xs text-slate-500 font-mono">
                              {cls.studentCount} students
                            </span>
                          </div>
                          <h3 className="text-lg font-bold text-slate-900 mt-2">{cls.name}</h3>

                          <div className="mt-3">
                            {assignedTeacher ? (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                👤 {assignedTeacher.displayName || assignedTeacher.username}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                Belum ada guru
                              </span>
                            )}
                          </div>
                        </div>

                        {!isArchived && (
                          <div className="space-y-2 pt-3 border-t border-slate-100">
                            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                              Assign Teacher
                            </label>
                            <select
                              value={cls.teacher_id ?? ''}
                              disabled={reassigningId === cls.id}
                              onChange={(e) => handleQuickReassign(cls, e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50 outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                            >
                              <option value="">— Unassigned —</option>
                              {teachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.displayName || t.username} ({t.role})
                                  {!t.isActive ? ' [Inactive]' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-semibold">
                          <div className="flex items-center gap-3">
                            <a href={`/classrooms/${cls.id}`} className="text-indigo-600 hover:underline">
                              Ledger
                            </a>
                            <a href={`/classrooms/${cls.id}/roster`} className="text-slate-600 hover:underline">
                              Roster
                            </a>
                          </div>
                          {!isArchived && (
                            <button
                              type="button"
                              onClick={() => openEdit(cls)}
                              className="text-slate-600 hover:text-indigo-600"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Create Classroom Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">New Classroom</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold"
              >
                ×
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Classroom Name *</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. 7A or 8.1"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Grade Level *</label>
                <select
                  value={newGradeLevel}
                  onChange={(e) => setNewGradeLevel(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value={7}>VII (7)</option>
                  <option value={8}>VIII (8)</option>
                  <option value={9}>IX (9)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Teacher</label>
              <select
                value={newTeacherId}
                onChange={(e) => setNewTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">— Unassigned —</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName || t.username} ({t.role})
                  </option>
                ))}
              </select>
            </div>

            {createError && (
              <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
                {createError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createBusy}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg"
              >
                {createBusy ? 'Creating...' : 'Create Classroom'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Classroom Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleEdit}
            className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">Edit Classroom</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold"
              >
                ×
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Classroom Name *</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Grade Level *</label>
                <select
                  value={editGradeLevel}
                  onChange={(e) => setEditGradeLevel(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value={7}>VII (7)</option>
                  <option value={8}>VIII (8)</option>
                  <option value={9}>IX (9)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject *</label>
                <input
                  type="text"
                  required
                  value={editSubject}
                  onChange={(e) => setEditSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Teacher</label>
              <select
                value={editTeacherId}
                onChange={(e) => setEditTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">— Unassigned —</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName || t.username} ({t.role})
                  </option>
                ))}
              </select>
            </div>

            {editError && (
              <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
                {editError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg"
              >
                {editBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
