class MetricsRegistry {
  private llmCalls = 0;
  private llmFailures = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private jobDurationsMs: number[] = [];
  private totalTokens = 0;
  private totalCostUsd = 0;

  recordLlmCall(opts: { failed: boolean; cacheHit: boolean; tokens?: number; costUsd?: number }) {
    if (opts.cacheHit) {
      this.cacheHits++;
      return;
    }
    this.cacheMisses++;
    this.llmCalls++;
    if (opts.failed) {
      this.llmFailures++;
    }
    if (opts.tokens) this.totalTokens += opts.tokens;
    if (opts.costUsd) this.totalCostUsd += opts.costUsd;
  }

  recordJobDuration(ms: number) {
    this.jobDurationsMs.push(ms);
    if (this.jobDurationsMs.length > 500) {
      this.jobDurationsMs.shift();
    }
  }

  snapshot() {
    const cacheTotal = this.cacheHits + this.cacheMisses;
    const avgJobDurationMs =
      this.jobDurationsMs.length > 0
        ? Math.round(
            this.jobDurationsMs.reduce((a, b) => a + b, 0) / this.jobDurationsMs.length
          )
        : 0;

    return {
      llmCalls: this.llmCalls,
      llmFailures: this.llmFailures,
      llmFailureRate: this.llmCalls > 0 ? Number((this.llmFailures / this.llmCalls).toFixed(4)) : 0,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cacheHitRate: cacheTotal > 0 ? Number((this.cacheHits / cacheTotal).toFixed(4)) : 0,
      avgJobDurationMs,
      completedJobsRecorded: this.jobDurationsMs.length,
      totalTokens: this.totalTokens,
      totalCostUsd: Number(this.totalCostUsd.toFixed(6)),
    };
  }

  reset() {
    this.llmCalls = 0;
    this.llmFailures = 0;
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.jobDurationsMs = [];
    this.totalTokens = 0;
    this.totalCostUsd = 0;
  }
}

export const metrics = new MetricsRegistry();
