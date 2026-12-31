// ============================================================
// Permanent Record sweep (SERVER ONLY)
//
// Files every published record that isn't on the production ledger
// yet: new ones an upload couldn't file, and the ones filed on
// Fangorn's test network before January 2027. Called every hour by
// the database (public.file_records_call), through
// /api/cron/file-records, and does nothing when nothing is waiting.
//
// A filing is permanent, so each PDF is downloaded and hashed again
// first. If the posted file no longer matches its stored fingerprint,
// that record is held back with an error instead of being filed.
// (News is text that staff edit, so a changed article is a new version.)
// ============================================================

import 'server-only';
import {
  NETWORK, anchoringEnabled, fileRecords, filedFields, newsSha256, sha256Of,
  minutesPayload, noticePayload, newsPayload,
} from '@/lib/fangorn-anchor';

const BATCH = 40; // records a run: about 10 s of PDF downloads, then one transaction

const TABLES = [
  { table: 'minutes', kind: 'minutes', pdf: true, payload: minutesPayload },
  { table: 'public_notices', kind: 'notices', pdf: true, payload: noticePayload },
  { table: 'news', kind: 'news', pdf: false, payload: newsPayload },
];

const waiting = (query) => query
  .neq('anchor_status', 'skipped')
  .or(`anchor_status.neq.anchored,anchor_network.is.null,anchor_network.neq.${NETWORK}`);

async function currentSha256(t, row) {
  if (!t.pdf) return newsSha256(row);
  const res = await fetch(row.file_url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Could not download the posted file (HTTP ${res.status}).`);
  return sha256Of(Buffer.from(await res.arrayBuffer()));
}

export async function sweepRecords(supabase) {
  if (!anchoringEnabled()) return { configured: false, filed: 0 };

  // A record still showing its test-network filing keeps it until the new one lands.
  const fail = (t, row, message) => supabase.from(t.table).update({
    ...(row.anchor_status !== 'anchored' && { anchor_status: 'failed' }),
    anchor_error: message.slice(0, 500),
  }).eq('id', row.id);

  const picked = [];
  for (const t of TABLES) {
    if (picked.length >= BATCH) break;
    const { data, error } = await waiting(supabase.from(t.table).select('*'))
      .order('anchor_error', { ascending: true, nullsFirst: true }) // records that failed before go last
      .order('created_at', { ascending: true })
      .limit(BATCH - picked.length);
    if (error) throw new Error(`${t.table}: ${error.message}`);
    picked.push(...data.map((row) => ({ t, row })));
  }

  const ready = [], held = [];
  const queue = [...picked];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = queue.shift());) {
      const { t, row } = job;
      try {
        const sha256 = await currentSha256(t, row);
        const changed = row.sha256 && row.sha256 !== sha256;
        if (changed && t.pdf) throw new Error('The posted file no longer matches its stored fingerprint. Not filed; check the record.');
        // News is edited in place: a changed article is a new version that names the one it replaces.
        ready.push({ t, was: row.sha256, row: { ...row, sha256, ...(changed && { prev_sha256: row.sha256 }) } });
      } catch (err) {
        held.push({ table: t.table, id: row.id, title: row.title, error: err.message });
        await fail(t, row, err.message);
      }
    }
  }));

  let filed = 0;
  if (ready.length) {
    let receipts;
    try {
      receipts = await fileRecords(ready.map(({ t, row }) => ({ kind: t.kind, id: row.id, payload: t.payload(row) })), { wait: 200_000 });
    } catch (err) {
      await Promise.all(ready.map(({ t, row }) => fail(t, row, err.message)));
      throw err;
    }
    for (const { t, was, row } of ready) {
      // Only if the row is still the version just filed: staff may have edited it meanwhile.
      let update = supabase.from(t.table).update({
        sha256: row.sha256,
        ...(row.prev_sha256 && { prev_sha256: row.prev_sha256 }),
        ...filedFields(row, receipts[row.id]),
      }).eq('id', row.id);
      update = was ? update.eq('sha256', was) : update.is('sha256', null);
      const { data, error } = await update.select('id');
      if (error) held.push({ table: t.table, id: row.id, title: row.title, error: `Filed, but not saved: ${error.message}` });
      else filed += data.length;
    }
  }

  const left = {};
  for (const t of TABLES) {
    const { count } = await waiting(supabase.from(t.table).select('id', { count: 'exact', head: true }));
    left[t.table] = count;
  }
  return { configured: true, filed, held, left };
}
