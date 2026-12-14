"use client";

import { useEffect, useState } from "react";
import { Check, Home, UserPlus } from "lucide-react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";

interface InviteInfo {
  valid: boolean;
  frameId: string;
  frameName: string;
  recipientLabel: string;
  ownerName: string;
}

interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  isInstanceAdmin: boolean;
}

export function UnirseClient({ inviteCode }: { inviteCode: string }) {
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!inviteCode) {
      setError("Enlace de invitación incompleto.");
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const [invRes, meRes] = await Promise.all([
          fetch(`/api/invites/${encodeURIComponent(inviteCode)}`, { cache: "no-store" }),
          fetch("/api/auth/me", { cache: "no-store" }),
        ]);
        if (!invRes.ok) {
          const data = (await invRes.json().catch(() => ({}))) as { error?: string };
          if (active) setError(data.error ?? "Invitación no válida o caducada.");
          return;
        }
        const invData = (await invRes.json()) as InviteInfo;
        if (active) setInvite(invData);
        if (meRes.ok) {
          const meData = (await meRes.json()) as { user: CurrentUser | null };
          if (active) setUser(meData.user);
        }
      } catch {
        if (active) setError("Error comprobando la invitación.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [inviteCode]);

  const handleJoinLoggedIn = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(inviteCode)}/accept`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "No se pudo completar la unión al hogar.");
        return;
      }
      window.location.href = "/enviar";
    } catch {
      setError("Error de conexión.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/invites/${encodeURIComponent(inviteCode)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          username: username.trim(),
          ...(mode === "signup" ? { displayName: displayName.trim() } : {}),
          password,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "No se pudo completar el acceso.");
        return;
      }
      window.location.href = "/enviar";
    } catch {
      setError("Error de conexión.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas text-paper/75">
        <CerquicaIsotipo className="h-16 w-16 animate-soft-pulse" />
        <CerquicaWordmark size="lg" brackets />
        <p className="text-sm text-paper/55">Comprobando invitación…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6 py-10 text-paper">
      <div className="w-full max-w-sm rounded-3xl border border-paper/15 bg-[#1F1A19] p-7 text-center shadow-2xl">
        <CerquicaIsotipo className="mx-auto mb-4 h-16 w-16 shadow-xl" />
        <CerquicaWordmark as="h1" size="lg" brackets />

        {!invite ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-2xl bg-accent/15 px-4 py-3 text-sm text-accent">
              {error ?? "Esta invitación no es válida."}
            </p>
            <a
              href="/enviar/login"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-paper/10 text-sm font-medium text-paper hover:bg-paper/20"
            >
              Ir a iniciar sesión
            </a>
          </div>
        ) : (
          <>
            <div className="mt-5 rounded-2xl border border-paper-border/30 bg-paper px-5 py-4 text-ink shadow">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-ink-muted">
                <Home className="h-3.5 w-3.5 text-accent" />
                Invitación a un hogar
              </p>
              <p className="mt-1 font-serif text-2xl italic text-ink">{invite.frameName}</p>
              <p className="mt-1 text-xs text-ink-muted">
                {invite.ownerName} te ha invitado a enviar recuerdos a este marco.
              </p>
            </div>

            {user ? (
              <div className="mt-6 space-y-3">
                <p className="text-xs text-paper/70">
                  Sesión iniciada como <strong className="text-paper">{user.displayName}</strong> (@{user.username})
                </p>
                {error && <p className="text-sm text-accent">{error}</p>}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleJoinLoggedIn()}
                  className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark disabled:opacity-55"
                >
                  <Check className="h-5 w-5" />
                  {submitting ? "Uniéndote..." : `Unirme a ${invite.frameName}`}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitForm} className="mt-5 space-y-3 text-left">
                <div className="grid grid-cols-2 gap-1.5 rounded-full border border-paper/10 bg-canvas p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      setError(null);
                    }}
                    className={`rounded-full py-2 text-xs font-semibold transition ${
                      mode === "signup" ? "bg-accent text-paper" : "text-paper/65 hover:text-paper"
                    }`}
                  >
                    Crear cuenta
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("login");
                      setError(null);
                    }}
                    className={`rounded-full py-2 text-xs font-semibold transition ${
                      mode === "login" ? "bg-accent text-paper" : "text-paper/65 hover:text-paper"
                    }`}
                  >
                    Ya tengo cuenta
                  </button>
                </div>

                {mode === "signup" && (
                  <div>
                    <label className="mb-1 block text-xs text-paper/70">Tu nombre (aparecerá en los regalos)</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Ej. Marta"
                      required
                      maxLength={40}
                      className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-sm text-paper outline-none focus:border-accent"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs text-paper/70">Usuario</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ej. marta"
                    required
                    minLength={2}
                    maxLength={32}
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-sm text-paper outline-none focus:border-accent"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-paper/70">Contraseña</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    required
                    minLength={6}
                    className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-sm text-paper outline-none focus:border-accent"
                  />
                </div>

                {error && <p className="text-center text-sm text-accent">{error}</p>}

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark disabled:opacity-55"
                >
                  <UserPlus className="h-5 w-5" />
                  {submitting
                    ? "Procesando..."
                    : mode === "signup"
                      ? `Crear cuenta y unirme`
                      : `Entrar y unirme`}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
