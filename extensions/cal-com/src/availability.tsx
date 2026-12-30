import { Action, ActionPanel, Form, List, useNavigation } from "@vicinae/api";
import { useState } from "react";
import { Client, dateValue, segment, validZone } from "./api";
import { days, describe, ranges, replaceDay, Schedule } from "./hours";
import { Active, ask, attempt, Common, field, Info, Load, Submit, toast } from "./ui";

type EditProps = { c: Client; s: Schedule; done: (s: Schedule) => void; weekday?: string; date?: string };
function Edit({ c, s, done, weekday, date }: EditProps) {
  const { pop } = useNavigation();
  const override = date !== undefined;
  const current = weekday
    ? s.availability.filter((a) => a.days.includes(weekday))
    : s.overrides.filter((o) => o.date === date);
  return (
    <Form
      navigationTitle={weekday || "Date override"}
      actions={
        <Submit
          title="Review Changes"
          run={async (v) => {
            const hours = field(v, "hours");
            const target = weekday || date || field(v, "date");
            if (override) {
              dateValue(target);
              if (!date && s.overrides.some((o) => o.date === target)) throw Error("Edit the existing date instead.");
              if (!date && !hours) throw Error("Enter hours for this date.");
            }
            const patch = weekday
              ? { availability: replaceDay(s.availability, weekday, hours) }
              : {
                  overrides: [
                    ...s.overrides.filter((o) => o.date !== target),
                    ...ranges(hours).map((r) => ({ ...r, date: target })),
                  ],
                };
            if (
              !(await ask(
                c,
                "Update hours",
                `${s.name}, ${s.timeZone}\n${target}: ${hours || (weekday ? "Closed" : "Remove override")}`,
              ))
            )
              return;
            const result = await c.change<Schedule>(`schedules/${segment(s.id)}`, "PATCH", patch);
            pop();
            done(result);
            await toast("Hours updated");
          }}
        />
      }
    >
      <Form.Description title={s.name} text={s.timeZone} />
      {override && !date && <Form.TextField id="date" title="Date" placeholder="YYYY-MM-DD" />}
      <Form.TextField
        id="hours"
        title={weekday || date || "Hours"}
        defaultValue={describe(current)}
        placeholder="09:00-12:00, 13:00-17:00"
      />
      <Form.Description
        text={
          weekday
            ? "Leave empty to close this day."
            : date
              ? "Leave empty to remove this override."
              : "Enter one or more time ranges."
        }
      />
    </Form>
  );
}
function Settings({ c, s, done }: EditProps) {
  const { pop } = useNavigation();
  return (
    <Form
      navigationTitle="Schedule settings"
      actions={
        <Submit
          title="Review Settings"
          run={async (v) => {
            const name = field(v, "name"),
              timeZone = validZone(field(v, "zone"));
            if (!name || !timeZone) throw Error("Enter a name and a time zone.");
            if (!(await ask(c, "Change schedule", `${s.name} to ${name}, ${timeZone}`))) return;
            const result = await c.change<Schedule>(`schedules/${segment(s.id)}`, "PATCH", { name, timeZone });
            pop();
            done(result);
            await toast("Settings updated");
          }}
        />
      }
    >
      <Form.TextField title="Name" id="name" defaultValue={s.name} />
      <Form.TextField title="Time zone" id="zone" defaultValue={s.timeZone} />
    </Form>
  );
}
function Hours({ c, initial, update }: { c: Client; initial: Schedule; update: (row: Schedule) => void }) {
  const [s, set] = useState(initial);
  const done = (row: Schedule) => {
    set(row);
    update(row);
  };
  const add = <Action.Push title="Add Override" target={<Edit {...{ c, s, done }} date="" />} />;
  const settings = <Action.Push title="Schedule Settings" target={<Settings {...{ c, s, done }} />} />;
  return (
    <List navigationTitle={`${c.account.name}: ${s.name}`} searchBarPlaceholder={s.timeZone}>
      <List.Section title="Working hours" subtitle={s.timeZone}>
        {days.map((weekday) => (
          <List.Item
            key={weekday}
            title={weekday}
            accessories={[{ text: describe(s.availability.filter((r) => r.days.includes(weekday))) || "Closed" }]}
            actions={
              <ActionPanel>
                <Action.Push title="Edit Hours" target={<Edit {...{ c, s, done, weekday }} />} />
                {add}
                {settings}
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
      <List.Section title="Date overrides">
        {[...new Set(s.overrides.map((o) => o.date))].sort().map((date) => (
          <List.Item
            key={date}
            title={date}
            subtitle={describe(s.overrides.filter((o) => o.date === date))}
            actions={
              <ActionPanel>
                <Action.Push title="Edit Override" target={<Edit {...{ c, s, done, date }} />} />
                {add}
                {settings}
              </ActionPanel>
            }
          />
        ))}
        <List.Item
          title="Add override"
          actions={
            <ActionPanel>
              {add}
              {settings}
            </ActionPanel>
          }
        />
      </List.Section>
      <List.Item title="Schedule settings" subtitle={s.name} actions={<ActionPanel>{settings}</ActionPanel>} />
    </List>
  );
}
function Schedules({ c, initial, reload }: { c: Client; initial: Schedule[]; reload: () => void }) {
  const [rows, set] = useState(initial);
  return (
    <List navigationTitle={c.account.name} searchBarPlaceholder="Search schedules" isShowingDetail={!!rows.length}>
      <List.EmptyView
        title="No schedules"
        description="Add a schedule in Cal.com."
        actions={
          <ActionPanel>
            <Common reload={reload} />
          </ActionPanel>
        }
      />
      {[...rows]
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
        .map((s) => (
          <List.Item
            key={s.id}
            title={s.name}
            subtitle={s.isDefault ? "Default" : s.timeZone}
            detail={
              <Info
                rows={[
                  [s.name, s.timeZone],
                  ...days.map(
                    (d) => [d, describe(s.availability.filter((r) => r.days.includes(d))) || "Closed"] as [string, string],
                  ),
                ]}
              />
            }
            actions={
              <ActionPanel>
                <Action.Push
                  title="View Schedule"
                  target={
                    <Hours c={c} initial={s} update={(row) => set((old) => old.map((r) => (r.id === row.id ? row : r)))} />
                  }
                />
                {!s.isDefault && (
                  <Action
                    title="Set as Default"
                    onAction={() =>
                      attempt(async () => {
                        if (await ask(c, "Set default schedule", s.name)) {
                          await c.change(`schedules/${segment(s.id)}`, "PATCH", { isDefault: true });
                          reload();
                          await toast("Default schedule updated");
                        }
                      })
                    }
                  />
                )}
                <Common reload={reload} />
              </ActionPanel>
            }
          />
        ))}
    </List>
  );
}
export default function Availability() {
  return (
    <Active>
      {(c) => (
        <Load load={() => c.get<Schedule[]>("schedules")}>
          {(rows, reload) => (
            <Schedules
              c={c}
              initial={rows.map((s) => ({ ...s, overrides: s.overrides ?? [], availability: s.availability ?? [] }))}
              reload={reload}
            />
          )}
        </Load>
      )}
    </Active>
  );
}
