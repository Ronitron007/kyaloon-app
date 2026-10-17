# Node 22 fix round 3: rules for every owner

You fix review findings in the Kyaloon iOS app (Expo SDK 58, React Native 0.88, HeroUI Native, vitest 5). Read the verdict first: `.audit/review3/verdict.md` in the main worktree. Then read the reviewer reports it cites, in the same folder (`reviewer-A3.md`, `reviewer-B3.md`, `reviewer-C3.md`). The spec is `docs/superpowers/specs/2026-10-16-node-22-hitl-ui-design.md`. Read the decisions and rows it cites before you change a rule.

## Repo rules (hard)

- Work ONLY in your own worktree. Prefix every git command with `git -C <your worktree>`. Check the branch with `git -C <worktree> branch --show-current` before each commit.
- No code comments in TypeScript, JavaScript or Swift. A pre-commit hook rejects them. Never use `--no-verify`.
- Strict TypeScript: no `as any`, no `@ts-ignore`, no `@ts-expect-error`, no non-null `!`. Avoid `as` casts.
- HeroUI Native components only for UI. Theme classes only. No hex colours.
- Never edit `src/agent/contracts/` or `ios/`. Never edit `node_modules`.
- Prose in commit messages, docs and test names: ASD-STE100 style. Active voice, short sentences, no semicolons, no long dashes, no contractions.
- Do not run `expo start`, Metro, a simulator or a device build. The lead does the device checks.
- Do not touch files that the other owner owns (listed in your brief). If you must, stop and say so in your report.

## Method (hard)

1. For each item, write the failing test FIRST. Run it and paste the failing assertion in your report. Then write the fix. Run the test again.
2. Planted-defect proof: after the fix, put the old line back (or the mutation that the reviewer names), run the test, and record that it fails. Then restore the fix. Record the test name and the mutation in your report.
3. One commit per item, or per small group of items with one cause. Commit message: `type(scope): what changed`, a body that says why in 2 to 5 short sentences, and the last line exactly `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
4. Gates before you report: `npm run typecheck`, `npx vitest run src/components/agent src/agent/client/testing src/ui-guard.test.ts src/lib/chat` (all green), `npm run lint:comments:ts -- --all` (no output). Run the full `npm test` once at the end. The comment-lint tests have a 30 s cap now. If one still times out under load, run that file alone once and say so.
5. Property tests: run `FC_SEED=265 npx vitest run src/components/agent` and `FC_SEED=3 npx vitest run src/components/agent` after your changes.

## Report (your last message)

Write `.audit/review3/<owner>-report.md` in your worktree. Do not commit it: `.audit/` is git-ignored, and the lead copies it to the trail. Never run `git add -A` or `git add .`: name each file. Give: the commits (hash and subject), one row per item (status, test name, planted proof, mutation), each decision you made that the verdict did not make, and anything left open. Keep it under 600 words.
