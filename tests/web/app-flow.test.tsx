// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/server/app.js';
import { openDatabase } from '../../src/server/db.js';
import { createMediaStore } from '../../src/server/mediaStore.js';
import { App } from '../../web/src/App.js';

// Runs the real web UI against the real server in-process: fetch() is routed to the Hono app.
let service: ReturnType<typeof createApp>;
let dir: string;

async function call(method: string, url: string, body?: unknown) {
  const res = await service.app.request(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json() as Promise<any>;
}

function start(opts: { autoPublish?: boolean } = {}) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-appflow-'));
  service = createApp({ dataDir: dir, ...opts });
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    service.app.request(new URL(String(input), 'http://localhost').pathname + new URL(String(input), 'http://localhost').search, init));
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function pushCards(n: number, scope = 1) {
  // jsdom replaces Blob/FormData, so store the image directly instead of uploading it.
  const db = openDatabase(dir);
  const media = createMediaStore(dir, db).save(PNG, 'image/png');
  db.close();
  const cards = Array.from({ length: n }, (_, i) => ({
    project: 'demo', item_key: `k${scope}-${i}`, revision: 'abc1234', title: `カード${i + 1}`, meta: { pr_number: scope, assignee: 'pm' },
    media: [{ kind: 'image', media_hash: media.hash, mime_type: 'image/png' }],
  }));
  const res = await call('POST', '/api/v1/cards', { cards });
  if (!res.cards?.length) throw new Error(JSON.stringify(res));
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => vi.useRealTimers());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  service.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('web UI against the real server', () => {
  it('a LIKE with a comment reaches the AI export as approved_items[].comment', async () => {
    start();
    await pushCards(1);
    render(<App />);
    await screen.findByRole('heading', { name: 'カード1' });

    fireEvent.change(screen.getByPlaceholderText(/メモ/), { target: { value: 'ここを直して' } });
    fireEvent.click(screen.getByRole('button', { name: /LIKE/ }));
    await screen.findByText('確認待ちカードはありません');
    const publish = await screen.findByRole('button', { name: '確定してAIへ返す' });
    await waitFor(() => expect(publish.closest('[style]')?.getAttribute('style')).toContain('visible'));
    fireEvent.click(publish);
    await waitFor(async () => expect((await call('GET', '/api/v1/batches/ready')).batches).toHaveLength(1));

    const claimed = await call('POST', '/api/v1/batches/claim', { project: 'demo', assignee: 'pm' });
    expect(claimed.summary).toMatchObject({ approved: 1, rejected: 0, remaining_unreviewed: 0 });
    expect(claimed.approved_items).toEqual([expect.objectContaining({ item_key: 'k1-0', comment: 'ここを直して' })]);
  });

  it('確定 right after the reject sheet closes still sends that reject, even on a slow connection', async () => {
    start();
    await pushCards(2);
    // Hold every review POST until released, like a phone on a slow network.
    const held: Array<() => void> = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST' && String(input).endsWith('/review')
        ? new Promise<void>((r) => held.push(r)).then(() => realFetch(input, init))
        : realFetch(input, init));
    render(<App />);
    await screen.findByRole('heading', { name: 'カード1' });

    fireEvent.click(screen.getByRole('button', { name: /BAD/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'レイアウト崩れ' }));
    fireEvent.click(screen.getByRole('button', { name: '差し戻しを確定' }));
    await flush();
    const publish = screen.getByRole('button', { name: '確定してAIへ返す' });
    expect(publish.closest('[style]')?.getAttribute('style')).toContain('visible');
    fireEvent.click(publish);
    await flush();
    for (const release of held.splice(0)) release();
    await waitFor(async () => expect((await call('GET', '/api/v1/batches/ready')).batches).toHaveLength(1));
    const claimed = await call('POST', '/api/v1/batches/claim', { project: 'demo' });
    expect(claimed.rejected_items).toEqual([expect.objectContaining({ item_key: 'k1-0', reasons: ['layout'] })]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'カード2' })).toBeTruthy());
    expect(screen.queryByRole('heading', { name: 'カード1' })).toBeNull();
  });

  it('with auto publish, the last decision of a scope is sent after the delay without pressing anything', async () => {
    start({ autoPublish: true });
    await pushCards(2);
    render(<App />);
    await screen.findByRole('heading', { name: 'カード1' });
    expect(screen.queryByRole('button', { name: '確定してAIへ返す' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /LIKE/ }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'カード1' })).toBeNull());
    await flush();
    // Every decision can be taken back right away; only the last one of the scope announces the send.
    await screen.findByText('♥ LIKE しました');
    expect(screen.getByRole('button', { name: '取り消す' })).toBeTruthy();
    expect(screen.queryByText('まもなくAIへ返します')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /LIKE/ }));
    await screen.findByText('まもなくAIへ返します', undefined, { timeout: 2000 });
    expect((await call('GET', '/api/v1/batches/ready')).batches).toHaveLength(0);
    await waitFor(async () => expect((await call('GET', '/api/v1/batches/ready')).batches).toHaveLength(1), { timeout: 7000 });
    expect(screen.queryByText('まもなくAIへ返します')).toBeNull();
  }, 10000);

  it('取り消す brings the last card of the scope back instead of sending', async () => {
    start({ autoPublish: true });
    await pushCards(1);
    render(<App />);
    await screen.findByRole('heading', { name: 'カード1' });
    fireEvent.click(screen.getByRole('button', { name: /LIKE/ }));
    fireEvent.click(await screen.findByRole('button', { name: '取り消す' }, { timeout: 2000 }));
    await screen.findByRole('heading', { name: 'カード1' });
    const { cards } = await call('GET', '/api/v1/cards?status=active');
    expect(cards.map((c: { status: string }) => c.status)).toEqual(['pending']);
    expect((await call('GET', '/api/v1/batches/ready')).batches).toHaveLength(0);
  });

  it('取り消す right after a swipe puts the card back, even when other cards are still left', async () => {
    start();
    await pushCards(2);
    render(<App />);
    await screen.findByRole('heading', { name: 'カード1' });
    fireEvent.click(screen.getByRole('button', { name: /LIKE/ }));
    await screen.findByText('♥ LIKE しました');
    expect(screen.getByRole('heading', { name: 'カード2' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取り消す' }));
    await screen.findByRole('heading', { name: 'カード1' });
    expect((await call('GET', '/api/v1/cards?status=undoable')).cards).toEqual([]);
  });

  it('判定済み lists the decided cards, and a decision already sent to the AI can be changed later', async () => {
    start();
    await pushCards(1);
    const [card] = (await call('GET', '/api/v1/cards?status=active')).cards;
    await call('POST', `/api/v1/cards/${card.id}/review`, { decision: 'approved' });
    await call('POST', '/api/v1/batches/publish', {});
    const first = await call('POST', '/api/v1/batches/claim', { project: 'demo' });
    await call('POST', `/api/v1/batches/${first.batch_id}/ack`);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '判定済み (1)' }));
    fireEvent.click(await screen.findByRole('button', { name: /カード1/ }));
    const sheet = await screen.findByRole('dialog', { name: '判定を変える' });
    expect(sheet.textContent).toContain('AIへ返した');
    fireEvent.change(screen.getByPlaceholderText('ひとことメモ（空でもOK）'), { target: { value: '文字が切れている' } });
    fireEvent.click(screen.getByRole('button', { name: '✕ 差し戻しにする' }));
    expect((screen.getByPlaceholderText(/自由記述/) as HTMLTextAreaElement).value).toBe('文字が切れている');
    fireEvent.click(screen.getByRole('button', { name: 'レイアウト崩れ' }));
    fireEvent.click(screen.getByRole('button', { name: '差し戻しを確定' }));
    await screen.findByText('✕ 差し戻しを記録しました');
    await screen.findByText('未送信');

    fireEvent.click(screen.getByRole('button', { name: '確定して返す' }));
    await waitFor(async () => expect((await call('GET', '/api/v1/batches/ready')).batches).toHaveLength(1));
    const second = await call('POST', '/api/v1/batches/claim', { project: 'demo' });
    expect(second.rejected_items).toEqual([
      expect.objectContaining({
        item_key: 'k1-0',
        reasons: ['layout'],
        comment: '文字が切れている',
        replaces: expect.objectContaining({ batch_id: first.batch_id, decision: 'approved' }),
      }),
    ]);
  });
});

