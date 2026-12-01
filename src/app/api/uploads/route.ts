import { NextResponse } from 'next/server';
import { storeDraftLetter, UploadError, MAX_UPLOAD_BYTES } from '@/lib/uploads';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!rateLimit('up:' + clientIp(req), 30, 10 * 60_000)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_UPLOAD_BYTES + 200_000) return NextResponse.json({ error: 'upload_size' }, { status: 413 });
  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) return NextResponse.json({ error: 'upload_type' }, { status: 400 });
    if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: 'upload_size' }, { status: 413 });
    const buf = Buffer.from(await file.arrayBuffer());
    const r = await storeDraftLetter(buf);
    return NextResponse.json(r, { status: 201 });
  } catch (e) {
    if (e instanceof UploadError) return NextResponse.json({ error: e.code }, { status: 415 });
    console.error('upload_failed');
    return NextResponse.json({ error: 'generic' }, { status: 500 });
  }
}
