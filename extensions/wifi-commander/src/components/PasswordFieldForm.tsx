import { Action, ActionPanel, Form, Icon, showToast, useNavigation } from "@vicinae/api";

interface PasswordFieldFormProps {
  navigationTitle: string;
  onSubmit: (password: string) => Promise<boolean>;
  onDone?: () => void;
}

export default function PasswordFieldForm({
  navigationTitle,
  onSubmit,
  onDone,
}: PasswordFieldFormProps) {
  const { pop } = useNavigation();

  const handleSubmit = async (values: { password?: string }) => {
    const { password } = values;

    if (!password) {
      await showToast({
        title: "Password Required",
        message: "Please enter a password for the network.",
      });
      return;
    }

    if (await onSubmit(password)) {
      onDone?.();
      pop();
    }
  };

  return (
    <Form
      navigationTitle={navigationTitle}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save and Connect" icon={Icon.Wifi} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.PasswordField id="password" title="password" placeholder="Enter network password" />
    </Form>
  );
}
