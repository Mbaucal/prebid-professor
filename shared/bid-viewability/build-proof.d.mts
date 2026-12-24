export type ViewabilityBuildProof = {
  protocol: 'ad-viewability-1';
  version: string;
  sha256: string;
  modules: string[];
  sourceCommit: string;
  variant: string;
};
export function inspectViewabilityBuild(bytes: Uint8Array, options?: {
  version?: string;
  modules?: string[];
  sha256?: string;
}): Promise<{supported:boolean;reason:string|null;proof?:ViewabilityBuildProof}>;
