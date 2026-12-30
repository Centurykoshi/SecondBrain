"use client";
import { useState, useLayoutEffect, useRef } from "react";
import {
  Cloud,
  CloudOff,
  HardDrive,
  X,
  LogIn,
  RefreshCw,
  LogOut,
  Eye,
  EyeOff,
} from "lucide-react";
import { copyDevicePapers, deviceSummary } from "../storage/devicePapers";
import type { Editor } from "../editor/Editor";
import s from "./Board.module.css";
import a from "./AccountPanel.module.css";

export async function switchWorkspace(e: Editor, local: boolean) {
  try {
    if (!e.ready || e.busy || e.state.edit) throw Error();
    await e.flush();
    if (e.failed || e.repo.volatile) throw Error();
    location.assign(local ? "/?workspace=device" : "/");
  } catch {
    e.message(
      "Finish editing and save your paper before switching workspaces.",
      true,
    );
  }
}

function GoogleMark() {
  // Google G mark, in its standard brand colors, on neutral button.
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        fill="#4285F4"
        d="M43.6 24.45c0-1.38-.12-2.71-.35-4H24v7.58h11a9.4 9.4 0 0 1-4.1 6.17v5h6.62c3.85-3.55 6.08-8.77 6.08-14.75Z"
      />
      <path
        fill="#34A853"
        d="M24 44c5.51 0 10.13-1.82 13.5-4.94l-6.6-5.13c-1.82 1.22-4.16 1.95-6.9 1.95-5.33 0-9.86-3.59-11.48-8.42H5.71v5.29A20 20 0 0 0 24 44Z"
      />
      <path
        fill="#FBBC05"
        d="M12.52 27.46A12 12 0 0 1 11.9 24c0-1.2.22-2.37.62-3.46v-5.29H5.71A20 20 0 0 0 4 24c0 3.15.76 6.13 1.71 8.75Z"
      />
      <path
        fill="#EA4335"
        d="M24 12.12c3 0 5.67 1.03 7.78 3.05l5.84-5.84C34.1 6.05 29.51 4 24 4A20 20 0 0 0 5.71 15.25l6.81 5.29C14.14 15.71 18.67 12.12 24 12.12Z"
      />
    </svg>
  );
}

