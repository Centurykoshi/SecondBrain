import { useState, useLayoutEffect, useRef } from "react";
import { Cloud, CloudOff, X, LogIn, RefreshCw, LogOut } from "lucide-react";
import { copyAfterLogin } from "../storage/cloud";
import type { Editor } from "../editor/Editor";
import s from "./Board.module.css";

export function AccountPanel({ e }: { e: Editor }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [create, setCreate] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const cloud = e.cloud,
    status = e.state.sync;
  const close = () => {
    if (!busy) e.menu("");
  };
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function submit(form?: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (e.state.edit || e.busy)
        throw Error("Finish editing or importing first.");
      await e.flush();
      if ((e.failed || e.repo.volatile) && !cloud)
        throw Error("Save a backup before switching accounts.");
      if (cloud) await cloud.sync();
      const email = String(form?.get("email") ?? "").trim();
      const action = cloud
        ? "sign-out"
        : create
          ? "sign-up/email"
          : "sign-in/email";
      const response = await fetch("/api/auth/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          cloud
            ? {}
            : {
                email,
                password: form?.get("password"),
                ...(create ? { name: email.split("@")[0] } : {}),
              },
        ),
      });
      if (!response.ok)
        throw Error(
          response.status === 429
            ? "Too many attempts. Try again later."
            : cloud
              ? "Could not sign out. Try again."
              : create
                ? "Could not create this account. Check the email or try signing in."
                : "Email or password did not match.",
        );
      if (form?.has("copy")) {
        const result = await response.json();
        if (result.user?.id) copyAfterLogin(result.user.id, e.board.id);
      }
      try {
        localStorage.setItem("sb-session-change", String(Date.now()));
      } catch {}
      location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection failed.");
      setBusy(false);
    }
  }
  return (
    <dialog
      className={s.accountPanel}
      data-popup=""
      ref={ref}
      aria-labelledby="account-heading"
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
      onKeyDown={(ev) => ev.stopPropagation()}
    >
      <header>
        <Cloud />
        <b id="account-heading">
          {cloud ? "Your account" : create ? "Create account" : "Sign in"}
        </b>
        <button disabled={busy} onClick={close} aria-label="Close account">
          <X />
        </button>
      </header>
      {cloud ? (
        <>
          <strong>{cloud.account.email}</strong>
          <p>
            {status}. Signed-in boards sync between devices. Sign out to return
            to your local guest boards.
          </p>
          <button
            className={s.blue}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await e.flush();
              await cloud.sync();
              setBusy(false);
              if (e.state.sync.includes("Reload")) location.reload();
            }}
          >
            <RefreshCw />{" "}
            {status.includes("Reload") ? "Load latest boards" : "Sync now"}
          </button>
          <button disabled={busy} onClick={() => submit()}>
            <LogOut />
            Sign out
          </button>
          {status !== "Synced" && (
            <p>
              Unsynced edits stay in this browser until you sign back in and
              sync.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            Access your boards and images on other devices. Guest boards stay on
            this device.
          </p>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              void submit(new FormData(ev.currentTarget));
            }}
          >
            <label>
              Email
              <input
                required
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                minLength={10}
                maxLength={128}
                autoComplete={create ? "new-password" : "current-password"}
                name="password"
                placeholder="At least 10 characters"
              />
            </label>
            <label className={s.copyOption}>
              <input type="checkbox" name="copy" />
              Copy this guest board to my account
            </label>
            <button disabled={busy} className={s.blue}>
              {busy ? "Please wait…" : create ? "Create account" : "Sign in"}
            </button>
          </form>
          <button
            disabled={busy}
            onClick={() => {
              setCreate(!create);
              setError("");
            }}
          >
            {create ? "Already registered? Sign in" : "Create account"}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}

export function AccountButton({ e }: { e: Editor }) {
  const cloud = e.cloud;
  return (
    <button
      className={s.accountButton}
      onClick={() => e.menu("account")}
      aria-label={cloud ? "Account and sync" : "Sign in"}
    >
      {cloud ? e.state.sync === "Synced" ? <Cloud /> : <CloudOff /> : <LogIn />}
      <span>
        {cloud ? cloud.account.email : "Sign in"}
        <small>{cloud ? e.state.sync : "Sync boards across devices"}</small>
      </span>
    </button>
  );
}
