import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('synthetic customer and staff workflow assistant evaluation', () => {
  it('reports completion, correctness, latency, failures, and external inference cost', () => {
    const output = execFileSync('node', ['scripts/evaluate-ai-workflows.cjs'], {
      encoding: 'utf8',
    });
    const report = JSON.parse(output) as {
      mode: string;
      measuredCases: number;
      completedCases: number;
      completionRatePercent: number;
      correctCases: number;
      correctnessRatePercent: number;
      failureCount: number;
      latencyMs: { median: number; p95: number; max: number };
      externalInferenceCalls: number;
      estimatedExternalInferenceCostSar: number;
      limitation: string;
      cases: Array<{ name: string; completed: boolean }>;
    };

    expect(report.mode).toBe('SYNTHETIC_LOCAL_RULES');
    expect(report.measuredCases).toBe(10);
    expect(report.completedCases).toBe(report.measuredCases);
    expect(report.completionRatePercent).toBe(100);
    expect(report.correctCases).toBe(report.measuredCases);
    expect(report.correctnessRatePercent).toBe(100);
    expect(report.failureCount).toBe(0);
    expect(report.latencyMs.p95).toBeGreaterThanOrEqual(0);
    expect(report.latencyMs.max).toBeGreaterThanOrEqual(report.latencyMs.median);
    expect(report.externalInferenceCalls).toBe(0);
    expect(report.estimatedExternalInferenceCostSar).toBe(0);
    expect(report.limitation).toContain('not a production baseline');
    expect(report.cases.every((item) => item.completed)).toBe(true);
  });
});
