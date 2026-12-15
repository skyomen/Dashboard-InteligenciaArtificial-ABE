import { NextResponse, type NextRequest } from 'next/server';
import { removerWidget } from '@/lib/server/ia-estado';

/** `DELETE /api/ia/widgets/:id` → remove, 204 (DEC-0093). Idempotente: id
 * inexistente também responde 204 (o estado desejado — "esse widget não existe
 * mais" — já é verdade). */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await removerWidget(id);
  return new NextResponse(null, { status: 204 });
}
