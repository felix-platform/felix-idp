import { useSearch } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useState } from "react";

export const ListViewer = createContext("");
const prefix = "aiquis:directory:";
const lifetime = 8 * 60 * 60 * 1000;
type Position = { text: string; term: string; page: number; scope: string };
const reset = (scope: string): Position => ({ text: "", term: "", page: 1, scope });

export function clearListPositions() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
  } catch { /* Storage may be disabled. */ }
}

function read(key: string, scope: string) {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data?.expiresAt > Date.now() && typeof data.text === "string"
      && data.text.length <= 254 && Number.isSafeInteger(data.page) && data.page > 0) {
      return { scope, text: data.text, term: data.text.trim(), page: data.scope === scope ? data.page : 1 };
    }
  } catch { /* In-memory state still works without browser storage. */ }
  return reset(scope);
}

// Keep names and emails out of URLs and scope saved searches to the
// signed-in viewer, the current environment and the resource list.
export function useListPosition(list: string, criteria: unknown[], enabled = true) {
  const viewer = useContext(ListViewer);
  const { environment } = useSearch({ from: "/" });
  const key = prefix + JSON.stringify([viewer, environment, list]);
  const scope = JSON.stringify([key, ...criteria]);
  const [saved, set] = useState<Position>(() => read(key, scope));
  const position = scope === saved.scope ? saved : read(key, scope);
  if (saved !== position) set(position);
  const { text, term, page } = position;
  useEffect(() => {
    if (!enabled || !viewer) return;
    try {
      sessionStorage.setItem(key, JSON.stringify({ text, page: text.trim() === term ? page : 1, scope, expiresAt: Date.now() + lifetime }));
    } catch { /* Storage may be disabled. */ }
  }, [key, enabled, viewer, text, page, scope, term]);
  useEffect(() => {
    if (text.trim() === term) return;
    const timer = window.setTimeout(() => set(previous => previous.scope === scope
      ? { ...previous, term: text.trim(), page: 1 } : previous), 200);
    return () => window.clearTimeout(timer);
  }, [text, term, scope]);
  return { text, term, page,
    setText: (text: string) => set(current => ({ ...current, text, ...(text === "" && { term: "", page: 1 }) })),
    setPage: (page: number) => set(current => ({ ...current, page })),
  };
}
