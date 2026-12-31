// ============================================================
// Permanent Record filing - Fangorn integration (SERVER ONLY)
//
// Files a SHA-256 fingerprint + public metadata for each published
// record (minutes, notices, news) in the city's Fangorn repos. Each
// filing is settled on Base, a production public ledger, so anyone
// can re-hash a posted PDF and check it against what the city filed.
//
// How it gets there: Fangorn's hosted publishing. The site sends the
// records to the city's Fangorn view with a token that can only
// publish to the city's three repos. Fangorn signs with the city
// account's wallet, submits the transaction and pays the network fee,
// so this site holds no wallet key, no funds and no storage account.
//
// Design rules (do not break these):
//  1. HASH ONLY - document bytes and text never leave the city's own
//     storage. Filings are permanent: a PDF posted by mistake can be
//     pulled from Supabase, a filing can't be pulled from anywhere.
//  2. NEVER BLOCKING - if filing fails or isn't configured, uploads
//     still succeed. The hourly sweep (src/lib/anchor-sweep.js) retries.
//  3. ENV-GATED - with no FANGORN_TOKEN nothing is filed and rows wait
//     as 'pending'. See README-FANGORN.md.
//  4. MAINNET ONLY - nothing is marked filed unless the view says it
//     publishes to Base (see checkView).
// ============================================================

import { createHash } from 'node:crypto';
import { logbook } from '@fangorn-network/logbook';

/** The network filings settle on, as Fangorn names it. */
export const NETWORK = 'base';

/** The city's Fangorn view. Public address, not a secret. */
const VIEW_URL = (process.env.FANGORN_VIEW_URL || 'https://fangorn.network/apps/piedmont-city-records').replace(/\/$/, '');

// One repo per kind of record, all under the city's publisher address.
export const REPOS = {
  minutes: 'piedmont-minutes',
  notices: 'piedmont-notices',
  news: 'piedmont-news',
};

/** SHA-256 hex of a Buffer/Uint8Array/string. */
export function sha256Of(data) {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Canonical fingerprint for a news item: hash the published
 * fields in a fixed order so the same content always yields the
 * same hash regardless of DB row ordering.
 */
export function newsSha256({ title, body, content, published_at }) {
  const canonical = JSON.stringify({
    title: title || '',
    body: body || '',
    content: content || '',
    published_at: published_at || '',
  });
  return sha256Of(canonical);
}

/** True when the server has everything it needs to file. */
export function anchoringEnabled() {
  return Boolean(process.env.FANGORN_TOKEN);
}

// Fangorn answers once the filing is read back from the ledger, which can take
// minutes when its connection to Base is rate-limited. Staff wait on an upload, so
// that gives up sooner and leaves the record to the sweep, which can wait.
const UPLOAD_WAIT = 40_000;
const timedFetch = (ms) => (url, init) => fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(ms) });

// Fangorn runs test and production networks side by side. Ask the view which
// one it's on before the first filing, so a view made on the test network
// can never produce a "permanent" record. A pass is remembered; a failure isn't.
let _viewOk = false;
async function checkView() {
  if (_viewOk) return;
  const res = await timedFetch(20_000)(`${VIEW_URL}/api.json`);
  if (!res.ok) throw new Error(`Fangorn view ${VIEW_URL} answered ${res.status}. Has it been created?`);
  const view = await res.json();
  if (view.network !== NETWORK) throw new Error(`Fangorn view is on "${view.network}", not "${NETWORK}". Nothing was filed.`);
  if (!view.publish) throw new Error('Publishing is turned off on the Fangorn view.');
  _viewOk = true;
}

/**
 * File records, at most one repo commit per kind, in one transaction.
 *
 * @param {Array<{kind: 'minutes'|'notices'|'news', id: string, payload: object}>} records
 *   `id` is the Supabase row id; filing an id again adds a new version of it.
 *   `payload` is public metadata and MUST already include sha256.
 * @param {{wait?: number}} [options]  how long to wait for Fangorn, in ms
 * @returns {Promise<Record<string, {tx: string, cid: string, publisher: string}>>} by record id
 */
export async function fileRecords(records, { wait = UPLOAD_WAIT } = {}) {
  if (!anchoringEnabled()) throw new Error('Filing is not configured (missing FANGORN_TOKEN).');
  if (!records?.length) throw new Error('No records to file.');
  for (const r of records) {
    if (!REPOS[r.kind]) throw new Error(`Unknown record kind: ${r.kind}`);
    if (!/^[0-9a-f]{64}$/.test(r.payload?.sha256 || '')) throw new Error(`Record ${r.id} has no fingerprint.`);
  }
  await checkView();

  const lb = logbook({ app: VIEW_URL, token: process.env.FANGORN_TOKEN, every: 0, fetch: timedFetch(wait) });
  for (const r of records) lb.log(REPOS[r.kind], r.payload, { id: r.id, type: r.payload.kind });
  const answers = await lb.flush();

  const filed = {};
  for (const { publisher, commits } of answers) {
    for (const { cids, txHash } of commits || []) {
      for (const [id, cid] of Object.entries(cids || {})) filed[id] = { tx: txHash, cid, publisher };
    }
  }
  for (const r of records) {
    const f = filed[r.id];
    if (!f?.cid || !f.publisher || !/^0x[0-9a-f]{64}$/i.test(f.tx || '')) {
      throw new Error(`Fangorn's answer has no receipt for record ${r.id}.`);
    }
  }
  return filed;
}

