export const ACTIVE_COMPILER_RECEIPT: string;
export function activeCompilerFingerprint(root: string): Promise<unknown>;
export function activeCompilerBuildPlugin(root: string): import('vite').Plugin;
export function verifyActiveCompilerBuild(root: string, receiptPath?: string, options?: {requireCompiler?: boolean}): Promise<unknown>;
export function recordWranglerCompilerBuild(root: string, options: {metafilePath: string; cwd: string; outputDir: string; receiptPath: string; requireCompiler?: boolean; label: string; expectedCompiler?: unknown}): Promise<unknown>;
export function clearWranglerCompilerEvidence(root: string, target: {outputDir: string; metafilePath: string; receiptPath: string}): Promise<void>;
export function clearViteCompilerEvidence(root: string): Promise<void>;
