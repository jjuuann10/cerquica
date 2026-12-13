import { getPublicEnv } from "@/lib/env";
import { MarcoClient } from "./MarcoClient";

export const dynamic = "force-dynamic";

export default function MarcoPage() {
  const pub = getPublicEnv();
  return <MarcoClient r2PublicUrl={pub.NEXT_PUBLIC_R2_PUBLIC_URL ?? ""} />;
}
