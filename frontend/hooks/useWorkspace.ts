import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import type { State } from "@/types";
export function useWorkspace() {
  const [data, setData] = useState<State>(),
    [local, setLocal] = useState<boolean>(),
    [error, setError] = useState("");
  const refresh = useCallback(
    async () => setData(await api<State>("state")),
    [],
  );
  useEffect(() => {
    const expire = () => setData(undefined);
    window.addEventListener("expired", expire);
    api<{ local: boolean }>("health")
      .then(async (h) => {
        setLocal(h.local);
        await refresh();
      })
      .catch((e) => {
        if (e.message !== "Sign in to continue") setError(e.message);
      });
    return () => window.removeEventListener("expired", expire);
  }, [refresh]);
  useEffect(() => {
    if (!data?.items.some((s) => s.processing === "Queued")) return;
    const id = setInterval(
      () => refresh().catch((e) => setError(e.message)),
      3000,
    );
    return () => clearInterval(id);
  }, [data, refresh]);
  return { data, refresh, setData, local, error, setError };
}
