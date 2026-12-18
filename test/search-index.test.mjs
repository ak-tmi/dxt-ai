import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../src/server/store.mjs';

const post = (id, at, author, title, text, handle = null) => ({ id, publishedAt: at, channelId: 3, channel: 'Online Media', author, handle, title, text, url: null, sentiment: null, campaignIds: [1], metrics: {} });
const POSTS = [
  post('p1', '2026-12-10T01:00:00Z', 'Electric Weekly', 'Mobil listrik', 'BYD Atto 1 jadi mobil listrik terlaris'),
  post('p2', '2026-12-11T01:00:00Z', 'Oto News', 'ELECTRIC cars sell', 'Electricity prices and the EV market'),
  post('p3', '2026-12-12T01:00:00Z', 'Rina', '', 'ÖKO Strom für alle; ĐIỆN xe điện mới', '@rina_ev'),
  post('p4', '2026-12-13T01:00:00Z', 'สำนักข่าว', '', 'รถยนต์ไฟฟ้า BYD ขายดีที่สุด'),
  post('p5', '2026-12-14T01:00:00Z', 'Budi', 'Sea Lion 7 review', 'The sea lion is quiet; promo 50% off; code a_b'),
  post('p6', '2026-12-15T01:00:00Z', 'Sari', '', 'Terlaris bulan ini: Wuling. Laris manis!'),
  post('p7', '2026-11-01T01:00:00Z', 'Old Electric', 'old', 'electric news from long ago'),
];
const QUERIES = ['electric', 'ELECTRIC', 'electricity', 'öko', 'ĐIỆN', 'điện', 'รถยนต์ไฟฟ้า', 'elec*', 'l?ris', 'lar*s', '"sea lion"', 'sea lion', '50%', 'a_b', 'rina', '@rina_ev', 'weekly', 'nothing-here', 'ev', 'mobil listrik'];
const SINCE = Date.parse('2026-12-01T00:00:00Z') / 1000;
const sorted = (s) => [...(s || [])].sort();

test('search index: finds exactly what the posts-table search finds, and follows edits and deletes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fts-')), file = path.join(dir, 'app.db');
  try {
    // A database from before the index: posts stored, index not built yet.
    let s = openStore(file);
    for (const p of POSTS) s.upsertMention(p);
    s.close();
    s = openStore(file);
    assert.equal(s.searchIndexStatus().ready, true, 'a database that was empty when first opened is ready at once');
    s.close();
    { const db = new (await_sqlite())(file); db.exec("DELETE FROM kv WHERE k IN ('searchIndex', 'searchIndexAt'); DELETE FROM search_fts"); db.close(); }
    s = openStore(file, { searchIndexFrom: 0 });
    assert.equal(s.searchIndexStatus().ready, false, 'posts stored before the index: not ready');
    const before = {};
    for (const q of QUERIES) for (const scope of ['all', 'mentions', 'authors']) before[`${scope}:${q}`] = sorted(s.searchIds(SINCE, q, scope));
    // Indexed in steps of 2.
    let steps = 0; while (!s.indexSearchBatch(2)) steps++;
    assert.ok(steps >= 3, 'built in several steps'); assert.equal(s.searchIndexStatus().ready, true);
    for (const q of QUERIES) for (const scope of ['all', 'mentions', 'authors']) assert.deepEqual(sorted(s.searchIds(SINCE, q, scope)), before[`${scope}:${q}`], `${scope}: ${q}`);
    // Spot checks of what those are.
    assert.deepEqual(before['all:electric'], ['p1', 'p2'], 'author, title and text; the old post is outside the period');
    assert.deepEqual(before['mentions:electric'], ['p2']);
    assert.deepEqual(before['authors:electric'], ['p1']);
    assert.deepEqual(before['all:öko'], ['p3']); assert.deepEqual(before['all:điện'], ['p3']);
    assert.deepEqual(before['all:l?ris'], ['p6']); assert.deepEqual(before['all:50%'], ['p5']); assert.deepEqual(before['all:a_b'], ['p5']);
    // Edits and deletes reach the index.
    s.upsertMention({ ...POSTS[5], text: 'Sekarang tentang listrik saja' });
    assert.deepEqual(sorted(s.searchIds(SINCE, 'wuling', 'mentions')), []);
    assert.deepEqual(sorted(s.searchIds(SINCE, 'sekarang', 'mentions')), ['p6']);
    s.upsertMention(post('p8', '2026-12-16T01:00:00Z', 'New', '', 'brand new electric post'));
    assert.deepEqual(sorted(s.searchIds(SINCE, 'electric', 'mentions')), ['p2', 'p8']);
    s.removeMentions(['p8']);
    assert.deepEqual(sorted(s.searchIds(SINCE, 'electric', 'mentions')), ['p2']);
    s.pruneMentions(Date.parse('2026-12-11T12:00:00Z') / 1000);
    assert.deepEqual(sorted(s.searchIds(0, 'electric', 'all')), [], 'pruned posts leave the index');
    s.close();
    // Below the size where the index pays off, the period is read directly; the result is the same.
    s = openStore(file);
    assert.deepEqual(sorted(s.searchIds(0, 'listrik', 'mentions')), ['p6']);
    s.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

import { DatabaseSync } from 'node:sqlite';
function await_sqlite() { return DatabaseSync; }
