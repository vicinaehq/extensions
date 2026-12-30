import { Action, ActionPanel, Form, List, popToRoot, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { boundary, Client, day, segment } from "./api";
import { Active, ask, attempt, Common, field, Info, Load, Submit, toast } from "./ui";
type Absence = {
  id: number;
  start: string;
  end: string;
  reason: string;
  notes?: string;
  toUserId?: number;
  toUser?: { name: string };
};
type Member = { userId: number; user: { name: string; email: string } };
const reasons = {
  unspecified: "Personal",
  vacation: "Holiday",
  travel: "Travel",
  sick: "Sick leave",
  public_holiday: "Public holiday",
};
const last = (a: Absence, zone: string) => day(new Date(Date.parse(a.end) - 1).toISOString(), zone);
async function members(c: Client) {
  const teams = await c.get<{ id: number }[]>("teams");
  const groups = await Promise.allSettled(teams.map((t) => c.get<Member[]>(`teams/${segment(t.id)}/memberships`)));
  const result = new Map<string, string>();
  for (const g of groups)
    if (g.status === "fulfilled") for (const m of g.value) result.set(String(m.userId), m.user.name || m.user.email);
  return result;
}
export function TimeOff({ c, old, reload }: { c: Client; old?: Absence; reload?: () => void }) {
  const { pop } = useNavigation();
  const zone = c.account.zone;
  const [options, set] = useState(new Map<string, string>());
  useEffect(() => {
    void members(c)
      .then(set)
      .catch(() => set(new Map()));
  }, [c]);
  const choices = new Map(options);
  if (old?.toUserId) choices.set(String(old.toUserId), old.toUser?.name || `User ${old.toUserId}`);
  return (
    <Form
      navigationTitle={old ? "Edit time off" : "Create out of office"}
      actions={
        <Submit
          title="Review Time Off"
          run={async (v) => {
            const start = field(v, "start"),
              end = field(v, "end"),
              reason = field(v, "reason"),
              to = field(v, "to");
            const data = {
              start: boundary(start, zone),
              end: boundary(end, zone, true),
              reason,
              notes: field(v, "notes"),
              toUserId: to && to !== "none" ? Number(to) : old?.toUserId ? null : undefined,
            };
            if (data.start >= data.end) throw Error("End must be on or after the start date.");
            if (
              !(await ask(
                c,
                old ? "Update time off" : "Create time off",
                `${start} to ${end} inclusive, ${zone}\n${reason}, redirect: ${choices.get(to) ?? "None"}\n${data.notes}`,
              ))
            )
              return;
            await c.change(old ? `me/ooo/${segment(old.id)}` : "me/ooo", old ? "PATCH" : "POST", data);
            if (reload) {
              pop();
              reload();
            } else await popToRoot();
            await toast("Time off saved");
          }}
        />
      }
    >
      <Form.Description title={c.account.name} text={`Both dates are inclusive in ${zone}.`} />
      <Form.TextField
        id="start"
        title="Start"
        placeholder="YYYY-MM-DD"
        defaultValue={old ? day(old.start, zone) : day(new Date().toISOString(), zone)}
      />
      <Form.TextField id="end" title="End" placeholder="YYYY-MM-DD" defaultValue={old ? last(old, zone) : undefined} />
      <Form.Dropdown id="reason" title="Reason" defaultValue={old?.reason ?? "unspecified"}>
        {Object.entries(reasons).map(([v, title]) => (
          <Form.Dropdown.Item key={v} title={title} value={v} />
        ))}
      </Form.Dropdown>
      <Form.Dropdown id="to" title="Redirect to" defaultValue={String(old?.toUserId ?? "none")}>
        <Form.Dropdown.Item title="None" value="none" />
        {[...choices].map(([value, title]) => (
          <Form.Dropdown.Item key={value} title={title} value={value} />
        ))}
      </Form.Dropdown>
      <Form.TextArea id="notes" title="Notes" defaultValue={old?.notes ?? ""} />
    </Form>
  );
}
export default function Out() {
  return (
    <Active>
      {(c) => (
        <Load
          load={async () =>
            (await c.get<Absence[]>("me/ooo"))
              .filter((a) => Date.parse(a.end) > Date.now())
              .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
          }
        >
          {(rows, reload) => {
            const create = <Action.Push title="Create Time Off" target={<TimeOff {...{ c, reload }} />} />;
            return (
              <List navigationTitle={c.account.name} searchBarPlaceholder="Search time off" isShowingDetail={!!rows.length}>
                <List.EmptyView
                  title="No upcoming time off"
                  actions={
                    <ActionPanel>
                      {create}
                      <Common reload={reload} />
                    </ActionPanel>
                  }
                />
                {rows.map((old) => {
                  const dates = `${day(old.start, c.account.zone)} to ${last(old, c.account.zone)}`;
                  return (
                    <List.Item
                      key={old.id}
                      title={dates}
                      subtitle={reasons[old.reason as keyof typeof reasons] ?? old.reason}
                      detail={
                        <Info
                          rows={[
                            [c.account.name, c.account.zone],
                            ["Dates", dates],
                            ["Redirect", old.toUser?.name ?? "None"],
                            ["Notes", old.notes],
                          ]}
                        />
                      }
                      actions={
                        <ActionPanel>
                          <Action.Push title="Edit Time Off" target={<TimeOff {...{ c, old, reload }} />} />
                          {create}
                          <Action
                            title="Delete Time Off"
                            style="destructive"
                            onAction={() =>
                              attempt(async () => {
                                if (await ask(c, "Delete time off", dates, true)) {
                                  await c.change(`me/ooo/${segment(old.id)}`, "DELETE");
                                  reload();
                                  await toast("Time off removed");
                                }
                              })
                            }
                          />
                          <Common reload={reload} />
                        </ActionPanel>
                      }
                    />
                  );
                })}
              </List>
            );
          }}
        </Load>
      )}
    </Active>
  );
}
