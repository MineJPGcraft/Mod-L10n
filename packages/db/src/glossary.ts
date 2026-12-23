import { inArray, sql } from "drizzle-orm";
import { getDb } from "./client";
import { glossaryTerms } from "./schema";

export interface GlossaryMatch {
  sourceText: string;
  targetText: string;
  domain: string;
  context: string | null;
  score: number;
}

export function normalizeGlossaryTerm(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Extracts candidate English terms & n-grams (1-gram to 3-gram) from a batch of source strings
 * for fast pre-lookup against PostgreSQL glossary_terms before calling the LLM.
 */
export function extractLookupCandidates(texts: string[], maxCandidates = 120): string[] {
  const candidates = new Set<string>();

  for (const raw of texts) {
    const cleaned = raw
      .replace(/§[0-9a-fk-orx]/gi, " ")
      .replace(/%(?:\d+\$)?[a-zA-Z]/g, " ")
      .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
      .trim();
    if (!cleaned) continue;

    const fullNorm = normalizeGlossaryTerm(cleaned);
    if (fullNorm.length >= 2 && fullNorm.length <= 64) {
      candidates.add(fullNorm);
    }

    const words = fullNorm.split(" ").filter((w) => w.length >= 2);
    for (let i = 0; i < words.length; i += 1) {
      candidates.add(words[i]!);
      if (i + 1 < words.length) {
        candidates.add(`${words[i]} ${words[i + 1]}`);
      }
      if (i + 2 < words.length) {
        candidates.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
      }
      if (candidates.size >= maxCandidates) {
        return [...candidates];
      }
    }
  }

  return [...candidates];
}

/**
 * Hybrid glossary retrieval:
 * 1. Exact normalized matches from source text & extracted n-grams
 * 2. PostgreSQL full-text / trigram similarity search
 * 3. Optional pgvector cosine similarity search when queryEmbedding is supplied
 */
export async function searchGlossaryHybrid(params: {
  query?: string;
  sourceTexts?: string[];
  queryEmbedding?: number[];
  limit?: number;
}): Promise<GlossaryMatch[]> {
  const db = getDb();
  const limit = Math.min(params.limit ?? 30, 80);
  const resultsMap = new Map<string, GlossaryMatch>();

  const candidates = new Set<string>();
  if (params.query) {
    candidates.add(normalizeGlossaryTerm(params.query));
  }
  if (params.sourceTexts && params.sourceTexts.length > 0) {
    for (const c of extractLookupCandidates(params.sourceTexts)) {
      candidates.add(c);
    }
  }

  // Stage 1: Exact normalized match (fastest, highest priority)
  const candidateList = [...candidates].filter((c) => c.length > 0).slice(0, 150);
  if (candidateList.length > 0) {
    const exactRows = await db
      .select({
        sourceText: glossaryTerms.sourceText,
        targetText: glossaryTerms.targetText,
        domain: glossaryTerms.domain,
        context: glossaryTerms.context,
      })
      .from(glossaryTerms)
      .where(inArray(glossaryTerms.sourceNormalized, candidateList))
      .limit(limit);

    for (const row of exactRows) {
      resultsMap.set(row.sourceText.toLowerCase(), {
        sourceText: row.sourceText,
        targetText: row.targetText,
        domain: row.domain,
        context: row.context,
        score: 1.0,
      });
    }
  }

  // Stage 2: Full-text / ILIKE fallback when querying a specific term
  if (params.query && resultsMap.size < limit) {
    const qNorm = normalizeGlossaryTerm(params.query);
    if (qNorm.length >= 2) {
      const fuzzyRows = await db
        .select({
          sourceText: glossaryTerms.sourceText,
          targetText: glossaryTerms.targetText,
          domain: glossaryTerms.domain,
          context: glossaryTerms.context,
        })
        .from(glossaryTerms)
        .where(
          sql`to_tsvector('english', ${glossaryTerms.sourceText}) @@ plainto_tsquery('english', ${qNorm}) OR ${glossaryTerms.sourceNormalized} LIKE ${`%${qNorm}%`}`,
        )
        .limit(limit - resultsMap.size);

      for (const row of fuzzyRows) {
        const key = row.sourceText.toLowerCase();
        if (!resultsMap.has(key)) {
          resultsMap.set(key, {
            sourceText: row.sourceText,
            targetText: row.targetText,
            domain: row.domain,
            context: row.context,
            score: 0.8,
          });
        }
      }
    }
  }

  // Stage 3: pgvector cosine similarity search (requires pgvector >= 0.8.7)
  if (params.queryEmbedding && params.queryEmbedding.length > 0 && resultsMap.size < limit) {
    const vectorLiteral = `[${params.queryEmbedding.join(",")}]`;
    const vectorRows = await db
      .select({
        sourceText: glossaryTerms.sourceText,
        targetText: glossaryTerms.targetText,
        domain: glossaryTerms.domain,
        context: glossaryTerms.context,
        distance: sql<number>`${glossaryTerms.embedding} <=> ${vectorLiteral}::vector`,
      })
      .from(glossaryTerms)
      .where(sql`${glossaryTerms.embedding} IS NOT NULL`)
      .orderBy(sql`${glossaryTerms.embedding} <=> ${vectorLiteral}::vector`)
      .limit(limit - resultsMap.size);

    for (const row of vectorRows) {
      const key = row.sourceText.toLowerCase();
      if (!resultsMap.has(key)) {
        resultsMap.set(key, {
          sourceText: row.sourceText,
          targetText: row.targetText,
          domain: row.domain,
          context: row.context,
          score: Math.max(0, 1 - Number(row.distance ?? 0.5)),
        });
      }
    }
  }

  return [...resultsMap.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
