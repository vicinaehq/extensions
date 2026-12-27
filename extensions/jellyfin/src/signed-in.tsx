import { Action, ActionPanel, Form, Icon, List, showToast, Toast } from "@vicinae/api";
import { ReactNode, useEffect, useRef, useState } from "react";
import {
  Api,
  api,
  Auth,
  checkServer,
  finishQuickConnect,
  loadAuth,
  loadServer,
  message,
  saveAuth,
  saveServer,
  Server,
  signInWithPassword,
  startQuickConnect,
} from "./api";

export function SignedIn({ children }: { children: (jellyfin: Api) => ReactNode }) {
  const [auth, setAuth] = useState<Auth | null>();
  useEffect(() => {
    loadAuth()
      .then((saved) => setAuth(saved ?? null))
      .catch(() => setAuth(null));
  }, []);
  const [jellyfin, setJellyfin] = useState<Api>();
  useEffect(() => setJellyfin(auth ? api(auth) : undefined), [auth]);

  if (auth === undefined) return <List isLoading />;
  if (auth === null)
    return (
      <Setup
        done={async (next) => {
          await saveAuth(next);
          setAuth(next);
        }}
      />
    );
  return jellyfin ? <>{children(jellyfin)}</> : <List isLoading />;
}

const fail = (error: unknown) => showToast({ style: Toast.Style.Failure, title: "Jellyfin", message: message(error) });

// First run: which server, then how to sign in.
function Setup({ done }: { done: (auth: Auth) => Promise<void> }) {
  const [server, setServer] = useState<Server>();
  const [saved, setSaved] = useState<string>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    loadServer()
      .then(setSaved)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <List isLoading />;
  if (server) return <SignIn server={server} done={done} back={() => setServer(undefined)} />;
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Connect"
            onSubmit={async (values) => {
              const address = String(values.server ?? "").trim();
              if (!address) return void fail(new Error("Enter your server address"));
              try {
                const found = await checkServer(address);
                await saveServer(found.url);
                setSaved(found.url);
                setServer(found);
              } catch (error) {
                await fail(error);
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Description title="Welcome" text="Connect to your Jellyfin server. You will not need an API key." />
      <Form.TextField
        id="server"
        title="Server Address"
        placeholder="jellyfin.example.com or http://192.168.1.10:8096"
        defaultValue={saved}
      />
      <Form.Description title="Tip" text="It is the address you open Jellyfin with in your browser." />
    </Form>
  );
}

function SignIn({ server, done, back }: { server: Server; done: (auth: Auth) => Promise<void>; back: () => void }) {
  const [mode, setMode] = useState<"choose" | "password">(server.quickConnect ? "choose" : "password");
  const [code, setCode] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const timer = useRef<NodeJS.Timeout | undefined>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);

  const quickConnect = async () => {
    try {
      setProblem(undefined);
      const { Code, Secret } = await startQuickConnect(server.url);
      setCode(Code);
      clearInterval(timer.current);
      timer.current = setInterval(async () => {
        try {
          const auth = await finishQuickConnect(server.url, Secret);
          if (auth) {
            clearInterval(timer.current);
            await done(auth);
          }
        } catch (error) {
          clearInterval(timer.current);
          setCode(undefined);
          setProblem(message(error));
        }
      }, 2000);
    } catch (error) {
      setProblem(message(error));
    }
  };

  if (mode === "password")
    return (
      <Form
        actions={
          <ActionPanel>
            <Action.SubmitForm
              title="Sign In"
              onSubmit={async (values) => {
                try {
                  await done(await signInWithPassword(server.url, String(values.username), String(values.password ?? "")));
                } catch (error) {
                  await fail(error);
                }
              }}
            />
            {server.quickConnect && <Action title="Use Quick Connect" icon={Icon.Key} onAction={() => setMode("choose")} />}
            <Action title="Change Server" onAction={back} />
          </ActionPanel>
        }
      >
        <Form.Description title="Server" text={`${server.name} (${server.url})`} />
        <Form.TextField id="username" title="Username" />
        <Form.PasswordField id="password" title="Password" />
      </Form>
    );

  return (
    <List navigationTitle={server.name}>
      <List.Item
        icon={Icon.Key}
        title={code ? `Enter ${code} in Jellyfin` : "Sign in with Quick Connect"}
        subtitle={problem ?? (code ? "Jellyfin > your profile > Quick Connect. Waiting..." : "No password needed")}
        actions={
          <ActionPanel>
            <Action title={code ? "Get a New Code" : "Get a Code"} icon={Icon.Key} onAction={quickConnect} />
            {code && <Action.CopyToClipboard title="Copy Code" content={code} />}
            <Action title="Use Password Instead" onAction={() => setMode("password")} />
            <Action title="Change Server" onAction={back} />
          </ActionPanel>
        }
      />
      <List.Item
        icon={Icon.Person}
        title="Sign in with username and password"
        actions={
          <ActionPanel>
            <Action title="Use Password" onAction={() => setMode("password")} />
            <Action title="Change Server" onAction={back} />
          </ActionPanel>
        }
      />
    </List>
  );
}
