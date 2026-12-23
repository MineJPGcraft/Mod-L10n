import { NextResponse } from "next/server";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, glossaryTerms, normalizeGlossaryTerm } from "@mod-l10n/db";
import { GLOSSARY_DOMAINS } from "@mod-l10n/shared";
import { requireAdmin } from "@/lib/admin";

const singleTermSchema = z.object({
  sourceText: z.string().trim().min(1).max(200),
  targetText: z.string().trim().min(1).max(200),
  domain: z.enum(GLOSSARY_DOMAINS).default("mod_common"),
  context: z.string().trim().max(240).optional().nullable(),
});

const batchImportSchema = z.object({
  domain: z.enum(GLOSSARY_DOMAINS).default("mod_common"),
  /** Either JSON object {"Source": "译文"} or line-separated `Source=译文` pairs */
  rawText: z.string().min(1).max(500_000),
});

export async function GET(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  const domain = (searchParams.get("domain") ?? "all").trim();
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 60), 1), 200);
  const offset = Math.max(Number(searchParams.get("offset") ?? 0), 0);

  const db = getDb();
  const conditions = [];

  if (domain && domain !== "all") {
    conditions.push(eq(glossaryTerms.domain, domain));
  }
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(glossaryTerms.sourceText, pattern),
        ilike(glossaryTerms.targetText, pattern),
        ilike(glossaryTerms.context, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(glossaryTerms)
    .where(whereClause);

  const rows = await db
    .select({
      id: glossaryTerms.id,
      sourceText: glossaryTerms.sourceText,
      targetText: glossaryTerms.targetText,
      domain: glossaryTerms.domain,
      context: glossaryTerms.context,
      glossaryVersion: glossaryTerms.glossaryVersion,
      createdAt: glossaryTerms.createdAt,
    })
    .from(glossaryTerms)
    .where(whereClause)
    .orderBy(desc(glossaryTerms.createdAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({
    total: countRow?.count ?? 0,
    items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  });
}

function parseBulkGlossaryInput(rawText: string): Array<{ sourceText: string; targetText: string }> {
  const trimmed = rawText.trim();
  const pairs: Array<{ sourceText: string; targetText: string }> = [];

  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && k.trim() && v.trim()) {
        pairs.push({ sourceText: k.trim(), targetText: v.trim() });
      }
    }
    return pairs;
  }

  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || clean.startsWith("#") || clean.startsWith("//")) continue;
    const sep = clean.indexOf("=");
    if (sep <= 0) continue;
    const sourceText = clean.slice(0, sep).trim();
    const targetText = clean.slice(sep + 1).trim();
    if (sourceText && targetText) {
      pairs.push({ sourceText, targetText });
    }
  }

  return pairs;
}

export async function POST(request: Request) {
  const authCheck = await requireAdmin();
  if (authCheck.error) return authCheck.error;

  const rawBody = await request.json().catch(() => null);
  const db = getDb();

  // Check if bulk import payload
  if (rawBody && typeof rawBody === "object" && "rawText" in rawBody) {
    const parsed = batchImportSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ message: "批量导入参数不合法" }, { status: 400 });
    }

    let pairs: Array<{ sourceText: string; targetText: string }>;
    try {
      pairs = parseBulkGlossaryInput(parsed.data.rawText);
    } catch {
      return NextResponse.json(
        { message: "无法解析批量内容，请提供合法 JSON 对象或每行 `English=中文` 格式" },
        { status: 400 },
      );
    }

    if (pairs.length === 0) {
      return NextResponse.json({ message: "未解析出任何有效术语条目" }, { status: 400 });
    }

    let imported = 0;
    for (const pair of pairs.slice(0, 2000)) {
      await db
        .insert(glossaryTerms)
        .values({
          sourceText: pair.sourceText,
          sourceNormalized: normalizeGlossaryTerm(pair.sourceText),
          targetText: pair.targetText,
          domain: parsed.data.domain,
          glossaryVersion: "v1",
        })
        .onConflictDoUpdate({
          target: [glossaryTerms.sourceNormalized, glossaryTerms.domain],
          set: {
            sourceText: pair.sourceText,
            targetText: pair.targetText,
          },
        });
      imported += 1;
    }

    return NextResponse.json({ ok: true, imported }, { status: 201 });
  }

  const parsed = singleTermSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? "术语参数不合法" },
      { status: 400 },
    );
  }

  const [created] = await db
    .insert(glossaryTerms)
    .values({
      sourceText: parsed.data.sourceText,
      sourceNormalized: normalizeGlossaryTerm(parsed.data.sourceText),
      targetText: parsed.data.targetText,
      domain: parsed.data.domain,
      context: parsed.data.context ?? null,
      glossaryVersion: "v1",
    })
    .onConflictDoUpdate({
      target: [glossaryTerms.sourceNormalized, glossaryTerms.domain],
      set: {
        sourceText: parsed.data.sourceText,
        targetText: parsed.data.targetText,
        context: parsed.data.context ?? null,
      },
    })
    .returning();

  return NextResponse.json({ ok: true, item: created }, { status: 201 });
}
