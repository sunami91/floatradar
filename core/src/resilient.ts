import { db } from "./db.js";

const TIMEOUT_MS = 10_000;
const RETRY_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500;
const CIRCUIT_BREAK_THRESHOLD = 5;
const CIRCUIT_PAUSE_MS = 5 * 60_000;

export class CircuitBreaker {
  private consecutiveFailures = 0;
  private pausedUntil = 0;

  constructor(private readonly name: string) {}

  isOpen(): boolean {
    return Date.now() < this.pausedUntil;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
  }

  recordFailure(): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= CIRCUIT_BREAK_THRESHOLD) {
      this.pausedUntil = Date.now() + CIRCUIT_PAUSE_MS;
      this.consecutiveFailures = 0;
      console.warn(
        `[resilient] ${this.name} circuit open — data source degraded, pausing calls for ${CIRCUIT_PAUSE_MS / 60_000}min`
      );
    }
  }
}

export const yahooBreaker = new CircuitBreaker("yahoo");
export const haltsBreaker = new CircuitBreaker("nasdaq-halts");

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function logIngestError(message: string, sym?: string, raw?: unknown): void {
  db.prepare(`INSERT INTO ingest_errors (ts, sym, message, raw) VALUES (?, ?, ?, ?)`).run(
    new Date().toISOString(),
    sym ?? null,
    message,
    raw !== undefined ? JSON.stringify(raw) : null
  );
}

/**
 * Wraps a flaky external call with a timeout, exponential-backoff retries,
 * and a circuit breaker that pauses all calls on that breaker for a cooldown
 * after repeated consecutive failures. Never throws past the caller
 * silently — every failure is logged to ingest_errors, and the caller
 * decides whether to skip the ticker/cycle; one bad call must never crash
 * the ingest loop.
 */
export async function resilientCall<T>(label: string, breaker: CircuitBreaker, fn: () => Promise<T>): Promise<T> {
  if (breaker.isOpen()) {
    throw new Error(`circuit open — skipping ${label}`);
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
    try {
      const result = await withTimeout(fn(), TIMEOUT_MS);
      breaker.recordSuccess();
      return result;
    } catch (err) {
      lastErr = err;
      if (attempt < RETRY_ATTEMPTS - 1) {
        await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
      }
    }
  }

  breaker.recordFailure();
  const message = lastErr instanceof Error ? lastErr.message : String(lastErr);
  logIngestError(`${label}: ${message}`, undefined, lastErr);
  throw lastErr;
}

export function yahooCall<T>(label: string, fn: () => Promise<T>): Promise<T> {
  return resilientCall(label, yahooBreaker, fn);
}

export function haltsCall<T>(label: string, fn: () => Promise<T>): Promise<T> {
  return resilientCall(label, haltsBreaker, fn);
}
