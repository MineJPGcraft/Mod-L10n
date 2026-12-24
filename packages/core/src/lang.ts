export type LangFormat = "json" | "lang";

/**
 * Parses a Minecraft .json or legacy .lang (key=value) language file into a flat string map.
 */
export function parseLangFile(content: string, format: LangFormat): Record<string, string> {
  const cleaned = content.replace(/^\uFEFF/, "");
  if (format === "json") {
    return parseJsonLang(cleaned);
  }
  return parseLegacyLang(cleaned);
}

function stripJsonComments(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    // Single-line comment // ...
    if (ch === "/" && next === "/") {
      i += 1;
      while (i + 1 < input.length && input[i + 1] !== "\n" && input[i + 1] !== "\r") {
        i += 1;
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === "/" && next === "*") {
      i += 1;
      while (i + 1 < input.length && !(input[i] === "*" && input[i + 1] === "/")) {
        i += 1;
      }
      if (i + 1 < input.length) {
        i += 1;
      }
      continue;
    }

    out += ch;
  }

  return out;
}

function parseJsonLang(content: string): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    // Forgiving recovery for JSONC comments (//, /* */) and trailing commas in hand-edited mod lang files
    const recovered = stripJsonComments(content).replace(/,\s*([}\]])/g, "$1");
    parsed = JSON.parse(recovered);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("语言 JSON 顶层必须是一个键值对对象");
  }

  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
    // Ignore comment keys used by some mods like "_comment" only if non-string,
    // keep string values (skipping empty keys)
    if (!key) continue;
    if (typeof val === "string") {
      result[key] = val;
    } else if (typeof val === "number" || typeof val === "boolean") {
      result[key] = String(val);
    }
  }
  return result;
}

function parseLegacyLang(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//")) {
      continue;
    }
    const eqIndex = rawLine.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = rawLine.slice(0, eqIndex).trim();
    const rawValue = rawLine.slice(eqIndex + 1);
    const value = rawValue.includes("\\u")
      ? rawValue.replace(/(?<!\\)\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
          String.fromCharCode(parseInt(hex, 16)),
        )
      : rawValue;
    if (key) {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Serializes a translation key-value map to Minecraft .json or legacy .lang format.
 */
export function serializeLangFile(
  entries: Record<string, string>,
  format: LangFormat,
): string {
  if (format === "json") {
    return `${JSON.stringify(entries, null, 2)}\n`;
  }
  const lines: string[] = [];
  for (const [key, value] of Object.entries(entries)) {
    const safeVal = value.replace(/\r?\n/g, "\\n");
    lines.push(`${key}=${safeVal}`);
  }
  return `${lines.join("\n")}\n`;
}
