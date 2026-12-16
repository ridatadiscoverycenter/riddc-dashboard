import fs from 'node:fs/promises';
import path from 'node:path';

import type { FullConfig, FullResult, Reporter } from '@playwright/test/reporter';

/**
 * Adds a `startTime` (ISO 8601, UTC) to Playwright's `.last-run.json`.
 *
 * Playwright writes that file ({ status, failedTests }) in its own `onEnd` and has no option to
 * extend it, so this reporter patches the file in `onExit`, which runs after every reporter's
 * `onEnd`. `--last-failed` only reads `failedTests`, so the extra key is safe.
 */
export default class LastRunDatetimeReporter implements Reporter {
  private lastRunFile?: string;
  private startTime?: Date;

  // This reporter prints nothing. Without this, Playwright assumes it does and skips its default
  // terminal reporter, so the per-test progress and "N passed" summary disappear.
  printsToStdio() {
    return false;
  }

  onBegin(config: FullConfig) {
    // Same location Playwright uses: the env override, otherwise the first project's outputDir
    const override = process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE;
    this.lastRunFile = override
      ? path.resolve(process.cwd(), override)
      : path.join(config.projects[0].outputDir, '.last-run.json');
  }

  onEnd(result: FullResult) {
    this.startTime = result.startTime;
  }

  async onExit() {
    if (!this.lastRunFile || !this.startTime) return;
    try {
      const { status, failedTests, ...rest } = JSON.parse(
        await fs.readFile(this.lastRunFile, 'utf8')
      );
      const updated = { status, startTime: this.startTime.toLocaleString(), failedTests, ...rest };
      await fs.writeFile(this.lastRunFile, JSON.stringify(updated, undefined, 2));
    } catch {
      // No .last-run.json (e.g. --list mode): nothing to add the time to
    }
  }
}
