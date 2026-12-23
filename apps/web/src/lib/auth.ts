import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth } from "better-auth/plugins";
import { headers } from "next/headers";
import { getDb, user, session, account, verification } from "@mod-l10n/db";
import { getEnv } from "@mod-l10n/shared";

function createAuthInstance() {
  const env = getEnv();
  const hasCasdoor = Boolean(
    env.CASDOOR_DISCOVERY_URL && env.CASDOOR_CLIENT_ID && env.CASDOOR_CLIENT_SECRET,
  );

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL ?? env.APP_URL,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user,
        session,
        account,
        verification,
      },
    }),
    plugins: hasCasdoor
      ? [
          genericOAuth({
            config: [
              {
                providerId: "mcjpg-casdoor",
                discoveryUrl: env.CASDOOR_DISCOVERY_URL,
                clientId: env.CASDOOR_CLIENT_ID,
                clientSecret: env.CASDOOR_CLIENT_SECRET,
                scopes: ["openid", "profile", "email"],
                pkce: true,
              },
            ],
          }),
        ]
      : [],
  });
}

let cachedAuth: ReturnType<typeof createAuthInstance> | null = null;

export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = createAuthInstance();
  }
  return cachedAuth;
}

export function isCasdoorConfigured(): boolean {
  const env = getEnv();
  return Boolean(
    env.CASDOOR_DISCOVERY_URL && env.CASDOOR_CLIENT_ID && env.CASDOOR_CLIENT_SECRET,
  );
}

export async function getServerSession() {
  try {
    const auth = getAuth();
    const hdrs = await headers();
    return await auth.api.getSession({ headers: hdrs });
  } catch {
    return null;
  }
}
