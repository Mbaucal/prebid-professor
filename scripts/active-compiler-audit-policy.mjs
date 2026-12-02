/** Exact reviewed backport recognition; every unknown or changed finding remains fatal. */
import assert from 'node:assert/strict';
export function advisorySecurityRecord(value){
 const keys=['ghsa_id','cve_id','summary','description','type','severity','source_code_location','identifiers','references','published_at','updated_at','github_reviewed_at','withdrawn_at','vulnerabilities','cvss_severities','cwes','cvss'];
 return Object.fromEntries(keys.map(key=>[key,value[key]??null]));
}
export function classifyActiveRootAudit(payload,{npmAdvisory,upstreamAdvisory,reviewedAdvisory,proof}){
 assert(payload.metadata?.vulnerabilities&&!payload.error,'Active root audit unavailable');
 assert(proof?.sourceVerified&&proof?.bundleVerified&&proof?.patchVerified,'A finding cannot be recognized without actual source, output module graph and exploit proof');
 assert.deepEqual(advisorySecurityRecord(upstreamAdvisory),advisorySecurityRecord(reviewedAdvisory),'Upstream advisory changed; the security backport requires review again');
 const findings=Object.entries(payload.vulnerabilities??{}),recognized=[];
 for(const [name,finding]of findings){
  assert.equal(name,'terser','Unknown active dependency finding: '+name);
  assert.equal(finding.name,'terser');assert.deepEqual(finding.nodes,['node_modules/terser']);
  assert.deepEqual(finding.effects,[],'New transitive impact requires review');
  assert.equal(finding.via.length,1,'New or indirect compiler advisory requires review');
  assert.deepEqual(finding.via[0],npmAdvisory,'Unknown or updated compiler advisory requires review');
  recognized.push({package:name,advisory:npmAdvisory.url,disposition:'fixed-by-verified-exact-backport',upstreamUpdatedAt:upstreamAdvisory.updated_at,executor:proof.executor,bundleSha256:proof.bundleSha256});
 }
 assert.equal(payload.metadata.vulnerabilities.total,findings.length,'Audit finding count changed unexpectedly');
 return {rawFindingCount:findings.length,recognizedFixedFindings:recognized,effectiveActiveVulnerabilities:0};
}
