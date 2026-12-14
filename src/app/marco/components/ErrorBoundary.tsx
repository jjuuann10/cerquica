"use client";

import React from "react";

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch() {
    this.reloadTimer = setTimeout(() => {
      if (typeof window !== "undefined") window.location.reload();
    }, 10_000);
  }

  componentWillUnmount() {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-dvh w-screen flex-col items-center justify-center bg-canvas px-8 text-center text-paper">
          <p className="font-serif text-3xl italic">Reajustando el marco…</p>
          <p className="mt-3 text-sm text-paper/65">Volveremos a las fotos en unos segundos.</p>
        </div>
      );
    }
    return this.props.children;
  }
}
