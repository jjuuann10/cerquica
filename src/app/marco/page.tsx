import { MarcoClient } from "./MarcoClient";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MarcoPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = props.searchParams ? await props.searchParams : {};
  const rawFrameId = Array.isArray(resolved.frameId) ? resolved.frameId[0] : resolved.frameId;
  const previewFrameId = rawFrameId && UUID_REGEX.test(rawFrameId) ? rawFrameId : undefined;

  return <MarcoClient r2PublicUrl="/api/media" previewFrameId={previewFrameId} />;
}
