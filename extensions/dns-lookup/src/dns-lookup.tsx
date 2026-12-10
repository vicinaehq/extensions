import { Action, ActionPanel, Icon, LaunchProps, List } from "@vicinae/api";
import { useState } from "react";
import { EMPTY_QUERY_PLACEHOLDER } from "./constants";
import { useDnsLookup } from "./hooks";
import type { DnsResult } from "./types";
import {
  formatMx,
  formatReport,
  formatSoa,
  formatSrv,
  hasAnyRecord,
} from "./utils";

interface RecordRow {
  id: string;
  section: string;
  title: string;
  value: string;
}

function buildRows(result: DnsResult): RecordRow[] {
  const rows: RecordRow[] = [];

  result.a.forEach((value, index) => {
    rows.push({ id: `a-${index}`, section: "A", title: "A", value });
  });

  result.aaaa.forEach((value, index) => {
    rows.push({ id: `aaaa-${index}`, section: "AAAA", title: "AAAA", value });
  });

  result.mx.forEach((record, index) => {
    rows.push({
      id: `mx-${index}`,
      section: "MX",
      title: "MX",
      value: formatMx(record),
    });
  });

  result.txt.forEach((value, index) => {
    rows.push({ id: `txt-${index}`, section: "TXT", title: "TXT", value });
  });

  result.ns.forEach((value, index) => {
    rows.push({ id: `ns-${index}`, section: "NS", title: "NS", value });
  });

  result.cname.forEach((value, index) => {
    rows.push({
      id: `cname-${index}`,
      section: "CNAME",
      title: "CNAME",
      value,
    });
  });

  result.srv.forEach((record, index) => {
    rows.push({
      id: `srv-${index}`,
      section: "SRV",
      title: "SRV",
      value: formatSrv(record),
    });
  });

  if (result.soa) {
    rows.push({
      id: "soa",
      section: "SOA",
      title: "SOA",
      value: result.soa.nsname,
    });
  }

  return rows;
}

export default function DnsLookup(
  props: LaunchProps<{ arguments: { domain?: string } }>,
) {
  const [query, setQuery] = useState(props.arguments?.domain?.trim() ?? "");
  const lookup = useDnsLookup(query);

  const result = lookup.result;
  const rows = result && hasAnyRecord(result) ? buildRows(result) : [];
  const errors = result?.errors ?? [];
  const hasErrors = errors.length > 0;
  const hasRecords = result ? hasAnyRecord(result) : false;

  const sections = Array.from(new Set(rows.map((row) => row.section)));

  const emptyTitle = query.trim()
    ? lookup.isLoading
      ? "Resolving DNS records…"
      : lookup.error
        ? "Lookup failed"
        : hasErrors && !hasRecords
          ? "Lookup completed with errors"
          : "No DNS records found"
    : "No domain entered";

  const emptyDescription = query.trim()
    ? (lookup.error ??
      (hasErrors && !hasRecords
        ? errors.join("\n")
        : "Try a different domain."))
    : "Enter a domain in the argument or search bar.";

  return (
    <List
      isLoading={lookup.isLoading}
      isShowingDetail
      searchBarPlaceholder={EMPTY_QUERY_PLACEHOLDER}
      onSearchTextChange={setQuery}
    >
      {sections.map((section) => (
        <List.Section key={section} title={section}>
          {rows
            .filter((row) => row.section === section)
            .map((row) => (
              <List.Item
                key={row.id}
                id={row.id}
                title={row.value}
                subtitle={row.title}
                icon={Icon.Globe01}
                detail={
                  <List.Item.Detail
                    markdown={`# ${result?.query ?? ""}\n\n**${row.section}**\n\n\`${row.value}\``}
                    metadata={
                      <List.Item.Detail.Metadata>
                        <List.Item.Detail.Metadata.Label
                          title="Query"
                          text={result?.query ?? ""}
                        />
                        <List.Item.Detail.Metadata.Label
                          title="Type"
                          text={row.section}
                        />
                        {row.section === "SOA" && result?.soa ? (
                          <List.Item.Detail.Metadata.Label
                            title="Details"
                            text={formatSoa(result.soa)}
                          />
                        ) : null}
                      </List.Item.Detail.Metadata>
                    }
                  />
                }
                actions={
                  <ActionPanel>
                    <Action.CopyToClipboard
                      title="Copy value"
                      content={row.value}
                    />
                    <Action.CopyToClipboard
                      title="Copy all records"
                      content={result ? formatReport(result) : ""}
                      shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
                    />
                    <Action
                      title="Refresh"
                      icon={Icon.ArrowClockwise}
                      shortcut={{ modifiers: ["cmd"], key: "r" }}
                      onAction={lookup.reload}
                    />
                  </ActionPanel>
                }
              />
            ))}
        </List.Section>
      ))}
      {hasErrors ? (
        <List.Section title="Errors">
          {errors.map((error, index) => (
            <List.Item
              key={`error-${index}`}
              id={`error-${index}`}
              title={error}
              subtitle="Lookup error"
              icon={Icon.Globe01}
            />
          ))}
        </List.Section>
      ) : null}
      <List.EmptyView
        icon={Icon.Globe01}
        title={emptyTitle}
        description={emptyDescription}
      />
    </List>
  );
}
