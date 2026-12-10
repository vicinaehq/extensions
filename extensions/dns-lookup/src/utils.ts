import type { DnsResult, MxRecord, SoaRecord, SrvRecord } from "./types";

export function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}

export function hasAnyRecord(result: DnsResult): boolean {
  return (
    result.a.length > 0 ||
    result.aaaa.length > 0 ||
    result.mx.length > 0 ||
    result.txt.length > 0 ||
    result.ns.length > 0 ||
    result.cname.length > 0 ||
    result.soa !== null ||
    result.srv.length > 0
  );
}

export function formatSoa(record: SoaRecord): string {
  return [
    `Primary NS: ${record.nsname}`,
    `Admin: ${record.hostmaster}`,
    `Serial: ${record.serial}`,
    `Refresh: ${record.refresh}s`,
    `Retry: ${record.retry}s`,
    `Expire: ${record.expire}s`,
    `Minimum TTL: ${record.minttl}s`,
  ].join("\n");
}

export function formatMx(record: MxRecord): string {
  return `${record.priority} ${record.exchange}`;
}

export function formatSrv(record: SrvRecord): string {
  return `${record.priority} ${record.weight} ${record.port} ${record.name}`;
}

export function formatReport(result: DnsResult): string {
  const sections: string[] = [`# ${result.query}`, ""];

  const addSection = (title: string, values: string[]) => {
    if (values.length === 0) return;

    sections.push(
      `## ${title}`,
      "",
      ...values.map((value) => `- ${value}`),
      "",
    );
  };

  addSection("A", result.a);
  addSection("AAAA", result.aaaa);
  addSection("MX", result.mx.map(formatMx));
  addSection("TXT", result.txt);
  addSection("NS", result.ns);
  addSection("CNAME", result.cname);
  addSection("SRV", result.srv.map(formatSrv));

  if (result.soa) {
    sections.push("## SOA", "", formatSoa(result.soa), "");
  }

  if (result.errors.length > 0) {
    sections.push(
      "## Errors",
      "",
      ...result.errors.map((value) => `- ${value}`),
    );
  }

  if (sections.length <= 2) {
    sections.push("No DNS records found.");
  }

  return sections.join("\n");
}
