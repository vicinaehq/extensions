import { LocalStorage } from "@vicinae/api";
import { origin } from "./tasks";

type Provider = "4O2" | "OpenAI";

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

function rateLimit(provider: Provider, until: number) {
  const seconds = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  return new ServiceError(`${provider} is rate limited. Try again in ${seconds} seconds.`, 429);
}

export async function checkCooldown(provider: Provider) {
  const until = await LocalStorage.getItem<number>(`retry-after:${provider}`);
  if (until && until > Date.now()) throw rateLimit(provider, until);
}

export async function post(url: string, body: object, headers: Record<string, string>, signal: AbortSignal) {
  const provider: Provider = new URL(url).origin === origin ? "4O2" : "OpenAI";
  await checkCooldown(provider);
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  });
  if (response.ok) return response.json();

  const failure = await response.json().catch(() => null);
  const code = typeof failure?.error === "string" ? failure.error : undefined;
  if (response.status === 429) {
    const retry = response.headers.get("Retry-After")?.trim();
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : failure?.retry_after_seconds;
    const date = retry && !/^\d+$/.test(retry) ? Date.parse(retry) : NaN;
    const until = Number.isFinite(date)
      ? date
      : Date.now() + (Number.isFinite(seconds) ? seconds : 60) * 1000;
    await LocalStorage.setItem(`retry-after:${provider}`, until);
    throw rateLimit(provider, until);
  }
  if (provider === "4O2" && code === "invalid_dpop") {
    throw new ServiceError("4O2 rejected the signature. Check your device clock and try again.", 401, code);
  }
  if (provider === "OpenAI" && response.status === 401) {
    throw new ServiceError("OpenAI rejected the key. Update the personal key in extension preferences.", 401);
  }
  throw new ServiceError(
    `${provider} returned HTTP ${response.status}${code ? ` (${code})` : ""}. Try again later.`,
    response.status,
    code,
  );
}
