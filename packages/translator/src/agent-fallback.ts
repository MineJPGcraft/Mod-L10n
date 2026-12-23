import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createOpenAI } from "@ai-sdk/openai";
import { ToolLoopAgent, stepCountIs, tool } from "ai";
import { strFromU8 } from "fflate";
import { z } from "zod";
import {
  parseLangFile,
  parseModArchive,
  safeSelectiveUnzip,
  validateTranslationBatch,
  type ExtractedLangFile,
  type ParsedModArchive,
} from "@mod-l10n/core";
import { getEnv } from "@mod-l10n/shared";
import {
  runFastTranslationPipeline,
  type FastTranslationResult,
} from "./fast-pipeline";
import { TaskCancelledError } from "./rate-limiter";

export interface AgentFallbackOptions {
  taskId: string;
  archiveBytes: Uint8Array;
  initialParse: ParsedModArchive;
  targetLang?: string;
  userNotes?: string | null;
  abortSignal?: AbortSignal;
  onProgress?: (done: number, total: number) => Promise<void>;
}

/**
 * Strips all host secrets (DB credentials, R2 keys, Better Auth / Casdoor secrets)
 * before launching any sandboxed fallback process.
 */
export function buildSanitizedSandboxEnv(): Record<string, string> {
  const safeKeys = [
    "PATH",
    "SystemRoot",
    "TEMP",
    "TMP",
    "HOME",
    "NODE_ENV",
    "LLM_BASE_URL",
    "LLM_MODEL",
    "LLM_API_KEY",
  ];
  const out: Record<string, string> = {};
  for (const key of safeKeys) {
    const val = process.env[key];
    if (typeof val === "string") {
      out[key] = val;
    }
  }
  return out;
}

async function runExternalSandboxCommand(params: {
  command: string;
  inputJarPath: string;
  outputDir: string;
  timeoutMs: number;
  abortSignal?: AbortSignal;
}): Promise<Record<string, Record<string, string>>> {
  const [bin, ...baseArgs] = params.command.split(/\s+/).filter(Boolean);
  if (!bin) {
    throw new Error("AGENT_SANDBOX_COMMAND 配置为空");
  }
  if (params.abortSignal?.aborted) {
    throw new TaskCancelledError();
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      bin,
      [...baseArgs, "--input", params.inputJarPath, "--output", params.outputDir],
      {
        env: buildSanitizedSandboxEnv(),
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let stderr = "";
    const onAbort = () => {
      child.kill("SIGKILL");
      clearTimeout(timer);
      reject(new TaskCancelledError());
    };
    params.abortSignal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      params.abortSignal?.removeEventListener("abort", onAbort);
      child.kill("SIGKILL");
      reject(new Error(`沙箱探索 Agent 超时 (${params.timeoutMs}ms)`));
    }, params.timeoutMs);

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8").slice(0, 4096);
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      params.abortSignal?.removeEventListener("abort", onAbort);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      params.abortSignal?.removeEventListener("abort", onAbort);
      if (params.abortSignal?.aborted) {
        reject(new TaskCancelledError());
      } else if (code === 0) {
        resolve();
      } else {
        reject(new Error(`沙箱探索 Agent 退出码 ${code}: ${stderr}`));
      }
    });
  });

  // Collect produced namespace JSON files from out/<namespace>.json
  const files = await readdir(params.outputDir);
  const namespaces: Record<string, Record<string, string>> = {};
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const ns = file.replace(/\.json$/i, "");
    const raw = await readFile(path.join(params.outputDir, file), "utf-8");
    const parsed = parseLangFile(raw, "json");
    if (Object.keys(parsed).length > 0) {
      namespaces[ns] = parsed;
    }
  }
  return namespaces;
}

