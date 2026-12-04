import { LocalStorage, OAuth, open } from "@vicinae/api";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  randomUUID,
  type KeyObject,
} from "node:crypto";
import { post, ServiceError, checkCooldown } from "./http";
import { receiveCode } from "./loopback";
import { appId, origin, type Task } from "./tasks";

const oauth = new OAuth.PKCEClient({
  providerName: "4O2",
  providerId: appId,
  providerIcon: "icon.png",
  redirectMethod: OAuth.RedirectMethod.App,
});

function sha256(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

function keyId(token: string) {
  return "dpop:" + sha256(token);
}

function publicJwk(key: KeyObject) {
  const { crv, kty, x, y } = createPublicKey(key).export({ format: "jwk" });
  return { crv, kty, x, y }; // RFC 7638 member order
}

async function session(signal: AbortSignal, status: (message: string) => void) {
  const previous = await oauth.getTokens();
  if (previous && !previous.isExpired()) {
    const pem = await LocalStorage.getItem<string>(keyId(previous.accessToken));
    if (pem) {
      try {
        return { token: previous.accessToken, key: createPrivateKey(pem) };
      } catch {
        // A partial restore can leave a grant without a usable signer.
        await LocalStorage.removeItem(keyId(previous.accessToken));
      }
    }
  }

  signal.throwIfAborted();
  const key = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  const jkt = sha256(JSON.stringify(publicJwk(key)));
  const request = await oauth.authorizationRequest({
    endpoint: origin + "/auth",
    clientId: appId,
    scope: "openid invoke",
    extraParameters: { dpop_jkt: jkt },
  });
  status("Approve access in your browser, then return to Vicinae.");
  const { code, redirect } = await receiveCode(request.state, signal, async (redirectUri) => {
    // Vicinae generates S256 and state. 4O2 native clients return to an ephemeral loopback port.
    const url = new URL(request.toURL());
    url.searchParams.set("redirect_uri", redirectUri);
    await open(url.href);
  });
  const grant = await post(
    origin + "/v1/oauth/token",
    {
      grant_type: "authorization_code",
      app_id: appId,
      code,
      code_verifier: request.codeVerifier,
      redirect_uri: redirect,
      dpop_jkt: jkt,
    },
    {},
    signal,
  );
  if (
    grant?.token_type !== "DPoP" ||
    typeof grant.access_token !== "string" ||
    !grant.access_token ||
    !Number.isSafeInteger(grant.expires_in) ||
    grant.expires_in <= 0
  ) {
    throw new Error("4O2 returned an unusable session. Try connecting again.");
  }
  signal.throwIfAborted();
  const token: string = grant.access_token;
  // Publish the token only once its matching signer is available to both commands.
  await LocalStorage.setItem(keyId(token), key.export({ type: "pkcs8", format: "pem" }).toString());
  try {
    await oauth.setTokens({
      accessToken: token,
      expiresIn: Math.min(grant.expires_in, 30 * 86400),
      scope: grant.scope,
    });
  } catch (error) {
    await LocalStorage.removeItem(keyId(token));
    throw error;
  }
  if (previous && previous.accessToken !== token) await LocalStorage.removeItem(keyId(previous.accessToken));
  return { token, key };
}

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export async function runHosted(
  task: Task,
  text: string,
  signal: AbortSignal,
  status: (message: string) => void,
) {
  await checkCooldown("4O2");
  const { token, key } = await session(signal, status);
  signal.throwIfAborted();
  status("Waiting for 4O2…");
  const url = origin + "/v1/run";
  const header = encode({ typ: "dpop+jwt", alg: "ES256", jwk: publicJwk(key) });
  const claims = encode({
    htm: "POST",
    htu: url,
    iat: Math.floor(Date.now() / 1000),
    jti: randomUUID(),
    ath: sha256(token),
  });
  const input = header + "." + claims;
  const proof =
    input +
    "." +
    sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  try {
    const result = await post(
      url,
      { appId, slotId: task.slotId, input: text, maxTokens: task.maxTokens },
      {
        Authorization: "Bearer " + token,
        DPoP: proof,
      },
      signal,
    );
    if (typeof result?.outputText !== "string" || !result.outputText.trim())
      throw new Error("4O2 returned no text. Try a shorter passage.");
    const output: string = result.outputText;
    return output.trim();
  } catch (error) {
    if (
      error instanceof ServiceError &&
      ((error.status === 401 && error.code === "invalid_grant") ||
        (error.status === 403 && ["revoked", "grant_denied"].includes(error.code ?? "")))
    ) {
      await LocalStorage.removeItem(keyId(token));
      if ((await oauth.getTokens())?.accessToken === token) await oauth.removeTokens();
      throw new Error("Your 4O2 session ended. Run again to reconnect.");
    }
    throw error;
  }
}