type Props = {
  e: Editor;
  googleEnabled?: boolean;
  googleError?: boolean;
  onGoogleErrorDismiss?: () => void;
};
export function AccountPanel({
  e,
  googleEnabled = false,
  googleError = false,
  onGoogleErrorDismiss,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [create, setCreate] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState<
    "email" | "google" | "sync" | "copy" | "signout" | null
  >(null);
  const [error, setError] = useState(
    googleError
      ? "Google sign-in was not completed. Try again, or use the email method if you already have an account."
      : "",
  );
  const cloud = e.cloud,
    status = e.state.sync;
  const [device, setDevice] =
    useState<Awaited<ReturnType<typeof deviceSummary>>>();
  useLayoutEffect(() => {
    if (!cloud) return;
    let live = true;
    void deviceSummary(cloud)
      .then((result) => {
        if (live) setDevice(result);
      })
      .catch(() => {
        if (live)
          setError("Could not read local papers. Check browser storage.");
      });
    return () => {
      live = false;
    };
  }, [cloud]);
  async function copy(only?: string) {
    if (!cloud) return;
    try {
      if (!(await begin("copy"))) return;
      if (e.failed || cloud.volatile)
        throw Error("Save your account paper before copying.");
      await copyDevicePapers(cloud, only);
      location.replace("/");
    } catch (err) {
      fail(
        err instanceof DOMException
          ? Error(
              "Copy failed. Check free space. Your local papers are unchanged.",
            )
          : err,
      );
    }
  }
  const close = () => {
    if (!pending.current) {
      onGoogleErrorDismiss?.();
      e.menu("");
    }
  };
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    if (!googleError) emailRef.current?.focus();
    return () => {
      dialog.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [googleError]);

  async function begin(action: NonNullable<typeof busy>) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(action);
    setError("");
    if (e.state.edit || e.busy)
      throw Error("Finish editing or importing first.");
    await e.flush();
    if ((e.failed || e.repo.volatile) && !cloud)
      throw Error("Save a backup before switching accounts.");
    return true;
  }
  function fail(err: unknown) {
    setError(
      err instanceof Error ? err.message : "Connection failed. Try again.",
    );
    pending.current = false;
    setBusy(null);
  }
  function reload() {
    try {
      localStorage.setItem("sb-session-change", String(Date.now()));
    } catch {}
    location.reload();
  }
  async function submit(form?: FormData) {
    try {
      if (!(await begin(cloud ? "signout" : "email"))) return;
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
            : response.status >= 500
              ? "The account service is unavailable. Try again later."
              : cloud
                ? "Could not sign out. Try again."
                : create
                  ? "Could not create an account. Check your email or try signing in."
                  : "Email or password did not match.",
        );
      reload();
    } catch (err) {
      fail(err);
    }
  }
  async function google() {
    if (!googleEnabled) return;
    try {
      if (!(await begin("google"))) return;
      const response = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google" }),
      });
      if (!response.ok)
        throw Error(
          response.status === 429
            ? "Too many attempts. Try again later."
            : "Google sign-in is unavailable. Try email instead.",
        );
      const result = await response.json();
      const next = new URL(result.url);
      if (
        next.origin !== "https://accounts.google.com" ||
        next.pathname !== "/o/oauth2/v2/auth" ||
        next.username ||
        next.password
      )
        throw Error("Could not open Google sign-in. Try again.");
      // The provider is reached only on explicit click. Guest data stays local.
      location.assign(next.href);
    } catch (err) {
      fail(err);
    }
  }
  async function sync() {
    if (!cloud) return;
    try {
      if (!(await begin("sync"))) return;
      await cloud.sync();
      pending.current = false;
      setBusy(null);
      if (e.state.sync.includes("Reload")) location.reload();
    } catch (err) {
      fail(err);
    }
  }
  function switchMode() {
    if (passRef.current) passRef.current.value = "";
    setReveal(false);
    setCreate(!create);
    setError("");
    emailRef.current?.focus();
  }
  return (
    <dialog
      className={a.dialog}
      data-popup=""
      ref={ref}
      aria-labelledby="account-heading"
      aria-describedby="account-subtitle"
      aria-busy={!!busy}
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
      onKeyDown={(ev) => ev.stopPropagation()}
    >
      <header>
        <span className={a.brandIcon}>
          <Cloud aria-hidden="true" />
        </span>
        <h2 id="account-heading">
          {cloud
            ? "Your account"
            : create
              ? "Create an account"
              : "Welcome back"}
        </h2>
        <button
          className={a.close}
          disabled={!!busy}
          onClick={close}
          aria-label="Close account"
        >
          <X />
        </button>
      </header>
      <p className={a.subtitle} id="account-subtitle">
        {cloud
          ? "Keep your boards and images in sync across your devices."
          : create
            ? "Make your ideas available across devices."
            : "Sign in to access your boards on any device."}
      </p>
      {error && (
        <p className={a.error} role="alert">
          {error}
        </p>
      )}
      {cloud ? (
        <>
          <div className={a.accountInfo}>
            <strong>{cloud.account.email}</strong>
            <span className={a.caption}>{status}</span>
          </div>
          <section className={a.device}>
            <strong>
              <HardDrive size={16} /> On this device
            </strong>
            <p className={a.caption}>
              {device
                ? device.count +
                  (device.count === 1 ? " local paper" : " local papers") +
                  " in this browser. "
                : ""}
              Open your local workspace without signing out. Copying keeps the
              originals here and syncs separate copies to the account above.
            </p>
            <button
              disabled={!!busy}
              onClick={() => void switchWorkspace(e, true)}
            >
              Open local workspace
            </button>
            {device &&
              (device.changed > 0 ||
                (device.count === 0 && device.projects > 0)) && (
                <button disabled={!!busy} onClick={() => void copy()}>
                  {busy === "copy"
                    ? "Copying…"
                    : !device.changed
                      ? "Copy folders to account"
                      : device.changed === device.count
                        ? "Copy all to account"
                        : "Copy new and edited papers"}
                </button>
              )}
            {device?.latest && device.changed > 1 && (
              <button
                disabled={!!busy}
                onClick={() => void copy(device.latest)}
              >
                Copy only the last local paper
              </button>
            )}
            {device && device.count > 0 && !device.changed && (
              <p className={a.caption}>
                All current local papers have been copied.
              </p>
            )}
          </section>
          <div className={a.accountActions}>
            <button className={a.primary} disabled={!!busy} onClick={sync}>
              <RefreshCw />{" "}
              {busy === "sync"
                ? "Syncing…"
                : status.includes("Reload")
                  ? "Load latest boards"
                  : "Sync now"}
            </button>
            <button disabled={!!busy} onClick={() => submit()}>
              <LogOut /> {busy === "signout" ? "Signing out…" : "Sign out"}
            </button>
          </div>
          <p className={a.caption}>
            {status !== "Synced"
              ? "Unsynced edits stay in this browser until you sign back in and sync."
              : "Signing out returns you to your local papers."}
          </p>
        </>
      ) : (
        <>
          <button
            type="button"
            className={a.google}
            disabled={!!busy || !googleEnabled}
            onClick={google}
            aria-describedby="google-note"
          >
            <GoogleMark />{" "}
            {busy === "google" ? "Opening Google…" : "Continue with Google"}
          </button>
          <p className={a.googleNote} id="google-note">
            {googleEnabled
              ? "Your local papers stay available after sign-in."
              : "Google sign-in is not set up yet."}
          </p>
          <div className={a.divider}>or use email</div>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              void submit(new FormData(ev.currentTarget));
            }}
          >
            <label className={a.field}>
              Email
              <input
                ref={emailRef}
                required
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                disabled={!!busy}
              />
            </label>
            <div className={a.field}>
              <label htmlFor="account-password">Password</label>
              <span className={a.passwordBox}>
                <input
                  id="account-password"
                  ref={passRef}
                  type={reveal ? "text" : "password"}
                  required
                  minLength={10}
                  maxLength={128}
                  autoComplete={create ? "new-password" : "current-password"}
                  name="password"
                  disabled={!!busy}
                  aria-describedby={create ? "password-hint" : undefined}
                />
                <button
                  type="button"
                  className={a.reveal}
                  aria-label={reveal ? "Hide password" : "Show password"}
                  aria-pressed={reveal}
                  disabled={!!busy}
                  onClick={() => setReveal(!reveal)}
                >
                  {reveal ? (
                    <EyeOff aria-hidden="true" />
                  ) : (
                    <Eye aria-hidden="true" />
                  )}
                </button>
              </span>
              {create && (
                <span id="password-hint" className={a.hint}>
                  Use at least 10 characters.
                </span>
              )}
            </div>
            <button type="submit" className={a.primary} disabled={!!busy}>
              {busy === "email"
                ? create
                  ? "Creating account…"
                  : "Signing in…"
                : create
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>
          <div className={a.switch}>
            {create ? "Already have an account?" : "New here?"}
            <button type="button" disabled={!!busy} onClick={switchMode}>
              {create ? "Sign in" : "Create account"}
            </button>
          </div>
          <button className={a.guest} disabled={!!busy} onClick={close}>
            Continue without an account
          </button>
        </>
      )}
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
