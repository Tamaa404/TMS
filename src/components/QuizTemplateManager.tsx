import React, { useMemo, useState } from 'react';
import { GRADE_LEVELS, GRADE_ROMAN, type TpElement } from '../lib/tp';
import type { QuizQuestion } from '../lib/quiz';
import {
  DIFFICULTY_LABELS,
  QUESTION_BANK_TOPICS,
  QUESTION_DIFFICULTIES,
  TP_ELEMENT_TO_TOPIC,
  type QuestionDifficulty,
  type QuestionVisibility,
} from '../lib/questionBank';
import { QuestionBankPickerModal } from './QuestionBankPickerModal';

export interface QuizTemplateItem {
  id: number;
  createdBy: string;
  creatorName: string;
  gradeLevel: number;
  tpId: number | null;
  tpCode: string | null;
  tpElement: string | null;
  title: string;
  questions: QuizQuestion[];
  questionCount: number;
  totalPoints: number;
  hasShortAnswer: boolean;
  isShared: boolean;
  createdAt: number;
}

export interface QuizAssignmentSummary {
  id: number;
  assignmentCode: string;
  templateId: number;
  templateTitle: string;
  hasShortAnswer: boolean;
  gradeLevel: number;
  classroomId: number;
  classroomName: string;
  classroomSubject: string;
  assessmentId: number | null;
  assessmentTitle: string | null;
  accessToken: string;
  isRemedial: boolean;
  maxScoreCap: number | null;
  expiresAt: number | null;
  isActive: boolean;
  totalAttempts: number;
  pendingCount: number;
  gradedCount: number;
  enrolledCount: number;
}

export interface ClassroomOption {
  id: number;
  name: string;
  subject: string;
  gradeLevel: number;
}

export interface TpOption {
  id: number;
  gradeLevel: number;
  code: string;
  element: string;
  description: string;
}

interface AssessmentOption {
  id: number;
  title: string;
  max_score: number;
  passing_score: number;
}

interface QuizTemplateManagerProps {
  currentUserId: string;
  isAdmin: boolean;
  initialTemplates: QuizTemplateItem[];
  initialAssignments: QuizAssignmentSummary[];
  classrooms: ClassroomOption[];
  tps: TpOption[];
}

function makeUid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function createDefaultQuestion(type: QuizQuestion['type']): QuizQuestion {
  const id = makeUid('q');
  if (type === 'mc') {
    const a = makeUid('opt');
    const b = makeUid('opt');
    const c = makeUid('opt');
    const d = makeUid('opt');
    return {
      id,
      type: 'mc',
      prompt: '',
      points: 10,
      options: [
        { id: a, text: '' },
        { id: b, text: '' },
        { id: c, text: '' },
        { id: d, text: '' },
      ],
      correctOptionId: a,
    };
  }
  if (type === 'ms') {
    const a = makeUid('opt');
    const b = makeUid('opt');
    const c = makeUid('opt');
    const d = makeUid('opt');
    return {
      id,
      type: 'ms',
      prompt: '',
      points: 10,
      options: [
        { id: a, text: '' },
        { id: b, text: '' },
        { id: c, text: '' },
        { id: d, text: '' },
      ],
      correctOptionIds: [a],
    };
  }
  if (type === 'matching') {
    const l1 = makeUid('l');
    const l2 = makeUid('l');
    const r1 = makeUid('r');
    const r2 = makeUid('r');
    return {
      id,
      type: 'matching',
      prompt: '',
      points: 20,
      leftItems: [
        { id: l1, text: '' },
        { id: l2, text: '' },
      ],
      rightItems: [
        { id: r1, text: '' },
        { id: r2, text: '' },
      ],
      correctPairs: { [l1]: r1, [l2]: r2 },
    };
  }
  return {
    id,
    type: 'short_answer',
    prompt: '',
    points: 20,
    rubric: '',
  };
}

