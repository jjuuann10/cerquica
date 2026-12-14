"use client";

import { useState } from "react";
import { Check, Copy, Plus, Sparkles, X } from "lucide-react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";
import type { FrameSettingsRecord } from "@/db/repository";
import { SelectorUbicacion } from "./SelectorUbicacion";

interface OnboardingCuestionarioProps {
  initialSettings: FrameSettingsRecord;
  pairCode: string;
  onComplete: (updated: FrameSettingsRecord) => void;
}

export function OnboardingCuestionario({
  initialSettings,
  pairCode,
  onComplete,
}: OnboardingCuestionarioProps) {
  const [step, setStep] = useState(1);
  const [senderName, setSenderName] = useState(
    initialSettings.senderName === "Tu persona" ? "" : initialSettings.senderName
  );
  const [recipientLabel, setRecipientLabel] = useState(initialSettings.recipientLabel || "casa");
  const [familyMembers, setFamilyMembers] = useState<string[]>(initialSettings.familyMembers);
  const [memberInput, setMemberInput] = useState("");

  const [erasmusCity, setErasmusCity] = useState(
    initialSettings.erasmusCity === "Erasmus" ? "" : initialSettings.erasmusCity
  );
  const [erasmusLat, setErasmusLat] = useState<number | null>(initialSettings.erasmusLat);
  const [erasmusLon, setErasmusLon] = useState<number | null>(initialSettings.erasmusLon);
  const [homeCity, setHomeCity] = useState(initialSettings.homeCity ?? "");
  const [homeLat, setHomeLat] = useState<number | null>(initialSettings.homeLat);
  const [homeLon, setHomeLon] = useState<number | null>(initialSettings.homeLon);
  const [returnDate, setReturnDate] = useState(initialSettings.returnDate ?? "");

  const [welcomeLetter, setWelcomeLetter] = useState(initialSettings.welcomeLetter);
  const [nightStart, setNightStart] = useState(initialSettings.nightStart);
  const [nightEnd, setNightEnd] = useState(initialSettings.nightEnd);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSettings, setSavedSettings] = useState<FrameSettingsRecord | null>(null);
  const [copied, setCopied] = useState(false);

  const addMember = () => {
    const clean = memberInput.trim();
    if (!clean || familyMembers.includes(clean) || familyMembers.length >= 12) return;
    setFamilyMembers((prev) => [...prev, clean]);
    setMemberInput("");
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/sender/settings?frameId=${encodeURIComponent(initialSettings.frameId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          senderName: senderName.trim() || "Tu persona",
          recipientLabel: recipientLabel.trim() || "casa",
          familyMembers,
          erasmusCity: erasmusCity.trim() || "Erasmus",
          ...(erasmusLat !== null && erasmusLon !== null ? { erasmusLat, erasmusLon } : {}),
          homeCity: homeCity.trim() || null,
          ...(homeLat !== null && homeLon !== null ? { homeLat, homeLon } : {}),
          returnDate: returnDate.trim() || null,
          welcomeLetter: welcomeLetter.trim() || initialSettings.welcomeLetter,
          nightStart,
          nightEnd,
          setupCompleted: true,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "No se pudo guardar la configuración");
      }
      const json = (await res.json()) as { settings: FrameSettingsRecord };
      setSavedSettings(json.settings);
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error guardando");
    } finally {
      setSaving(false);
    }
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const pairUrl = pairCode ? `${origin}/marco?pair=${encodeURIComponent(pairCode)}` : `${origin}/marco`;

  const copyPairUrl = async () => {
    try {
      await navigator.clipboard.writeText(pairUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-5 py-8 text-paper">
      <div className="rounded-3xl border border-paper/15 bg-[#1F1A19] p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3.5 py-1 text-xs font-semibold text-accent">
            <Sparkles className="h-3.5 w-3.5" />
            Paso {step} de 4
          </span>
          <div className="inline-flex items-center gap-2">
            <CerquicaIsotipo className="h-6 w-6 rounded-md" />
            <CerquicaWordmark size="sm" />
          </div>
        </div>

        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h1 className="font-serif text-3xl italic">¡Vamos a preparar tu regalo!</h1>
              <p className="mt-1.5 text-sm text-paper/70">
                Configura tu nombre y quiénes van a ver el marco. Podrás cambiarlo todo cuando quieras.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-paper/80">¿Cómo te llaman en casa?</label>
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Ej. Juan, Laura..."
                className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-paper/80">¿A qué lugar vuelves?</label>
              <input
                type="text"
                value={recipientLabel}
                onChange={(e) => setRecipientLabel(e.target.value)}
                placeholder="Ej. casa, Murcia, con vosotros..."
                className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-paper/80">
                Nombres de tu familia (para el botón ❤️ Te echo de menos)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={memberInput}
                  onChange={(e) => setMemberInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addMember();
                    }
                  }}
                  placeholder="Ej. Mamá, Papá..."
                  className="flex-1 rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={addMember}
                  aria-label="Añadir familiar"
                  className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-paper"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>
              {familyMembers.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {familyMembers.map((m) => (
                    <span
                      key={m}
                      className="inline-flex items-center gap-1.5 rounded-full bg-paper/10 px-3.5 py-1.5 text-sm text-paper"
                    >
                      {m}
                      <button
                        type="button"
                        onClick={() => setFamilyMembers((prev) => prev.filter((x) => x !== m))}
                        aria-label={`Quitar ${m}`}
                        className="text-paper/60 hover:text-paper"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setStep(2)}
              className="mt-2 min-h-13 w-full rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark"
            >
              Siguiente
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h1 className="font-serif text-3xl italic">Tu viaje y tu casa</h1>
              <p className="mt-1.5 text-sm text-paper/70">
                Usamos estas ciudades para el tiempo, el globo terráqueo y la cuenta atrás.
              </p>
            </div>

            <SelectorUbicacion
              label="¿En qué ciudad estás?"
              placeholder="Ej. Cracovia"
              value={erasmusCity}
              lat={erasmusLat}
              lon={erasmusLon}
              onChange={(next) => {
                setErasmusCity(next.name);
                setErasmusLat(next.lat);
                setErasmusLon(next.lon);
              }}
            />

            <SelectorUbicacion
              label="¿Dónde está tu casa? (opcional, para el arco en el globo)"
              placeholder="Ej. Murcia, Madrid..."
              value={homeCity}
              lat={homeLat}
              lon={homeLon}
              onChange={(next) => {
                setHomeCity(next.name);
                setHomeLat(next.lat);
                setHomeLon(next.lon);
              }}
            />

            <div>
              <label className="mb-1.5 block text-sm font-medium text-paper/80">
                Fecha de vuelta a casa (opcional, para la cuenta atrás)
              </label>
              <input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="min-h-13 flex-1 rounded-full bg-paper/10 text-base font-medium text-paper"
              >
                Atrás
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="min-h-13 flex-1 rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h1 className="font-serif text-3xl italic">Carta de estreno y modo noche</h1>
              <p className="mt-1.5 text-sm text-paper/70">
                Esta carta saldrá en un sobre la primera vez que abran el regalo (y podrán releerla siempre).
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-paper/80">Carta de bienvenida</label>
              <textarea
                rows={5}
                maxLength={3000}
                value={welcomeLetter}
                onChange={(e) => setWelcomeLetter(e.target.value)}
                className="w-full rounded-2xl border border-paper/15 bg-paper px-4 py-3 font-serif text-base italic text-ink outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-paper/70">Inicio modo noche</label>
                <input
                  type="time"
                  value={nightStart}
                  onChange={(e) => setNightStart(e.target.value)}
                  className="w-full rounded-2xl border border-paper/15 bg-canvas px-3 py-2.5 text-paper"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-paper/70">Fin modo noche</label>
                <input
                  type="time"
                  value={nightEnd}
                  onChange={(e) => setNightEnd(e.target.value)}
                  className="w-full rounded-2xl border border-paper/15 bg-canvas px-3 py-2.5 text-paper"
                />
              </div>
            </div>

            {error && <p className="text-sm text-accent">{error}</p>}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="min-h-13 flex-1 rounded-full bg-paper/10 text-base font-medium text-paper"
              >
                Atrás
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="min-h-13 flex-1 rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark disabled:opacity-60"
              >
                {saving ? "Guardando..." : "Guardar y continuar"}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
              <Check className="h-8 w-8" />
            </div>
            <div>
              <h1 className="font-serif text-3xl italic">¡Todo listo! Empareja la tablet</h1>
              <p className="mt-2 text-sm text-paper/75">
                Abre este enlace en <strong>Fully Kiosk Browser</strong> en la tablet de casa para vincularla de una vez:
              </p>
            </div>

            <div className="rounded-2xl border border-paper/15 bg-canvas p-4 text-left">
              <p className="break-all font-mono text-xs text-paper/85">{pairUrl}</p>
              {pairCode && (
                <p className="mt-2 text-xs text-paper/60">
                  Código manual: <strong className="text-paper">{pairCode}</strong>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void copyPairUrl()}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-paper/15 text-sm font-medium text-paper hover:bg-paper/25"
            >
              <Copy className="h-4 w-4" />
              {copied ? "¡Enlace copiado!" : "Copiar enlace de emparejamiento"}
            </button>

            <button
              type="button"
              onClick={() => onComplete(savedSettings ?? { ...initialSettings, setupCompleted: true })}
              className="min-h-13 w-full rounded-full bg-accent text-base font-semibold text-paper hover:bg-accent-dark"
            >
              Empezar a enviar recuerdos
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
