import { redirect } from "next/navigation";
import { findClient, redirectOk } from "./oauth-rules";
import { issueCode, sweep } from "./oauth";

/** Null unless the client and the redirect are the configured ones. */
export function checkRequest(client: unknown, redirectUri: unknown) {
  return findClient(process.env, client) && redirectOk(process.env, redirectUri) ? { client: client as string, redirectUri: redirectUri as string } : null;
}

/** Sends the buyer back to UCP with a fresh code. */
export async function backTo(accountId: string, client: string, redirectUri: string, state: string): Promise<never> {
  await sweep();
  const url = new URL(redirectUri);
  url.searchParams.set("code", await issueCode(accountId, client, redirectUri));
  if (state) url.searchParams.set("state", state);
  redirect(url.toString());
}
