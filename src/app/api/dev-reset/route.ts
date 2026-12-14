import { NextResponse } from "next/server";
import { getDevDemoStore, isLocalDemoEnabled, resetDevDemoStore } from "@/lib/dev-demo";

export async function GET() {
  if (!isLocalDemoEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  resetDevDemoStore();
  getDevDemoStore();
  const pairCode = encodeURIComponent(process.env.FRAME_PAIR_SECRET || "demo");

  const html = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Reiniciando demo…</title></head>
<body style="background:#161211;color:#FBF6EE;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
  <p>Reiniciando Cerquica desde el principio…</p>
  <script>
    (async () => {
      try { localStorage.removeItem("cerquica_frame_state_v1"); } catch {}
      try { indexedDB.deleteDatabase("cerquica-offline"); } catch {}
      setTimeout(() => { window.location.replace("/marco?pair=${pairCode}"); }, 150);
    })();
  </script>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
