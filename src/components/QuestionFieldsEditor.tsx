import React from 'react';
import type { QuizQuestion } from '../lib/quiz';

function makeLocalUid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultQuestionDraft(type: QuizQuestion['type']): QuizQuestion {
  const id = makeLocalUid('q');
  if (type === 'mc') {
    const a = makeLocalUid('opt');
    const b = makeLocalUid('opt');
    const c = makeLocalUid('opt');
    const d = makeLocalUid('opt');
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
    const a = makeLocalUid('opt');
    const b = makeLocalUid('opt');
    const c = makeLocalUid('opt');
    const d = makeLocalUid('opt');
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
    const l1 = makeLocalUid('l');
    const l2 = makeLocalUid('l');
    const r1 = makeLocalUid('r');
    const r2 = makeLocalUid('r');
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

interface QuestionFieldsEditorProps {
  question: QuizQuestion;
  onChange: (next: QuizQuestion) => void;
}

export const QuestionFieldsEditor: React.FC<QuestionFieldsEditorProps> = ({
  question: q,
  onChange,
}) => {
  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          Pertanyaan / Prompt
        </label>
        <textarea
          required
          rows={3}
          value={q.prompt}
          onChange={(e) => onChange({ ...q, prompt: e.target.value })}
          placeholder="Tuliskan pertanyaan di sini..."
          className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
        />
      </div>

      {/* Multiple Choice Editor */}
      {q.type === 'mc' && (
        <div className="space-y-2 bg-slate-50/70 border border-slate-200 rounded-xl p-3.5">
          <p className="text-[11px] font-semibold text-slate-500 uppercase">
            Pilihan Jawaban (pilih 1 kunci benar)
          </p>
          {q.options.map((opt, oi) => (
            <div key={opt.id} className="flex items-center gap-2">
              <input
                type="radio"
                name={`qb_mc_correct_${q.id}`}
                checked={q.correctOptionId === opt.id}
                onChange={() => onChange({ ...q, correctOptionId: opt.id })}
              />
              <input
                type="text"
                required
                value={opt.text}
                onChange={(e) =>
                  onChange({
                    ...q,
                    options: q.options.map((o) =>
                      o.id === opt.id ? { ...o, text: e.target.value } : o,
                    ),
                  })
                }
                placeholder={`Pilihan ${String.fromCharCode(65 + oi)}`}
                className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
              />
              <button
                type="button"
                disabled={q.options.length <= 2}
                onClick={() => {
                  if (q.options.length <= 2) return;
                  const nextOpts = q.options.filter((o) => o.id !== opt.id);
                  const nextCorrect = nextOpts.some((o) => o.id === q.correctOptionId)
                    ? q.correctOptionId
                    : nextOpts[0].id;
                  onChange({ ...q, options: nextOpts, correctOptionId: nextCorrect });
                }}
                className="text-xs text-slate-400 hover:text-rose-600 disabled:opacity-30 px-1"
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              onChange({
                ...q,
                options: [...q.options, { id: makeLocalUid('opt'), text: '' }],
              })
            }
            className="text-xs font-semibold text-indigo-600 hover:underline"
          >
            + Tambah Pilihan
          </button>
        </div>
      )}

      {/* Multiple Select Editor */}
      {q.type === 'ms' && (
        <div className="space-y-2 bg-slate-50/70 border border-slate-200 rounded-xl p-3.5">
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
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...q.correctOptionIds, opt.id]
                      : q.correctOptionIds.filter((id) => id !== opt.id);
                    onChange({ ...q, correctOptionIds: next });
                  }}
                />
                <input
                  type="text"
                  required
                  value={opt.text}
                  onChange={(e) =>
                    onChange({
                      ...q,
                      options: q.options.map((o) =>
                        o.id === opt.id ? { ...o, text: e.target.value } : o,
                      ),
                    })
                  }
                  placeholder={`Pilihan ${String.fromCharCode(65 + oi)}`}
                  className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <button
                  type="button"
                  disabled={q.options.length <= 2}
                  onClick={() => {
                    if (q.options.length <= 2) return;
                    const nextOpts = q.options.filter((o) => o.id !== opt.id);
                    const nextIds = q.correctOptionIds.filter((id) => id !== opt.id);
                    onChange({
                      ...q,
                      options: nextOpts,
                      correctOptionIds: nextIds.length > 0 ? nextIds : [nextOpts[0].id],
                    });
                  }}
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
              onChange({
                ...q,
                options: [...q.options, { id: makeLocalUid('opt'), text: '' }],
              })
            }
            className="text-xs font-semibold text-indigo-600 hover:underline"
          >
            + Tambah Pilihan
          </button>
        </div>
      )}

      {/* Matching Editor */}
      {q.type === 'matching' && (
        <div className="space-y-3 bg-slate-50/70 border border-slate-200 rounded-xl p-3.5">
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
                    onChange({
                      ...q,
                      leftItems: q.leftItems.map((item) =>
                        item.id === left.id ? { ...item, text: e.target.value } : item,
                      ),
                    })
                  }
                  placeholder={`Pernyataan Kiri ${li + 1}`}
                  className="sm:col-span-5 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <span className="sm:col-span-1 text-center text-xs text-slate-400">→</span>
                <select
                  value={q.correctPairs[left.id] ?? ''}
                  onChange={(e) =>
                    onChange({
                      ...q,
                      correctPairs: {
                        ...q.correctPairs,
                        [left.id]: e.target.value,
                      },
                    })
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
                  onClick={() => {
                    if (q.leftItems.length <= 2) return;
                    const nextPairs = { ...q.correctPairs };
                    delete nextPairs[left.id];
                    onChange({
                      ...q,
                      leftItems: q.leftItems.filter((item) => item.id !== left.id),
                      correctPairs: nextPairs,
                    });
                  }}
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
                    onChange({
                      ...q,
                      rightItems: q.rightItems.map((item) =>
                        item.id === r.id ? { ...item, text: e.target.value } : item,
                      ),
                    })
                  }
                  placeholder={`Jawaban Kanan ${ri + 1}`}
                  className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="button"
                  disabled={q.rightItems.length <= 2}
                  onClick={() => {
                    if (q.rightItems.length <= 2) return;
                    const nextRight = q.rightItems.filter((item) => item.id !== r.id);
                    const fallback = nextRight[0].id;
                    const nextPairs: Record<string, string> = {};
                    for (const [k, v] of Object.entries(q.correctPairs)) {
                      nextPairs[k] = v === r.id ? fallback : v;
                    }
                    onChange({ ...q, rightItems: nextRight, correctPairs: nextPairs });
                  }}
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
              onClick={() => {
                const lId = makeLocalUid('l');
                const rId = makeLocalUid('r');
                onChange({
                  ...q,
                  leftItems: [...q.leftItems, { id: lId, text: '' }],
                  rightItems: [...q.rightItems, { id: rId, text: '' }],
                  correctPairs: { ...q.correctPairs, [lId]: rId },
                });
              }}
              className="text-xs font-semibold text-indigo-600 hover:underline"
            >
              + Tambah Pasangan
            </button>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...q,
                  rightItems: [...q.rightItems, { id: makeLocalUid('r'), text: '' }],
                })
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
            rows={3}
            value={q.rubric ?? ''}
            onChange={(e) => onChange({ ...q, rubric: e.target.value })}
            placeholder="Contoh: Skor penuh jika menyebutkan kata kunci..."
            className="w-full text-xs border border-amber-200 rounded-lg px-3 py-2 bg-amber-50/40"
          />
        </div>
      )}
    </div>
  );
};
