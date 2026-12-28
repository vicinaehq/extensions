import { Action, ActionPanel, Alert, Form, Icon, Toast, confirmAlert, showToast } from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import { GradesError, isEmail } from "./lib/api";
import { client, useBusinesses } from "./lib/business";
import { businessLabel } from "./lib/format";
import { PreferencesAction } from "./components/BusinessActions";

interface Values {
  business: string;
  name: string;
  email: string;
  reference: string;
}

type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { business: "", name: "", email: "", reference: "" };

function validate(values: Values): Errors {
  const errors: Errors = {};
  if (!values.business) {
    errors.business = "Choose a business";
  }
  if (!values.email || !isEmail(values.email)) {
    errors.email = "Enter the customer's email address";
  }
  if (values.reference.trim().length > 100) {
    errors.reference = "At most 100 characters";
  }
  return errors;
}

export default function Command() {
  const { businesses, business, isLoading, error, setBusiness } = useBusinesses();
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  function change(field: keyof Values) {
    return (value: string) => {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
    };
  }

  // Preselect the business chosen last, once both the list and the remembered choice are loaded.
  useEffect(() => {
    if (!isLoading && business && values.business === "") {
      setValues((current) => ({ ...current, business: business.uuid }));
    }
  }, [business?.uuid, isLoading]);

  async function submit() {
    if (sendingRef.current) {
      return;
    }
    const found = validate(values);
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      return;
    }
    const chosen = businesses.find((item) => item.uuid === values.business);
    if (!chosen) {
      return;
    }
    const email = values.email.trim();
    // Guard before the dialog, so a second submit cannot open a second confirmation or send a second email.
    sendingRef.current = true;
    const confirmed = await confirmAlert({
      title: "Send Review Request?",
      message: `Grades.com emails ${email} one review request from ${businessLabel(chosen)}, using the business's review request campaign.`,
      icon: Icon.Envelope,
      primaryAction: { title: "Send", style: Alert.ActionStyle.Default },
    }).catch(() => false);
    if (!confirmed) {
      sendingRef.current = false;
      return;
    }
    setSending(true);
    const toast = await showToast({ style: Toast.Style.Animated, title: "Sending review request" });
    try {
      const result = await client().sendReviewRequest(chosen.uuid, {
        email,
        name: values.name,
        reference: values.reference,
      });
      await setBusiness(chosen.uuid);
      toast.style = Toast.Style.Success;
      toast.title = result.existing ? "Already Requested" : "Review Request Sent";
      toast.message = result.existing
        ? "A request with this reference was sent before, so no new email went out."
        : (result.note ?? `Grades.com emails ${email}.`);
      setValues({ ...EMPTY, business: chosen.uuid });
    } catch (err) {
      toast.style = Toast.Style.Failure;
      toast.title = "Could not send the review request";
      toast.message = err instanceof GradesError ? err.message : "Something went wrong. Please try again.";
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <Form
      isLoading={isLoading || sending}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Send Review Request" icon={Icon.Envelope} onSubmit={() => submit()} />
          <PreferencesAction />
        </ActionPanel>
      }
    >
      {error ? <Form.Description title="Error" text={error.message} /> : null}
      {!isLoading && !error && businesses.length === 0 ? (
        <Form.Description
          title="No Businesses"
          text="Your API key does not reach any business. Add or claim your business at my.grades.com."
        />
      ) : null}
      <Form.Dropdown
        id="business"
        title="Business"
        value={values.business}
        error={errors.business}
        onChange={change("business")}
      >
        {businesses.map((item) => (
          <Form.Dropdown.Item key={item.uuid} value={item.uuid} title={businessLabel(item)} />
        ))}
      </Form.Dropdown>
      <Form.TextField
        id="name"
        title="Customer Name"
        placeholder="Jane Smith"
        info="Used in the greeting."
        value={values.name}
        onChange={change("name")}
      />
      <Form.TextField
        id="email"
        title="Customer Email"
        placeholder="jane@example.com"
        value={values.email}
        error={errors.email}
        onChange={change("email")}
      />
      <Form.TextField
        id="reference"
        title="Reference"
        placeholder="Order or job number (optional)"
        info="The same reference never sends a second request."
        value={values.reference}
        error={errors.reference}
        onChange={change("reference")}
      />
      <Form.Separator />
      <Form.Description text="Sends one email now, with the campaign set up in Grades.com. Ask every customer the same way: do not pick only happy customers, and do not offer anything in return for a review." />
    </Form>
  );
}
