import { isIP } from "node:net";
import dns from "node:dns/promises";
import { REQUEST_TIMEOUT_MS } from "./constants";
import type { DnsResult } from "./types";
import { toMessage } from "./utils";

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Request timed out"));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function normalizeDomain(input: string): string | null {
  const domain = input.trim().toLowerCase().replace(/\.$/, "");

  if (!domain) return null;

  const label = /^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?$/i;
  const parts = domain.split(".");

  if (parts.length === 0 || parts.some((part) => !label.test(part))) {
    return null;
  }

  return domain;
}

function isIgnorableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const code = (error as { code?: string }).code;

  return (
    code === "ENOTFOUND" ||
    code === "ENODATA" ||
    code === "ESERVFAIL"
  );
}

/**
 * Resolves DNS records for a domain.
 * Missing record types are treated as empty rather than errors.
 */
export async function lookupDns(input: string): Promise<DnsResult> {
  const trimmed = input.trim();

  if (!trimmed) {
    throw new Error("Enter a domain name.");
  }

  if (isIP(trimmed) !== 0) {
    throw new Error("IP addresses are not supported. Use a domain name.");
  }

  const domain = normalizeDomain(trimmed);

  if (!domain) {
    throw new Error("Enter a valid domain name.");
  }

  const result: DnsResult = {
    query: domain,
    a: [],
    aaaa: [],
    mx: [],
    txt: [],
    ns: [],
    cname: [],
    soa: null,
    srv: [],
    errors: [],
  };

  const tasks: Array<{ type: string; run: () => Promise<void> }> = [
    {
      type: "A",
      run: async () => {
        result.a = await withTimeout(dns.resolve4(domain));
      },
    },
    {
      type: "AAAA",
      run: async () => {
        result.aaaa = await withTimeout(dns.resolve6(domain));
      },
    },
    {
      type: "MX",
      run: async () => {
        const records = await withTimeout(dns.resolveMx(domain));

        result.mx = records
          .map((record) => ({
            exchange: record.exchange,
            priority: record.priority,
          }))
          .sort((left, right) => left.priority - right.priority);
      },
    },
    {
      type: "TXT",
      run: async () => {
        const records = await withTimeout(dns.resolveTxt(domain));

        result.txt = records.map((record) => record.join(""));
      },
    },
    {
      type: "NS",
      run: async () => {
        result.ns = await withTimeout(dns.resolveNs(domain));
      },
    },
    {
      type: "CNAME",
      run: async () => {
        result.cname = await withTimeout(dns.resolveCname(domain));
      },
    },
    {
      type: "SOA",
      run: async () => {
        result.soa = await withTimeout(dns.resolveSoa(domain));
      },
    },
    {
      type: "SRV",
      run: async () => {
        const records = await withTimeout(dns.resolveSrv(domain));

        result.srv = records.map((record) => ({
          name: record.name,
          port: record.port,
          priority: record.priority,
          weight: record.weight,
        }));
      },
    },
  ];

  await Promise.all(
    tasks.map(async (task) => {
      try {
        await task.run();
      } catch (error) {
        if (!isIgnorableError(error)) {
          result.errors.push(`${task.type}: ${toMessage(error)}`);
        }
      }
    }),
  );

  return result;
}
