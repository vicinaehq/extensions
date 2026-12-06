import {
  Action,
  ActionPanel,
  Form,
  Icon,
  showToast,
  useNavigation,
} from "@vicinae/api";
import { executeNmcliCommand } from "../utils/execute-nmcli";
import type { SavedNetwork } from "../utils/wifi-helpers-nmcli";

interface ChangePasswordFormProps {
  network: SavedNetwork;
  onDone?: () => void;
}

/**
 * Quote a value for safe interpolation into the shell command string
 * built by executeNmcliCommand.
 */
const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

export default function ChangePasswordForm({
  network,
  onDone,
}: ChangePasswordFormProps) {
  const { pop } = useNavigation();

  const handleSubmit = async (values: { password?: string }) => {
    const { password } = values;

    if (!password) {
      await showToast({
        title: "Password Required",
        message: "Please enter the new password for the network.",
      });
      return;
    }

    await showToast({
      title: "Updating Password...",
      message: `Updating password for ${network.name}`,
    });

    const modifyResult = await executeNmcliCommand("connection modify", [
      shellQuote(network.uuid),
      "wifi-sec.psk-flags",
      "0",
      "wifi-sec.psk",
      shellQuote(password),
    ]);

    if (!modifyResult.success) {
      await showToast({
        title: "Failed to Update Password",
        message:
          modifyResult.error || `Could not update password for ${network.name}`,
      });
      return;
    }

    const activationResult = await executeNmcliCommand("connection up", [
      shellQuote(network.uuid),
    ]);

    if (activationResult.success) {
      await showToast({
        title: "Password Updated",
        message: `Successfully updated password for ${network.name}`,
      });
    } else {
      await showToast({
        title: "Password Saved",
        message: `Password updated, but ${network.name} could not be reconnected: ${
          activationResult.error || "unknown error"
        }`,
      });
    }

    onDone?.();
    pop();
  };

  return (
    <Form
      navigationTitle={`Change password for ${network.name}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save and Connect"
            icon={Icon.Key}
            onSubmit={handleSubmit}
          />
        </ActionPanel>
      }
    >
      <Form.PasswordField
        id="password"
        title="New Password"
        placeholder="Enter new network password"
      />
    </Form>
  );
}
