import { Action, ActionPanel, Clipboard, closeMainWindow, Form, showToast, Toast, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import { count } from "./format";
import { add, linksIn, list, Listing, message, ready } from "./mdm";

export function AddForm({ onAdded }: { onAdded?: () => void }) {
  const { pop } = useNavigation();
  const [links, setLinks] = useState("");
  const [problem, setProblem] = useState<string>();
  const [data, setData] = useState<Listing>();

  useEffect(() => {
    Clipboard.readText()
      .then((text) => setLinks((typed) => typed || linksIn(text).join("\n")))
      .catch(() => undefined);
    // Categories and queues need the API. Without it the form still adds downloads.
    list()
      .then(setData)
      .catch(() => undefined);
  }, []);

  const found = linksIn(links);

  const submit = async (values: Form.Values, later: boolean) => {
    if (found.length === 0) return setProblem("Enter a web, FTP or magnet link");
    const text = (id: string) => (values[id] as string | undefined)?.trim() || undefined;
    const queue = text("queue");
    const toast = await showToast({ style: Toast.Style.Animated, title: "Adding" });
    try {
      for (const url of found)
        await ready(() =>
          add({
            url,
            dir: (values.dir as string[] | undefined)?.[0],
            name: found.length === 1 ? text("name") : undefined,
            category: text("category"),
            queue: later ? queue : undefined,
            later: later || undefined,
          }),
        );
      toast.style = Toast.Style.Success;
      toast.title = later ? `${count(found.length, "download")} waiting in the queue` : `${count(found.length, "download")} started`;
      if (onAdded) {
        onAdded();
        pop();
      } else await closeMainWindow();
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = message(error);
    }
  };

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Download Now" icon="icons/start.svg" onSubmit={(values) => submit(values, false)} />
          <Action.SubmitForm title="Add to Queue" icon="icons/waiting.svg" onSubmit={(values) => submit(values, true)} />
        </ActionPanel>
      }
    >
      <Form.TextArea
        id="links"
        title="Links"
        placeholder="One link per line"
        value={links}
        error={problem}
        onChange={(text) => {
          setLinks(text);
          setProblem(undefined);
        }}
      />
      <Form.FilePicker id="dir" title="Folder" canChooseDirectories canChooseFiles={false} allowMultipleSelection={false} info="Empty: the category's own folder" />
      {found.length < 2 && <Form.TextField id="name" title="File Name" placeholder="As the site names it" />}
      {data && (
        <Form.Dropdown id="category" title="Category" defaultValue="">
          <Form.Dropdown.Item title="By file type" value="" />
          {data.categories.map((c) => (
            <Form.Dropdown.Item key={c.key} title={c.name} value={c.key} />
          ))}
        </Form.Dropdown>
      )}
      {data && (
        <Form.Dropdown id="queue" title="Queue" defaultValue="" info="Used by Add to Queue">
          <Form.Dropdown.Item title="Main queue" value="" />
          {data.queues.slice(1).map((q) => (
            <Form.Dropdown.Item key={q.name} title={q.name} value={q.name} />
          ))}
        </Form.Dropdown>
      )}
    </Form>
  );
}

export default function AddDownload() {
  return <AddForm />;
}
