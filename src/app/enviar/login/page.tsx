"use client";

import { useState } from "react";
import { Lock } from "lucide-react";

export default function EnviarLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        setError("Contraseña incorrecta.");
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
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6 text-paper">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl border border-paper/15 bg-[#1F1A19] p-8 text-center shadow-2xl"
      >
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="font-serif text-3xl italic">Cerquica</h1>
        <p className="mt-1.5 text-sm text-paper/65">Accede para enviar fotos, vídeos y notas al marco.</p>

        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Tu contraseña"
          required
          className="mt-6 w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3.5 text-center text-base text-paper outline-none focus:border-accent"
        />

        {error && <p className="mt-3 text-sm text-accent">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="mt-5 min-h-13 w-full rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark disabled:opacity-55"
        >
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </div>
  );
}
