import { minify } from 'terser';

const HASH = /^[a-f0-9]{64}$/;

/** This identifies the selected executable, never the producer of saved bytes. */
export function activeCompilerExecutor() {
  const property = Object.getOwnPropertyDescriptor(minify, '__activeCompilerExecutor');
  if (!property) return null; // The immutable offline canonical compiler has no attestation.
  const executor = property.value;
  if (!executor || !Object.isFrozen(executor) || !Object.isFrozen(executor.base)
    || executor.schemaVersion !== 1 || executor.name !== 'terser-compatible-security'
    || typeof executor.version !== 'string' || executor.base.name !== 'terser'
    || typeof executor.base.version !== 'string' || !/^[a-f0-9]{40}$/.test(executor.upstreamPatch)
    || !HASH.test(executor.sourceIdentitySha256)) throw new Error('Active compiler executor attestation is invalid.');
  return executor;
}

/** Private attempt evidence only. Canonical artifact identity and contents stay unchanged. */
export function prepareCompilerGenerationReceipt(db, { siteId, actor, artifactId, contentSha256, hashKind,
  disposition, operation, actualExecutor = 'selected', inputs = [], onlyIfPreviousWrite = false }) {
  const selectedExecutor = activeCompilerExecutor();
  if (!selectedExecutor) return null;
  if (!db || typeof db.prepare !== 'function' || typeof siteId !== 'string' || !siteId
    || typeof actor !== 'string' || !actor || typeof artifactId !== 'string' || !artifactId
    || !HASH.test(contentSha256) || typeof hashKind !== 'string' || !hashKind
    || !['created', 'reused', 'generated'].includes(disposition) || typeof operation !== 'string' || !operation
    || !inputs.every(input => typeof input.kind === 'string' && input.kind && HASH.test(input.sha256))
    || !['selected', 'safe-whitespace-v1', null].includes(actualExecutor) || typeof onlyIfPreviousWrite !== 'boolean') throw new Error('Compiler generation receipt is invalid.');
  const attemptId = crypto.randomUUID();
  const receipt = { schemaVersion: 1, attemptId, artifactId, contentSha256, hashKind, disposition, operation,
    selectedExecutor, actualExecutor: actualExecutor === 'selected' ? selectedExecutor
      : actualExecutor === 'safe-whitespace-v1' ? { name: 'safe-whitespace-v1' } : null,
    inputs, producerClaim: 'current-attempt-only' };
  return db.prepare(`INSERT INTO audit_log (id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at)
    SELECT ?,?,'compiler.generation.receipt',?,'artifact',?,?,?${onlyIfPreviousWrite ? ' WHERE changes()=1' : ''}`)
    .bind(attemptId, actor, siteId, artifactId, JSON.stringify(receipt), new Date().toISOString());
}

export async function appendCompilerGenerationReceipt(db, context) {
  const statement = prepareCompilerGenerationReceipt(db, context);
  if (statement) await statement.run();
}
