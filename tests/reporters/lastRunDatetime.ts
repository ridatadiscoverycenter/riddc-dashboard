import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import type { FullConfig, FullResult, Reporter, Suite, TestCase } from '@playwright/test/reporter';

/**
 * Adds details about the run to Playwright's `.last-run.json`:
 * - `startTime` and `durationMs`
 * - `counts`: how many tests ran and how each one ended (same definitions as Playwright's summary)
 * - `commit`: the git commit the run was on, with `-dirty` if tracked files have uncommitted changes
 * - `failedTitles`: readable names for `failedTests`, in the same order
 *
 * Playwright writes that file ({ status, failedTests }) in its own `onEnd` and has no option to
 * extend it, so this reporter patches the file in `onExit`, which runs after every reporter's
 * `onEnd`.
 */
export default class LastRunDatetimeReporter implements Reporter {
  private lastRunFile?: string;
  private suite?: Suite;
  private result?: FullResult;

  // Returning false here lets Playwright add its default line/dot reporter for terminal output
  printsToStdio() {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite) {
    // Same location Playwright uses: the env override, otherwise the first project's outputDir
    // Only works because all the browser projects share `test-results` as their output directory
    const override = process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE;
    this.lastRunFile = override
      ? path.resolve(process.cwd(), override)
      : path.join(config.projects[0].outputDir, '.last-run.json');
    this.suite = suite;
  }

  onEnd(result: FullResult) {
    this.result = result;
  }

  async onExit() {
    if (!this.lastRunFile || !this.suite || !this.result) return;

    const tests = this.suite.allTests();
    const countOutcome = (outcome: ReturnType<TestCase['outcome']>) =>
      tests.filter((test) => test.outcome() === outcome).length;
    const counts = {
      total: tests.length,
      passed: countOutcome('expected'),
      failed: countOutcome('unexpected'),
      flaky: countOutcome('flaky'),
      skipped: countOutcome('skipped'),
    };
    // Same filter Playwright uses for `failedTests`, so the two lists line up by index
    const failedTitles = tests.filter((test) => !test.ok()).map(formatTitle);

    try {
      const { status, failedTests, ...rest } = JSON.parse(
        await fs.readFile(this.lastRunFile, 'utf8')
      );
      const updated = {
        status,
        startTime: this.result.startTime.toLocaleString(),
        durationMs: Math.round(this.result.duration),
        counts,
        commit: getCommit(),
        failedTests,
        failedTitles,
        ...rest,
      };
      await fs.writeFile(this.lastRunFile, JSON.stringify(updated, undefined, 2));
    } catch {
      // No .last-run.json (e.g. --list mode): nothing to add the details to
    }
  }
}

/** Readable name for a test: `[project] › file › describe blocks › title` (e.g. `[webkit] › a.spec.ts › my test`) */
function formatTitle(test: TestCase) {
  // titlePath() is ['', projectName, file, ...describe blocks, test title]
  const [, project, ...rest] = test.titlePath();
  return `[${project}] › ${rest.join(' › ')}`;
}

/** Short commit hash, or undefined outside a git checkout. Untracked files don't count as dirty. */
function getCommit() {
  try {
    const git = (...args: string[]) =>
      execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
    return git('rev-parse', '--short', 'HEAD') + (dirty ? '-dirty' : '');
  } catch {
    return undefined;
  }
}
