"use client";

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();

export async function signInWithMcjpg(callbackURL = "/upload") {
  return authClient.signIn.social({
    provider: "mcjpg-casdoor",
    callbackURL,
  });
}
