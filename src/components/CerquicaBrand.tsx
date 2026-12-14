"use client";

import { useId } from "react";

interface CerquicaIsotipoProps {
  className?: string;
  showBackdrop?: boolean;
}

/**
 * Logo #09 ("Dos Polos, Un Latido"):
 * Globo editorial de meridianos dorados con dos ciudades conectadas
 * por un trazado terracota en forma de corazón.
 */
export function CerquicaIsotipo({
  className = "h-12 w-12",
  showBackdrop = true,
}: CerquicaIsotipoProps) {
  const clipId = useId();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      fill="none"
      role="img"
      aria-label="Isotipo de Cerquica"
      className={className}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="128" cy="128" r="88" />
        </clipPath>
      </defs>

      {showBackdrop && <rect width="256" height="256" rx="56" fill="#161211" />}

      <g stroke="#d4a359" strokeLinecap="round" clipPath={`url(#${clipId})`}>
        <line x1="128" y1="40" x2="128" y2="216" strokeWidth="3.6" />
        <ellipse cx="128" cy="128" rx="34" ry="88" strokeWidth="3.6" />
        <ellipse cx="128" cy="128" rx="64" ry="88" strokeWidth="3.6" />
        <line x1="40" y1="128" x2="216" y2="128" strokeWidth="3.6" />
        <path d="M 46 84 Q 128 104 210 84" strokeWidth="3.6" />
        <path d="M 46 172 Q 128 152 210 172" strokeWidth="3.6" />
      </g>
      <circle cx="128" cy="128" r="88" stroke="#d4a359" strokeWidth="5" />

      <path
        d="M 74 84
           C 62 126, 84 166, 128 144
           C 150 132, 160 105, 144 96
           C 134 90, 128 101, 128 109
           C 128 101, 122 90, 112 96
           C 96 105, 106 132, 128 144
           C 154 158, 174 148, 184 166"
        stroke="#161211"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 74 84
           C 62 126, 84 166, 128 144
           C 150 132, 160 105, 144 96
           C 134 90, 128 101, 128 109
           C 128 101, 122 90, 112 96
           C 96 105, 106 132, 128 144
           C 154 158, 174 148, 184 166"
        stroke="#c8636b"
        strokeWidth="7.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx="74" cy="84" r="11.5" fill="#d4a359" stroke="#161211" strokeWidth="2.5" />
      <circle cx="74" cy="84" r="6.4" fill="#fbf6ee" />

      <circle cx="184" cy="166" r="11.5" fill="#d4a359" stroke="#161211" strokeWidth="2.5" />
      <circle cx="184" cy="166" r="6.4" fill="#fbf6ee" />
    </svg>
  );
}

interface CerquicaWordmarkProps {
  size?: "sm" | "md" | "lg" | "xl";
  brackets?: boolean;
  tone?: "paper" | "ink";
  as?: "span" | "h1";
  className?: string;
}

const SIZE_STYLES = {
  sm: {
    text: "text-lg",
    pad: "px-2.5 py-0.5",
    bracket: "h-2 w-2",
    heart: "h-[0.34em] w-[0.34em] -top-[0.02em] left-[62%]",
  },
  md: {
    text: "text-2xl",
    pad: "px-3.5 py-1",
    bracket: "h-2.5 w-2.5",
    heart: "h-[0.34em] w-[0.34em] -top-[0.01em] left-[62%]",
  },
  lg: {
    text: "text-3xl",
    pad: "px-4 py-1.5",
    bracket: "h-3 w-3",
    heart: "h-[0.33em] w-[0.33em] top-[0.01em] left-[62%]",
  },
  xl: {
    text: "text-4xl",
    pad: "px-5 py-2",
    bracket: "h-3.5 w-3.5",
    heart: "h-[0.32em] w-[0.32em] top-[0.02em] left-[62%]",
  },
} as const;

/**
 * Logo #10 ("Wordmark Editorial"):
 * Tipografía cursiva cálida "cerquica" donde el punto de la "i"
 * es un pequeño corazón terracota, con esquinas doradas de visor opcionales.
 */
export function CerquicaWordmark({
  size = "md",
  brackets = false,
  tone = "paper",
  as = "span",
  className = "",
}: CerquicaWordmarkProps) {
  const Tag = as;
  const s = SIZE_STYLES[size];
  const colorClass = tone === "ink" ? "text-ink" : "text-paper";

  return (
    <Tag
      className={`relative inline-flex items-baseline font-serif font-medium italic tracking-[-0.015em] leading-none select-none ${s.text} ${colorClass} ${
        brackets ? s.pad : ""
      } ${className}`}
    >
      <span className="sr-only">Cerquica</span>

      {brackets && (
        <>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 top-0 border-l-[1.5px] border-t-[1.5px] border-gold/85 ${s.bracket}`}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute right-0 top-0 border-r-[1.5px] border-t-[1.5px] border-gold/85 ${s.bracket}`}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-0 left-0 border-b-[1.5px] border-l-[1.5px] border-gold/85 ${s.bracket}`}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-0 right-0 border-b-[1.5px] border-r-[1.5px] border-gold/85 ${s.bracket}`}
          />
        </>
      )}

      <span aria-hidden="true" className="inline-flex items-baseline">
        <span>cerqu</span>
        <span className="relative inline-block">
          ı
          <svg
            viewBox="0 0 16 14"
            fill="none"
            className={`pointer-events-none absolute -translate-x-1/2 ${s.heart}`}
          >
            <path
              d="M8 13.2C8 13.2 1.2 8.9 1.2 4.5C1.2 2.2 3 0.7 5 0.7C6.4 0.7 7.4 1.5 8 2.5C8.6 1.5 9.6 0.7 11 0.7C13 0.7 14.8 2.2 14.8 4.5C14.8 8.9 8 13.2 8 13.2Z"
              fill="#c8636b"
            />
          </svg>
        </span>
        <span>ca</span>
      </span>
    </Tag>
  );
}
