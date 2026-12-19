import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DIFFICULTY_LABELS,
  QUESTION_BANK_TOPICS,
  QUESTION_DIFFICULTIES,
  QUESTION_GRADE_LEVELS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  parseQuestionBankTsv,
  type QuestionBankItem,
  type QuestionDifficulty,
  type QuestionType,
  type QuestionVisibility,
} from '../lib/questionBank';
import { GRADE_ROMAN } from '../lib/tp';
import type { QuizQuestion } from '../lib/quiz';
import {
  QuestionFieldsEditor,
  createDefaultQuestionDraft,
} from './QuestionFieldsEditor';

interface PaginationState {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface QuestionBankManagerProps {
  currentUserId: string;
  isAdmin: boolean;
  initialItems: QuestionBankItem[];
  initialPagination: PaginationState;
  initialTopics: string[];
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

const SAMPLE_TSV = [
  'type\ttopic\tdifficulty\tgrade_level\tpoints\tprompt\toptions\tanswer_key\ttags',
  'mc\tSistem Komputer\tmudah\t8\t10\tKomponen utama yang berfungsi memproses instruksi program adalah...\tCPU|RAM|SSD|Monitor\tA\thardware,cpu',
  'ms\tSistem Komputer\tsedang\t8\t15\tManakah yang termasuk perangkat input?\tKeyboard|Mouse|Printer|Speaker\tA,B\tinput,perangkat',
  'matching\tJaringan\tsedang\t8\t20\tPasangkan perangkat jaringan dengan fungsinya!\tRouter=Menghubungkan antar jaringan|Switch=Menghubungkan perangkat dalam LAN\t\tjaringan,lan',
  'short_answer\tAlgoritma\tsulit\t8\t20\tJelaskan perbedaan antara algoritma dan program komputer.\t\tAlgoritma adalah langkah logis, sedangkan program adalah implementasi dalam bahasa pemrograman.\talgoritma',
].join('\n');

const SAMPLE_JSON = JSON.stringify(
  [
    {
      question_type: 'mc',
      topic: 'Berpikir Komputasional',
      difficulty: 'mudah',
      grade_level: '8',
      visibility: 'mgmp',
      points: 10,
      tags: 'dekomposisi, bk',
      prompt: 'Memecah masalah besar menjadi bagian-bagian kecil disebut...',
      options: [
        { id: 'a', text: 'Dekomposisi' },
        { id: 'b', text: 'Abstraksi' },
        { id: 'c', text: 'Pengenalan Pola' },
        { id: 'd', text: 'Algoritma' },
      ],
      correctOptionId: 'a',
    },
    {
      question_type: 'short_answer',
      topic: 'Algoritma',
      difficulty: 'sedang',
      grade_level: '8',
      visibility: 'private',
      points: 20,
      tags: 'flowchart',
      prompt: 'Apa fungsi simbol belah ketupat (diamond) pada flowchart?',
      rubric: 'Menunjukkan percabangan atau pengambilan keputusan (ya/tidak).',
    },
  ],
  null,
  2,
);

function renderQuestionPreview(q: QuizQuestion) {
  if (q.type === 'mc') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2">
        {q.options.map((opt, idx) => {
          const isCorrect = opt.id === q.correctOptionId;
          return (
            <div
              key={opt.id}
              className={`text-xs px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 ${
                isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <span className="font-mono text-[10px] shrink-0">
                {String.fromCharCode(65 + idx)}.
              </span>
              <span className="truncate">{opt.text}</span>
              {isCorrect && <span className="ml-auto text-emerald-600 shrink-0">✓</span>}
            </div>
          );
        })}
      </div>
    );
  }
  if (q.type === 'ms') {
    const correctSet = new Set(q.correctOptionIds);
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2">
        {q.options.map((opt, idx) => {
          const isCorrect = correctSet.has(opt.id);
          return (
            <div
              key={opt.id}
              className={`text-xs px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 ${
                isCorrect
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold'
                  : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              <span className="font-mono text-[10px] shrink-0">
                {String.fromCharCode(65 + idx)}.
              </span>
              <span className="truncate">{opt.text}</span>
              {isCorrect && <span className="ml-auto text-emerald-600 shrink-0">✓</span>}
            </div>
          );
        })}
      </div>
    );
  }
  if (q.type === 'matching') {
    const rightById = new Map(q.rightItems.map((r) => [r.id, r.text]));
    return (
      <div className="mt-2 space-y-1">
        {q.leftItems.map((left) => (
          <div
            key={left.id}
            className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center gap-2 text-slate-700"
          >
            <span className="font-medium">{left.text}</span>
            <span className="text-slate-400">→</span>
            <span className="text-emerald-700 font-medium">
              {rightById.get(q.correctPairs[left.id]) ?? '-'}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return q.rubric ? (
    <div className="mt-2 text-xs bg-amber-50/70 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
      <span className="font-semibold">Rubrik:</span> {q.rubric}
    </div>
  ) : null;
}

export const QuestionBankManager: React.FC<QuestionBankManagerProps> = ({
  currentUserId,
  isAdmin,
  initialItems,
  initialPagination,
  initialTopics,
}) => {
  const [items, setItems] = useState<QuestionBankItem[]>(initialItems);
  const [pagination, setPagination] = useState<PaginationState>(initialPagination);
  const [dynamicTopics, setDynamicTopics] = useState<string[]>(initialTopics);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [scope, setScope] = useState<'all' | 'mine' | 'mgmp'>('all');
  const [topicFilter, setTopicFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(initialPagination.page);

  const isFirstRender = useRef(true);

  const allTopicOptions = useMemo(() => {
    const set = new Set<string>([...QUESTION_BANK_TOPICS, ...dynamicTopics]);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [dynamicTopics]);

  const fetchQuestions = async (targetPage = page) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('scope', scope);
      params.set('page', String(targetPage));
      params.set('limit', String(pagination.limit || 20));
      if (topicFilter) params.set('topic', topicFilter);
      if (typeFilter) params.set('question_type', typeFilter);
      if (difficultyFilter) params.set('difficulty', difficultyFilter);
      if (gradeFilter) params.set('grade_level', gradeFilter);
      if (appliedSearch.trim()) params.set('q', appliedSearch.trim());

      const res = await fetch(`/api/question-bank?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.message || 'Gagal memuat Bank Soal.' });
        return;
      }
      setItems(data.items ?? []);
      setPagination(data.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 1 });
      if (Array.isArray(data.topics)) {
        setDynamicTopics(data.topics);
      }
    } catch {
      setBanner({ type: 'error', text: 'Terjadi kesalahan jaringan saat memuat Bank Soal.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    fetchQuestions(page);
  }, [scope, topicFilter, typeFilter, difficultyFilter, gradeFilter, appliedSearch, page]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setAppliedSearch(searchInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const resetFilters = () => {
    setScope('all');
    setTopicFilter('');
    setTypeFilter('');
    setDifficultyFilter('');
    setGradeFilter('');
    setSearchInput('');
    setAppliedSearch('');
    setPage(1);
  };

  // Create / Edit Modal
  const [showEditor, setShowEditor] = useState(false);
  const [editingItem, setEditingItem] = useState<QuestionBankItem | null>(null);
  const [formTopic, setFormTopic] = useState<string>(QUESTION_BANK_TOPICS[0]);
  const [formDifficulty, setFormDifficulty] = useState<QuestionDifficulty>('sedang');
  const [formGrade, setFormGrade] = useState<string>('8');
  const [formVisibility, setFormVisibility] = useState<QuestionVisibility>('private');
  const [formTags, setFormTags] = useState('');
  const [formQuestion, setFormQuestion] = useState<QuizQuestion>(
    createDefaultQuestionDraft('mc'),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormTopic(topicFilter || QUESTION_BANK_TOPICS[0]);
    setFormDifficulty((difficultyFilter as QuestionDifficulty) || 'sedang');
    setFormGrade(gradeFilter || '8');
    setFormVisibility(scope === 'mgmp' ? 'mgmp' : 'private');
    setFormTags('');
    setFormQuestion(createDefaultQuestionDraft('mc'));
    setFormError(null);
    setShowEditor(true);
  };

  const openEditModal = (item: QuestionBankItem) => {
    setEditingItem(item);
    setFormTopic(item.topic);
    setFormDifficulty(item.difficulty);
    setFormGrade(item.gradeLevel);
    setFormVisibility(item.visibility);
    setFormTags(item.tags);
    setFormQuestion(JSON.parse(JSON.stringify(item.question)));
    setFormError(null);
    setShowEditor(true);
  };

  const handleTypeSwitch = (nextType: QuestionType) => {
    if (nextType === formQuestion.type) return;
    const draft = createDefaultQuestionDraft(nextType);
    setFormQuestion({
      ...draft,
      prompt: formQuestion.prompt,
      points: formQuestion.points,
    });
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const basePayload: Record<string, unknown> = {
        topic: formTopic.trim(),
        difficulty: formDifficulty,
        grade_level: formGrade,
        visibility: formVisibility,
        tags: formTags.trim(),
        question_type: formQuestion.type,
        prompt: formQuestion.prompt.trim(),
        points: Math.max(1, Math.round(Number(formQuestion.points) || 10)),
      };

      if (formQuestion.type === 'mc') {
        basePayload.options = formQuestion.options;
        basePayload.correctOptionId = formQuestion.correctOptionId;
      } else if (formQuestion.type === 'ms') {
        basePayload.options = formQuestion.options;
        basePayload.correctOptionIds = formQuestion.correctOptionIds;
      } else if (formQuestion.type === 'matching') {
        basePayload.leftItems = formQuestion.leftItems;
        basePayload.rightItems = formQuestion.rightItems;
        basePayload.correctPairs = formQuestion.correctPairs;
      } else {
        basePayload.rubric = formQuestion.rubric ?? '';
      }

      const url = editingItem
        ? `/api/question-bank/${encodeURIComponent(editingItem.id)}`
        : '/api/question-bank';
      const method = editingItem ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(basePayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.message || data.error || 'Gagal menyimpan soal.');
        return;
      }

      setShowEditor(false);
      setBanner({
        type: 'success',
        text: editingItem
          ? 'Soal berhasil diperbarui di Bank Soal.'
          : 'Soal baru berhasil ditambahkan ke Bank Soal.',
      });
      await fetchQuestions(editingItem ? page : 1);
      if (!editingItem) setPage(1);
    } catch {
      setFormError('Terjadi kesalahan jaringan saat menyimpan soal.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: QuestionBankItem) => {
    if (!window.confirm('Hapus soal ini dari Bank Soal? Kuis yang sudah dibuat tidak akan terpengaruh.')) {
      return;
    }
    setBanner(null);
    try {
      const res = await fetch(`/api/question-bank/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.message || 'Gagal menghapus soal.' });
        return;
      }
      setBanner({ type: 'success', text: 'Soal berhasil dihapus dari Bank Soal.' });
      await fetchQuestions(items.length === 1 && page > 1 ? page - 1 : page);
    } catch {
      setBanner({ type: 'error', text: 'Terjadi kesalahan jaringan saat menghapus soal.' });
    }
  };

  // Bulk Import Modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkTab, setBulkTab] = useState<'tsv' | 'json'>('tsv');
  const [bulkTsvText, setBulkTsvText] = useState('');
  const [bulkJsonText, setBulkJsonText] = useState('');
  const [bulkDefaultTopic, setBulkDefaultTopic] = useState<string>(QUESTION_BANK_TOPICS[0]);
  const [bulkDefaultDifficulty, setBulkDefaultDifficulty] = useState<QuestionDifficulty>('sedang');
  const [bulkDefaultGrade, setBulkDefaultGrade] = useState('8');
  const [bulkDefaultVisibility, setBulkDefaultVisibility] = useState<QuestionVisibility>('private');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkDetails, setBulkDetails] = useState<string[]>([]);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const tsvPreview = useMemo(() => {
    if (!bulkTsvText.trim()) return { items: [], errors: [] };
    return parseQuestionBankTsv(bulkTsvText, {
      topic: bulkDefaultTopic,
      difficulty: bulkDefaultDifficulty,
      gradeLevel: bulkDefaultGrade,
      visibility: bulkDefaultVisibility,
    });
  }, [
    bulkTsvText,
    bulkDefaultTopic,
    bulkDefaultDifficulty,
    bulkDefaultGrade,
    bulkDefaultVisibility,
  ]);

  const openBulkModal = () => {
    setBulkError(null);
    setBulkDetails([]);
    setShowBulkModal(true);
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkError(null);
    setBulkDetails([]);
    setBulkSubmitting(true);

    try {
      let body: Record<string, unknown> | unknown[];
      if (bulkTab === 'tsv') {
        if (!bulkTsvText.trim()) {
          setBulkError('Masukkan data TSV terlebih dahulu.');
          return;
        }
        body = {
          format: 'tsv',
          tsv: bulkTsvText,
          defaults: {
            topic: bulkDefaultTopic,
            difficulty: bulkDefaultDifficulty,
            gradeLevel: bulkDefaultGrade,
            visibility: bulkDefaultVisibility,
          },
        };
      } else {
        let parsed: unknown;
        try {
          parsed = JSON.parse(bulkJsonText);
        } catch {
          setBulkError('Format JSON tidak valid.');
          return;
        }
        if (!Array.isArray(parsed)) {
          setBulkError('Payload JSON harus berupa array soal [...].');
          return;
        }
        body = parsed;
      }

      const res = await fetch('/api/question-bank/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setBulkError(data.message || data.error || 'Impor massal gagal.');
        if (Array.isArray(data.details)) {
          setBulkDetails(
            data.details.map(
              (d: { line?: number; index?: number; error: string }) =>
                `${d.line ? `Baris ${d.line}` : `Soal #${(d.index ?? 0) + 1}`}: ${d.error}`,
            ),
          );
        }
        return;
      }

      setShowBulkModal(false);
      setBulkTsvText('');
      setBulkJsonText('');
      setBanner({
        type: 'success',
        text: `${data.created} soal berhasil diimpor ke Bank Soal.`,
      });
      setPage(1);
      await fetchQuestions(1);
    } catch {
      setBulkError('Terjadi kesalahan jaringan saat mengimpor soal.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const hasActiveFilter =
    scope !== 'all' ||
    topicFilter !== '' ||
    typeFilter !== '' ||
    difficultyFilter !== '' ||
    gradeFilter !== '' ||
    appliedSearch.trim() !== '';

  return (
    <div className="space-y-5">
      {banner && (
        <div
          className={`px-4 py-3 rounded-lg text-sm font-medium border flex items-center justify-between gap-2 ${
            banner.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs opacity-70 hover:opacity-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200 self-start">
            {(
              [
                ['all', 'Semua'],
                ['mine', 'Soal Saya'],
                ['mgmp', 'Bank MGMP'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setScope(val);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition ${
                  scope === val
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openBulkModal}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition"
            >
              Impor Massal (TSV / JSON)
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition"
            >
              + Tambah Soal
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari pertanyaan atau tag..."
            className="lg:col-span-2 text-xs border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 focus:bg-white"
          />
          <select
            value={topicFilter}
            onChange={(e) => {
              setTopicFilter(e.target.value);
              setPage(1);
            }}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700"
          >
            <option value="">Semua Topik</option>
            {allTopicOptions.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700"
          >
            <option value="">Semua Tipe</option>
            {QUESTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {QUESTION_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <select
            value={difficultyFilter}
            onChange={(e) => {
              setDifficultyFilter(e.target.value);
              setPage(1);
            }}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700"
          >
            <option value="">Semua Kesulitan</option>
            {QUESTION_DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABELS[d]}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <select
              value={gradeFilter}
              onChange={(e) => {
                setGradeFilter(e.target.value);
                setPage(1);
              }}
              className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700"
            >
              <option value="">Semua Kelas</option>
              {QUESTION_GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  Kelas {GRADE_ROMAN[Number(g)] ?? g}
                </option>
              ))}
            </select>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset filter"
                className="px-2.5 py-2 text-xs font-medium text-slate-500 hover:text-rose-600 border border-slate-200 rounded-lg bg-white"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Results Summary */}
      <div className="flex items-center justify-between text-xs text-slate-500 px-1">
        <span>
          {loading
            ? 'Memuat soal...'
            : `Menampilkan ${items.length} dari ${pagination.total} butir soal`}
        </span>
      </div>

      {/* Question List */}
      {items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-700">
            Belum ada soal yang cocok dengan filter saat ini.
          </p>
          <p className="text-xs text-slate-500">
            Tambahkan soal baru, lakukan impor massal TSV/JSON, atau ekspor dari template di Bank Kuis.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const canEdit = isAdmin || item.ownerId === currentUserId;
            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm hover:border-indigo-200 transition space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${TYPE_BADGE[item.questionType]}`}
                    >
                      {QUESTION_TYPE_LABELS[item.questionType]}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${DIFFICULTY_BADGE[item.difficulty]}`}
                    >
                      {DIFFICULTY_LABELS[item.difficulty]}
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-slate-100 text-slate-700">
                      {item.topic}
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-slate-100 text-slate-600">
                      Kelas {GRADE_ROMAN[Number(item.gradeLevel)] ?? item.gradeLevel}
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-indigo-50/70 text-indigo-700">
                      {item.points} poin
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-full border ${
                        item.visibility === 'mgmp'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {item.visibility === 'mgmp' ? 'MGMP' : 'Privat'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-2">
                    <span>Dipakai {item.usageCount}×</span>
                    <span>•</span>
                    <span>{item.ownerName}</span>
                  </div>
                </div>

                <p className="text-sm font-medium text-slate-900 whitespace-pre-line">
                  {item.prompt}
                </p>

                {renderQuestionPreview(item.question)}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap gap-1">
                    {item.tags
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean)
                      .map((tag) => (
                        <span
                          key={tag}
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                        >
                          #{tag}
                        </span>
                      ))}
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="px-3 py-1 text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg transition"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="px-3 py-1 text-xs font-medium bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg transition"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700"
          >
            ← Sebelumnya
          </button>
          <span className="text-slate-600 font-medium">
            Halaman {pagination.page} dari {pagination.totalPages} • Total {pagination.total} soal
          </span>
          <button
            type="button"
            disabled={page >= pagination.totalPages || loading}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700"
          >
            Berikutnya →
          </button>
        </div>
      )}

      {/* Create / Edit Question Modal */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-4 sm:p-6">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl my-4 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h2 className="text-base font-extrabold text-slate-900">
                {editingItem ? 'Edit Butir Soal' : 'Tambah Soal ke Bank Data'}
              </h2>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold px-2 py-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="p-6 space-y-4">
              {formError && (
                <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Topik / Elemen
                  </label>
                  <input
                    type="text"
                    required
                    list="qb-topic-suggestions"
                    value={formTopic}
                    onChange={(e) => setFormTopic(e.target.value)}
                    placeholder="Contoh: Berpikir Komputasional"
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
                  />
                  <datalist id="qb-topic-suggestions">
                    {allTopicOptions.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipe Soal
                  </label>
                  <select
                    value={formQuestion.type}
                    onChange={(e) => handleTypeSwitch(e.target.value as QuestionType)}
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    {QUESTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kesulitan
                  </label>
                  <select
                    value={formDifficulty}
                    onChange={(e) => setFormDifficulty(e.target.value as QuestionDifficulty)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {QUESTION_DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {DIFFICULTY_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelas
                  </label>
                  <select
                    value={formGrade}
                    onChange={(e) => setFormGrade(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    {QUESTION_GRADE_LEVELS.map((g) => (
                      <option key={g} value={g}>
                        Kelas {GRADE_ROMAN[Number(g)] ?? g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Poin
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    step={1}
                    required
                    value={formQuestion.points}
                    onChange={(e) =>
                      setFormQuestion({ ...formQuestion, points: Number(e.target.value) })
                    }
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Visibilitas
                  </label>
                  <select
                    value={formVisibility}
                    onChange={(e) => setFormVisibility(e.target.value as QuestionVisibility)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    <option value="private">Privat</option>
                    <option value="mgmp">Bagikan MGMP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tags (pisahkan dengan koma, opsional)
                </label>
                <input
                  type="text"
                  value={formTags}
                  onChange={(e) => setFormTags(e.target.value)}
                  placeholder="Contoh: uts, cpu, perangkat-keras"
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>

              <QuestionFieldsEditor question={formQuestion} onChange={setFormQuestion} />

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
                >
                  {saving ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Simpan Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-4 sm:p-6">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-3xl my-4 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Impor Massal Bank Soal
                </h2>
                <p className="text-xs text-slate-500">
                  Masukkan banyak soal sekaligus via tempel TSV (Excel/Sheets) atau array JSON.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold px-2 py-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleBulkSubmit} className="p-6 space-y-4">
              <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setBulkTab('tsv');
                    setBulkError(null);
                    setBulkDetails([]);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition ${
                    bulkTab === 'tsv'
                      ? 'bg-white text-indigo-600 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  TSV Paste (Excel / Sheets)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkTab('json');
                    setBulkError(null);
                    setBulkDetails([]);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition ${
                    bulkTab === 'json'
                      ? 'bg-white text-indigo-600 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  JSON Array
                </button>
              </div>

              {bulkError && (
                <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-1">
                  <div className="font-semibold">{bulkError}</div>
                  {bulkDetails.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5">
                      {bulkDetails.slice(0, 10).map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {bulkTab === 'tsv' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Topik Default
                      </label>
                      <input
                        type="text"
                        list="qb-topic-suggestions-bulk"
                        value={bulkDefaultTopic}
                        onChange={(e) => setBulkDefaultTopic(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                      />
                      <datalist id="qb-topic-suggestions-bulk">
                        {allTopicOptions.map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Kesulitan Default
                      </label>
                      <select
                        value={bulkDefaultDifficulty}
                        onChange={(e) =>
                          setBulkDefaultDifficulty(e.target.value as QuestionDifficulty)
                        }
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                      >
                        {QUESTION_DIFFICULTIES.map((d) => (
                          <option key={d} value={d}>
                            {DIFFICULTY_LABELS[d]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Kelas Default
                      </label>
                      <select
                        value={bulkDefaultGrade}
                        onChange={(e) => setBulkDefaultGrade(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                      >
                        {QUESTION_GRADE_LEVELS.map((g) => (
                          <option key={g} value={g}>
                            Kelas {GRADE_ROMAN[Number(g)] ?? g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Visibilitas Default
                      </label>
                      <select
                        value={bulkDefaultVisibility}
                        onChange={(e) =>
                          setBulkDefaultVisibility(e.target.value as QuestionVisibility)
                        }
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                      >
                        <option value="private">Privat</option>
                        <option value="mgmp">Bagikan MGMP</option>
                      </select>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-[11px] text-slate-600 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">
                        Format Kolom (dipisah TAB):
                      </span>
                      <button
                        type="button"
                        onClick={() => setBulkTsvText(SAMPLE_TSV)}
                        className="text-indigo-600 font-semibold hover:underline"
                      >
                        Isi Contoh TSV
                      </button>
                    </div>
                    <code className="block text-[10px] bg-white border border-slate-200 rounded px-2 py-1 overflow-x-auto">
                      type | topic | difficulty | grade_level | points | prompt | options | answer_key | tags
                    </code>
                    <p>
                      MC/MS pisahkan opsi dengan <code>|</code>, kunci MC pakai <code>A</code>/<code>B</code>..., kunci MS pakai <code>A,C</code>. Menjodohkan: <code>Kiri=Kanan|Kiri2=Kanan2</code>. Isian Singkat: kosongkan kolom options, isi rubrik di answer_key.
                    </p>
                  </div>

                  <textarea
                    rows={8}
                    value={bulkTsvText}
                    onChange={(e) => setBulkTsvText(e.target.value)}
                    placeholder="Tempel baris TSV dari Excel / Google Sheets di sini..."
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />

                  {bulkTsvText.trim() && (
                    <div className="text-xs space-y-1">
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-emerald-700">
                          ✓ {tsvPreview.items.length} baris valid
                        </span>
                        {tsvPreview.errors.length > 0 && (
                          <span className="font-semibold text-rose-600">
                            ✕ {tsvPreview.errors.length} baris error
                          </span>
                        )}
                      </div>
                      {tsvPreview.errors.length > 0 && (
                        <ul className="text-[11px] text-rose-700 list-disc pl-4 space-y-0.5">
                          {tsvPreview.errors.slice(0, 5).map((err) => (
                            <li key={err.line}>
                              Baris {err.line}: {err.message}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">
                      Tempel array JSON berisi objek soal (maks 200 soal).
                    </span>
                    <button
                      type="button"
                      onClick={() => setBulkJsonText(SAMPLE_JSON)}
                      className="text-indigo-600 font-semibold hover:underline"
                    >
                      Isi Contoh JSON
                    </button>
                  </div>
                  <textarea
                    rows={12}
                    value={bulkJsonText}
                    onChange={(e) => setBulkJsonText(e.target.value)}
                    placeholder='[{"question_type":"mc","topic":"TIK","difficulty":"mudah","grade_level":"8","points":10,"prompt":"...","options":[...],"correctOptionId":"a"}]'
                    className="w-full text-xs font-mono border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={bulkSubmitting}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
                >
                  {bulkSubmitting ? 'Mengimpor...' : 'Impor ke Bank Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
