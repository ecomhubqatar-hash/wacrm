"use client";

// ============================================================
// /verify — the second step of logging in. The middleware sends every
// session here until it owes nothing more:
//   1. the code we emailed (when the install has codes switched on)
//   2. the code from their authenticator app (when they set one up)
// A backup code replaces both.
// ============================================================

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeyRound, Loader2, Mail, Smartphone } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/auth/callback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Step = "email" | "app" | "backup";

const ICONS = { email: Mail, app: Smartphone, backup: KeyRound };
const RESEND_SECONDS = 30;

export default function VerifyPage() {
  return (
    <Suspense fallback={null}>
      <VerifyPageInner />
    </Suspense>
  );
}

async function post(url: string, body: object) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "");
  return data;
}

function VerifyPageInner() {
  const t = useTranslations("LoginCodes.verify");
  const next = safeNextPath(useSearchParams().get("next"));
  const supabase = createClient();

  // What this session still owes; `step` is what is on screen.
  const [owed, setOwed] = useState<"email" | "app" | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const started = useRef(false);

  const show = useCallback((s: Step) => {
    setStep(s);
    setCode("");
    setError(null);
  }, []);

  const sendEmail = useCallback(
    async (again: boolean) => {
      setSending(true);
      setError(null);
      try {
        const data = await post("/api/login/send", { again });
        setSentTo(data.sent_to);
        setWait(RESEND_SECONDS);
      } catch (err) {
        setError((err instanceof Error && err.message) || t("failed"));
      } finally {
        setSending(false);
      }
    },
    [t],
  );

  /** Ask what is still missing, and go there — or into the app. */
  const proceed = useCallback(async () => {
    const { data, error } = await supabase.rpc("login_state");
    if (!error && data?.email) {
      setOwed("email");
      show("email");
      await sendEmail(false);
    } else if (!error && data?.app) {
      setOwed("app");
      show("app");
    } else {
      // Full navigation, so the middleware sees the finished session.
      window.location.href = next;
    }
  }, [supabase, next, show, sendEmail]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void proceed();
  }, [proceed]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function checkAppCode(value: string) {
    const { data, error } = await supabase.auth.mfa.listFactors();
    const factor = data?.totp[0];
    if (error || !factor) throw new Error(error?.message ?? "");
    const { error: wrong } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code: value,
    });
    if (wrong) {
      throw new Error(
        wrong.code === "mfa_verification_failed" ? t("wrongAppCode") : wrong.message,
      );
    }
  }

  async function submit(value: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (step === "app") await checkAppCode(value);
      else await post("/api/login/verify", { code: value, backup: step === "backup" });
      await proceed();
    } catch (err) {
      setError((err instanceof Error && err.message) || t("failed"));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut({ scope: "local" });
    window.location.href = "/login";
  }

  if (!step || !owed) {
    return (
      <div className="flex w-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const Icon = ICONS[step];
  const digits = step !== "backup";
  const description =
    step === "email"
      ? sentTo
        ? t("emailDesc", { email: sentTo })
        : sending
          ? t("sending")
          : t("emailNotSent")
      : t(`${step}Desc`);

  return (
    <div className="flex w-full items-center justify-center">
      <Card className="w-full max-w-md border-border bg-card shadow-sm">
        <CardHeader className="items-center text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <Icon className="h-6 w-6 text-primary" />
          </div>
          <CardTitle className="text-xl text-foreground">{t(`${step}Title`)}</CardTitle>
          <CardDescription className="text-muted-foreground" aria-live="polite">
            {description}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(code);
            }}
          >
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400"
              >
                {error}
              </div>
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor="code" className="text-muted-foreground">
                {digits ? t("codeLabel") : t("backupLabel")}
              </Label>
              <Input
                key={step}
                id="code"
                autoFocus
                required
                value={code}
                disabled={busy}
                autoComplete={digits ? "one-time-code" : "off"}
                inputMode={digits ? "numeric" : "text"}
                placeholder={digits ? "000000" : "XXXXX-XXXXX"}
                onChange={(e) => {
                  if (!digits) return setCode(e.target.value);
                  const value = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(value);
                  if (value.length === 6) void submit(value);
                }}
                className="h-12 border-border bg-muted text-center text-xl tracking-[0.3em] text-foreground placeholder:text-muted-foreground/50 md:text-xl"
              />
            </div>
            <Button
              type="submit"
              disabled={busy || (digits ? code.length !== 6 : !code.trim())}
              className="h-10 w-full"
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t("continue")}
            </Button>
          </form>

          <div className="mt-5 flex flex-col items-center gap-2 text-sm">
            {step === "email" && (
              <Button
                variant="link"
                size="sm"
                disabled={sending || wait > 0}
                onClick={() => void sendEmail(true)}
              >
                {wait > 0 ? t("resendIn", { seconds: wait }) : t("resend")}
              </Button>
            )}
            {step === "backup" ? (
              <Button variant="link" size="sm" onClick={() => show(owed)}>
                {t("back")}
              </Button>
            ) : (
              <Button variant="link" size="sm" onClick={() => show("backup")}>
                {t("useBackup")}
              </Button>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              className="text-muted-foreground hover:text-foreground"
            >
              {t("otherAccount")}
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
