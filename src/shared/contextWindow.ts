export const CONTEXT_SLIDER_STOPS = [4096, 8192, 12288, 16384, 24576, 32768, 49152, 65536] as const;

export function parseModelSizeB(model: string): number {
  const m = String(model ?? '').match(/(\d+(?:\.\d+)?)b\b/i);
  if (m?.[1]) return Number(m[1]);
  return 14;
}

export function formatCtxTokens(tokens: number): string {
  if (tokens >= 1024) {
    const k = tokens / 1024;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return String(tokens);
}

/**
 * Computes the safe recommended Ollama `num_ctx` for the given model and total GPU VRAM,
 * or clamps a user-selected custom value to [4096, 131072].
 */
export function resolveRecommendedContextLength(
  model: string,
  totalVramMib: number,
  settings: { ollamaContextAuto: boolean; ollamaContextLength: number }
): number {
  if (!settings.ollamaContextAuto) {
    const raw = Number(settings.ollamaContextLength) || 16384;
    return Math.min(131072, Math.max(4096, Math.round(raw)));
  }

  const sizeB = parseModelSizeB(model);
  const vramGb = totalVramMib > 0 ? totalVramMib / 1024 : 16;

  if (vramGb >= 18) {
    if (sizeB >= 30) return 12288;
    if (sizeB >= 20) return 16384;
    return 32768;
  }
  if (vramGb >= 10) {
    if (sizeB >= 14) return 8192;
    return 16384;
  }
  return 8192;
}
