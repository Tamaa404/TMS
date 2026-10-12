import React, { useState, useCallback, useRef, useEffect } from 'react';
import { ScoreCell, type ScoreData } from './ScoreCell';
import { exportClassroomGradesToCsv } from '../lib/exportCsv';

export interface StudentRow {
  id: number;
  nis: string;
  name: string;
  attendance_number: number;
}

export interface AssessmentCol {
  id: number;
  title: string;
  category_name?: string;
  passing_score: number;
  max_score: number;
  order_index: number;
}

export interface GradeLedgerProps {
  classroomId: number;
  classroomName: string;
  subject: string;
  isArchived: boolean;
  students: StudentRow[];
  assessments: AssessmentCol[];
  initialScores: Record<string, ScoreData>; // key: `${studentId}_${assessmentId}`
}

export const GradeLedger: React.FC<GradeLedgerProps> = ({
  classroomId,
  classroomName,
  subject,
  isArchived,
  students,
  assessments,
  initialScores,
}) => {
  const [scores, setScores] = useState<Record<string, ScoreData>>(initialScores);
  const [focusedCoord, setFocusedCoord] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [editingCoord, setEditingCoord] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);
  const [canScrollRight, setCanScrollRight] = useState<boolean>(false);
  const [isMobile, setIsMobile] = useState<boolean>(false);

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const topScrollRef = useRef<HTMLDivElement>(null);

  const numRows = students.length;
  const numCols = assessments.length;

  useEffect(() => {
    const updateMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    updateMobile();
    window.addEventListener('resize', updateMobile);
    return () => window.removeEventListener('resize', updateMobile);
  }, []);

  const checkScroll = useCallback(() => {
    if (!tableContainerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = tableContainerRef.current;
    setCanScrollLeft(scrollLeft > 2);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 2);
  }, []);

  useEffect(() => {
    checkScroll();
    const el = tableContainerRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll);
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [checkScroll, assessments.length]);

  const handleTableScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (topScrollRef.current && topScrollRef.current.scrollLeft !== e.currentTarget.scrollLeft) {
      topScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
    checkScroll();
  };

  const handleTopScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (tableContainerRef.current && tableContainerRef.current.scrollLeft !== e.currentTarget.scrollLeft) {
      tableContainerRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handleScrollBy = (amount: number) => {
    tableContainerRef.current?.scrollBy({ left: amount, behavior: 'smooth' });
  };

  const handleScrollToStart = () => {
    tableContainerRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };

  // Ensure focused cell is not hidden under frozen columns
  useEffect(() => {
    if (!focusedCoord || !tableContainerRef.current) return;
    const { colIdx } = focusedCoord;
    const container = tableContainerRef.current;
    // On mobile (< 768px): No (40px) + Name (144px) = 184px
    // On desktop (>= 768px): No (56px) + NIS (112px) + Name (256px) = 424px
    const FROZEN_WIDTH = isMobile ? 184 : 424;
    const COL_WIDTH = 144;
    const cellLeft = FROZEN_WIDTH + colIdx * COL_WIDTH;
    const cellRight = cellLeft + COL_WIDTH;

    if (cellLeft < container.scrollLeft + FROZEN_WIDTH) {
      container.scrollTo({ left: Math.max(0, cellLeft - FROZEN_WIDTH), behavior: 'smooth' });
    } else if (cellRight > container.scrollLeft + container.clientWidth) {
      container.scrollTo({ left: cellRight - container.clientWidth, behavior: 'smooth' });
    }
  }, [focusedCoord, isMobile]);

  const navigate = useCallback((dir: 'up' | 'down' | 'left' | 'right') => {
    setFocusedCoord((prev) => {
      if (!prev) return { rowIdx: 0, colIdx: 0 };
      let { rowIdx, colIdx } = prev;
      if (dir === 'up') rowIdx = Math.max(0, rowIdx - 1);
      if (dir === 'down') rowIdx = Math.min(numRows - 1, rowIdx + 1);
      if (dir === 'left') colIdx = Math.max(0, colIdx - 1);
      if (dir === 'right') colIdx = Math.min(numCols - 1, colIdx + 1);
      return { rowIdx, colIdx };
    });
  }, [numRows, numCols]);

  const handleScoreCommit = async (
    studentId: number,
    assessmentId: number,
    rawScore: number,
    moveNext?: 'down' | 'right'
  ) => {
    if (isArchived) {
      setGlobalError('This semester is archived and cannot be edited.');
      return;
    }

    const key = `${studentId}_${assessmentId}`;
    const previousScore = scores[key];

    // Optimistic update
    const targetAssessment = assessments.find((a) => a.id === assessmentId);
    const passingScore = targetAssessment?.passing_score ?? 75.0;
    const isRemedial = rawScore < passingScore;

    setScores((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        raw_score: rawScore,
        final_score: rawScore,
        is_remedial: isRemedial,
      },
    }));
    setEditingCoord(null);

    try {
      const res = await fetch('/api/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assessment_id: assessmentId,
          student_id: studentId,
          raw_score: rawScore,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to save score');
      }

      const saved = await res.json();
      setScores((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          id: saved.id,
          raw_score: saved.raw_score,
          final_score: saved.final_score,
          is_remedial: saved.is_remedial,
        },
      }));
      setGlobalError(null);

      // Keyboard flow navigation on commit
      if (moveNext) {
        navigate(moveNext);
      }
    } catch (err: any) {
      // Revert optimistic update on failure
      setScores((prev) => {
        const next = { ...prev };
        if (previousScore) next[key] = previousScore;
        else delete next[key];
        return next;
      });
      setGlobalError(err?.message ?? 'Failed to persist score to server');
    }
  };

  const handleRemedialSubmit = async (scoreId: number, remedialScore: number) => {
    if (isArchived) {
      setGlobalError('This semester is archived and cannot be edited.');
      return;
    }

    try {
      const res = await fetch(`/api/scores/${scoreId}/remedial`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remedial_score: remedialScore }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update remedial score');
      }

      const updated = await res.json();
      setScores((prev) => {
        const next = { ...prev };
        for (const k in next) {
          if (next[k]?.id === scoreId) {
            next[k] = {
              ...next[k],
              remedial_score: updated.remedial_score,
              final_score: updated.final_score,
            };
            break;
          }
        }
        return next;
      });
      setGlobalError(null);
    } catch (e: any) {
      setGlobalError(e?.message ?? 'Failed to save remedial score');
    }
  };

  const handleExportCsv = () => {
    exportClassroomGradesToCsv({
      classroomId,
      classroomName,
      subject,
      students,
      assessments,
      scores,
    });
  };

  return (
    <div className="w-full flex flex-col bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      {/* Ledger Header */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/50">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">{classroomName}</h2>
          <p className="text-sm text-slate-500 font-medium">Subject: {subject} • {students.length} Students</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Export CSV / Excel Button */}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={students.length === 0}
            className="px-3 py-1.5 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-semibold text-xs border border-slate-300 rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            title="Export grade ledger to CSV (UTF-8 BOM, Excel compatible)"
          >
            <span>📥</span>
            <span>Export CSV</span>
          </button>

          {/* Legend / Status indicators */}
          <div className="flex items-center space-x-3 text-xs text-slate-600">
            <div className="flex items-center space-x-1.5">
              <span className="w-3 h-3 rounded bg-white border border-slate-300" />
              <span>Passed</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <span className="w-3 h-3 rounded bg-yellow-100 border border-yellow-300" />
              <span>Remedial Required</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <span className="w-3 h-3 rounded bg-amber-200 border border-amber-400" />
              <span>Remedial Resolved</span>
            </div>
          </div>
        </div>
      </div>

      {globalError && (
        <div className="px-6 py-2 bg-red-50 border-b border-red-200 text-red-700 text-sm flex items-center justify-between">
          <span>⚠️ {globalError}</span>
          <button onClick={() => setGlobalError(null)} className="text-red-600 hover:text-red-800 font-bold ml-2">×</button>
        </div>
      )}

      {/* Grid Table */}
      {students.length === 0 ? (
        <div className="p-12 text-center text-slate-500">
          <p className="text-base font-medium">No students enrolled in this classroom yet.</p>
          <p className="text-sm mt-1">Import your class roster using the TSV paste tool above.</p>
        </div>
      ) : assessments.length === 0 ? (
        <div className="p-12 text-center text-slate-500">
          <p className="text-base font-medium">No assessments added to this classroom yet.</p>
          <p className="text-sm mt-1">Add an assessment column using the Column Manager to begin grading.</p>
        </div>
      ) : (
        <>
          {/* Sideway Navigation Toolbar */}
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 font-medium text-slate-700">
                <span>Assessments:</span>
                <span className="bg-indigo-50 text-indigo-700 font-bold px-2 py-0.5 rounded-full border border-indigo-200/60">
                  {assessments.length} Columns
                </span>
              </div>
              {canScrollLeft && (
                <button
                  type="button"
                  onClick={handleScrollToStart}
                  className="text-indigo-600 hover:text-indigo-800 font-semibold underline transition ml-1 flex items-center gap-1"
                  title="Scroll back to first assessment column"
                >
                  <span>⏮</span>
                  <span>Back to {assessments[0]?.title || 'Tugas 1'}</span>
                </button>
              )}
            </div>

            {/* Quick sideways navigation buttons */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 font-medium">Sideway Scroll:</span>
              <button
                type="button"
                onClick={() => handleScrollBy(-220)}
                disabled={!canScrollLeft}
                className={`px-3 py-1 rounded-md border flex items-center gap-1.5 font-medium transition text-xs shadow-xs ${
                  canScrollLeft
                    ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 cursor-pointer'
                    : 'bg-slate-100/80 text-slate-400 border-slate-200 cursor-not-allowed opacity-60'
                }`}
                title="Scroll table left"
              >
                <span>◀</span>
                <span>Left</span>
              </button>
              <button
                type="button"
                onClick={() => handleScrollBy(220)}
                disabled={!canScrollRight}
                className={`px-3 py-1 rounded-md border flex items-center gap-1.5 font-medium transition text-xs shadow-xs ${
                  canScrollRight
                    ? 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300 cursor-pointer'
                    : 'bg-slate-100/80 text-slate-400 border-slate-200 cursor-not-allowed opacity-60'
                }`}
                title="Scroll table right"
              >
                <span>Right</span>
                <span>▶</span>
              </button>
            </div>
          </div>

          {/* Synchronized Top Horizontal Scrollbar */}
          <div
            ref={topScrollRef}
            onScroll={handleTopScroll}
            className="w-full overflow-x-auto overflow-y-hidden border-b border-slate-200 bg-slate-50/80"
            style={{ height: '14px' }}
            title="Drag to scroll assessments sideways"
          >
            <div style={{ width: `${(isMobile ? 184 : 424) + assessments.length * 144}px`, height: '1px' }} />
          </div>

          {/* Main Table Container */}
          <div
            ref={tableContainerRef}
            onScroll={handleTableScroll}
            className="overflow-x-auto max-h-[70vh]"
          >
            <table className="min-w-full w-max border-separate border-spacing-0 text-left">
              <thead>
                <tr className="bg-slate-100 text-xs text-slate-700 sticky top-0 z-20">
                  <th className="py-2.5 px-2 font-semibold w-10 md:w-14 min-w-[2.5rem] md:min-w-[3.5rem] max-w-[2.5rem] md:max-w-[3.5rem] border-r border-b border-slate-300 bg-slate-100 sticky left-0 z-30 text-center">
                    No
                  </th>
                  <th className="hidden md:table-cell py-2.5 px-3 font-semibold w-28 min-w-[7rem] max-w-[7rem] border-r border-b border-slate-300 bg-slate-100 sticky left-[3.5rem] z-30">
                    NIS
                  </th>
                  <th className="py-2.5 px-3 md:px-4 font-semibold w-36 md:w-64 min-w-[9rem] md:min-w-[16rem] max-w-[9rem] md:max-w-[16rem] border-r-2 border-b border-slate-300 bg-slate-100 sticky left-[2.5rem] md:left-[10.5rem] z-30 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.08)]">
                    Student Name
                  </th>
                  {assessments.map((asm) => (
                    <th
                      key={asm.id}
                      className="py-2.5 px-3 font-semibold w-36 min-w-[9rem] max-w-[9rem] border-r border-b border-slate-300 text-center bg-slate-100 sticky top-0 z-20"
                    >
                      <div className="font-bold text-slate-900 text-sm tracking-tight truncate" title={asm.title}>
                        {asm.title}
                      </div>
                      <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                        KKM: <span className="font-semibold text-slate-700">{asm.passing_score}</span> • Max: {asm.max_score}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map((student, rIdx) => (
                  <tr key={student.id} className="group hover:bg-slate-50/80 transition-colors">
                    <td className="py-2 px-2 text-xs font-mono text-slate-600 border-r border-b border-slate-200 bg-white group-hover:bg-slate-50 sticky left-0 z-10 text-center w-10 md:w-14 min-w-[2.5rem] md:min-w-[3.5rem] max-w-[2.5rem] md:max-w-[3.5rem]">
                      {student.attendance_number}
                    </td>
                    <td className="hidden md:table-cell py-2 px-3 text-xs font-mono text-slate-600 border-r border-b border-slate-200 bg-white group-hover:bg-slate-50 sticky left-[3.5rem] z-10 w-28 min-w-[7rem] max-w-[7rem]">
                      {student.nis}
                    </td>
                    <td
                      className="py-2 px-3 md:px-4 text-xs md:text-sm font-medium text-slate-900 border-r-2 border-b border-slate-300 bg-white group-hover:bg-slate-50 sticky left-[2.5rem] md:left-[10.5rem] z-10 truncate w-36 md:w-64 min-w-[9rem] md:min-w-[16rem] max-w-[9rem] md:max-w-[16rem] shadow-[4px_0_8px_-2px_rgba(0,0,0,0.08)]"
                      title={student.name}
                    >
                      {student.name}
                    </td>
                    {assessments.map((asm, cIdx) => {
                      const key = `${student.id}_${asm.id}`;
                      const score = scores[key];
                      const isFocused = focusedCoord?.rowIdx === rIdx && focusedCoord?.colIdx === cIdx;
                      const isEditing = editingCoord?.rowIdx === rIdx && editingCoord?.colIdx === cIdx;

                      return (
                        <td key={asm.id} className="p-0 w-36 min-w-[9rem] max-w-[9rem]">
                          <ScoreCell
                            studentId={student.id}
                            assessmentId={asm.id}
                            maxScore={asm.max_score}
                            passingScore={asm.passing_score}
                            score={score}
                            isFocused={isFocused}
                            isEditing={isEditing}
                            isArchived={isArchived}
                            onFocus={() => {
                              setFocusedCoord({ rowIdx: rIdx, colIdx: cIdx });
                            }}
                            onStartEdit={() => {
                              setEditingCoord({ rowIdx: rIdx, colIdx: cIdx });
                            }}
                            onCommit={(rawScore, moveNext) =>
                              handleScoreCommit(student.id, asm.id, rawScore, moveNext)
                            }
                            onRemedialSubmit={handleRemedialSubmit}
                            onCancel={() => setEditingCoord(null)}
                            onNavigate={navigate}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
