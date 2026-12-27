import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const fullSha = value => typeof value === 'string' && value.length === 40 && /^[0-9a-f]{40}$/.test(value);

/** Verify the event's checkout, never a caller-selected historical revision. */
export function verifyCiRevision({eventName, ref, eventSha, expectedSha = '', checkedOutSha, treeSha}) {
  assert(['push', 'pull_request', 'workflow_dispatch'].includes(eventName), 'Unsupported CI event.');
  assert(fullSha(eventSha ?? ''), 'The event must identify one full lowercase commit SHA.');
  assert.equal(checkedOutSha, eventSha, 'Checkout differs from the event commit.');
  assert(fullSha(treeSha ?? ''), 'The checkout must identify one full tree SHA.');
  if (eventName === 'workflow_dispatch') {
    assert.equal(ref, 'refs/heads/main', 'Manual verification is restricted to MAIN.');
    assert(fullSha(expectedSha), 'Manual verification requires expected_sha: a full lowercase commit SHA.');
    assert.equal(eventSha, expectedSha, 'MAIN moved or the expected commit is incorrect; do not verify a different revision.');
  } else {
    assert.equal(expectedSha, '', 'expected_sha is only valid for manual verification.');
  }
  return {event: eventName, ref, commit: checkedOutSha, tree: treeSha,
    verification: eventName === 'workflow_dispatch' ? 'explicit-main' : 'automatic-event'};
}

export async function verifyCurrentCheckout(env = process.env, cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
  const receipt = {...verifyCiRevision({
    eventName: env.GITHUB_EVENT_NAME, ref: env.GITHUB_REF, eventSha: env.GITHUB_SHA,
    expectedSha: env.CI_EXPECTED_SHA ?? '', checkedOutSha: git('rev-parse', 'HEAD'),
    treeSha: git('rev-parse', 'HEAD^{tree}'),
  }), workflow: env.GITHUB_WORKFLOW, job: env.GITHUB_JOB,
  runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT};
  const json = JSON.stringify(receipt, null, 2);
  if (env.GITHUB_STEP_SUMMARY) {
    await appendFile(env.GITHUB_STEP_SUMMARY, `## Verified CI revision\n\nThis identifies the checkout; subsequent test results remain separate.\n\n\`\`\`json\n${json}\n\`\`\`\n`);
  }
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await verifyCurrentCheckout(), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
