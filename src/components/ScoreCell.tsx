import React, { useState, useEffect, useRef } from 'react';

export interface ScoreData {
  id?: number;
  raw_score: number | null;
  remedial_score: number | null;
  final_score: number | null;
  is_remedial: boolean;
}

export interface ScoreCellProps {
  studentId: number;
  assessmentId: number;
  maxScore: number;
  passingScore: number;
  score?: ScoreData;
  isFocused: boolean;
  isEditing: boolean;
  isArchived: boolean;
  onFocus: () => void;
  onStartEdit: () => void;
  onCommit: (rawScore: number, moveNext?: 'down' | 'right') => Promise<void>;
  onRemedialSubmit?: (scoreId: number, remedialScore: number) => Promise<void>;
  onCancel: () => void;
  onNavigate: (dir: 'up' | 'down' | 'left' | 'right') => void;
}

export const ScoreCell: React.FC<ScoreCellProps> = ({
  studentId,
  assessmentId,
  maxScore,
  passingScore,
  score,
  isFocused,
  isEditing,
  isArchived,
  onFocus,
  onStartEdit,
  onCommit,
  onRemedialSubmit,
  onCancel,
  onNavigate,
}) => {
  const [inputValue, setInputValue] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showRemedialInput, setShowRemedialInput] = useState<boolean>(false);
  const [remedialValue, setRemedialValue] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);
  const remedialInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing) {
      setInputValue(score?.raw_score !== null && score?.raw_score !== undefined ? String(score.raw_score) : '');
      setErrorMsg(null);
      setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 10);
    }
  }, [isEditing, score?.raw_score]);

  useEffect(() => {
    if (showRemedialInput) {
      setRemedialValue(score?.remedial_score !== null && score?.remedial_score !== undefined ? String(score.remedial_score) : '');
      setTimeout(() => remedialInputRef.current?.focus({ preventScroll: true }), 10);
    }
  }, [showRemedialInput, score?.remedial_score]);

  const validateAndCommit = async (moveNext?: 'down' | 'right') => {
    const trimmed = inputValue.trim();
    if (trimmed === '') {
      // Req 8.6: If teacher commits an empty value, leave existing raw_score unchanged
      onCancel();
      if (moveNext) onNavigate(moveNext);
      return;
    }

    const val = Number(trimmed);
    if (isNaN(val) || val < 0 || val > maxScore) {
      setErrorMsg(`Score must be 0–${maxScore}`);
      return;
    }

    setErrorMsg(null);
    try {
      await onCommit(val, moveNext);
    } catch (e: any) {
      setErrorMsg(e?.message ?? 'Failed to save');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      validateAndCommit('down');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      validateAndCommit('right');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setErrorMsg(null);
      onCancel();
    }
  };

  const handleRemedialSubmit = async () => {
    if (!score?.id || !onRemedialSubmit) return;
    const val = Number(remedialValue.trim());
    if (isNaN(val) || val < 0 || val > maxScore) {
      setErrorMsg(`Remedial must be 0–${maxScore}`);
      return;
    }
    setErrorMsg(null);
    try {
      await onRemedialSubmit(score.id, val);
      setShowRemedialInput(false);
    } catch (e: any) {
      setErrorMsg(e?.message ?? 'Failed to save remedial');
    }
  };

  // Cell Background Styling per Requirements 8.7 & 9.5
  let bgClass = 'bg-white hover:bg-slate-50 text-slate-800';
  let badge = null;

  if (score && score.is_remedial) {
    if (score.remedial_score !== null && score.remedial_score !== undefined) {
      // Resolved Remedial: Orange background (Req 8.7)
      bgClass = 'bg-amber-100/90 text-amber-950 font-semibold border-amber-300';
      badge = (
        <span className="text-[10px] ml-1 px-1 py-0.2 bg-amber-200/80 text-amber-900 rounded font-normal" title={`Remedial: ${score.remedial_score}`}>
          R:{score.remedial_score}
        </span>
      );
    } else {
      // Pending Remedial: Yellow background (Req 8.7, 9.5)
      bgClass = 'bg-yellow-100 text-yellow-950 font-semibold border-yellow-300';
      badge = (
        <span className="inline-block w-2 h-2 ml-1 rounded-full bg-yellow-500 animate-pulse" title="Remedial Pending" />
      );
    }
  }

  const ringClass = isFocused ? 'ring-2 ring-indigo-500 z-10' : '';

  return (
    <div
      tabIndex={0}
      id={`cell-${studentId}-${assessmentId}`}
      onClick={() => {
        onFocus();
        if (!isArchived && !isEditing) onStartEdit();
      }}
      onKeyDown={(e) => {
        if (!isEditing) {
          if (e.key === 'Enter' && !isArchived) {
            e.preventDefault();
            onStartEdit();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            onNavigate('up');
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onNavigate('down');
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onNavigate('left');
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            onNavigate('right');
          }
        }
      }}
      className={`relative min-h-[44px] h-11 px-2.5 border-r border-b border-slate-200 flex items-center justify-between text-sm transition-colors cursor-pointer select-none outline-none ${bgClass} ${ringClass}`}
    >
      {isEditing ? (
        <div className="w-full flex flex-col justify-center min-h-[44px]">
          <input
            ref={inputRef}
            type="number"
            step="any"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => validateAndCommit()}
            className="w-full px-2 py-1.5 text-base sm:text-sm bg-white border border-indigo-500 rounded shadow-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 min-h-[36px]"
          />
          {errorMsg && (
            <div className="absolute top-full left-0 z-20 mt-1 px-2 py-0.5 text-xs text-white bg-red-600 rounded shadow-lg whitespace-nowrap">
              {errorMsg}
            </div>
          )}
        </div>
      ) : (
        <div className="w-full flex items-center justify-between min-h-[44px]">
          <span className="font-mono text-sm">
            {score?.final_score !== null && score?.final_score !== undefined
              ? score.final_score
              : <span className="text-slate-300 font-sans">—</span>}
          </span>
          <div className="flex items-center space-x-1">
            {badge}
            {score?.is_remedial && !isArchived && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowRemedialInput(!showRemedialInput);
                }}
                className="text-[11px] text-indigo-600 hover:text-indigo-900 underline font-sans ml-1 py-1 px-1.5 min-h-[44px] flex items-center"
                title="Input Remedial Score"
              >
                {score.remedial_score !== null ? 'edit R' : '+ remidi'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Popover to enter remedial score */}
      {showRemedialInput && !isArchived && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-1 z-30 p-3 bg-white border border-slate-200 shadow-xl rounded-lg w-52 text-left"
        >
          <div className="text-xs font-semibold text-slate-700 mb-1">Enter Remedial Score:</div>
          <div className="text-[11px] text-slate-500 mb-2">KKM: {passingScore} / Max: {maxScore}</div>
          <input
            ref={remedialInputRef}
            type="number"
            step="any"
            value={remedialValue}
            onChange={(e) => setRemedialValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRemedialSubmit();
              if (e.key === 'Escape') setShowRemedialInput(false);
            }}
            className="w-full px-2.5 py-2 text-base sm:text-sm border border-slate-300 rounded mb-2.5 focus:ring-1 focus:ring-indigo-500 outline-none"
            placeholder={`0–${maxScore}`}
          />
          <div className="flex justify-end items-center space-x-2">
            <button
              type="button"
              onClick={() => setShowRemedialInput(false)}
              className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded min-h-[36px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleRemedialSubmit}
              className="px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded font-medium min-h-[36px]"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
