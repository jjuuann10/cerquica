import { UnirseClient } from "./UnirseClient";

export const dynamic = "force-dynamic";

export default async function UnirsePage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = props.searchParams ? await props.searchParams : {};
  const rawCode = Array.isArray(resolved.code) ? resolved.code[0] : resolved.code;
  return <UnirseClient inviteCode={(rawCode ?? "").trim()} />;
}
