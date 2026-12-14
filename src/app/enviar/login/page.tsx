"use client";

import { useEffect, useState } from "react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";

export default function EnviarLoginPage() {
  const [needsBootstrap, setNeedsBootstrap] = useState<boolean | null>(null);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/bootstrap-status", { cache: "no-store" });
        if (res.ok && active) {
          const data = (await res.json()) as { needsBootstrap: boolean };
          setNeedsBootstrap(data.needsBootstrap);
          return;
        }
      } catch {
        // Fallback to standard login
      }
      if (active) setNeedsBootstrap(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(username.trim() ? { username: username.trim() } : {}),
          password,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Usuario o contraseña incorrectos.");
        return;
      }
      window.location.href = "/enviar";
    } catch {
      setError("Error de conexión.");
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          username: username.trim(),
          password,
          setupPassword,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "No se pudo crear la cuenta de administrador.");
        return;
      }
      window.location.href = "/enviar";
    } catch {
      setError("Error de conexión.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6 py-10 text-paper">
      {needsBootstrap === null ? (
        <div className="flex flex-col items-center gap-4 text-paper/70">
          <CerquicaIsotipo className="h-16 w-16 animate-soft-pulse" />
          <CerquicaWordmark size="lg" brackets />
        </div>
      ) : needsBootstrap ? (
        <form
          onSubmit={handleBootstrap}
          className="w-full max-w-sm rounded-3xl border border-paper/15 bg-[#1F1A19] p-7 text-center shadow-2xl"
        >
          <CerquicaIsotipo className="mx-auto mb-4 h-16 w-16 shadow-xl" />
          <CerquicaWordmark as="h1" size="lg" brackets />
          <p className="mt-3 text-sm text-paper/75">
            Primer arranque: crea tu cuenta de dueño de esta instancia.
          </p>

          <div className="mt-5 space-y-3 text-left">
            <div>
              <label className="mb-1 block text-xs text-paper/70">Tu nombre visible</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. Juan"
                required
                maxLength={40}
                className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-sm text-paper outline-none focus:border-accent"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-paper/70">Usuario</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ej. juan"
                required
                minLength={2}
                maxLength={32}
                autoCapitalize="none"
                autoCorrect="off"
                className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-sm text-paper outline-none focus:border-accent"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-paper/70">Tu contraseña nueva</label>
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

            <div>
              <label className="mb-1 block text-xs text-gold">Clave de instalación (SENDER_PASSWORD)</label>
              <input
                type="password"
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="La configurada en tus variables de entorno"
                required
                className="w-full rounded-2xl border border-gold/30 bg-canvas px-4 py-3 text-sm text-paper outline-none focus:border-gold"
              />
            </div>
          </div>

          {error && <p className="mt-3 text-sm text-accent">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="mt-5 min-h-13 w-full rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark disabled:opacity-55"
          >
            {loading ? "Creando cuenta..." : "Crear cuenta y entrar"}
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded-3xl border border-paper/15 bg-[#1F1A19] p-8 text-center shadow-2xl"
        >
          <CerquicaIsotipo className="mx-auto mb-5 h-20 w-20 shadow-xl" />
          <CerquicaWordmark as="h1" size="lg" brackets />
          <p className="mt-3 text-sm text-paper/65">
            Inicia sesión para enviar fotos, vídeos y notas a tus hogares.
          </p>

          <div className="mt-6 space-y-3">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Usuario"
              required
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3.5 text-center text-base text-paper outline-none focus:border-accent"
            />

            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Contraseña"
              required
              className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3.5 text-center text-base text-paper outline-none focus:border-accent"
            />
          </div>

          {error && <p className="mt-3 text-sm text-accent">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="mt-5 min-h-13 w-full rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark disabled:opacity-55"
          >
            {loading ? "Entrando..." : "Entrar"}
          </button>

          <p className="mt-4 text-[11px] text-paper/45">
            Acceso privado. Para crear cuenta necesitas un enlace de invitación a un hogar.
          </p>
        </form>
      )}
    </div>
  );
}
