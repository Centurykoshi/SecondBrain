import { headers } from "next/headers";
import Workspace from "../components/Workspace";
import { auth, googleEnabled } from "../server/auth";
import { canUseLiveVoice } from "../server/live-policy";

import { Suspense } from "react";

export default function Page(props: Parameters<typeof AccountWorkspace>[0]) {
  return (
    <Suspense
      fallback={
        <main
          role="status"
          style={{
            minHeight: "100dvh",
            display: "grid",
            placeItems: "center",
            background: "Canvas",
            color: "CanvasText",
          }}
        >
          Opening your workspace…
        </main>
      }
    >
      <AccountWorkspace {...props} />
    </Suspense>
  );
}

async function AccountWorkspace({
  searchParams,
}: {
  searchParams: Promise<{ authError?: string | string[]; workspace?: string }>;
}) {
  const { authError, workspace } = await searchParams;
  const h = await headers();
  let account;
  if (auth && h.get("cookie")?.includes("secondbrain.session_token")) {
    const session = await auth.api.getSession({ headers: h }).catch(() => null);
    if (session) account = { id: session.user.id, email: session.user.email };
  }
  return (
    <Workspace
      account={workspace === "device" ? undefined : account}
      deviceMode={workspace === "device" && !!account}
      liveVoiceEnabled={workspace !== "device" && canUseLiveVoice(account?.id)}
      accountsEnabled={!!auth}
      googleEnabled={googleEnabled}
      initialGoogleError={authError === "google"}
    />
  );
}
