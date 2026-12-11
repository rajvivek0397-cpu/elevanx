import "server-only";

// Server-only settings for the Brand Health Audit engine. The API key is read
// from the server environment and never sent to the browser.

export type AuditEngineConfig = { apiKey: string; analysisModel: string; extractionModel: string };

export const DEFAULT_ANALYSIS_MODEL = "claude-opus-5-5";
export const DEFAULT_EXTRACTION_MODEL = "claude-haiku-5-5";

const modelId = (v: string | undefined, fallback: string) => (v && /^[a-z0-9.-]{3,80}$/.test(v.trim()) ? v.trim() : fallback);

export function getAuditEngineConfig(): AuditEngineConfig | null {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    analysisModel: modelId(process.env.ELEVANX_AUDIT_MODEL, DEFAULT_ANALYSIS_MODEL),
    extractionModel: modelId(process.env.ELEVANX_AUDIT_EXTRACTION_MODEL, DEFAULT_EXTRACTION_MODEL),
  };
}

export const isAuditEngineConfigured = () => getAuditEngineConfig() !== null;
