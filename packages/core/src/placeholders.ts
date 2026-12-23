/**
 * Regex patterns for Minecraft control codes, printf placeholders, template variables,
 * Patchouli macros, and inline rich-text tags that MUST be preserved verbatim during translation.
 */
const TOKEN_PATTERNS: readonly RegExp[] = [
  // printf-style format specifiers: %s, %d, %1$s, %.2f, %%
  /%(?:\d+\$)?[-#+ 0,(]*\d*(?:\.\d+)?[a-zA-Z%]/g,
  // Minecraft section-sign formatting codes: §a, §l, §r, §x
  /§[0-9a-fk-orxA-FK-ORX]/g,
  // Escaped newlines / tabs
  /\\[nt]/g,
  // Actual newlines
  /\n/g,
  // Template / macro variables: ${foo}, $(item), {0}, {player}
  /\$\{[^{}]+\}|\$\([^()]+\)|\{[0-9a-zA-Z_.-]+\}/g,
  // Inline XML/rich-text style tags used by mods (e.g. <color=#fff>, </color>, <br>)
  /<\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\s*=[^<>]*|\s+[^<>]*)?\/?>/g,
];

/**
 * Extracts a multiset (frequency map) of all protected formatting tokens in a string.
 */
export function extractProtectedTokens(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const pattern of TOKEN_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const token = match[0];
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Compares two token multisets and returns a human-readable diff if they do not match.
 */
export function diffProtectedTokens(
  sourceText: string,
  translatedText: string,
): { valid: boolean; missing: string[]; extra: string[] } {
  const expected = extractProtectedTokens(sourceText);
  const actual = extractProtectedTokens(translatedText);
  const missing: string[] = [];
  const extra: string[] = [];

  for (const [token, expectedCount] of expected.entries()) {
    const actualCount = actual.get(token) ?? 0;
    if (actualCount < expectedCount) {
      for (let i = 0; i < expectedCount - actualCount; i += 1) {
        missing.push(token);
      }
    } else if (actualCount > expectedCount) {
      for (let i = 0; i < actualCount - expectedCount; i += 1) {
        extra.push(token);
      }
    }
  }

  for (const [token, actualCount] of actual.entries()) {
    if (!expected.has(token)) {
      for (let i = 0; i < actualCount; i += 1) {
        extra.push(token);
      }
    }
  }

  return {
    valid: missing.length === 0 && extra.length === 0,
    missing,
    extra,
  };
}

/**
 * Returns true when an entry contains no translatable prose (empty, pure numbers/punctuation,
 * pure placeholders/color codes, or bare URLs). Such entries should be copied verbatim.
 */
export function shouldSkipTranslation(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return true;

  let stripped = trimmed;
  for (const pattern of TOKEN_PATTERNS) {
    pattern.lastIndex = 0;
    stripped = stripped.replace(pattern, "");
  }
  // Remove whitespace, digits, and ASCII/Unicode punctuation & symbols
  const remainingLetters = stripped.replace(/[\s\d\p{P}\p{S}]+/gu, "");
  return remainingLetters.length === 0;
}

export interface BatchValidationIssue {
  key: string;
  reason: string;
}

export interface BatchValidationResult {
  validEntries: Record<string, string>;
  failedKeys: string[];
  missingKeys: string[];
  extraKeys: string[];
  issues: BatchValidationIssue[];
  isFullyValid: boolean;
}

/**
 * Strictly validates a translated batch against its source entries:
 * 1. Exact key set equality (flags missing and extra keys)
 * 2. Every translated string preserves the exact multiset of placeholders & formatting codes
 * 3. Non-empty source strings must not become empty translations
 */
export function validateTranslationBatch(
  sourceBatch: Record<string, string>,
  translatedBatch: Record<string, string>,
): BatchValidationResult {
  const validEntries: Record<string, string> = {};
  const failedKeys: string[] = [];
  const missingKeys: string[] = [];
  const extraKeys: string[] = [];
  const issues: BatchValidationIssue[] = [];

  for (const key of Object.keys(translatedBatch)) {
    if (!Object.prototype.hasOwnProperty.call(sourceBatch, key)) {
      extraKeys.push(key);
    }
  }

  for (const [key, sourceVal] of Object.entries(sourceBatch)) {
    if (!Object.prototype.hasOwnProperty.call(translatedBatch, key)) {
      missingKeys.push(key);
      failedKeys.push(key);
      issues.push({ key, reason: "译文缺失该 Key" });
      continue;
    }

    const translatedVal = translatedBatch[key];
    if (typeof translatedVal !== "string") {
      failedKeys.push(key);
      issues.push({ key, reason: "译文不是字符串类型" });
      continue;
    }

    if (sourceVal.trim().length > 0 && translatedVal.trim().length === 0) {
      failedKeys.push(key);
      issues.push({ key, reason: "译文为空字符串" });
      continue;
    }

    const tokenDiff = diffProtectedTokens(sourceVal, translatedVal);
    if (!tokenDiff.valid) {
      failedKeys.push(key);
      const parts: string[] = [];
      if (tokenDiff.missing.length > 0) {
        parts.push(`丢失占位符/控制符: ${tokenDiff.missing.join(", ")}`);
      }
      if (tokenDiff.extra.length > 0) {
        parts.push(`多出占位符/控制符: ${tokenDiff.extra.join(", ")}`);
      }
      issues.push({ key, reason: parts.join("；") });
      continue;
    }

    validEntries[key] = translatedVal;
  }

  return {
    validEntries,
    failedKeys,
    missingKeys,
    extraKeys,
    issues,
    isFullyValid: failedKeys.length === 0 && extraKeys.length === 0,
  };
}
