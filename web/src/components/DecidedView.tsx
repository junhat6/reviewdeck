import type { CardDetail, ScopeSummary } from '../../../src/shared/types.js';

interface DecidedViewProps {
  scopes: ScopeSummary[];
  /** Approved and rejected cards, most recently decided first. */
  cards: CardDetail[];
  onSelectScope: (project: string, scopeKey: string) => void;
  onPublishScope: (project: string, scopeKey: string) => void;
  onCopyScopeJson: (project: string, scopeKey: string) => void;
  onOpenCard: (card: CardDetail) => void;
}

const keyOf = (project: string, scopeKey: string) => `${project}::${scopeKey}`;

/** Cards already decided, grouped by PR (scope), so a decision can be opened and changed later. */
export function DecidedView({
  scopes,
  cards,
  onSelectScope,
  onPublishScope,
  onCopyScopeJson,
  onOpenCard,
}: DecidedViewProps) {
  const byScope = new Map<string, CardDetail[]>();
  for (const c of cards) {
    const k = keyOf(c.project, c.scope_key);
    byScope.set(k, [...(byScope.get(k) ?? []), c]);
  }
  // Scopes with the newest decision first, then scopes that only have cards left to review.
  const order = [...byScope.keys()];
  for (const s of scopes) if (!byScope.has(keyOf(s.project, s.scope_key))) order.push(keyOf(s.project, s.scope_key));
  const scopeMap = new Map(scopes.map((s) => [keyOf(s.project, s.scope_key), s]));
  const groups = order.map((k) => ({ scope: scopeMap.get(k), cards: byScope.get(k) ?? [] })).filter((g) => g.scope);

  if (groups.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-center text-sm text-zinc-400">
        まだ判定したカードはありません
      </div>
    );
  }

  return (
    <div className="h-full space-y-3 overflow-y-auto pb-6">
      {groups.map(({ scope: s, cards: decided }) => {
        if (!s) return null;
        const remaining = s.pending_count + s.deferred_count;
        return (
          <section
            key={keyOf(s.project, s.scope_key)}
            className="rounded-3xl border border-white/10 bg-zinc-900/90 p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-bold text-white">{s.project}</span>
                <span className="truncate text-sm font-semibold text-zinc-200">{s.scope_key}</span>
              </div>
              {remaining > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectScope(s.project, s.scope_key)}
                  className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-zinc-950 active:scale-95"
                >
                  残り {remaining} を見る
                </button>
              )}
            </div>

            {s.staged_count > 0 ? (
              <div className="flex items-center justify-between rounded-2xl bg-emerald-950/45 px-3 py-2 text-xs">
                <span className="text-emerald-200">未送信 {s.staged_count}件</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCopyScopeJson(s.project, s.scope_key)}
                    className="rounded-full bg-white/10 px-2.5 py-1 font-semibold text-white"
                  >
                    JSONコピー
                  </button>
                  <button
                    type="button"
                    onClick={() => onPublishScope(s.project, s.scope_key)}
                    className="rounded-full bg-emerald-500 px-3 py-1 font-bold text-zinc-950"
                  >
                    確定して返す
                  </button>
                </div>
              </div>
            ) : (
              s.approved_count + s.rejected_count > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onCopyScopeJson(s.project, s.scope_key)}
                    className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-zinc-200 active:scale-95"
                  >
                    JSONコピー
                  </button>
                </div>
              )
            )}

            {decided.length > 0 && (
              <ul className="divide-y divide-white/5 border-t border-white/5">
                {decided.map((c) => {
                  const liked = c.status === 'approved';
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => onOpenCard(c)}
                        className="flex w-full items-center gap-2.5 py-2.5 text-left text-sm active:bg-white/5"
                      >
                        <span className={`w-4 shrink-0 font-bold ${liked ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {liked ? '♥' : '✕'}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-zinc-100">{c.title}</span>
                        {c.staged_review && <span className="shrink-0 text-[11px] text-emerald-300">未送信</span>}
                        <span className="shrink-0 text-zinc-500">›</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
