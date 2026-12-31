// ============================================================
// POST /api/cron/file-records -> file waiting records (see
// src/lib/anchor-sweep.js). Called hourly by the database, which
// proves itself with a secret only it and the service role can read.
// ============================================================

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { sweepRecords } from '@/lib/anchor-sweep';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300; // most of it waiting on Fangorn

function same(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(request) {
  const sent = request.headers.get('x-cron-secret');
  if (!sent) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });

  const supabase = createAdminClient();
  const { data: secret } = await supabase.rpc('file_records_secret');
  if (!secret || !same(sent, secret)) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });

  try {
    return NextResponse.json(await sweepRecords(supabase));
  } catch (err) {
    console.error('file-records:', err);
    return NextResponse.json({ error: err.message }, { status: 502 });
  }
}
