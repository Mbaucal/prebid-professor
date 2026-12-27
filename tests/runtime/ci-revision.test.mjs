import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {verifyCiRevision} from '../../scripts/verify-ci-revision.mjs';

const sha = 'a'.repeat(40), tree = 'b'.repeat(40);
const manual = {eventName: 'workflow_dispatch', ref: 'refs/heads/main', eventSha: sha,
  expectedSha: sha, checkedOutSha: sha, treeSha: tree};

test('manual receipt names the exact MAIN checkout without claiming tests passed', () => {
  assert.deepEqual(verifyCiRevision(manual), {event: 'workflow_dispatch', ref: 'refs/heads/main',
    commit: sha, tree, verification: 'explicit-main'});
});

test('manual input cannot select a different checkout or a moving MAIN revision', () => {
  assert.throws(() => verifyCiRevision({...manual, expectedSha: 'c'.repeat(40)}), /MAIN moved/);
  assert.throws(() => verifyCiRevision({...manual, checkedOutSha: 'c'.repeat(40)}), /Checkout differs/);
  assert.throws(() => verifyCiRevision({...manual, eventSha: 'c'.repeat(40)}), /Checkout differs/);
});

test('manual branch and tag alternatives are rejected', () => {
  for (const ref of ['refs/heads/test', 'refs/tags/main', 'main', undefined]) {
    assert.throws(() => verifyCiRevision({...manual, ref}), /restricted to MAIN/);
  }
});

test('manual input requires a full lowercase SHA, without shell or ref expressions', () => {
  for (const expectedSha of ['', 'a'.repeat(7), 'A'.repeat(40), `${sha}\n`, 'main', '$(false)', `${sha}; false`]) {
    assert.throws(() => verifyCiRevision({...manual, expectedSha}), /full lowercase/);
  }
});

test('ordinary push/PR events keep their event checkout and require no manual input', () => {
  for (const [eventName, ref] of [['push', 'refs/heads/main'], ['push', 'refs/heads/feature/isolated-runtime-workspace-v1'],
    ['pull_request', 'refs/pull/123/merge']]) {
    assert.equal(verifyCiRevision({...manual, eventName, ref, expectedSha: ''}).verification, 'automatic-event');
    assert.throws(() => verifyCiRevision({...manual, eventName, ref}), /only valid for manual/);
  }
});

test('missing event, malformed revision/tree and mismatched automatic checkouts fail', () => {
  assert.throws(() => verifyCiRevision({...manual, eventName: 'schedule'}), /Unsupported/);
  assert.throws(() => verifyCiRevision({...manual, eventSha: undefined}), /event must identify/);
  assert.throws(() => verifyCiRevision({...manual, treeSha: 'HEAD^{tree}'}), /tree SHA/);
  assert.throws(() => verifyCiRevision({...manual, eventName: 'push', expectedSha: '', checkedOutSha: tree}), /Checkout differs/);
});

test('CLI verifies a real checkout, records the actual run, and refuses a stale MAIN expectation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ci-revision-'));
  try {
    const git = (...args) => execFileSync('git', args, {cwd: directory, encoding: 'utf8'}).trim();
    git('init', '-q');
    await writeFile(join(directory, 'fixture.txt'), 'synthetic CI source\n');
    git('add', 'fixture.txt');
    git('-c', 'user.name=CI fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Synthetic fixture');
    const commit = git('rev-parse', 'HEAD');
    const summary = join(directory, 'summary.md');
    const env = {...process.env, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
      GITHUB_SHA: commit, CI_EXPECTED_SHA: commit, GITHUB_WORKFLOW: 'CI', GITHUB_JOB: 'build',
      GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1', GITHUB_STEP_SUMMARY: summary};
    const script = fileURLToPath(new URL('../../scripts/verify-ci-revision.mjs', import.meta.url));
    const run = () => spawnSync(process.execPath, [script], {cwd: directory, env, encoding: 'utf8'});
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {event: 'workflow_dispatch', ref: 'refs/heads/main', commit,
      tree: git('rev-parse', 'HEAD^{tree}'), verification: 'explicit-main', workflow: 'CI', job: 'build',
      runId: '12345', runAttempt: '1'});
    const recorded = await readFile(summary, 'utf8');
    assert(recorded.includes(commit));
    assert(recorded.includes('subsequent test results remain separate'));
    env.CI_EXPECTED_SHA = '0'.repeat(40);
    const stale = run();
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /MAIN moved/);
    assert.equal(stale.stdout, '');
    assert.equal(await readFile(summary, 'utf8'), recorded, 'rejected checkout must not publish a valid receipt');
  } finally { await rm(directory, {recursive: true, force: true}); }
});