const TYPE_BADGE: Record<QuizQuestion['type'], { label: string; className: string }> = {
  mc: { label: 'Pilihan Ganda', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  ms: { label: 'Pilihan Majemuk', className: 'bg-violet-50 text-violet-700 border-violet-200' },
  matching: { label: 'Menjodohkan', className: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  short_answer: { label: 'Isian Singkat', className: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const QuizTemplateManager: React.FC<QuizTemplateManagerProps> = ({
  currentUserId,
  isAdmin,
  initialTemplates,
  initialAssignments,
  classrooms,
  tps,
}) => {
  const [tab, setTab] = useState<'mine' | 'shared' | 'assignments'>('mine');
  const [templates, setTemplates] = useState<QuizTemplateItem[]>(initialTemplates);
  const [assignments, setAssignments] = useState<QuizAssignmentSummary[]>(initialAssignments);
  const [gradeFilter, setGradeFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Builder Modal state
  const [showBuilder, setShowBuilder] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<QuizTemplateItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formGrade, setFormGrade] = useState<number>(8);
  const [formTpId, setFormTpId] = useState<string>('');
  const [formIsShared, setFormIsShared] = useState<boolean>(true);
  const [formQuestions, setFormQuestions] = useState<QuizQuestion[]>([createDefaultQuestion('mc')]);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Bank Soal integration state
  const [showBankPicker, setShowBankPicker] = useState(false);
  const [exportTemplate, setExportTemplate] = useState<QuizTemplateItem | null>(null);
  const [exportTopic, setExportTopic] = useState<string>(QUESTION_BANK_TOPICS[0]);
  const [exportDifficulty, setExportDifficulty] = useState<QuestionDifficulty>('sedang');
  const [exportVisibility, setExportVisibility] = useState<QuestionVisibility>('mgmp');
  const [exportTags, setExportTags] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingToBank, setExportingToBank] = useState(false);

  // Assign Modal state
  const [assignTemplate, setAssignTemplate] = useState<QuizTemplateItem | null>(null);
  const [assignClassroomId, setAssignClassroomId] = useState<string>(
    classrooms[0] ? String(classrooms[0].id) : '',
  );
  const [assignAssessments, setAssignAssessments] = useState<AssessmentOption[]>([]);
  const [loadingAssessments, setLoadingAssessments] = useState(false);
  const [assignAssessmentId, setAssignAssessmentId] = useState<string>('');
  const [assignToken, setAssignToken] = useState<string>('');
  const [assignIsRemedial, setAssignIsRemedial] = useState<boolean>(false);
  const [assignMaxCap, setAssignMaxCap] = useState<string>('');
  const [assignExpiresAt, setAssignExpiresAt] = useState<string>('');
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSaving, setAssignSaving] = useState(false);
  const [createdAssignment, setCreatedAssignment] = useState<{
    id: number;
    assignmentCode: string;
    accessToken: string;
    templateTitle: string;
  } | null>(null);

  const refreshAll = async () => {
    const [tplRes, asgRes] = await Promise.all([
      fetch('/api/quizzes/templates'),
      fetch('/api/quizzes/assignments'),
    ]);
    if (tplRes.ok) {
      setTemplates(await tplRes.json());
    }
    if (asgRes.ok) {
      setAssignments(await asgRes.json());
    }
  };

  const myTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (t.createdBy !== currentUserId) return false;
      if (gradeFilter && String(t.gradeLevel) !== gradeFilter) return false;
      if (q && !t.title.toLowerCase().includes(q) && !(t.tpCode ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [templates, currentUserId, gradeFilter, search]);

  const sharedTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (!t.isShared) return false;
      if (gradeFilter && String(t.gradeLevel) !== gradeFilter) return false;
      if (q && !t.title.toLowerCase().includes(q) && !(t.tpCode ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [templates, gradeFilter, search]);

  const filteredAssignments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assignments.filter((a) => {
      if (gradeFilter && String(a.gradeLevel) !== gradeFilter) return false;
      if (
        q &&
        !a.templateTitle.toLowerCase().includes(q) &&
        !a.classroomName.toLowerCase().includes(q) &&
        !a.accessToken.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [assignments, gradeFilter, search]);

  const openCreateModal = () => {
    setEditingTemplate(null);
    setFormTitle('');
    setFormGrade(8);
    setFormTpId('');
    setFormIsShared(true);
    setFormQuestions([createDefaultQuestion('mc')]);
    setFormError(null);
    setShowBuilder(true);
  };

  const openEditModal = (tpl: QuizTemplateItem) => {
    setEditingTemplate(tpl);
    setFormTitle(tpl.title);
    setFormGrade(tpl.gradeLevel);
    setFormTpId(tpl.tpId ? String(tpl.tpId) : '');
    setFormIsShared(tpl.isShared);
    setFormQuestions(JSON.parse(JSON.stringify(tpl.questions)));
    setFormError(null);
    setShowBuilder(true);
  };

  const formTotalPoints = formQuestions.reduce((s, q) => s + (Number(q.points) || 0), 0);
  const matchingTps = tps.filter((tp) => tp.gradeLevel === formGrade);

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSavingTemplate(true);
    try {
      const payload = {
        title: formTitle.trim(),
        gradeLevel: formGrade,
        tpId: formTpId ? Number(formTpId) : null,
        isShared: formIsShared,
        questions: formQuestions,
      };
      const url = editingTemplate
        ? `/api/quizzes/templates/${editingTemplate.id}`
        : '/api/quizzes/templates';
      const method = editingTemplate ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.message || data.error || 'Gagal menyimpan template kuis');
        return;
      }
      await refreshAll();
      setShowBuilder(false);
      setBanner({
        type: 'success',
        text: editingTemplate
          ? 'Template kuis berhasil diperbarui.'
          : 'Template kuis baru berhasil dibuat.',
      });
    } catch {
      setFormError('Terjadi kesalahan jaringan saat menyimpan template.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleCloneTemplate = async (tpl: QuizTemplateItem) => {
    setBanner(null);
    try {
      const res = await fetch(`/api/quizzes/templates/${tpl.id}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data.message || 'Gagal menyalin template.' });
        return;
      }
      await refreshAll();
      setTab('mine');
      setBanner({ type: 'success', text: `Template "${data.title}" berhasil disalin ke Template Saya.` });
    } catch {
      setBanner({ type: 'error', text: 'Gagal menyalin template karena masalah jaringan.' });
    }
  };

  const openExportToBankModal = (tpl: QuizTemplateItem) => {
    const mappedTopic =
      tpl.tpElement && tpl.tpElement in TP_ELEMENT_TO_TOPIC
        ? TP_ELEMENT_TO_TOPIC[tpl.tpElement as TpElement]
        : QUESTION_BANK_TOPICS[0];
    setExportTemplate(tpl);
    setExportTopic(mappedTopic);
    setExportDifficulty('sedang');
    setExportVisibility(tpl.isShared ? 'mgmp' : 'private');
    setExportTags(tpl.tpCode ?? '');
    setExportError(null);
  };

  const handleExportToBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exportTemplate) return;
    setExportError(null);
    setExportingToBank(true);
    try {
      const res = await fetch(`/api/question-bank/from-template/${exportTemplate.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: exportTopic.trim(),
          difficulty: exportDifficulty,
          visibility: exportVisibility,
          gradeLevel: String(exportTemplate.gradeLevel),
          tags: exportTags.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setExportError(data.message || data.error || 'Gagal menyimpan ke Bank Soal.');
        return;
      }
      setExportTemplate(null);
      setBanner({
        type: 'success',
        text: `${data.exported} soal dari "${data.templateTitle}" berhasil disimpan ke Bank Soal.`,
      });
    } catch {
      setExportError('Terjadi kesalahan jaringan saat mengekspor ke Bank Soal.');
    } finally {
      setExportingToBank(false);
    }
  };

  const isBlankDefaultQuestion = (q: QuizQuestion): boolean => {
    if (q.prompt.trim() !== '') return false;
    if (q.type === 'mc' || q.type === 'ms') {
      return q.options.every((o) => o.text.trim() === '');
    }
    if (q.type === 'matching') {
      return (
        q.leftItems.every((l) => l.text.trim() === '') &&
        q.rightItems.every((r) => r.text.trim() === '')
      );
    }
    return (q.rubric ?? '').trim() === '';
  };

  const handleImportFromBank = (importedQuestions: QuizQuestion[]) => {
    if (importedQuestions.length === 0) {
      setShowBankPicker(false);
      return;
    }
    setFormQuestions((prev) => {
      if (prev.length === 1 && isBlankDefaultQuestion(prev[0])) {
        return importedQuestions;
      }
      return [...prev, ...importedQuestions];
    });
    setShowBankPicker(false);
  };

  const handleDeleteTemplate = async (tpl: QuizTemplateItem) => {
    if (!window.confirm(`Hapus template "${tpl.title}"? Tindakan ini tidak dapat dibatalkan.`)) {
      return;
    }
    setBanner(null);
    try {
      const res = await fetch(`/api/quizzes/templates/${tpl.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: 'error',
          text: data.message || data.error || 'Template tidak dapat dihapus.',
        });
        return;
      }
      await refreshAll();
      setBanner({ type: 'success', text: `Template "${tpl.title}" berhasil dihapus.` });
    } catch {
      setBanner({ type: 'error', text: 'Gagal menghapus template.' });
    }
  };

  const loadAssessmentsForClassroom = async (classroomId: string) => {
    if (!classroomId) {
      setAssignAssessments([]);
      return;
    }
    setLoadingAssessments(true);
    try {
      const res = await fetch(`/api/assessments?classroom_id=${encodeURIComponent(classroomId)}`);
      if (res.ok) {
        setAssignAssessments(await res.json());
      } else {
        setAssignAssessments([]);
      }
    } catch {
      setAssignAssessments([]);
    } finally {
      setLoadingAssessments(false);
    }
  };

  const openAssignModal = (tpl: QuizTemplateItem) => {
    const preferredClass =
      classrooms.find((c) => c.gradeLevel === tpl.gradeLevel) ?? classrooms[0];
    const cid = preferredClass ? String(preferredClass.id) : '';
    setAssignTemplate(tpl);
    setAssignClassroomId(cid);
    setAssignAssessmentId('');
    setAssignToken('');
    setAssignIsRemedial(false);
    setAssignMaxCap('');
    setAssignExpiresAt('');
    setAssignError(null);
    setCreatedAssignment(null);
    if (cid) {
      loadAssessmentsForClassroom(cid);
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTemplate) return;
    setAssignError(null);
    setAssignSaving(true);
    try {
      const res = await fetch('/api/quizzes/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: assignTemplate.id,
          classroomId: Number(assignClassroomId),
          assessmentId: assignAssessmentId ? Number(assignAssessmentId) : null,
          accessToken: assignToken.trim() || undefined,
          isRemedial: assignIsRemedial,
          maxScoreCap: assignIsRemedial && assignMaxCap ? Number(assignMaxCap) : null,
          expiresAt: assignExpiresAt ? new Date(assignExpiresAt).getTime() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAssignError(data.message || data.error || 'Gagal membuat penugasan kuis.');
        return;
      }
      await refreshAll();
      setCreatedAssignment({
        id: data.id,
        assignmentCode: data.assignmentCode,
        accessToken: data.accessToken,
        templateTitle: assignTemplate.title,
      });
    } catch {
      setAssignError('Terjadi kesalahan jaringan saat menugaskan kuis.');
    } finally {
      setAssignSaving(false);
    }
  };

  const updateQuestion = (idx: number, updater: (q: QuizQuestion) => QuizQuestion) => {
    setFormQuestions((prev) => prev.map((q, i) => (i === idx ? updater(q) : q)));
  };

  const removeQuestion = (idx: number) => {
    setFormQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    setFormQuestions((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = prev.slice();
      const tmp = next[idx];
      next[idx] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  const renderTemplateCards = (list: QuizTemplateItem[], mode: 'mine' | 'shared') => {
    if (list.length === 0) {
      return (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          {mode === 'mine'
            ? 'Belum ada template kuis milik Anda. Klik "+ Buat Template Kuis" untuk memulai.'
            : 'Belum ada template MGMP yang dibagikan sesuai filter saat ini.'}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {list.map((tpl) => {
          const canEdit = isAdmin || tpl.createdBy === currentUserId;
          const typeCounts: Record<string, number> = {};
          for (const q of tpl.questions) {
            typeCounts[q.type] = (typeCounts[q.type] ?? 0) + 1;
          }
          return (
            <div
              key={tpl.id}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm hover:border-indigo-200 transition flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 leading-snug">
                      {tpl.title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Oleh {tpl.creatorName} • Kelas {GRADE_ROMAN[tpl.gradeLevel] ?? tpl.gradeLevel}
                      {tpl.tpCode ? ` • TP ${tpl.tpCode}` : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-full border shrink-0 ${
                      tpl.isShared
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {tpl.isShared ? 'MGMP' : 'Privat'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-slate-100 text-slate-700">
                    {tpl.questionCount} soal • {tpl.totalPoints} poin
                  </span>
                  {tpl.hasShortAnswer ? (
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-amber-50 text-amber-800 border border-amber-200">
                      Ada Isian Singkat
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-sky-50 text-sky-700 border border-sky-200">
                      Otomatis Dinilai
                    </span>
                  )}
                  {Object.entries(typeCounts).map(([type, count]) => (
                    <span
                      key={type}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded border ${TYPE_BADGE[type as QuizQuestion['type']]?.className ?? ''}`}
                    >
                      {count}× {TYPE_BADGE[type as QuizQuestion['type']]?.label ?? type}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => openAssignModal(tpl)}
                  disabled={classrooms.length === 0}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition shadow-sm"
                >
                  Tugaskan ke Kelas
                </button>
                <button
                  type="button"
                  onClick={() => handleCloneTemplate(tpl)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg border border-slate-200 transition"
                >
                  Salin
                </button>
                <button
                  type="button"
                  onClick={() => openExportToBankModal(tpl)}
                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-medium rounded-lg border border-emerald-200 transition"
                >
                  Simpan ke Bank Soal
                </button>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(tpl)}
                      className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg border border-slate-200 transition"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(tpl)}
                      className="px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-600 text-xs font-medium rounded-lg border border-rose-200 transition ml-auto"
                    >
                      Hapus
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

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
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setTab('mine')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition ${
              tab === 'mine' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Template Saya ({myTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('shared')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition ${
              tab === 'shared' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bank MGMP ({sharedTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('assignments')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition ${
              tab === 'assignments' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Penugasan Kelas ({filteredAssignments.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700"
          >
            <option value="">Semua Tingkat</option>
            {GRADE_LEVELS.map((g) => (
              <option key={g} value={g}>
                Kelas {GRADE_ROMAN[g]}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul / kelas / token..."
            className="text-xs border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-700 w-52"
          />
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition"
          >
            + Buat Template Kuis
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'mine' && renderTemplateCards(myTemplates, 'mine')}
      {tab === 'shared' && renderTemplateCards(sharedTemplates, 'shared')}
      {tab === 'assignments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {filteredAssignments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Belum ada penugasan kuis. Pilih template lalu klik &ldquo;Tugaskan ke Kelas&rdquo;.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Kuis</th>
                    <th className="px-4 py-3 font-semibold">Kelas</th>
                    <th className="px-4 py-3 font-semibold">Token</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Peserta</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAssignments.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{a.templateTitle}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-1.5">
                          <span className="font-mono text-slate-600">{a.assignmentCode}</span>
                          {a.assessmentTitle && <span>• Sync: {a.assessmentTitle}</span>}
                          {a.isRemedial && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold text-[10px]">
                              Remedial
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div className="font-medium">{a.classroomName}</div>
                        <div className="text-xs text-slate-500">{a.classroomSubject}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono font-bold tracking-widest text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded text-xs">
                          {a.accessToken}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            a.isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${a.isActive ? 'bg-emerald-500' : 'bg-slate-400'}`}
                          />
                          {a.isActive ? 'Dibuka' : 'Ditutup'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="font-semibold text-slate-900">
                          {a.totalAttempts} / {a.enrolledCount}
                        </div>
                        {a.pendingCount > 0 && (
                          <div className="text-amber-700 font-semibold mt-0.5">
                            {a.pendingCount} perlu dinilai
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <a
                          href={`/quizzes/assignments/${a.id}/projector`}
                          className="inline-block px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition"
                        >
                          Proyektor QR
                        </a>
                        <a
                          href={`/quizzes/assignments/${a.id}`}
                          className="inline-block px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold rounded-lg border border-indigo-200 transition"
                        >
                          Hasil
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Template Builder Modal */}
      {showBuilder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-4 sm:p-6">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-4xl my-4 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  {editingTemplate ? 'Edit Template Kuis' : 'Buat Template Kuis Baru'}
                </h2>
                <p className="text-xs text-slate-500">
                  Total: {formQuestions.length} soal • {formTotalPoints} poin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold px-2 py-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="p-6 space-y-6">
              {formError && (
                <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Judul Kuis
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Contoh: Kuis Berpikir Komputasional"
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tingkat Kelas
                  </label>
                  <select
                    value={formGrade}
                    onChange={(e) => {
                      setFormGrade(Number(e.target.value));
                      setFormTpId('');
                    }}
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    {GRADE_LEVELS.map((g) => (
                      <option key={g} value={g}>
                        Kelas {GRADE_ROMAN[g]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    TP (Opsional)
                  </label>
                  <select
                    value={formTpId}
                    onChange={(e) => setFormTpId(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">-- Tanpa TP --</option>
                    {matchingTps.map((tp) => (
                      <option key={tp.id} value={tp.id}>
                        {tp.code} ({tp.element})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formIsShared}
                  onChange={(e) => setFormIsShared(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Bagikan ke Bank MGMP (guru lain dapat menyalin dan menugaskan ke kelasnya)
              </label>

              {/* Questions List */}
              <div className="space-y-4">
                {formQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${TYPE_BADGE[q.type].className}`}
                        >
                          {TYPE_BADGE[q.type].label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-xs text-slate-600 flex items-center gap-1">
                          Poin:
                          <input
                            type="number"
                            min={1}
                            step="any"
                            required
                            value={q.points}
                            onChange={(e) =>
                              updateQuestion(idx, (prev) => ({
                                ...prev,
                                points: Number(e.target.value),
                              }))
                            }
                            className="w-16 text-xs border border-slate-300 rounded px-2 py-1 bg-white"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, -1)}
                          disabled={idx === 0}
                          className="text-xs px-2 py-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                          title="Geser ke atas"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQuestion(idx, 1)}
                          disabled={idx === formQuestions.length - 1}
                          className="text-xs px-2 py-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                          title="Geser ke bawah"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => removeQuestion(idx)}
                          disabled={formQuestions.length <= 1}
                          className="text-xs px-2 py-1 rounded border border-rose-200 bg-white text-rose-600 disabled:opacity-40"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>

                    <textarea
                      required
                      rows={2}
                      value={q.prompt}
                      onChange={(e) =>
                        updateQuestion(idx, (prev) => ({ ...prev, prompt: e.target.value }))
                      }
                      placeholder="Tuliskan pertanyaan di sini..."
                      className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    />

                    {/* Multiple Choice Editor */}
                    {q.type === 'mc' && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase">
                          Pilihan Jawaban (pilih 1 kunci benar)
                        </p>
                        {q.options.map((opt, oi) => (
                          <div key={opt.id} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`mc_correct_${q.id}`}
                              checked={q.correctOptionId === opt.id}
                              onChange={() =>
                                updateQuestion(idx, (prev) =>
                                  prev.type === 'mc'
                                    ? { ...prev, correctOptionId: opt.id }
                                    : prev,
                                )
                              }
                            />
                            <input
                              type="text"
                              required
                              value={opt.text}
                              onChange={(e) =>
                                updateQuestion(idx, (prev) =>
                                  prev.type === 'mc'
                                    ? {
                                        ...prev,
                                        options: prev.options.map((o) =>
                                          o.id === opt.id ? { ...o, text: e.target.value } : o,
                                        ),
                                      }
                                    : prev,
                                )
                              }
                              placeholder={`Pilihan ${String.fromCharCode(65 + oi)}`}
                              className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                            />
                            <button
                              type="button"
                              disabled={q.options.length <= 2}
                              onClick={() =>
                                updateQuestion(idx, (prev) => {
                                  if (prev.type !== 'mc' || prev.options.length <= 2) return prev;
                                  const nextOpts = prev.options.filter((o) => o.id !== opt.id);
                                  const nextCorrect = nextOpts.some((o) => o.id === prev.correctOptionId)
                                    ? prev.correctOptionId
                                    : nextOpts[0].id;
                                  return { ...prev, options: nextOpts, correctOptionId: nextCorrect };
                                })
                              }
                              className="text-xs text-slate-400 hover:text-rose-600 disabled:opacity-30 px-1"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(idx, (prev) =>
                              prev.type === 'mc'
                                ? {
                                    ...prev,
                                    options: [...prev.options, { id: makeUid('opt'), text: '' }],
                                  }
                                : prev,
                            )
                          }
                          className="text-xs font-semibold text-indigo-600 hover:underline"
                        >
                          + Tambah Pilihan
                        </button>
                      </div>
                    )}

                    {/* Multiple Select Editor */}
                    {q.type === 'ms' && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase">
                          Pilihan Jawaban (centang semua kunci yang benar)
                        </p>
                        {q.options.map((opt, oi) => {
                          const isChecked = q.correctOptionIds.includes(opt.id);
                          return (
                            <div key={opt.id} className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) =>
                                  updateQuestion(idx, (prev) => {
                                    if (prev.type !== 'ms') return prev;
                                    const next = e.target.checked
                                      ? [...prev.correctOptionIds, opt.id]
                                      : prev.correctOptionIds.filter((id) => id !== opt.id);
                                    return { ...prev, correctOptionIds: next };
                                  })
                                }
                              />
                              <input
                                type="text"
                                required
                                value={opt.text}
                                onChange={(e) =>
                                  updateQuestion(idx, (prev) =>
                                    prev.type === 'ms'
                                      ? {
                                          ...prev,
                                          options: prev.options.map((o) =>
                                            o.id === opt.id ? { ...o, text: e.target.value } : o,
                                          ),
                                        }
                                      : prev,
                                  )
                                }
                                placeholder={`Pilihan ${String.fromCharCode(65 + oi)}`}
                                className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                              />
                              <button
                                type="button"
                                disabled={q.options.length <= 2}
                                onClick={() =>
                                  updateQuestion(idx, (prev) => {
                                    if (prev.type !== 'ms' || prev.options.length <= 2) return prev;
                                    const nextOpts = prev.options.filter((o) => o.id !== opt.id);
                                    const nextIds = prev.correctOptionIds.filter((id) => id !== opt.id);
                                    return {
                                      ...prev,
                                      options: nextOpts,
                                      correctOptionIds: nextIds.length > 0 ? nextIds : [nextOpts[0].id],
                                    };
                                  })
                                }
                                className="text-xs text-slate-400 hover:text-rose-600 disabled:opacity-30 px-1"
                              >
                                ✕
                              </button>
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(idx, (prev) =>
                              prev.type === 'ms'
                                ? {
                                    ...prev,
                                    options: [...prev.options, { id: makeUid('opt'), text: '' }],
                                  }
                                : prev,
                            )
                          }
                          className="text-xs font-semibold text-indigo-600 hover:underline"
                        >
                          + Tambah Pilihan
                        </button>
                      </div>
                    )}

                    {/* Matching Editor */}
                    {q.type === 'matching' && (
                      <div className="space-y-3">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase">
                          Pasangan Menjodohkan (Kiri → Kanan)
                        </p>
                        <div className="space-y-2">
                          {q.leftItems.map((left, li) => (
                            <div key={left.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <input
                                type="text"
                                required
                                value={left.text}
                                onChange={(e) =>
                                  updateQuestion(idx, (prev) =>
                                    prev.type === 'matching'
                                      ? {
                                          ...prev,
                                          leftItems: prev.leftItems.map((item) =>
                                            item.id === left.id
                                              ? { ...item, text: e.target.value }
                                              : item,
                                          ),
                                        }
                                      : prev,
                                  )
                                }
                                placeholder={`Pernyataan Kiri ${li + 1}`}
                                className="sm:col-span-5 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                              />
                              <span className="sm:col-span-1 text-center text-xs text-slate-400">
                                →
                              </span>
                              <select
                                value={q.correctPairs[left.id] ?? ''}
                                onChange={(e) =>
                                  updateQuestion(idx, (prev) =>
                                    prev.type === 'matching'
                                      ? {
                                          ...prev,
                                          correctPairs: {
                                            ...prev.correctPairs,
                                            [left.id]: e.target.value,
                                          },
                                        }
                                      : prev,
                                  )
                                }
                                className="sm:col-span-5 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                              >
                                {q.rightItems.map((r, ri) => (
                                  <option key={r.id} value={r.id}>
                                    {r.text || `Pasangan Kanan ${ri + 1}`}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={q.leftItems.length <= 2}
                                onClick={() =>
                                  updateQuestion(idx, (prev) => {
                                    if (prev.type !== 'matching' || prev.leftItems.length <= 2) {
                                      return prev;
                                    }
                                    const nextPairs = { ...prev.correctPairs };
                                    delete nextPairs[left.id];
                                    return {
                                      ...prev,
                                      leftItems: prev.leftItems.filter((item) => item.id !== left.id),
                                      correctPairs: nextPairs,
                                    };
                                  })
                                }
                                className="sm:col-span-1 text-xs text-slate-400 hover:text-rose-600 disabled:opacity-30"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-500">
                            Daftar Jawaban Kanan (bisa ditambah sebagai pengecoh):
                          </div>
                          {q.rightItems.map((r, ri) => (
                            <div key={r.id} className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-400 w-5">{ri + 1}.</span>
                              <input
                                type="text"
                                required
                                value={r.text}
                                onChange={(e) =>
                                  updateQuestion(idx, (prev) =>
                                    prev.type === 'matching'
                                      ? {
                                          ...prev,
                                          rightItems: prev.rightItems.map((item) =>
                                            item.id === r.id
                                              ? { ...item, text: e.target.value }
                                              : item,
                                          ),
                                        }
                                      : prev,
                                  )
                                }
                                placeholder={`Jawaban Kanan ${ri + 1}`}
                                className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                              />
                              <button
                                type="button"
                                disabled={q.rightItems.length <= 2}
                                onClick={() =>
                                  updateQuestion(idx, (prev) => {
                                    if (prev.type !== 'matching' || prev.rightItems.length <= 2) {
                                      return prev;
                                    }
                                    const nextRight = prev.rightItems.filter((item) => item.id !== r.id);
                                    const fallback = nextRight[0].id;
                                    const nextPairs: Record<string, string> = {};
                                    for (const [k, v] of Object.entries(prev.correctPairs)) {
                                      nextPairs[k] = v === r.id ? fallback : v;
                                    }
                                    return {
                                      ...prev,
                                      rightItems: nextRight,
                                      correctPairs: nextPairs,
                                    };
                                  })
                                }
                                className="text-xs text-slate-400 hover:text-rose-600 disabled:opacity-30"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="flex gap-4">
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(idx, (prev) => {
                                if (prev.type !== 'matching') return prev;
                                const lId = makeUid('l');
                                const rId = makeUid('r');
                                return {
                                  ...prev,
                                  leftItems: [...prev.leftItems, { id: lId, text: '' }],
                                  rightItems: [...prev.rightItems, { id: rId, text: '' }],
                                  correctPairs: { ...prev.correctPairs, [lId]: rId },
                                };
                              })
                            }
                            className="text-xs font-semibold text-indigo-600 hover:underline"
                          >
                            + Tambah Pasangan
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(idx, (prev) =>
                                prev.type === 'matching'
                                  ? {
                                      ...prev,
                                      rightItems: [...prev.rightItems, { id: makeUid('r'), text: '' }],
                                    }
                                  : prev,
                              )
                            }
                            className="text-xs font-semibold text-cyan-700 hover:underline"
                          >
                            + Tambah Pengecoh Kanan
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Short Answer Editor */}
                    {q.type === 'short_answer' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">
                          Rubrik / Pedoman Penskoran (Hanya terlihat oleh guru, tidak dikirim ke siswa)
                        </label>
                        <textarea
                          rows={2}
                          value={q.rubric ?? ''}
                          onChange={(e) =>
                            updateQuestion(idx, (prev) =>
                              prev.type === 'short_answer'
                                ? { ...prev, rubric: e.target.value }
                                : prev,
                            )
                          }
                          placeholder="Contoh: Skor penuh jika menyebutkan kata kunci..."
                          className="w-full text-xs border border-amber-200 rounded-lg px-3 py-2 bg-amber-50/40"
                        />
                      </div>
                    )}
                  </div>
                ))}

                {/* Add Question Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <span className="text-xs font-semibold text-slate-500 mr-1">Tambah Soal:</span>
                  {(['mc', 'ms', 'matching', 'short_answer'] as QuizQuestion['type'][]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setFormQuestions((prev) => [...prev, createDefaultQuestion(t)])}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition"
                    >
                      + {TYPE_BADGE[t].label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowBankPicker(true)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition ml-auto"
                  >
                    📚 Ambil dari Bank Soal
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowBuilder(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
                >
                  {savingTemplate ? 'Menyimpan...' : 'Simpan Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Question Bank Picker Modal (Snapshot-on-Import) */}
      {showBuilder && showBankPicker && (
        <QuestionBankPickerModal
          defaultGradeLevel={String(formGrade)}
          onClose={() => setShowBankPicker(false)}
          onImport={handleImportFromBank}
        />
      )}

      {/* Export Template to Question Bank Modal */}
      {exportTemplate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Simpan ke Bank Soal
                </h2>
                <p className="text-xs text-slate-500">
                  Ekspor {exportTemplate.questionCount} soal dari &ldquo;{exportTemplate.title}&rdquo;
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportTemplate(null)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleExportToBank} className="p-6 space-y-4">
              {exportError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {exportError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Topik / Elemen
                </label>
                <input
                  type="text"
                  required
                  list="tpl-export-topic-list"
                  value={exportTopic}
                  onChange={(e) => setExportTopic(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
                />
                <datalist id="tpl-export-topic-list">
                  {QUESTION_BANK_TOPICS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tingkat Kesulitan
                  </label>
                  <select
                    value={exportDifficulty}
                    onChange={(e) => setExportDifficulty(e.target.value as QuestionDifficulty)}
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
                    Visibilitas
                  </label>
                  <select
                    value={exportVisibility}
                    onChange={(e) => setExportVisibility(e.target.value as QuestionVisibility)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                  >
                    <option value="private">Privat</option>
                    <option value="mgmp">Bagikan MGMP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tags (opsional)
                </label>
                <input
                  type="text"
                  value={exportTags}
                  onChange={(e) => setExportTags(e.target.value)}
                  placeholder="Contoh: TP-BK-1, uts"
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExportTemplate(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={exportingToBank}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
                >
                  {exportingToBank ? 'Menyimpan...' : 'Ekspor ke Bank Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign to Classroom Modal */}
      {assignTemplate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Tugaskan Kuis ke Kelas</h2>
                <p className="text-xs text-slate-500">{assignTemplate.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTemplate(null)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold"
              >
                ✕
              </button>
            </div>

            {createdAssignment ? (
              <div className="p-6 space-y-4 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl mx-auto">
                  ✓
                </div>
                <h3 className="text-lg font-bold text-slate-900">Sesi Kuis Siap Digunakan!</h3>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
                  <div className="text-xs text-slate-500">Token Sesi</div>
                  <div className="text-3xl font-mono font-extrabold tracking-[0.25em] text-indigo-700">
                    {createdAssignment.accessToken}
                  </div>
                  <div className="text-xs font-mono text-slate-500 pt-1">
                    Kode: {createdAssignment.assignmentCode}
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
                  <a
                    href={`/quizzes/assignments/${createdAssignment.id}/projector`}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
                  >
                    Buka Mode Proyektor QR
                  </a>
                  <a
                    href={`/quizzes/assignments/${createdAssignment.id}`}
                    className="px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold rounded-lg"
                  >
                    Lihat Hasil &amp; Nilai
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateAssignment} className="p-6 space-y-4">
                {assignError && (
                  <div className="px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                    {assignError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelas Tujuan
                  </label>
                  <select
                    required
                    value={assignClassroomId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAssignClassroomId(val);
                      setAssignAssessmentId('');
                      loadAssessmentsForClassroom(val);
                    }}
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    {classrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — {c.subject}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sinkronkan ke Kolom Nilai (Opsional)
                  </label>
                  <select
                    value={assignAssessmentId}
                    onChange={(e) => setAssignAssessmentId(e.target.value)}
                    disabled={loadingAssessments}
                    className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">-- Tidak disinkronkan ke ledger nilai --</option>
                    {assignAssessments.map((asm) => (
                      <option key={asm.id} value={asm.id}>
                        {asm.title} (Max {asm.max_score}, KKM {asm.passing_score})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Token Sesi (Opsional)
                    </label>
                    <input
                      type="text"
                      value={assignToken}
                      onChange={(e) => setAssignToken(e.target.value.toUpperCase())}
                      placeholder="Otomatis 6 karakter"
                      maxLength={20}
                      className="w-full text-sm font-mono uppercase border border-slate-300 rounded-lg px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Batas Waktu (Opsional)
                    </label>
                    <input
                      type="datetime-local"
                      value={assignExpiresAt}
                      onChange={(e) => setAssignExpiresAt(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                    />
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-3 space-y-2 bg-slate-50/60">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={assignIsRemedial}
                      onChange={(e) => setAssignIsRemedial(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    Tandai sebagai Kuis Remedial
                  </label>
                  {assignIsRemedial && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Batas Maksimal Nilai Akhir (kosongkan = sesuai KKM penilaian)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="any"
                        value={assignMaxCap}
                        onChange={(e) => setAssignMaxCap(e.target.value)}
                        placeholder="Contoh: 75"
                        className="w-full text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAssignTemplate(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={assignSaving}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm"
                  >
                    {assignSaving ? 'Membuat Sesi...' : 'Buat Sesi Kuis'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
