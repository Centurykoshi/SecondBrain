import { betterAuth } from "better-auth";
import { Pool } from "pg";

export const url = process.env.BETTER_AUTH_URL;
export const configured = Boolean(
  url && process.env.DATABASE_URL && process.env.BETTER_AUTH_SECRET,
);
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
export const googleEnabled = Boolean(
  configured && googleClientId && googleClientSecret,
);
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 4,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 10000,
  enableChannelBinding: true,
});
export const auth = configured
  ? betterAuth({
      appName: "Second Brain",
      baseURL: url,
      secret: process.env.BETTER_AUTH_SECRET,
      database: pool,
      emailAndPassword: {
        enabled: true,
        minPasswordLength: 10,
        maxPasswordLength: 128,
      },
      // Don’t silently merge a password account with a Google identity.
      account: {
        accountLinking: { enabled: false, disableImplicitLinking: true },
        encryptOAuthTokens: true,
      },
      ...(googleEnabled
        ? {
            socialProviders: {
              google: {
                clientId: googleClientId!,
                clientSecret: googleClientSecret!,
              },
            },
            onAPIError: { errorURL: new URL("/?authError=google", url!).href },
          }
        : {}),
      rateLimit: { enabled: true, storage: "database" },
      advanced: {
        cookiePrefix: "secondbrain",
        ipAddress: {
          ipAddressHeaders: ["x-vercel-forwarded-for", "x-real-ip"],
        },
      },
    })
  : null;
