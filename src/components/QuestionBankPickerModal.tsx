import React, { useEffect, useMemo, useState } from 'react';
import {
  DIFFICULTY_LABELS,
  QUESTION_BANK_TOPICS,
  QUESTION_DIFFICULTIES,
  QUESTION_GRADE_LEVELS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  type QuestionBankItem,
  type QuestionDifficulty,
  type QuestionType,
} from '../lib/questionBank';
import { GRADE_ROMAN } from '../lib/tp';
import type { QuizQuestion } from '../lib/quiz';

interface QuestionBankPickerModalProps {
  defaultGradeLevel?: string;
  onClose: () => void;
  onImport: (questions: QuizQuestion[], bankIds: string[]) => void;
}

const TYPE_BADGE: Record<QuestionType, string> = {
  mc: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ms: 'bg-violet-50 text-violet-700 border-violet-200',
  matching: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  short_answer: 'bg-amber-50 text-amber-800 border-amber-200',
};

const DIFFICULTY_BADGE: Record<QuestionDifficulty, string> = {
  mudah: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  sedang: 'bg-amber-50 text-amber-800 border-amber-200',
  sulit: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const QuestionBankPickerModal: React.FC<QuestionBankPickerModalProps> = ({
  defaultGradeLevel = '',
  onClose,
  onImport,
}) => {
  const [mode, setMode] = useState<'manual' | 'random'>('manual');
  const [scope, setScope] = useState<'all' | 'mine' | 'mgmp'>('all');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [questionType, setQuestionType] = useState('');
  const [gradeLevel, setGradeLevel] = useState(defaultGradeLevel);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<QuestionBankItem[]>([]);
  const [topics, setTopics] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);

  // Random generator state
  const [randomCount, setRandomCount] = useState(5);
  const [randomPreview, setRandomPreview] = useState<QuestionBankItem[]>([]);
  const [randomTotalAvailable, setRandomTotalAvailable] = useState<number | null>(null);
  const [drawingRandom, setDrawingRandom] = useState(false);

  const allTopicOptions = useMemo(() => {
    const set = new Set<string>([...QUESTION_BANK_TOPICS, ...topics]);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [topics]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setAppliedSearch(searchInput);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (mode !== 'manual') return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('scope', scope);
        params.set('page', String(page));
        params.set('limit', '15');
        if (topic) params.set('topic', topic);
        if (difficulty) params.set('difficulty', difficulty);
        if (questionType) params.set('question_type', questionType);
        if (gradeLevel) params.set('grade_level', gradeLevel);
        if (appliedSearch.trim()) params.set('q', appliedSearch.trim());

        const res = await fetch(`/api/question-bank?${params.toString()}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(data.message || 'Gagal memuat soal.');
          return;
        }
        setItems(data.items ?? []);
        setTotal(data.pagination?.total ?? 0);
        setTotalPages(data.pagination?.totalPages ?? 1);
        if (Array.isArray(data.topics)) {
          setTopics(data.topics);
        }
      } catch {
        if (!cancelled) setError('Kesalahan jaringan saat memuat Bank Soal.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [mode, scope, topic, difficulty, questionType, gradeLevel, appliedSearch, page]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDrawRandom = async () => {
    setDrawingRandom(true);
    setError(null);
    try {
      const count = Math.max(1, Math.min(50, Math.round(Number(randomCount) || 5)));
      const params = new URLSearchParams();
      params.set('scope', scope);
      params.set('random', String(count));
      if (topic) params.set('topic', topic);
      if (difficulty) params.set('difficulty', difficulty);
      if (questionType) params.set('question_type', questionType);
      if (gradeLevel) params.set('grade_level', gradeLevel);
      if (appliedSearch.trim()) params.set('q', appliedSearch.trim());

      const res = await fetch(`/api/question-bank?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Gagal mengacak soal.');
        return;
      }
      setRandomPreview(data.items ?? []);
      setRandomTotalAvailable(data.totalAvailable ?? 0);
    } catch {
      setError('Kesalahan jaringan saat mengacak soal.');
    } finally {
      setDrawingRandom(false);
    }
  };

  const commitImport = async (ids: string[]) => {
    if (ids.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await fetch('/api/question-bank/use', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Gagal mengimpor soal dari Bank Soal.');
        return;
      }
      onImport(data.questions ?? [], data.bankIds ?? ids);
    } catch {
      setError('Kesalahan jaringan saat menyalin soal ke template kuis.');
    } finally {
      setImporting(false);
    }
  };

  const pendingIds =
    mode === 'manual' ? Array.from(selectedIds) : randomPreview.map((i) => i.id);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-4 sm:p-6">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl my-4 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Ambil dari Bank Soal
            </h2>
            <p className="text-xs text-slate-500">
              Soal disalin sebagai snapshot independen sehingga perubahan di Bank Soal tidak memengaruhi kuis ini.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-sm font-semibold px-2 py-1"
          >
            ✕
          </button>
        </div>

        {/* Mode Switch & Filters */}
        <div className="px-6 py-3 border-b border-slate-200 space-y-3 shrink-0 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setMode('manual');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                  mode === 'manual'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pilih Manual ({selectedIds.size})
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('random');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                  mode === 'random'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Acak N Soal
              </button>
            </div>

            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
              {(
                [
                  ['all', 'Semua'],
                  ['mine', 'Saya'],
                  ['mgmp', 'MGMP'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setScope(val);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold transition ${
                    scope === val ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <select
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                setPage(1);
              }}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value="">Semua Topik</option>
              {allTopicOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={difficulty}
              onChange={(e) => {
                setDifficulty(e.target.value);
                setPage(1);
              }}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value="">Semua Kesulitan</option>
              {QUESTION_DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY_LABELS[d]}
                </option>
              ))}
            </select>
            <select
              value={questionType}
              onChange={(e) => {
                setQuestionType(e.target.value);
                setPage(1);
              }}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value="">Semua Tipe</option>
              {QUESTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {QUESTION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <select
              value={gradeLevel}
              onChange={(e) => {
                setGradeLevel(e.target.value);
                setPage(1);
              }}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value="">Semua Kelas</option>
              {QUESTION_GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  Kelas {GRADE_ROMAN[Number(g)] ?? g}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari prompt / tag..."
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white"
            />
          </div>

          {mode === 'random' && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-2">
                Jumlah Soal (N):
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={randomCount}
                  onChange={(e) => setRandomCount(Number(e.target.value))}
                  className="w-20 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </label>
              <button
                type="button"
                disabled={drawingRandom}
                onClick={handleDrawRandom}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition"
              >
                {drawingRandom
                  ? 'Mengacak...'
                  : randomPreview.length > 0
                    ? 'Acak Ulang'
                    : 'Acak & Pratinjau'}
              </button>
              {randomTotalAvailable !== null && (
                <span className="text-xs text-slate-500">
                  Menampilkan {randomPreview.length} dari {randomTotalAvailable} soal cocok
                </span>
              )}
            </div>
          )}

          {error && (
            <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {error}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
          {mode === 'manual' ? (
            loading ? (
              <div className="text-center py-10 text-xs text-slate-500">Memuat Bank Soal...</div>
            ) : items.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-500">
                Tidak ada soal yang cocok dengan filter saat ini.
              </div>
            ) : (
              <>
                {items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`block border rounded-xl p-3.5 cursor-pointer transition ${
                        checked
                          ? 'bg-indigo-50/50 border-indigo-400 ring-1 ring-indigo-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(item.id)}
                          className="mt-1 rounded border-slate-300 text-indigo-600"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${TYPE_BADGE[item.questionType]}`}
                            >
                              {QUESTION_TYPE_LABELS[item.questionType]}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${DIFFICULTY_BADGE[item.difficulty]}`}
                            >
                              {DIFFICULTY_LABELS[item.difficulty]}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-700">
                              {item.topic}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-600">
                              Kls {GRADE_ROMAN[Number(item.gradeLevel)] ?? item.gradeLevel}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-50 text-indigo-700">
                              {item.points} poin
                            </span>
                          </div>
                          <p className="text-xs font-medium text-slate-900 line-clamp-2">
                            {item.prompt}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                    >
                      ← Sebelumnya
                    </button>
                    <span>
                      Hal {page} / {totalPages} ({total} soal)
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                    >
                      Berikutnya →
                    </button>
                  </div>
                )}
              </>
            )
          ) : randomPreview.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-500">
              Atur filter topik &amp; tingkat kesulitan di atas, lalu klik &ldquo;Acak &amp; Pratinjau&rdquo;.
            </div>
          ) : (
            randomPreview.map((item, idx) => (
              <div
                key={item.id}
                className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 space-y-1.5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${TYPE_BADGE[item.questionType]}`}
                  >
                    {QUESTION_TYPE_LABELS[item.questionType]}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${DIFFICULTY_BADGE[item.difficulty]}`}
                  >
                    {DIFFICULTY_LABELS[item.difficulty]}
                  </span>
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-white border border-slate-200 text-slate-700">
                    {item.topic}
                  </span>
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-50 text-indigo-700">
                    {item.points} poin
                  </span>
                </div>
                <p className="text-xs font-medium text-slate-900">{item.prompt}</p>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs font-semibold text-slate-600">
            {pendingIds.length} soal siap ditambahkan
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={pendingIds.length === 0 || importing}
              onClick={() => commitImport(pendingIds)}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
            >
              {importing
                ? 'Menyalin...'
                : `Tambahkan ${pendingIds.length} Soal ke Kuis`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
