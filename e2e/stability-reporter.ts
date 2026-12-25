import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite } from '@playwright/test/reporter';

// One file per isolated job. Keep traces and potentially sensitive error text in
// Playwright's failure artifacts, not in the stability summary.
export default class StabilityReporter implements Reporter {
  private suite?: Suite;
  private errors = 0;

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }

  onError() {
    this.errors++;
  }

  onEnd(result: FullResult) {
    const tests = (this.suite?.allTests() ?? []).map((test) => ({
      id: test.id,
      project: test.parent.project()!.name,
      file: relative(process.cwd(), test.location.file),
      line: test.location.line,
      title: test.titlePath().slice(3).join(' › '),
      expected: test.expectedStatus,
      attempts: test.results.map((r) => r.status),
    }));
    mkdirSync('playwright-report/stability', { recursive: true });
    writeFileSync(
      'playwright-report/stability/results.json',
      JSON.stringify({
        status: result.status,
        errors: this.errors,
        tests,
      }),
    );
  }
}
