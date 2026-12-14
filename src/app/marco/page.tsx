import { MarcoClient } from "./MarcoClient";

export const dynamic = "force-dynamic";

export default function MarcoPage() {
  return <MarcoClient r2PublicUrl="/api/media" />;
}
