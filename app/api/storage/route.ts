import { NextResponse } from 'next/server';
import { getStorageSummary } from '@/lib/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const storage = await getStorageSummary();
    return NextResponse.json({ storage });
  } catch (error) {
    console.error('Storage measurement failed:', error);
    return NextResponse.json(
      { error: 'Storage usage could not be measured. Check the server logs and try again.' },
      { status: 500 }
    );
  }
}
