import { Action, ActionPanel, Alert, confirmAlert, Form, List, useNavigation } from "@vicinae/api";
import { useRef, useState } from "react";
import { Account, endpoints, Profile, validZone } from "./api";
import { accounts, client, connect, remove, save } from "./store";
import { attempt, field, Load, Submit, toast } from "./ui";

function Edit({ old, done }: { old?: Account; done: () => void }) {
  const [service, set] = useState(old?.service ?? "Global");
  const entered = useRef("");
  return (
    <Form
      enableDrafts={false}
      navigationTitle={old ? "Edit account" : "Add account"}
      actions={
        <Submit
          title="Test and Save"
          run={async (v) => {
            const addresses = endpoints(service, field(v, "api"), field(v, "site"));
            const next = {
              ...addresses,
              id: old?.id ?? "",
              service,
              name: field(v, "name"),
              second: validZone(field(v, "second")),
              zone: "",
              username: "",
            };
            await connect(next, field(v, "apiKey") || entered.current.trim(), old);
            entered.current = "";
            done();
            await toast(`${next.name} connected`);
          }}
        />
      }
    >
      <Form.TextField id="name" title="Name" placeholder="Work" defaultValue={old?.name} />
      <Form.Dropdown id="service" title="Service" value={service} onChange={set}>
        {["Global", "EU", "Self-hosted"].map((x) => (
          <Form.Dropdown.Item key={x} value={x} title={x} />
        ))}
      </Form.Dropdown>
      {service === "Self-hosted" && (
        <Form.TextField
          id="api"
          title="API base"
          defaultValue={old?.service === service ? old.api : ""}
          placeholder="https://api.example.org/v2"
        />
      )}
      {service === "Self-hosted" && (
        <Form.TextField
          id="site"
          title="Booking site"
          defaultValue={old?.service === service ? old.site : ""}
          placeholder="https://book.example.org"
        />
      )}
      <Form.PasswordField
        id="apiKey"
        onChange={(value) => {
          entered.current = value;
        }}
        title="API key"
        storeValue={false}
        placeholder={old ? "Leave blank to keep this key" : "Cal.com Settings > Security > API keys"}
      />
      <Form.TextField
        id="second"
        title="Second time zone"
        defaultValue={old?.second}
        placeholder="Europe/Paris"
        info="Used for slots and when no attendee time zone is available."
      />
    </Form>
  );
}
function Rows({ rows, reload }: { rows: Account[]; reload: () => void }) {
  const { pop } = useNavigation();
  const done = () => {
    pop();
    reload();
  };
  if (!rows.length) return <Edit done={reload} />;
  return (
    <List searchBarPlaceholder="Search accounts">
      {rows.map((a, i) => (
        <List.Item
          key={a.id}
          icon="extension_icon.png"
          title={a.name}
          subtitle={a.username}
          accessories={[{ text: a.service }, ...(i === 0 ? [{ tag: "Active" }] : [])]}
          actions={
            <ActionPanel>
              <Action
                title="Use Account"
                onAction={() =>
                  attempt(async () => {
                    await save([a, ...rows.filter((r) => r.id !== a.id)]);
                    reload();
                    await toast(`Using ${a.name}`);
                  })
                }
              />
              <Action.Push title="Add Account" shortcut={{ modifiers: ["cmd"], key: "n" }} target={<Edit done={done} />} />
              <Action.Push title="Edit Account" target={<Edit old={a} done={done} />} />
              <Action
                title="Test Connection"
                onAction={() =>
                  attempt(async () => toast(`Connected as ${(await (await client(a)).get<Profile>("me")).username}`))
                }
              />
              <Action
                title="Remove Account"
                style="destructive"
                onAction={() =>
                  attempt(async () => {
                    if (
                      await confirmAlert({
                        title: `Remove ${a.name} from Vicinae?`,
                        message: "Your Cal.com account and bookings stay intact.",
                        primaryAction: { title: "Remove", style: Alert.ActionStyle.Destructive },
                      })
                    ) {
                      await remove(a);
                      reload();
                    }
                  })
                }
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
export default function Accounts() {
  return <Load load={accounts}>{(rows, reload) => <Rows rows={rows} reload={reload} />}</Load>;
}
