import { Action, ActionPanel, Detail, Form, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { estimate, parseAmount, routes, type Route } from "./routes";

export default function Quote() {
  const { push } = useNavigation();
  const [error, setError] = useState<string>();
  function submit(values: Form.Values) {
    const route = routes.find((item) => item.path === values.market);
    if (!route) return;
    const input = parseAmount(String(values.amount), route.sell);
    if (!input) {
      setError(
        `Enter a positive ${route.sell} amount with up to 12 whole digits and ${route.sell === "SOL" ? 9 : 6} decimals.`,
      );
      return;
    }
    setError(undefined);
    push(<Preview route={route} amount={input.amount} />);
  }

  return (
    <Form
      enableDrafts={false}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Check Quote" onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.Dropdown
        id="market"
        title="Route"
        defaultValue={routes[0].path}
        onChange={() => setError(undefined)}
      >
        {routes.map((r) => (
          <Form.Dropdown.Item key={r.path} value={r.path} title={r.title} />
        ))}
      </Form.Dropdown>
      <Form.TextField
        id="amount"
        title="Amount to send"
        placeholder="Enter an amount"
        error={error}
        storeValue={false}
        onChange={() => setError(undefined)}
      />
      <Form.Description
        title="Privacy"
        text="Check Quote sends the selected pair, amount and a 0.5% slippage tolerance to Bitpont. No wallet address is needed."
      />
      <Form.Description
        title="Fees"
        text="Bitpont may earn a fee on completed transactions. Network and provider costs may also apply."
      />
    </Form>
  );
}

function Preview({ route, amount }: { route: Route; amount: string }) {
  const [attempt, setAttempt] = useState(0);
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof estimate>>>();
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let expiry: ReturnType<typeof setTimeout>;
    estimate(route, amount, controller.signal)
      .then((result) => {
        if (!active) return;
        setQuote(result);
        expiry = setTimeout(() => {
          setQuote(undefined);
          setMessage(
            "This estimate has expired. Refresh to check the latest amount and fees.",
          );
        }, result.expires - Date.now());
      })
      .catch(() => {
        if (active)
          setMessage(
            "No verified estimate is available. Retry or go back to change the amount or route.",
          );
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timeout);
      clearTimeout(expiry);
    };
  }, [attempt, route, amount]);

  const loading = !message && !quote;
  const text = quote
    ? [
        `# ≈ ${quote.output} ${route.buy}`,
        `**Input**  ${amount} ${route.sell}`,
        `**Quoted minimum**  ${quote.minimum} ${route.buy}`,
        `**Bitpont fee**  ${quote.fee} included in the estimate`,
        ...(quote.extra ? [`**Additional source fee**  ${quote.extra}`] : []),
        "Network gas is unestimated. Other provider costs may apply.",
        "Open the route on Bitpont to enter the amount again and review a fresh quote before any wallet approval.",
      ].join("\n\n")
    : message || "Checking the selected route with Bitpont…";

  return (
    <Detail
      navigationTitle={route.title}
      isLoading={loading}
      markdown={text}
      actions={
        !loading ? (
          <ActionPanel>
            {quote && (
              <Action.OpenInBrowser
                title="Review Route on Bitpont"
                url={"https://www.bitpont.com" + route.path}
              />
            )}
            <Action
              title="Refresh Quote"
              onAction={() => {
                setQuote(undefined);
                setMessage("");
                setAttempt((n) => n + 1);
              }}
            />
          </ActionPanel>
        ) : undefined
      }
    />
  );
}
