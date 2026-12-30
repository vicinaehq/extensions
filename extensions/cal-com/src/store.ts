import { LocalStorage, OAuth } from "@vicinae/api";
import { Account, Client, Profile, validZone } from "./api";
import { randomUUID } from "node:crypto";

// The first entry is active. Only account metadata belongs in LocalStorage.
export async function accounts(): Promise<Account[]> {
  return JSON.parse((await LocalStorage.getItem<string>("accounts")) ?? "[]");
}
export const save = (rows: Account[]) => LocalStorage.setItem("accounts", JSON.stringify(rows));
const tokens = (id: string) =>
  new OAuth.PKCEClient({ providerId: `cal-com-${id}`, providerName: "Cal.com", redirectMethod: OAuth.RedirectMethod.Web });
export async function client(a?: Account) {
  if (!a) throw Error("Add a Cal.com account in Accounts.");
  const key = (await tokens(a.id).getTokens())?.accessToken;
  if (!key) throw Error("Edit this account and enter the API key again.");
  return new Client(a, key);
}
export async function connect(account: Account, key: string, old?: Account) {
  const rows = await accounts();
  if (!account.name || rows.some((r) => r.id !== old?.id && r.name.toLowerCase() === account.name.toLowerCase()))
    throw Error("Give the account a unique name.");
  if (!key && old?.api !== account.api) throw Error("Enter a new API key for this address.");
  const next = { ...account, id: key ? randomUUID() : account.id };
  const c = key ? new Client(next, key) : await client(next);
  const profile = await c.get<Profile>("me");
  if (!profile.username || !profile.timeZone) throw Error("The server did not return a Cal.com profile.");
  next.username = profile.username;
  next.zone = validZone(profile.timeZone);
  if (key) {
    await tokens(next.id).setTokens({ accessToken: key });
    if ((await tokens(next.id).getTokens())?.accessToken !== key) throw Error("Vicinae could not save the key.");
  }
  const updated = old ? rows.map((r) => (r.id === old.id ? next : r)) : [next, ...rows];
  await save(updated);
  if (old && key) await tokens(old.id).removeTokens();
}
export async function remove(a: Account) {
  await save((await accounts()).filter((r) => r.id !== a.id));
  await tokens(a.id).removeTokens();
}
