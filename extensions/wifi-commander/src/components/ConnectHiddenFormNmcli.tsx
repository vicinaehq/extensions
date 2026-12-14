import { Action, ActionPanel, Form, Icon, showToast, useNavigation } from "@vicinae/api";
import { executeNmcliCommand } from "../utils/execute-nmcli";

interface ConnectHiddenFormProps {
  onDone?: () => void | Promise<void>;
}

export function ConnectHiddenAction({ onAction }: { onAction: () => void }) {
  return (
    <Action
      title="Connect Hidden"
      icon={Icon.Wifi}
      onAction={onAction}
      shortcut={{ modifiers: ["cmd"], key: "h" }}
    />
  );
}

export default function ConnectHiddenForm({ onDone }: ConnectHiddenFormProps) {
  const { pop } = useNavigation();

  const handleSubmit = async (values: { ssid?: string; password?: string }) => {
    const ssid = values.ssid ?? "";
    const password = values.password ?? "";

    if (!ssid) {
      await showToast({
        title: "Network Name Required",
        message: "Please enter the hidden network name.",
      });
      return;
    }

    await showToast({
      title: "Connecting...",
      message: `Attempting to connect to hidden network ${ssid}`,
    });

    const result = await executeNmcliCommand("device wifi connect", [
      ssid,
      ...(password ? ["password", password] : []),
      "hidden",
      "yes",
    ]);

    if (result.success) {
      await showToast({
        title: "Connection Successful",
        message: `Successfully connected to ${ssid}`,
      });
      await onDone?.();
      pop();
    } else {
      await showToast({
        title: "Connection Failed",
        message: result.error || `Could not connect to ${ssid}`,
      });
    }
  };

  return (
    <Form
      navigationTitle="Connect Hidden Network"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save and Connect" icon={Icon.Wifi} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField id="ssid" title="Network name" placeholder="Enter network name" />
      <Form.PasswordField id="password" title="password" placeholder="Enter network password (empty for open)" />
    </Form>
  );
}
