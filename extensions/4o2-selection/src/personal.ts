import { post } from "./http";
import type { Task } from "./tasks";

export async function runPersonal(
  task: Task,
  text: string,
  key: string,
  signal: AbortSignal,
): Promise<string> {
  const response = await post(
    "https://api.openai.com/v1/chat/completions",
    {
      model: "gpt-4o-mini",
      store: false,
      max_completion_tokens: task.maxTokens,
      messages: [
        { role: "system", content: task.prompt },
        { role: "user", content: text },
      ],
    },
    { Authorization: "Bearer " + key },
    signal,
  );
  const choice = response?.choices?.[0];
  if (choice?.finish_reason === "length")
    throw new Error("The result exceeded the output limit. Select a shorter passage.");
  const result = choice?.message?.content;
  if (typeof result !== "string" || !result.trim())
    throw new Error("OpenAI returned no text. Try a shorter passage.");
  return result.trim();
}