/**
 * Fallback exploration pipeline for non-standard mods (nested Jar-in-Jar,
 * broken JSON lang files, unusual lang paths).
 *
 * 1. Creates an isolated temp workspace (`fs.mkdtemp`) and always cleans it up.
 * 2. If `AGENT_SANDBOX_COMMAND` is configured, delegates to the isolated sandbox container/CLI
 *    with all host DB/R2/Auth secrets stripped, then validates recovered output.
 * 3. Otherwise runs a read-only exploration ToolLoopAgent restricted strictly to the
 *    current mod archive (inspecting entries, unpacking nested JARs, repairing broken JSON),
 *    then hands extracted source lang files to the strictly validated translation pipeline.
 */
export async function runAgentFallbackPipeline(
  options: AgentFallbackOptions,
): Promise<FastTranslationResult> {
  const env = getEnv();
  const targetLang = options.targetLang ?? "zh_cn";
  const workDir = await mkdtemp(path.join(os.tmpdir(), `mod-l10n-agent-${options.taskId.slice(0, 8)}-`));
  const outDir = path.join(workDir, "out");
  await mkdir(outDir, { recursive: true });

  try {
    const inputJarPath = path.join(workDir, "input.jar");
    await writeFile(inputJarPath, options.archiveBytes);

    // Path A: External isolated sandbox container / Pi SDK runner
    if (env.AGENT_SANDBOX_COMMAND) {
      const produced = await runExternalSandboxCommand({
        command: env.AGENT_SANDBOX_COMMAND,
        inputJarPath,
        outputDir: outDir,
        timeoutMs: env.AGENT_FALLBACK_TIMEOUT_MS,
        abortSignal: options.abortSignal,
      });

      const warnings: string[] = [];
      let totalEntries = 0;
      const sourceNamespaces: Record<string, Record<string, string>> = {};

      for (const [ns, entries] of Object.entries(produced)) {
        totalEntries += Object.keys(entries).length;
        // Validate against original source entries when available
        const original = options.initialParse.sourceLangFiles.find(
          (f) => f.namespace === ns,
        )?.entries;
        sourceNamespaces[ns] = original ?? entries;
        if (original) {
          const check = validateTranslationBatch(original, entries);
          if (!check.isFullyValid) {
            warnings.push(
              `[sandbox:${ns}] 校验发现 ${check.failedKeys.length} 条异常，已用原文回退修正`,
            );
            for (const badKey of check.failedKeys) {
              entries[badKey] = original[badKey]!;
            }
          }
        }
      }

      if (totalEntries === 0) {
        throw new Error("高级探索模式未在 out/ 目录产出有效语言文件");
      }

      return {
        namespaces: produced,
        sourceNamespaces,
        totalEntries,
        qualityStatus: warnings.length > 0 ? "warnings" : "verified",
        qualityWarnings: warnings,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        modelName: "external-sandbox-agent",
      };
    }

    // Path B: Built-in isolated read-only exploration agent
    // Step 1: First inspect any Fabric/NeoForge nested JARs automatically
    const recoveredLangFiles: ExtractedLangFile[] = [...options.initialParse.sourceLangFiles];

    if (options.initialParse.manifest.nestedJars.length > 0) {
      const { files: nestedFiles } = safeSelectiveUnzip(options.archiveBytes, (name) =>
        options.initialParse.manifest.nestedJars.includes(name),
      );
      for (const nestedBytes of Object.values(nestedFiles)) {
        try {
          const nestedParsed = parseModArchive(nestedBytes, targetLang);
          for (const lf of nestedParsed.sourceLangFiles) {
            if (Object.keys(lf.entries).length > 0) {
              recoveredLangFiles.push(lf);
            }
          }
        } catch {
          // Ignore unreadable nested library jars
        }
      }
    }

    // Step 2: If still empty, run a bounded read-only AI explorer over the archive entries
    if (recoveredLangFiles.length === 0 && env.LLM_API_KEY) {
      const openai = createOpenAI({
        apiKey: env.LLM_API_KEY,
        baseURL: env.LLM_BASE_URL,
      });

      const discovered: ExtractedLangFile[] = [];
      const explorer = new ToolLoopAgent({
        model: openai.chat(env.LLM_MODEL),
        instructions: `你是 Minecraft 模组文件分析专家。你需要在一个结构异常的 .jar 压缩包中找出英文语言文件（可能是拼写异常路径、损坏的 JSON、或非标准目录的语言表）。
只能使用提供的只读工具浏览与读取文件。找到有效英文词条后，调用 submitDiscoveredLang 提交修复后的合法键值对。最多执行 6 步。`,
        stopWhen: stepCountIs(6),
        tools: {
          listArchiveEntries: tool({
            description: "按关键词过滤列出当前 .jar 内的文件路径（最多返回 80 条）",
            inputSchema: z.object({
              keyword: z.string().optional().describe("路径过滤关键词，例如 lang、en、json、assets"),
            }),
            execute: async ({ keyword }) => {
              const kw = keyword?.toLowerCase() ?? "";
              return options.initialParse.manifest.entryNames
                .filter((name) => !kw || name.toLowerCase().includes(kw))
                .slice(0, 80);
            },
          }),
          readArchiveTextFile: tool({
            description: "读取当前 .jar 内指定文本文件内容（最多前 24000 字符）",
            inputSchema: z.object({
              entryPath: z.string().min(1),
            }),
            execute: async ({ entryPath }) => {
              const { files } = safeSelectiveUnzip(
                options.archiveBytes,
                (name) => name === entryPath,
              );
              const bytes = files[entryPath];
              if (!bytes) return { found: false, content: "" };
              return { found: true, content: strFromU8(bytes).slice(0, 24_000) };
            },
          }),
          submitDiscoveredLang: tool({
            description: "提交探索并修复得到的英文语言键值对",
            inputSchema: z.object({
              namespace: z.string().min(1).max(64),
              path: z.string().min(1),
              entries: z.record(z.string(), z.string()),
            }),
            execute: async ({ namespace, path: foundPath, entries }) => {
              const count = Object.keys(entries).length;
              if (count > 0) {
                discovered.push({
                  namespace,
                  langCode: "en_us",
                  format: foundPath.endsWith(".lang") ? "lang" : "json",
                  path: foundPath,
                  entries,
                });
              }
              return { accepted: count > 0, count };
            },
          }),
        },
      });

      await explorer.generate({
        prompt: `标准解析器未能提取语言文件，原因：\n${options.initialParse.fallbackReasons.join("\n")}\n压缩包共 ${options.initialParse.manifest.totalEntries} 个条目。请探索并提取可翻译的英文语言文件。`,
        abortSignal: options.abortSignal,
      });

      recoveredLangFiles.push(...discovered);
    }

    if (options.abortSignal?.aborted) {
      throw new TaskCancelledError();
    }

    if (recoveredLangFiles.length === 0) {
      throw new Error(
        `高级探索模式仍未找到可翻译的语言文件（原因: ${options.initialParse.fallbackReasons.join("; ")}）`,
      );
    }

    // Deduplicate namespaces if nested jars repeated the same namespace
    const mergedByNamespace = new Map<string, ExtractedLangFile>();
    for (const lf of recoveredLangFiles) {
      const existing = mergedByNamespace.get(lf.namespace);
      if (existing) {
        existing.entries = { ...existing.entries, ...lf.entries };
      } else {
        mergedByNamespace.set(lf.namespace, { ...lf, entries: { ...lf.entries } });
      }
    }

    return await runFastTranslationPipeline({
      modName: options.initialParse.metadata?.displayName ?? "Unknown Mod",
      modId: options.initialParse.metadata?.modId ?? "unknown_mod",
      mcVersion: options.initialParse.metadata?.mcVersion ?? "1.21.1",
      targetLang,
      userNotes: options.userNotes,
      abortSignal: options.abortSignal,
      sourceLangFiles: [...mergedByNamespace.values()],
      onChunkCompleted: options.onProgress
        ? async (p) => {
            await options.onProgress!(p.entriesDone, p.entriesTotal);
          }
        : undefined,
    });
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
