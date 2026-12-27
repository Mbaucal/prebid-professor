# Exact MAIN verification when automatic runs are missing

The seven existing MAIN push workflows also accept an explicit manual run. This
is a fallback for an absent push event, not an extra scheduled suite or a
replacement for normal PR/push checks. It runs their existing jobs, tests,
permissions, runners and artifact retention unchanged.

## Operator procedure

1. Read the current MAIN SHA and list its existing push runs. If the expected
   workflows are already running, wait for them. If they failed, investigate the
   failure; do not use manual success to hide the original result.
2. For each genuinely missing workflow, open Actions, select that workflow and
   **Run workflow**, choose branch **main**, and enter its full lowercase
   40-character commit SHA as `expected_sha`.
3. Each job verifies its checkout before installing dependencies. The event
   revision, actual checkout and expected SHA must match; manual runs on a
   different branch/tag or when MAIN moved between reading the expected SHA and
   dispatch fail. The dispatched event SHA remains fixed even if MAIN advances
   while a job is queued. No input selects arbitrary historical source. Read a
   new MAIN SHA before deliberately starting again.
4. Record the real run IDs, event `workflow_dispatch`, commit and every terminal
   job result. The **Verified CI revision** step/summary identifies source; it
   does not itself claim that tests passed. A successful manual run does not
   establish that automatic push triggering was restored.
5. Check the Cloudflare deployment for the same commit separately. These seven
   workflows perform verification, not publisher deployment or GAM changes.

Existing workflow filenames:

- `ci.yml`
- `dependency-audit.yml`
- `builtin-preview-tests.yml`
- `stored-draft-tests.yml`
- `artifact-candidate-tests.yml`
- `ab-editor.yml`
- `site-editor-checks.yml`

For an already authenticated GitHub CLI with repository Actions write access:

```bash
main_sha=$(gh api repos/Mbaucal/prebid-professor/git/ref/heads/main --jq '.object.sha')
gh api "repos/Mbaucal/prebid-professor/actions/runs?head_sha=$main_sha&event=push&per_page=100" \
  --jq '.workflow_runs[] | {id, path, event, head_sha, status, conclusion}'
# Only if this individual workflow is genuinely absent:
gh workflow run ci.yml --repo Mbaucal/prebid-professor --ref main -f expected_sha="$main_sha"
gh api "repos/Mbaucal/prebid-professor/actions/runs?head_sha=$main_sha&event=workflow_dispatch&per_page=100" \
  --jq '.workflow_runs[] | {id, path, event, head_sha, status, conclusion}'
```

Do not paste credentials into chat or source. The CLI's configured connection
must support dispatch; a connector that only reads/retries existing jobs cannot
create a run for an event that never registered. The workflow file must already
exist on the default branch. No automatic dispatcher, new service, larger
runner or recurring job is introduced. This repository is public and its
existing standard Ubuntu runner compute is free under current GitHub terms;
account storage/billing is a separate matter. Existing retention is unchanged.

## MBA-481 evidence and limits

For MAIN `8d93a05c6e70d1f98a149f5ed8ad419275bb324c`, repeated independent API reads
found no push run. The previous MAIN `c15461516ffb09b8fc5f493cdaf2044343266ac7`
had all seven. All seven workflow definitions had unconditional MAIN push
triggers and were active. PR253 had all 24 checks / 15 PR workflows successful;
its independently approved tree matched MAIN and Cloudflare confirmed that
exact deployment. The missing push event is not a recorded test failure, and
neither is it a passing result.

The cause remains unknown. Matching merge actors, signed web-flow commits and
a coarse operational GitHub status cannot identify the credential/event path.
GitHub documents suppression of most events created with `GITHUB_TOKEN`, but
that is a possible mechanism, not evidence that this merge used that token.
Adding manual verification does not retroactively create or relabel checks on
the original commit. No frozen runtime, package or publisher setting changes.

References:

- [Manual workflow runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [Triggering workflows and token-created events](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-when-your-workflow-runs/triggering-a-workflow)
- [Create a workflow dispatch event](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
