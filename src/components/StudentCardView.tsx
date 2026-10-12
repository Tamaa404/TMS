import React, { useState, useMemo } from 'react';

export interface StudentItem {
  id: number;
  nis: string;
  name: string;
  attendance_number: number;
}

export interface AssessmentItem {
  id: number;
  title: string;
  category_name?: string;
  passing_score: number;
  max_score: number;
  order_index: number;
}

export interface StudentScoreMap {
  [studentId_assessmentId: string]: {
    id?: number;
    raw_score: number | null;
    remedial_score: number | null;
    final_score: number | null;
    is_remedial: boolean;
  };
}

export interface StudentCardViewProps {
  classroom: {
    id: number;
    name: string;
    subject: string;
    academic_year_name: string;
    semester_name: string;
    semester_is_active: boolean;
  };
  students: StudentItem[];
  assessments: AssessmentItem[];
  scores: StudentScoreMap;
}

export const StudentCardView: React.FC<StudentCardViewProps> = ({
  classroom,
  students,
  assessments,
  scores,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedStudentIds, setExpandedStudentIds] = useState<Set<number>>(new Set());

  // Filter students based on Name, NIS, or Absen number
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;

    return students.filter((s) => {
      const matchName = s.name.toLowerCase().includes(q);
      const matchNis = s.nis.toLowerCase().includes(q);
      const matchAbsen =
        String(s.attendance_number) === q ||
        `#${s.attendance_number}` === q ||
        String(s.attendance_number).padStart(2, '0') === q;
      return matchName || matchNis || matchAbsen;
    });
  }, [students, searchQuery]);

  const toggleStudent = (studentId: number) => {
    setExpandedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    setExpandedStudentIds(new Set(filteredStudents.map((s) => s.id)));
  };

  const handleCollapseAll = () => {
    setExpandedStudentIds(new Set());
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-6">
      {/* Classroom Hero Card */}
      <div className="bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-900 rounded-2xl p-6 text-white shadow-lg relative overflow-hidden">
        <div className="absolute top-0 right-0 -mt-4 -mr-4 w-36 h-36 bg-white/5 rounded-full blur-2xl pointer-events-none" />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="px-3 py-1 bg-white/15 backdrop-blur-md text-white text-xs font-semibold rounded-full border border-white/20">
              {classroom.subject}
            </span>
            <span className="text-xs text-indigo-200 font-medium">
              {classroom.academic_year_name} • Semester {classroom.semester_name}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {classroom.name}
          </h1>
          <p className="text-xs sm:text-sm text-indigo-200 mt-1.5 flex items-center gap-3">
            <span>👥 {students.length} Siswa</span>
            <span>•</span>
            <span>📝 {assessments.length} Penilaian</span>
            <span>•</span>
            <span className="text-emerald-300 font-medium">👁️ Read-Only</span>
          </p>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 p-4 space-y-3">
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari berdasarkan Nama Siswa, NIS, atau No. Absen..."
            className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-lg outline-none transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Hapus pencarian"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
          <span>
            Menampilkan <strong className="text-slate-800">{filteredStudents.length}</strong> dari {students.length} siswa
          </span>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleExpandAll}
              className="text-indigo-600 hover:text-indigo-800 font-medium underline cursor-pointer"
            >
              Buka Semua
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={handleCollapseAll}
              className="text-slate-600 hover:text-slate-800 font-medium underline cursor-pointer"
            >
              Tutup Semua
            </button>
          </div>
        </div>
      </div>

      {/* Student List */}
      {filteredStudents.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500">
          <p className="text-base font-semibold text-slate-700">Tidak ada siswa yang sesuai</p>
          <p className="text-xs text-slate-400 mt-1">Coba gunakan kata kunci pencarian yang lain.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredStudents.map((student) => {
            const isExpanded = expandedStudentIds.has(student.id);

            // Compute student summary statistics
            let gradedCount = 0;
            let remedialPendingCount = 0;
            let remedialResolvedCount = 0;

            for (const asm of assessments) {
              const score = scores[`${student.id}_${asm.id}`];
              if (score && score.raw_score !== null) {
                gradedCount++;
                if (score.is_remedial) {
                  if (score.remedial_score !== null) {
                    remedialResolvedCount++;
                  } else {
                    remedialPendingCount++;
                  }
                }
              }
            }

            return (
              <div
                key={student.id}
                className={`bg-white rounded-xl border transition shadow-xs overflow-hidden ${
                  isExpanded ? 'border-indigo-300 ring-2 ring-indigo-50/50' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Student Card Summary Header (Tappable) */}
                <button
                  type="button"
                  onClick={() => toggleStudent(student.id)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-3 cursor-pointer select-none transition bg-white hover:bg-slate-50/80"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-mono font-bold text-xs flex items-center justify-center shrink-0">
                      {String(student.attendance_number).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                          {student.name}
                        </h2>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-500">
                        <span className="font-mono text-slate-400">NIS: {student.nis}</span>
                        <span>•</span>
                        <span>{gradedCount}/{assessments.length} Dinilai</span>
                        {remedialPendingCount > 0 && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-yellow-100 text-yellow-800 border border-yellow-200">
                            ⚠️ {remedialPendingCount} Remedial
                          </span>
                        )}
                        {remedialPendingCount === 0 && remedialResolvedCount > 0 && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-100 text-amber-800 border border-amber-200">
                            ✓ {remedialResolvedCount} Remidi Selesai
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expand / Collapse Chevron */}
                  <div className="shrink-0 text-slate-400 pl-2">
                    <svg
                      className={`w-5 h-5 transition-transform duration-200 ${isExpanded ? 'rotate-180 text-indigo-600' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                {/* Expanded Vertical Checklist of Assignments */}
                {isExpanded && (
                  <div className="px-5 pb-5 pt-2 border-t border-slate-100 bg-slate-50/40">
                    {assessments.length === 0 ? (
                      <p className="text-xs text-slate-400 py-3 text-center">Belum ada tugas atau penilaian di kelas ini.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {assessments.map((asm) => {
                          const key = `${student.id}_${asm.id}`;
                          const score = scores[key];

                          const hasScore = score && score.raw_score !== null;
                          const isRemedial = score?.is_remedial ?? false;
                          const hasRemedialScore = score?.remedial_score !== null && score?.remedial_score !== undefined;

                          return (
                            <div key={asm.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                                    {asm.title}
                                  </span>
                                  {asm.category_name && (
                                    <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-200 text-slate-700">
                                      {asm.category_name}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  KKM: <span className="font-semibold text-slate-700">{asm.passing_score}</span> • Max: {asm.max_score}
                                </div>
                              </div>

                              {/* Score Details & Status Tag */}
                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                {hasScore ? (
                                  <div className="flex items-center gap-3">
                                    <div className="text-right">
                                      <div className="text-sm font-bold font-mono text-slate-900">
                                        Nilai: {score.final_score !== null ? score.final_score : score.raw_score}
                                      </div>
                                      {isRemedial && (
                                        <div className="text-[10px] text-slate-500 font-mono">
                                          Asli: {score.raw_score} {hasRemedialScore ? `| Remidi: ${score.remedial_score}` : ''}
                                        </div>
                                      )}
                                    </div>

                                    {/* Status Pill */}
                                    {isRemedial ? (
                                      hasRemedialScore ? (
                                        <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-amber-100 text-amber-900 border border-amber-300">
                                          Remedial Selesai
                                        </span>
                                      ) : (
                                        <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-yellow-100 text-yellow-900 border border-yellow-300 animate-pulse">
                                          Perlu Remedial
                                        </span>
                                      )
                                    ) : (
                                      <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        Lulus
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="px-2.5 py-1 text-xs font-medium rounded-lg bg-slate-100 text-slate-400 border border-slate-200">
                                    Belum Ada Nilai
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
