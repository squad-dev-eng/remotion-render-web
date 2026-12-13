import { NextResponse, type NextRequest } from 'next/server';
import { startRender } from '@/lib/render-manager';
import { ImportError, toFriendlyMessage } from '@/lib/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Context {
  params: { id: string };
}

export async function POST(request: NextRequest, { params }: Context): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'A JSON body with compositionId is required.' }, { status: 400 });
  }

  const compositionId =
    body && typeof body === 'object' && typeof (body as { compositionId?: unknown }).compositionId === 'string'
      ? (body as { compositionId: string }).compositionId
      : null;

  if (!compositionId) {
    return NextResponse.json({ error: 'Choose a composition to render.' }, { status: 400 });
  }

  try {
    const job = startRender(params.id, compositionId);
    return NextResponse.json({ job }, { status: 201 });
  } catch (error) {
    const message = toFriendlyMessage(error, 'The render could not be started.');
    const status = error instanceof ImportError ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
