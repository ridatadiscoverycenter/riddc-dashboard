import fs from 'node:fs/promises';
import path from 'node:path';

import type { FullConfig, FullResult, Reporter } from '@playwright/test/reporter';

/**
 * Adds a `startTime` to Playwright's `.last-run.json`.
 *
 * Playwright writes that file ({ status, failedTests }) in its own `onEnd` and has no option to
 * extend it, so this reporter patches the file in `onExit`, which runs after every reporter's
 * `onEnd`.
 */
export default class LastRunDatetimeReporter implements Reporter {
  private lastRunFile?: string;
  private startTime?: Date;

  // Returning false here lets Playwright add its default line/dot reporter for terminal output
  printsToStdio() {
    return false;
  }

  onBegin(config: FullConfig) {
    // Same location Playwright uses: the env override, otherwise the first project's outputDir
    // Only works because all the browser projects share `test-results` as their output directory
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
