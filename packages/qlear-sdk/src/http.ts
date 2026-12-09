export interface HttpRetryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 150;

function isTransientHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function buildTimeoutSignal(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) return timeoutSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return callerSignal;
}

/**
 * Executes a `fetch` request with an explicit `AbortSignal.timeout` and bounded retries on
 * transient network failures, timeouts, HTTP 429, and HTTP 5xx responses.
 */
export async function fetchWithRetry(
  fetchFn: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
  options: HttpRetryOptions = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetchFn(url, {
        ...init,
        signal: buildTimeoutSignal(init.signal, timeoutMs),
      });
      if (!isTransientHttpStatus(response.status) || attempt === maxRetries) {
        return response;
      }
      await response.body?.cancel?.().catch(() => {});
    } catch (err) {
      lastError = err;
      if (init.signal?.aborted || attempt === maxRetries) {
        throw err;
      }
    }

    if (retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
    }
  }

  throw lastError instanceof Error ? lastError : new Error("HTTP request failed after retries.");
}
