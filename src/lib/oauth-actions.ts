"use server";

import { redirect } from "next/navigation";
import { currentAccount, signOut } from "@/auth";
import { backTo, checkRequest } from "./oauth-redirect";
import { allow } from "./rate-limit";

const field = (form: FormData, name: string) => (typeof form.get(name) === "string" ? (form.get(name) as string) : "");

/** Continue. Everything is read again from the form and checked, since a form can be posted by hand. */
export async function approve(form: FormData) {
  const ok = checkRequest(field(form, "client_id"), field(form, "redirect_uri"));
  const me = await currentAccount();
  if (!ok || !me || !(await allow(`oauth:approve:${me.id}`, 30, 3600))) redirect("/login");
  await backTo(me.id, ok.client, ok.redirectUri, field(form, "state").slice(0, 512));
}

/** Use another account: sign out, then sign in again and come back to the same request. */
export async function switchAccount(form: FormData) {
  const query = new URLSearchParams({ client_id: field(form, "client_id"), redirect_uri: field(form, "redirect_uri"), state: field(form, "state").slice(0, 512) });
  await signOut({ redirectTo: `/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}` });
}
