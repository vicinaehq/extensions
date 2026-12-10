import { readFile } from "node:fs/promises";

interface Snippet {
  title: string;
  lines: number;
  tags?: readonly string[];
}

/** Load a snippet and count its lines. */
export async function load(path: string): Promise<Snippet> {
  const text = await readFile(path, "utf8");
  const lines = text.split("\n").length;
  return { title: path.split("/").pop() ?? "untitled", lines };
}

const answer = 42 as const; // => the answer != 41
