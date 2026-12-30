import { Action, ActionPanel, Form, LaunchProps, List, useNavigation } from "@vicinae/api";
import { useState } from "react";
import { Booking, callLink, Client, countdown, segment, time, upcoming } from "./api";
import { Active, ask, attempt, Common, field, Info, Load, Submit, toast } from "./ui";

type Props = { c: Client; b: Booking; reload: () => void };
const summary = (b: Booking) =>
  `${b.title}, ${time(b.start)}\n${b.attendees?.map((a) => a.name || a.email).join(", ") ?? ""}`;
function Reason({ c, b, reload, op }: Props & { op: "cancel" | "request-reschedule" | "decline" }) {
  const { pop } = useNavigation();
  const title = { cancel: "Cancel booking", "request-reschedule": "Request reschedule", decline: "Decline booking" }[op];
  const warning =
    op === "request-reschedule"
      ? "This cancels the original booking and emails a link to choose a new time."
      : "Cal.com may notify attendees.";
  return (
    <Form
      navigationTitle={title}
      actions={
        <Submit
          title={`Review: ${title}`}
          run={async (v) => {
            const reason = field(v, "reason");
            if (!reason) throw Error("Enter a reason to share with the attendee.");
            if (!(await ask(c, title, `${summary(b)}\n${warning}\n${reason}`, true))) return;
            await c.change(`bookings/${segment(b.uid)}/${op}`, "POST", {
              [op === "cancel" ? "cancellationReason" : op === "decline" ? "reason" : "rescheduleReason"]: reason,
            });
            pop();
            reload();
            await toast("Booking updated");
          }}
        />
      }
    >
      <Form.Description title={c.account.name} text={summary(b)} />
      <Form.Description text={warning} />
      <Form.TextArea id="reason" title="Reason" />
    </Form>
  );
}
function Actions({ c, b, reload }: Props) {
  const url = callLink(b);
  const pending = b.status === "pending" || b.status === "unconfirmed";
  const accepted = b.status === "accepted";
  const active = accepted && Date.parse(b.end) > Date.now();
  const update = (label: string, op: string, body?: Record<string, unknown>) =>
    attempt(async () => {
      if (!(await ask(c, label, summary(b)))) return;
      await c.change(`bookings/${segment(b.uid)}/${op}`, "POST", body);
      reload();
      await toast("Booking updated");
    });
  return (
    <ActionPanel>
      {url && active && <Action.OpenInBrowser title="Join Meeting" url={url} />}
      {pending && <Action title="Accept Booking" onAction={() => update("Accept booking", "confirm")} />}
      {pending && <Action.Push title="Decline Booking" target={<Reason {...{ b, c, reload }} op="decline" />} />}
      <Action.CopyToClipboard title="Copy Booking Details" content={[summary(b), url].filter(Boolean).join("\n")} />
      {url && <Action.CopyToClipboard title="Copy Call Link" content={url} />}
      {active && (
        <Action.Push title="Request Reschedule" target={<Reason {...{ b, c, reload }} op="request-reschedule" />} />
      )}
      {active && <Action.Push title="Cancel Booking" target={<Reason {...{ b, c, reload }} op="cancel" />} />}
      {accepted &&
        Date.parse(b.start) <= Date.now() &&
        b.attendees
          ?.filter((a) => a.email)
          .map((a) => (
            <Action
              key={a.email}
              title={`Mark ${a.name || a.email} Absent`}
              onAction={() =>
                update(`Mark ${a.email} absent`, "mark-no-show", { attendees: [{ email: a.email, noShow: true }] })
              }
            />
          ))}
      <Common reload={reload} />
    </ActionPanel>
  );
}
const filters = { upcoming: "Upcoming", unconfirmed: "Pending", past: "Past", cancelled: "Cancelled" };
function Browse({ c, next }: { c: Client; next: boolean }) {
  const [status, set] = useState("upcoming");
  const [pages, move] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const load = () =>
    c.page<Booking[]>({
      path: "bookings",
      params: { status, cursor, limit: 100, sortStart: status === "past" || status === "cancelled" ? "desc" : "asc" },
    });
  return (
    <Load key={status + ":" + cursor} load={load}>
      {({ data, pagination }, reload) => {
        const rows = next ? upcoming(data) : data;
        const more = pagination?.nextCursor;
        const dropdown = (
          <List.Dropdown
            value={status}
            onChange={(v) => {
              move([]);
              set(v);
            }}
          >
            {Object.entries(filters).map(([v, title]) => (
              <List.Dropdown.Item key={v} title={title} value={v} />
            ))}
          </List.Dropdown>
        );
        return (
          <List
            navigationTitle={`${c.account.name}: ${next ? "Next meeting" : "Bookings"}`}
            searchBarPlaceholder="Search bookings"
            searchBarAccessory={next ? undefined : dropdown}
            isShowingDetail={rows.length > 0}
          >
            <List.EmptyView
              title="No bookings here"
              description="Try another filter or refresh."
              actions={
                <ActionPanel>
                  <Common reload={reload} />
                </ActionPanel>
              }
            />
            {rows.map((b) => {
              const who = b.attendees ?? [];
              const other = who
                .filter((a) => a.timeZone)
                .map((a) => [a.name || a.email, time(b.start, a.timeZone)] as [string, string]);
              if (!other.length && c.account.second) other.push([c.account.second, time(b.start, c.account.second)]);
              return (
                <List.Item
                  key={b.uid}
                  title={b.title}
                  subtitle={
                    next
                      ? countdown(b)
                      : new Date(b.start).toLocaleString("en-GB", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                  }
                  keywords={who.flatMap((a) => [a.name, a.email]).filter(Boolean)}
                  detail={
                    <Info
                      rows={[
                        [c.account.name, b.status],
                        ["Start", time(b.start)],
                        ["End", time(b.end)],
                        ["Attendees", who.map((a) => a.name || a.email).join(", ")],
                        ...other,
                        ["Call", httpsHost(b)],
                      ]}
                    />
                  }
                  actions={<Actions {...{ c, b, reload }} />}
                />
              );
            })}
            {more && pagination?.hasMore && (
              <List.Item
                title="Next page"
                actions={
                  <ActionPanel>
                    <Action title="Next Page" onAction={() => move([...pages, more])} />
                  </ActionPanel>
                }
              />
            )}
            {!!pages.length && (
              <List.Item
                title="Previous page"
                actions={
                  <ActionPanel>
                    <Action title="Previous Page" onAction={() => move(pages.slice(0, -1))} />
                  </ActionPanel>
                }
              />
            )}
          </List>
        );
      }}
    </Load>
  );
}
function httpsHost(b: Booking) {
  const url = callLink(b);
  return url ? new URL(url).hostname : b.location;
}
export default function Bookings({ launchContext }: LaunchProps<{ launchContext: { next?: string } }>) {
  return <Active>{(c) => <Browse c={c} next={launchContext?.next === "yes"} />}</Active>;
}
