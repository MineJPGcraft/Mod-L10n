import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb, translationArtifacts } from "@mod-l10n/db";
import { getR2Storage } from "@mod-l10n/storage";
import { requireAdmin } from "@/lib/admin";
import { ensureArtifactPackDownloadUrl } from "@/lib/data";

const patchArtifactSchema = z.object({
  isPublic: z.boolean().optional(),
  action: z.enum(["rebuild_pack"]).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const body = patchArtifactSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ message: "参数不合法" }, { status: 400 });
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(translationArtifacts)
    .where(eq(translationArtifacts.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ message: "翻译成品不存在" }, { status: 404 });
  }

  if (body.data.action === "rebuild_pack") {
    const storage = getR2Storage();
    if (existing.packR2Key) {
      await storage.deleteObject(existing.packR2Key).catch(() => {});
    }
    await db
      .update(translationArtifacts)
      .set({ packR2Key: null, updatedAt: new Date() })
      .where(eq(translationArtifacts.id, id));

    const rebuilt = await ensureArtifactPackDownloadUrl(id);
    return NextResponse.json({
      ok: true,
      rebuilt: true,
      fileName: rebuilt.fileName,
    });
  }

  if (typeof body.data.isPublic === "boolean") {
    await db
      .update(translationArtifacts)
      .set({ isPublic: body.data.isPublic, updatedAt: new Date() })
      .where(eq(translationArtifacts.id, id));
  }

  return NextResponse.json({ ok: true, id, isPublic: body.data.isPublic ?? existing.isPublic });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { id } = await context.params;
  const db = getDb();

  const [existing] = await db
    .select()
    .from(translationArtifacts)
    .where(eq(translationArtifacts.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ message: "翻译成品不存在" }, { status: 404 });
  }

  const otherRefs = await db
    .select({ id: translationArtifacts.id })
    .from(translationArtifacts)
    .where(
      and(
        eq(translationArtifacts.langR2Key, existing.langR2Key),
        ne(translationArtifacts.id, id),
      ),
    )
    .limit(1);

  const storage = getR2Storage();
  if (otherRefs.length === 0) {
    await storage.deleteObject(existing.langR2Key).catch(() => {});
  }
  if (existing.packR2Key) {
    await storage.deleteObject(existing.packR2Key).catch(() => {});
  }

  await db.delete(translationArtifacts).where(eq(translationArtifacts.id, id));

  return NextResponse.json({ ok: true, deletedId: id });
}
