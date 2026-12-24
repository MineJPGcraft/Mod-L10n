"use client";

import { LogIn } from "lucide-react";
import { signInWithMcjpg } from "@/lib/auth-client";

export function SignInButton({
  callbackURL = "/tasks",
  label = "MCJPG 通行证登录",
}: {
  callbackURL?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => void signInWithMcjpg(callbackURL)}
      className="btn-primary text-sm"
    >
      <LogIn className="h-4 w-4" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
