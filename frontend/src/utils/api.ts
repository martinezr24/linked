import { getApiBase } from "@/constants/api";
import { localDateString } from "@/utils/dates";

export class PaymentRequiredError extends Error {
  constructor(message = "payment_required") {
    super(message);
    this.name = "PaymentRequiredError";
  }
}

export function apiHeaders(deviceId: string): HeadersInit {
  return {
    "X-Device-Id": deviceId,
    "X-Local-Date": localDateString(),
  };
}

export async function apiFetch(
  path: string,
  deviceId: string,
  init?: RequestInit,
  timeoutMs = 20000,
): Promise<Response> {
  const url = `${getApiBase()}${path}`;
  const headers = {
    ...apiHeaders(deviceId),
    ...(init?.headers ?? {}),
  };

  let response: Response;

  // Respect a caller-provided signal (e.g. its own cancellation) as-is.
  if (init?.signal) {
    response = await fetch(url, { ...init, headers });
  } else {
    // React Native's fetch has no default timeout, so a hung request (e.g. a
    // backend cold start or a down database) would spin forever. Abort after
    // timeoutMs so React Query surfaces an error state instead of an eternal load.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      response = await fetch(url, {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new Error(`Request timed out after ${timeoutMs}ms: ${path}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  if (response.status === 402) {
    // Lazy import so this util stays free of expo-router at module load.
    try {
      const { router } = await import("expo-router");
      router.replace("/paywall" as never);
    } catch {
      // ignore navigation failures (e.g. during tests)
    }
    throw new PaymentRequiredError();
  }

  return response;
}
