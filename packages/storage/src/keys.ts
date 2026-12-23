export const R2_PREFIXES = {
  TMP: "tmp",
  LANGS: "langs",
  PACKS: "packs",
} as const;

export function buildTmpModKey(taskId: string): string {
  return `${R2_PREFIXES.TMP}/${taskId}.jar`;
}

export function buildArtifactLangKey(artifactId: string, targetLang = "zh_cn"): string {
  return `${R2_PREFIXES.LANGS}/${artifactId}/${targetLang.toLowerCase()}.json`;
}

export function buildArtifactPackKey(artifactId: string): string {
  return `${R2_PREFIXES.PACKS}/${artifactId}.zip`;
}
