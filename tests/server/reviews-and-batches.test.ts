import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/server/db.js';
import { createMediaStore } from '../../src/server/mediaStore.js';
import { createCardService } from '../../src/server/cardService.js';
import { createReviewService } from '../../src/server/reviewService.js';
import { createBatchService } from '../../src/server/batchService.js';

describe('reviewService', () => {
  it('supports LIKE with comment + use_as_reference, defer without batching, and Undo before publish', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-rev-'));
    const db = openDatabase(dir);
    const media = createMediaStore(dir, db);
    const cards = createCardService(db, media);
    const reviews = createReviewService(db, media);

    const m = media.save(Buffer.from('img'), 'image/png');
    const img = [{ kind: 'image' as const, media_hash: m.hash, mime_type: 'image/png' }];

    const [c1, c2] = cards.createCards([
      { project: 'deep-os', item_key: 'card-style', revision: 'r1', title: 'カード見た目', meta: { pr_number: 42, assignee: 'pm-web' }, media: img },
      { project: 'deep-os', item_key: 'footer', revision: 'r1', title: 'フッター', meta: { pr_number: 42, assignee: 'pm-web' }, media: img },
    ]).cards;

    const r1 = reviews.stageReview(c1.id, {
      decision: 'approved', use_as_reference: true, comment: '他もこの余白に揃えて',
    });
    expect(r1.use_as_reference).toBe(true);
    expect(r1.conclusion).toContain('お手本');

    reviews.deferCard(c2.id);
    expect(cards.getCard(c2.id)?.status).toBe('deferred');

    expect(cards.listCards({ status: 'undoable' }).map(c => c.id)).toEqual([c1.id]);
    reviews.undoReview(c1.id);
    expect(cards.listCards({ status: 'undoable' })).toEqual([]);
    expect(cards.getCard(c1.id)?.status).toBe('pending');
    reviews.stageReview(c1.id, { decision: 'approved', use_as_reference: true, comment: '他もこの余白に揃えて' });

    const r2 = reviews.stageReview(c2.id, { decision: 'rejected', reason_codes: ['layout'], comment: '少し狭い' });
    expect(r2.publish_state).toBe('staged');
    db.close();
  });

  it('partitions batches by assignee and preserves media still referenced by deferred card (Review Focus #3)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-pub-'));
    const db = openDatabase(dir);
    const media = createMediaStore(dir, db);
    const cards = createCardService(db, media);
    const reviews = createReviewService(db, media);

    const shared = media.save(Buffer.from('shared-before-png'), 'image/png');
    const unique = media.save(Buffer.from('unique-after-png'), 'image/png');

    const [c1, c2, c3] = cards.createCards([
      {
        project: 'p', item_key: 'a', revision: 'r1', title: 'A', meta: { pr_number: 7, assignee: 'worker-ui' },
        media: [{ kind: 'compare', before_media_hash: shared.hash, media_hash: unique.hash, mime_type: 'image/png' }],
      },
      { project: 'p', item_key: 'b', revision: 'r1', title: 'B', meta: { pr_number: 7, assignee: 'worker-api' }, media: [{ kind: 'image', media_hash: shared.hash, mime_type: 'image/png' }] },
      {
        project: 'p', item_key: 'c', revision: 'r1', title: 'C', meta: { pr_number: 7, assignee: 'worker-ui' },
        media: [{ kind: 'image', media_hash: shared.hash, mime_type: 'image/png' }],
      },
    ]).cards;

    reviews.stageReview(c1.id, { decision: 'approved' });
    reviews.stageReview(c2.id, { decision: 'rejected', reason_codes: ['behavior'], comment: '保存されない' });
    reviews.deferCard(c3.id);

    const published = reviews.publishScope({ project: 'p', scope_key: 'pr:7' });
    expect(cards.listCards({ status: 'undoable' })).toEqual([]);
    expect(published.batches.length).toBe(2);
    expect(published.batches.map((b) => b.assignee).sort()).toEqual(['worker-api', 'worker-ui']);
    expect(media.resolveFile(unique.hash)).toBeNull();
    expect(media.resolveFile(shared.hash)).not.toBeNull();
    expect(() => reviews.undoReview(c1.id)).toThrow();
    db.close();
  });

  it('changes a decision the agent already received: it goes out again as a new decision naming the one it replaces', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-change-'));
    const db = openDatabase(dir);
    const media = createMediaStore(dir, db);
    const cards = createCardService(db, media);
    const reviews = createReviewService(db, media);
    const batches = createBatchService(db);

    const m = media.save(Buffer.from('img'), 'image/png');
    const [card] = cards.createCards([
      { project: 'p', item_key: 'a', revision: 'r1', title: 'A', meta: { pr_number: 5, assignee: 'pm' }, media: [{ kind: 'image', media_hash: m.hash, mime_type: 'image/png' }] },
    ]).cards;

    reviews.stageReview(card.id, { decision: 'approved' });
    const [first] = reviews.publishScope({ project: 'p' }).batches;
    batches.ackBatch(first.id);
    expect(batches.verifyScope({ project: 'p', pr: 5 }).passed).toBe(true);

    // Swiped right by mistake: change it to a rejection afterwards.
    reviews.stageReview(card.id, { decision: 'rejected', reason_codes: ['layout'], comment: 'やっぱり崩れている' });
    expect(cards.getCard(card.id)?.status).toBe('rejected');
    expect(cards.listCards({ status: 'decided' }).map((c) => c.id)).toEqual([card.id]);
    expect(batches.verifyScope({ project: 'p', pr: 5 }).passed).toBe(false);
    const [staged] = batches.exportBatches({ project: 'p', include_staged: true, status: 'ready' }).filter((b) => b.status === 'staged');
    expect(staged.rejected_items[0].replaces).toMatchObject({ batch_id: first.id, decision: 'approved' });

    // Undoing the change brings back the decision that was already sent, not an undecided card.
    expect(reviews.undoReview(card.id).status).toBe('approved');
    expect(cards.getCard(card.id)?.status).toBe('approved');

    reviews.stageReview(card.id, { decision: 'rejected', reason_codes: ['layout'] });
    const [second] = reviews.publishScope({ project: 'p' }).batches;
    const claimed = batches.claimBatches({ project: 'p', assignee: 'pm' }) as { batch_id: string; rejected_items: Array<{ item_key: string; replaces?: unknown }> };
    expect(claimed.batch_id).toBe(second.id);
    expect(claimed.rejected_items).toEqual([
      expect.objectContaining({ item_key: 'a', replaces: expect.objectContaining({ batch_id: first.id, decision: 'approved' }) }),
    ]);
    // The first batch keeps what was sent then.
    expect(batches.exportBatches({ batch_id: first.id })[0].approved_items).toEqual([expect.not.objectContaining({ replaces: expect.anything() })]);
    db.close();
  });
});
