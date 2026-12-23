import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, glossaryTerms, normalizeGlossaryTerm } from "@mod-l10n/db";
import { GLOSSARY_DOMAINS } from "@mod-l10n/shared";
import { requireAdmin } from "@/lib/admin";

const patchGlossarySchema = z.object({
  sourceText: z.string().trim().min(1).max(200).optional(),
  targetText: z.string().trim().min(1).max(200).optional(),
  domain: z.enum(GLOSSARY_DOMAINS).optional(),
  context: z.string().trim().max(240).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const parsed = patchGlossarySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ message: "参数不合法" }, { status: 400 });
  }

  const db = getDb();
  const updateSet: Record<string, unknown> = {};
  if (parsed.data.sourceText) {
    updateSet.sourceText = parsed.data.sourceText;
    updateSet.sourceNormalized = normalizeGlossaryTerm(parsed.data.sourceText);
  }
  if (parsed.data.targetText) updateSet.targetText = parsed.data.targetText;
  if (parsed.data.domain) updateSet.domain = parsed.data.domain;
  if (parsed.data.context !== undefined) updateSet.context = parsed.data.context;

  const [updated] = await db
    .update(glossaryTerms)
    .set(updateSet)
    .where(eq(glossaryTerms.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json({ message: "术语不存在" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, item: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const db = getDb();
  await db.delete(glossaryTerms).where(eq(glossaryTerms.id, id));
  return NextResponse.json({ ok: true, deletedId: id });
}
