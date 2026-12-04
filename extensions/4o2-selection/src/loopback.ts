import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function receiveCode(
  state: string,
  signal: AbortSignal,
  launch: (redirect: string) => Promise<void>,
): Promise<{ code: string; redirect: string }> {
  const host = "127.0.0.1";
  const path = "/vicinae/callback";
  const waiting = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
  waiting.throwIfAborted();
  const server = createServer();
  try {
    const listening = once(server, "listening", { signal: waiting });
    server.listen({ port: 0, host, signal: waiting });
    await listening;
    const authority = `${host}:${(server.address() as AddressInfo).port}`;
    const redirect = `http://${authority}${path}`;
    const code = await new Promise<string>((resolve, reject) => {
      const abort = () => reject(waiting.reason);
      waiting.addEventListener("abort", abort, { once: true });
      server.once("close", () => waiting.removeEventListener("abort", abort));
      server.once("error", reject);
      server.on("request", (req, res) => {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        if (req.method !== "GET" || req.headers.host !== authority || !req.url?.startsWith(path + "?")) {
          res.writeHead(404).end("Unknown callback.");
          return;
        }
        const params = new URLSearchParams(req.url.slice(path.length + 1));
        if (params.getAll("state").length !== 1 || params.get("state") !== state) {
          res.writeHead(400).end("This callback does not match the sign-in request.");
          return;
        }
        const codes = params.getAll("code");
        if (params.has("error") || codes.length !== 1 || !codes[0]) {
          res.end("Sign-in did not finish. Return to Vicinae.");
          reject(
            new Error(
              params.get("error") === "access_denied"
                ? "Sign-in canceled."
                : "Sign-in failed. Try connecting again.",
            ),
          );
          return;
        }
        res.end("Approval received. Return to Vicinae for the result.");
        resolve(codes[0]);
      });
      if (waiting.aborted) abort();
      else launch(redirect).catch(reject);
    });
    return { code, redirect };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
