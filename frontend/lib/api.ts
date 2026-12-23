import type { Submission, Person } from "@/types";
export const base = process.env.NODE_ENV === "development" ? "/api" : "";
export async function api<T = unknown>(
  path: string,
  data?: unknown,
): Promise<T> {
  const r = await fetch(
    base + "/" + path,
    data === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: {
            "X-ClearPath": "1",
            ...(data instanceof FormData
              ? {}
              : { "Content-Type": "application/json" }),
          },
          body: data instanceof FormData ? data : JSON.stringify(data),
        },
  );
  const result = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && path !== "login")
      window.dispatchEvent(new Event("expired"));
    throw Error(
      typeof result.detail === "string"
        ? result.detail
        : "Check your inputs or reload and try again.",
    );
  }
  return result;
}
export const staff = (p: Person) => ["Manager", "Reviewer"].includes(p.role);
export const pending = (s: Submission) =>
  !["Approved", "Changes requested"].includes(s.status);
export const date = (x: string) =>
  new Date(x.length === 10 ? x + "T12:00" : x).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export const stamp = (x: string) =>
  date(x) +
  " · " +
  new Date(x).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