/**
 * The columns to save once a row is filed. A filing made on the test
 * network (Aug-Dec 2026) moves to anchor_prior instead of being lost.
 */
export function filedFields(row, { tx, cid, publisher }) {
  return {
    anchor_status: 'anchored',
    anchor_network: NETWORK,
    anchor_publisher: publisher,
    anchor_tx: tx,
    anchor_vertex_cid: cid,
    anchor_commit_cid: null, // the hosted publisher reports the record's id, not the commit's
    anchored_at: new Date().toISOString(),
    anchor_error: null,
    ...(testFiling(row) && { anchor_prior: testFiling(row) }),
  };
}

/** The row's test-network filing, if that's what its anchor columns still hold. */
function testFiling(row) {
  if (!row.anchor_tx || row.anchor_network === NETWORK) return null;
  return {
    network: row.anchor_network || 'arbitrumSepolia',
    tx: row.anchor_tx,
    record_cid: row.anchor_vertex_cid || null,
    commit_cid: row.anchor_commit_cid || null,
    filed_at: row.anchored_at || null,
  };
}

/**
 * File-and-report wrapper used by the admin upload routes.
 * Files a single record and writes the result back to its row.
 * NEVER throws - returns { anchored, error } so callers can pass
 * a warning to the admin UI without failing the upload.
 *
 * @param {object} supabase  server-side Supabase client (staff session)
 * @param {string} table     'minutes' | 'public_notices' | 'news'
 * @param {'minutes'|'notices'|'news'} kind
 * @param {object} row       the inserted/updated DB row (must have .id)
 * @param {object} payload   metadata to file (must include sha256)
 */
export async function tryAnchorRecord(supabase, table, kind, row, payload) {
  if (!anchoringEnabled()) {
    return { anchored: false, error: null }; // silently off - row stays 'pending'
  }
  try {
    const filed = await fileRecords([{ kind, id: row.id, payload }]);
    const fields = filedFields(row, filed[row.id]);
    const { error } = await supabase.from(table).update(fields).eq('id', row.id);
    if (error) throw new Error(`Filed, but the database update failed: ${error.message}`);
    return { anchored: true, error: null, ...fields };
  } catch (err) {
    const message = err?.message || 'Unknown filing error';
    // Best-effort: record the failure so the sweep can retry it.
    try {
      await supabase.from(table)
        .update({ anchor_status: 'failed', anchor_error: message.slice(0, 500) })
        .eq('id', row.id);
    } catch { /* leave as pending */ }
    return { anchored: false, error: message };
  }
}

/**
 * Public metadata payload builders - everything here is already
 * public on the website; the filing adds no new information,
 * only proof of what was published and when.
 */
const earlier = (row) => {
  const e = testFiling(row) || row.anchor_prior;
  return e ? { earlier_filing: { network: e.network, tx: e.tx, record_cid: e.record_cid, filed_at: e.filed_at } } : {};
};

export function minutesPayload(m) {
  return {
    kind: 'council-minutes',
    publisher: 'City of Piedmont, Alabama',
    title: m.title,
    meeting_date: m.meeting_date,
    file_url: m.file_url,
    sha256: m.sha256,
    algo: 'sha256',
    posted_at: m.created_at || new Date().toISOString(),
    ...earlier(m),
  };
}

export function noticePayload(n) {
  return {
    kind: n.category === 'bid' ? 'bid-request' : 'public-notice',
    publisher: 'City of Piedmont, Alabama',
    title: n.title,
    posted_date: n.posted_date,
    closes_date: n.closes_date || null,
    file_url: n.file_url,
    sha256: n.sha256,
    algo: 'sha256',
    posted_at: n.created_at || new Date().toISOString(),
    ...earlier(n),
  };
}

export function newsPayload(n) {
  return {
    kind: 'city-news',
    publisher: 'City of Piedmont, Alabama',
    title: n.title,
    slug: n.slug,
    published_at: n.published_at,
    sha256: n.sha256,
    algo: 'sha256',
    // Silent-edit protection: each revision names the fingerprint
    // it replaced, so the version chain is explicit.
    supersedes_sha256: n.prev_sha256 || null,
    ...earlier(n),
  };
}
