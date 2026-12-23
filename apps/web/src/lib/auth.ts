import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth } from "better-auth/plugins";
import { headers } from "next/headers";
import { getDb, user, session, account, verification } from "@mod-l10n/db";
import { getEnv } from "@mod-l10n/shared";

function pickNonEmptyString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === "string") {
      const trimmed = v.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return undefined;
}

function createAuthInstance() {
  const env = getEnv();
  const hasCasdoor = Boolean(
    env.CASDOOR_DISCOVERY_URL && env.CASDOOR_CLIENT_ID && env.CASDOOR_CLIENT_SECRET,
  );

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL ?? env.APP_URL,
    account: {
      updateAccountOnSignIn: true,
    },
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
                name: "MCJPG 通行证",
                discoveryUrl: env.CASDOOR_DISCOVERY_URL,
                clientId: env.CASDOOR_CLIENT_ID,
                clientSecret: env.CASDOOR_CLIENT_SECRET,
                scopes: ["openid", "profile", "email"],
                pkce: true,
                // Always sync latest name, email, and avatar from Casdoor SSO on every login
                // while preserving the local immutable user.id matched by OIDC `sub`.
                overrideUserInfo: true,
                mapProfileToUser(profile) {
                  const mapped: {
                    name?: string;
                    email?: string;
                    image?: string;
                    emailVerified?: boolean;
                  } = {};

                  const name = pickNonEmptyString(
                    profile.displayName,
                    profile.name,
                    profile.preferred_username,
                    profile.nickname,
                  );
                  if (name) mapped.name = name;

                  const email = pickNonEmptyString(profile.email);
                  if (email) mapped.email = email.toLowerCase();

                  const image = pickNonEmptyString(
                    profile.picture,
                    profile.avatar,
                    profile.image,
                  );
                  if (image) mapped.image = image;

                  if (typeof profile.email_verified === "boolean") {
                    mapped.emailVerified = profile.email_verified;
                  } else if (typeof profile.emailVerified === "boolean") {
                    mapped.emailVerified = profile.emailVerified;
                  }

                  return mapped;
                },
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
