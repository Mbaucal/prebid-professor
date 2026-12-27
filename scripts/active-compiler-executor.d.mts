export type CompilerExecutor = Readonly<{
  schemaVersion: 1;
  name: 'terser-compatible-security';
  version: string;
  base: Readonly<{ name: 'terser'; version: string }>;
  upstreamPatch: string;
  sourceIdentitySha256: string;
}>;
export type CompilerGenerationContext = {
  siteId: string;
  actor: string;
  artifactId: string;
  contentSha256: string;
  hashKind: string;
  disposition: 'created' | 'reused' | 'generated';
  operation: string;
  actualExecutor?: 'selected' | 'safe-whitespace-v1' | null;
  inputs?: Array<{ kind: string; sha256: string }>;
  onlyIfPreviousWrite?: boolean;
};
export function activeCompilerExecutor(): CompilerExecutor | null;
export function prepareCompilerGenerationReceipt(db: D1Database | undefined, context: CompilerGenerationContext): D1PreparedStatement | null;
export function appendCompilerGenerationReceipt(db: D1Database | undefined, context: CompilerGenerationContext): Promise<void>;
