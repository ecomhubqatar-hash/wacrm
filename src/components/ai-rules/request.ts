/** Calls an /api/ai-rules address. Throws with the server's own message. */
export async function request<T>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/ai-rules${path}`, {
    method,
    cache: "no-store",
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "");
  return data as T;
}
