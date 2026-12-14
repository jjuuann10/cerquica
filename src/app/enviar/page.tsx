import { getPublicEnv } from "@/lib/env";
import { EnviarClient } from "./EnviarClient";

export const dynamic = "force-dynamic";

export default function EnviarPage() {
  const pub = getPublicEnv();
  return (
    <EnviarClient
      r2PublicUrl="/api/media"
      vapidPublicKey={pub.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""}
    />
  );
}
