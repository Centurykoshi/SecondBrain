import { headers } from "next/headers";
import Workspace from "../components/Workspace";
import { auth } from "../server/auth";

export default async function Page() {
  const h = await headers();
  let account;
  if (auth && h.get("cookie")?.includes("secondbrain.session_token")) {
    const session = await auth.api.getSession({ headers: h }).catch(() => null);
    if (session) account = { id: session.user.id, email: session.user.email };
  }
  return <Workspace account={account} accountsEnabled={!!auth} />;
}
