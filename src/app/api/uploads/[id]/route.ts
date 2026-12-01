import { NextResponse } from 'next/server';
import { deleteDraftLetter } from '@/lib/uploads';

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { key } = await req.json().catch(() => ({ key: '' }));
  if (!/^[0-9a-f-]{36}$/.test(id) || typeof key !== 'string') return NextResponse.json({ error: 'validation' }, { status: 400 });
  const ok = await deleteDraftLetter(id, key);
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
