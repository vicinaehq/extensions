import { useEffect, useState } from "react";
import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Form,
  Icon,
  List,
  confirmAlert,
  showToast,
  Toast,
  useNavigation,
} from "@vicinae/api";
import { ErrorView } from "./components/error-view";
import { FallbackForm, RuleForm, useAppOptions } from "./components/rule-form";
import { useArdiaQuery } from "./hooks/useArdiaQuery";
import { ruleWhenLabel } from "./lib/air-traffic";
import { act, call } from "./lib/ardia";
import { showFailureToast } from "./lib/toast";
import type { AirTrafficRule, AirTrafficRules, AirTrafficTestResult } from "./lib/types";

function TestForm() {
  const { pop } = useNavigation();
  const appsQuery = useAppOptions();
  const [url, setUrl] = useState("");
  const [from, setFrom] = useState("");
  useEffect(() => {
    if (appsQuery.error) void showFailureToast(appsQuery.error, "Could not list applications");
  }, [appsQuery.error]);

  const submit = async () => {
    if (!url.trim()) {
      await showFailureToast(new Error("Enter a URL to test"), "Could not test URL");
      return;
    }
    try {
      const result = await call<AirTrafficTestResult>("airTraffic.test", {
        url: url.trim(),
        ...(from ? { from: { name: from } } : {}),
      });
      if (result.ok === false) {
        throw new Error("Ardia could not evaluate this URL");
      }
      await showToast({
        style: Toast.Style.Success,
        title: `→ ${result.profileName ?? "last used"}${result.groupName ? ` / ${result.groupName}` : ""}`,
        message: result.dropped ? "dropped" : result.open,
      });
      pop();
    } catch (e) {
      await showFailureToast(e, "Could not test URL");
    }
  };

  return (
    <Form
      isLoading={appsQuery.isLoading}
      navigationTitle="Test URL"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Test" onSubmit={() => void submit()} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="url"
        title="URL"
        placeholder="https://teams.microsoft.com/…"
        value={url}
        onChange={setUrl}
      />
      <Form.Dropdown id="from" title="From App" value={from} onChange={setFrom}>
        <Form.Dropdown.Item value="" title="Any app" icon={Icon.Globe} />
        {(appsQuery.data ?? []).map((a) => (
          <Form.Dropdown.Item key={a.id} value={a.name} title={a.name} icon={Icon.AppWindow} />
        ))}
      </Form.Dropdown>
    </Form>
  );
}

export default function Command() {
  const { data, error, isLoading, revalidate } = useArdiaQuery(
    () => call<AirTrafficRules>("airTraffic.rules"),
    [],
  );

  const profileName = (id?: string | null) =>
    id ? (data?.profiles.find((p) => p.id === id)?.name ?? id) : "Last used";
  const groupName = (rule: AirTrafficRule) =>
    rule.groupKey
      ? (data?.profiles
          .find((p) => p.id === rule.profileId)
          ?.groups.find((g) => g.key === rule.groupKey)?.name ?? rule.groupKey)
      : undefined;

  if (error && !data) {
    return (
      <List>
        <ErrorView error={error} retry={() => void revalidate()} />
      </List>
    );
  }

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Air Traffic rules"
      actions={
        <ActionPanel>
          <Action.Push
            title="New Rule…"
            icon={Icon.Plus}
            target={data && <RuleForm rules={data} onDone={revalidate} />}
          />
          <Action.Push
            title="Set Everything Else…"
            icon={Icon.Globe}
            target={data && <FallbackForm rules={data} onDone={revalidate} />}
          />
        </ActionPanel>
      }
    >
      <List.EmptyView
        icon={Icon.Airplane}
        title="No Air Traffic Rules"
        description="Links from other apps open in Ardia's usual place."
      />
      {(data?.rules ?? []).map((rule, index) => {
        const group = groupName(rule);
        return (
          <List.Item
            key={rule.id}
            icon={{
              source: Icon.Airplane,
              tintColor: rule.enabled ? Color.Green : Color.SecondaryText,
            }}
            title={rule.from?.name ?? "Any app"}
            subtitle={`${ruleWhenLabel(rule.when)} → ${profileName(rule.profileId)}${group ? ` / ${group}` : ""}`}
            accessories={[{ text: rule.open ?? "tab" }]}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Edit Rule…"
                  icon={Icon.Pencil}
                  target={data && <RuleForm rule={rule} rules={data} onDone={revalidate} />}
                />
                <Action.Push
                  title="New Rule…"
                  icon={Icon.Plus}
                  target={data && <RuleForm rules={data} onDone={revalidate} />}
                />
                <Action.Push
                  title="Set Everything Else…"
                  icon={Icon.Globe}
                  target={data && <FallbackForm rules={data} onDone={revalidate} />}
                />
                <Action
                  title={rule.enabled ? "Disable" : "Enable"}
                  icon={Icon.Power}
                  onAction={() =>
                    void act(
                      "Update rule",
                      () => call("airTraffic.updateRule", { id: rule.id, enabled: !rule.enabled }),
                      revalidate,
                    )
                  }
                />
                <Action.Push title="Test URL…" icon={Icon.MagnifyingGlass} target={<TestForm />} />
                {index > 0 && (
                  <Action
                    title="Move Up"
                    icon={Icon.ArrowUp}
                    onAction={() =>
                      void act(
                        "Move rule",
                        () => call("airTraffic.moveRule", { id: rule.id, index: index - 1 }),
                        revalidate,
                      )
                    }
                  />
                )}
                {data && index < data.rules.length - 1 && (
                  <Action
                    title="Move Down"
                    icon={Icon.ArrowDown}
                    onAction={() =>
                      void act(
                        "Move rule",
                        () => call("airTraffic.moveRule", { id: rule.id, index: index + 1 }),
                        revalidate,
                      )
                    }
                  />
                )}
                <Action
                  title="Remove Rule"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  onAction={async () => {
                    if (
                      await confirmAlert({
                        title: "Remove rule?",
                        message: `${rule.from?.name ?? "Any app"} · ${ruleWhenLabel(rule.when)}`,
                        primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
                      })
                    ) {
                      void act(
                        "Remove rule",
                        () => call("airTraffic.removeRule", { id: rule.id }),
                        revalidate,
                      );
                    }
                  }}
                />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
