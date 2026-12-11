export type ManagedViewabilityBuildProof={
  protocol:'ad-viewability-2';version:string;sha256:string;modules:string[];capabilities:string[];
  sourceCommit:string;integrationSourceCommit:string;variant:string;
};
export type ViewabilityBuildOptions={version?:string;modules?:string[];sha256?:string};
export function inspectManagedViewabilityBuild(bytes:Uint8Array,options?:ViewabilityBuildOptions):Promise<{
  supported:boolean;reason:string|null;proof?:ManagedViewabilityBuildProof;
}>;
export function inspectRuntimeViewabilityBuild(bytes:Uint8Array,options:ViewabilityBuildOptions,runtime:{
  id?:string;version?:string;runtimeId?:string;runtimeVersion?:string;
}):Promise<{supported:boolean;reason:string|null;proof?:ManagedViewabilityBuildProof|{
  protocol:'ad-viewability-1';version:string;sha256:string;modules:string[];sourceCommit:string;variant:string;
}}>;
