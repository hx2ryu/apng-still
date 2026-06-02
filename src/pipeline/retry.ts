export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
}

export async function withRetries<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 100;
  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientError(error)) {
        throw error;
      }

      const delay = Math.min(baseDelayMs * 2 ** attempt, 5_000);
      await sleep(delay);
      attempt += 1;
    }
  }
}

export function isTransientError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as {
    name?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const status = candidate.$metadata?.httpStatusCode;

  if (status && (status >= 500 || status === 408 || status === 429)) {
    return true;
  }

  const transientNames = [
    "TimeoutError",
    "RequestTimeout",
    "Throttling",
    "ThrottlingException",
    "TooManyRequestsException",
    "SlowDown",
    "ECONNRESET",
    "ECONNREFUSED",
    "EAI_AGAIN",
    "ETIMEDOUT",
  ];

  return (
    transientNames.includes(candidate.name ?? "") || transientNames.includes(candidate.code ?? "")
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
