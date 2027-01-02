import { useEffect, useState } from "react";
import { Action, ActionPanel, Form, Icon, getApplications, useNavigation } from "@vicinae/api";
import { useArdiaQuery } from "../hooks/useArdiaQuery";
import {
  ANY_APP,
  LAST_PROFILE,
  NO_GROUP,
  buildFallbackParams,
  buildWhen,
  fallbackInitial,
  resolveFrom,
  whenFieldLabel,
} from "../lib/air-traffic";
import { act, call } from "../lib/ardia";
import { showFailureToast } from "../lib/toast";
import type { AirTrafficRule, AirTrafficRules } from "../lib/types";

/** Sorted, unique-by-name applications from Vicinae's launcher database. */
export function useAppOptions() {
  return useArdiaQuery(async () => {
    const apps = await getApplications();
    const seen = new Set<string>();
    return apps
      .filter((a) => a.name?.trim())
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((a) => {
        if (seen.has(a.name)) return false;
        seen.add(a.name);
        return true;
      });
  }, []);
}

export function RuleForm({
  rule,
  rules,
  onDone,
}: {
  rule?: AirTrafficRule;
  rules: AirTrafficRules;
  onDone: () => void;
}) {
  const { pop } = useNavigation();
  const appsQuery = useAppOptions();
  const apps = appsQuery.data ?? [];
  useEffect(() => {
    if (appsQuery.error) void showFailureToast(appsQuery.error, "Could not list applications");
  }, [appsQuery.error]);

  const [profile, setProfile] = useState(rule?.profileId ?? LAST_PROFILE);
  const [kind, setKind] = useState(rule?.when?.kind ?? "any");
  const [open, setOpen] = useState(
    rule?.open === "window" || rule?.open === "littleArdia" ? rule.open : "tab",
  );
  const [value, setValue] = useState(
    rule?.when?.host ?? rule?.when?.pattern ?? rule?.when?.text ?? "",
  );
  const [appKey, setAppKey] = useState(rule?.from?.name ?? ANY_APP);
  const [group, setGroup] = useState(rule?.groupKey ?? NO_GROUP);

  const knownApp = apps.some((a) => a.name === appKey);
  const groups = rules.profiles.find((p) => p.id === profile)?.groups ?? [];
  const groupKnown = group === NO_GROUP || groups.some((g) => g.key === group);

  return (
    <Form
      isLoading={appsQuery.isLoading}
      navigationTitle={rule ? "Edit Rule" : "New Air Traffic Rule"}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={rule ? "Save Rule" : "Add Rule"}
            onSubmit={async (v) => {
              let ok = false;
              await act(rule ? "Save rule" : "Add rule", async () => {
                const when = buildWhen(kind, value);
                const from = resolveFrom(appKey, apps, rule?.from ?? null);
                const payload: Record<string, unknown> = {
                  from,
                  when,
                  profile: profile === LAST_PROFILE ? null : profile,
                  open,
                  group:
                    open === "tab" && profile !== LAST_PROFILE && group !== NO_GROUP ? group : null,
                  enabled: Boolean(v.enabled),
                };
                if (rule) {
                  await call("airTraffic.updateRule", { id: rule.id, ...payload });
                } else {
                  await call("airTraffic.addRule", payload);
                }
                ok = true;
              });
              if (ok) {
                onDone();
                pop();
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="app" title="From App" value={appKey} onChange={setAppKey}>
        <Form.Dropdown.Item value={ANY_APP} title="Any app" icon={Icon.Globe} />
        {appKey !== ANY_APP && !knownApp && (
          <Form.Dropdown.Item
            value={appKey}
            title={rule?.from?.name ?? appKey}
            icon={Icon.AppWindow}
          />
        )}
        {apps.map((a) => (
          <Form.Dropdown.Item key={a.id} value={a.name} title={a.name} icon={Icon.AppWindow} />
        ))}
      </Form.Dropdown>
      <Form.Dropdown id="kind" title="Links" value={kind} onChange={setKind}>
        <Form.Dropdown.Item value="any" title="Any link" />
        <Form.Dropdown.Item value="site" title="Site (host)" />
        <Form.Dropdown.Item value="pattern" title="Match pattern" />
        <Form.Dropdown.Item value="contains" title="Contains text" />
        <Form.Dropdown.Item value="equals" title="Equals text" />
      </Form.Dropdown>
      {kind !== "any" && (
        <Form.TextField
          id="value"
          title={whenFieldLabel(kind)}
          placeholder={
            kind === "site"
              ? "example.com"
              : kind === "pattern"
                ? "*github* or https://*.example.com/*"
                : "text"
          }
          value={value}
          onChange={setValue}
        />
      )}
      <Form.Dropdown
        id="profile"
        title="Profile"
        value={profile}
        onChange={(next) => {
          setProfile(next);
          setGroup(NO_GROUP);
        }}
      >
        <Form.Dropdown.Item value={LAST_PROFILE} title="Last used" icon={Icon.Clock} />
        {rules.profiles.map((p) => (
          <Form.Dropdown.Item key={p.id} value={p.id} title={p.name} icon={Icon.Person} />
        ))}
      </Form.Dropdown>
      <Form.Dropdown id="open" title="Open as" value={open} onChange={setOpen}>
        <Form.Dropdown.Item value="tab" title="Tab" icon={Icon.Globe} />
        <Form.Dropdown.Item value="window" title="New window" icon={Icon.AppWindow} />
        <Form.Dropdown.Item value="littleArdia" title="Little Ardia" icon={Icon.FloatingWindow} />
      </Form.Dropdown>
      {open === "tab" && groups.length > 0 && (
        <Form.Dropdown id="group" title="Group" value={group} onChange={setGroup}>
          <Form.Dropdown.Item value={NO_GROUP} title="No group" icon={Icon.Folder} />
          {group !== NO_GROUP && !groupKnown && (
            <Form.Dropdown.Item value={group} title={group} icon={Icon.Folder} />
          )}
          {groups.map((g) => (
            <Form.Dropdown.Item key={g.key} value={g.key} title={g.name} icon={Icon.Folder} />
          ))}
        </Form.Dropdown>
      )}
      <Form.Checkbox id="enabled" label="Enabled" defaultValue={rule?.enabled ?? true} />
    </Form>
  );
}

export function FallbackForm({ rules, onDone }: { rules: AirTrafficRules; onDone: () => void }) {
  const { pop } = useNavigation();
  const initial = fallbackInitial(rules.fallback);
  const [open, setOpen] = useState(initial.open);
  const [profile, setProfile] = useState(initial.profile);
  const [group, setGroup] = useState(initial.group);

  const groups =
    profile === LAST_PROFILE ? [] : (rules.profiles.find((p) => p.id === profile)?.groups ?? []);
  const groupKnown = group === NO_GROUP || groups.some((g) => g.key === group);

  return (
    <Form
      navigationTitle="Everything Else"
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save"
            onSubmit={async () => {
              if (open === initial.open && profile === initial.profile && group === initial.group) {
                pop();
                return;
              }
              let ok = false;
              await act("Set fallback", async () => {
                await call("airTraffic.setFallback", buildFallbackParams({ open, profile, group }));
                ok = true;
              });
              if (ok) {
                onDone();
                pop();
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="open" title="Open as" value={open} onChange={setOpen}>
        <Form.Dropdown.Item value="tab" title="Tab" icon={Icon.Globe} />
        <Form.Dropdown.Item value="window" title="New window" icon={Icon.AppWindow} />
        <Form.Dropdown.Item value="littleArdia" title="Little Ardia" icon={Icon.FloatingWindow} />
        <Form.Dropdown.Item
          value="clear"
          title="Ardia's usual choice (clear)"
          icon={Icon.XMarkCircle}
        />
      </Form.Dropdown>
      {open !== "clear" && (
        <Form.Dropdown
          id="profile"
          title="Profile"
          value={profile}
          onChange={(next) => {
            setProfile(next);
            setGroup(NO_GROUP);
          }}
        >
          <Form.Dropdown.Item value={LAST_PROFILE} title="Last used" icon={Icon.Clock} />
          {rules.profiles.map((p) => (
            <Form.Dropdown.Item key={p.id} value={p.id} title={p.name} icon={Icon.Person} />
          ))}
        </Form.Dropdown>
      )}
      {open === "tab" && profile !== LAST_PROFILE && groups.length > 0 && (
        <Form.Dropdown id="group" title="Group" value={group} onChange={setGroup}>
          <Form.Dropdown.Item value={NO_GROUP} title="No group" icon={Icon.Folder} />
          {group !== NO_GROUP && !groupKnown && (
            <Form.Dropdown.Item value={group} title={group} icon={Icon.Folder} />
          )}
          {groups.map((g) => (
            <Form.Dropdown.Item key={g.key} value={g.key} title={g.name} icon={Icon.Folder} />
          ))}
        </Form.Dropdown>
      )}
    </Form>
  );
}
