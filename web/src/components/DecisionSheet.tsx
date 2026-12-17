import { useEffect, useState } from 'react';
import type { CardDetail } from '../../../src/shared/types.js';

interface DecisionSheetProps {
  card: CardDetail | null;
  busy?: boolean;
  onClose: () => void;
  onLike: (card: CardDetail, comment: string) => void;
  /** Opens the reason sheet; the comment typed here is carried over. */
  onReject: (card: CardDetail, comment: string) => void;
  /** Takes back a decision that has not been sent yet. */
  onUndo: (card: CardDetail) => void;
}

/** Shows a decided card and lets the owner change the decision, even after it went back to the AI. */
export function DecisionSheet({ card, busy, onClose, onLike, onReject, onUndo }: DecisionSheetProps) {
  const [comment, setComment] = useState('');
  useEffect(() => setComment(card?.latest_review?.comment ?? ''), [card]);
  if (!card) return null;

  const review = card.latest_review;
  const liked = card.status === 'approved';
  const sent = review && review.publish_state !== 'staged';

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/70" onClick={onClose}>
      <div
        role="dialog"
        aria-label="判定を変える"
        onClick={(e) => e.stopPropagation()}
        className="mx-auto max-h-full w-full max-w-md overflow-y-auto [overflow-wrap:anywhere] rounded-t-3xl border-t border-white/10 bg-zinc-900 p-5 pb-8 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-white">{card.title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs text-zinc-200"
          >
            閉じる
          </button>
        </div>
        {card.plain_summary && <p className="line-clamp-3 text-sm text-zinc-300">{card.plain_summary}</p>}

        <div className="flex items-center gap-2 text-sm">
          <span className={`font-bold ${liked ? 'text-emerald-400' : 'text-rose-400'}`}>
            {liked ? '♥ LIKE' : '✕ 差し戻し'}
          </span>
          <span className="text-xs text-zinc-400">{sent ? 'AIへ返した' : '未送信'}</span>
        </div>

        <textarea
          rows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="ひとことメモ（空でもOK）"
          className="w-full rounded-2xl border border-white/10 bg-zinc-950 p-3 text-sm text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onReject(card, comment.trim())}
            className="rounded-2xl border border-rose-500/40 py-3 text-sm font-bold text-rose-400 active:scale-[0.98] disabled:opacity-40"
          >
            ✕ 差し戻しにする
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onLike(card, comment.trim())}
            className="rounded-2xl border border-emerald-400/40 py-3 text-sm font-bold text-emerald-400 active:scale-[0.98] disabled:opacity-40"
          >
            ♥ LIKE にする
          </button>
        </div>

        {card.staged_review && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onUndo(card)}
            className="w-full rounded-2xl bg-white/10 py-2.5 text-sm font-semibold text-zinc-200 active:scale-[0.98] disabled:opacity-40"
          >
            ↶ 取り消す
          </button>
        )}
      </div>
    </div>
  );
}
