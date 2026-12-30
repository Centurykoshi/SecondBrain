import { betterAuth } from "better-auth";
import { Pool } from "pg";

export const url = process.env.BETTER_AUTH_URL;
export const configured = Boolean(
  url && process.env.DATABASE_URL && process.env.BETTER_AUTH_SECRET,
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
      rateLimit: { enabled: true, storage: "database" },
      advanced: {
        cookiePrefix: "secondbrain",
        ipAddress: {
          ipAddressHeaders: ["x-vercel-forwarded-for", "x-real-ip"],
        },
      },
    })
  : null;
