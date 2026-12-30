# Optional Google sign-in

The guest canvas and password sign-in continue working unchanged when this
provider has not been configured. The Google button is clearly disabled until
the current server has both Google credentials **and** its existing Better Auth
and database configuration.

## Enable on the production site

1. Open Google Cloud Console and configure a Google Auth Platform OAuth consent
   screen for Second Brain. Select the intended audience; in Testing mode, add
   only intended test users. Publish the consent screen only when appropriate.
2. Create an OAuth Client ID of type **Web application**. Authorized redirect URI:
   `https://secondbraindump.vercel.app/api/auth/callback/google`
   Use the exact production origin configured by BETTER_AUTH_URL. Do not add
   arbitrary origins or preview callback URLs. If the canonical domain changes,
   update the approved redirect URI and BETTER_AUTH_URL consistently.
3. In the existing project's Vercel environment-variable settings, add
   `GOOGLE_CLIENT_ID` and sensitive `GOOGLE_CLIENT_SECRET` for Production.
   Never put these in browser code, NEXT_PUBLIC_ variables, GitHub, or chat.
   The existing DATABASE_URL, BETTER_AUTH_SECRET and BETTER_AUTH_URL remain
   unchanged. Do not rotate credentials or run a database migration.
4. Redeploy the verified source. In a disposable test account, check that the
   Google button opens Google's official sign-in page, then returns to the app,
   creates or restores the appropriate account, signs out and restores guest
   boards. Test cancel/denied consent. Do not use a real existing user's boards
   for automated testing.

The integration uses Better Auth's OAuth authorization-code/state/PKCE flow
with standard Google identity scopes. It does not request Google Drive, Gmail,
or other data. Google login does not automatically copy local guest boards or
merge an existing email/password account; the user must use their original
existing email/password method. The optional guest-board copy checkbox
continues to apply only to email login/signup. The app does not expose account
linking endpoints.

Reference:

- Better Auth Google provider: https://better-auth.com/docs/authentication/google
- Better Auth accounts/linking: https://better-auth.com/docs/concepts/users-accounts
- Google web server OAuth: https://developers.google.com/identity/protocols/oauth2/web-server
- Google Sign-in branding: https://developers.google.com/identity/branding-guidelines
