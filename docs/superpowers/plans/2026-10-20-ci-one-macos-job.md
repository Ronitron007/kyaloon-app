# CI one macOS job plan `ci.one_macos_job`

## Problem `ci.one_macos_job.problem`

In October, the `agent-browser` workflow used 1,180 of the 2,988 Actions minutes of the account. That is 39% for 34 runs.

Each run starts two jobs on `macos-15`. A macOS minute costs 10 Linux minutes. GitHub rounds each job up to a whole minute.

The workflow has no concurrency group. An old run continues after a new push to the same PR.

## Change `ci.one_macos_job.change`

- Merge the `logic` job and the `webkit` job into one job, `ios`. The steps stay in the same order. The WebKit step also runs when an earlier step fails.

- Add a concurrency group per workflow and ref to `agent-browser`, `agent-runtime` and `agent-contracts`. A new push to a PR stops the old run.

No branch has required status checks. Thus the new job name cannot block a PR.

## Check `ci.one_macos_job.check`

- `actionlint` passes on every workflow file.

- Replay of the 34 October runs: two rounded jobs billed 1,180 minutes. One job with the same total time bills 1,010 minutes or less.
