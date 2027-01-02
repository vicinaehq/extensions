import { useCallback, useEffect, useRef, useState } from "react";

export type UseArdiaQueryOptions = {
  /** When false, no request is made (for lazy submenus). Flipping to true triggers a load. */
  enabled?: boolean;
  /** Keep the previous data visible while a revalidation or new query is in flight. */
  keepPreviousData?: boolean;
};

function depsKeyOf(deps: unknown[]): string {
  return deps
    .map((d) => (typeof d === "object" && d !== null ? JSON.stringify(d) : String(d)))
    .join("\u0001");
}

/**
 * Local replacement for @raycast/utils' useCachedPromise / usePromise.
 * Returns { data, error, isLoading, revalidate }; ignores stale responses via a request id.
 * Deps should be primitives (ids, strings, numbers) — they are joined into a stable effect key.
 */
export function useArdiaQuery<T>(
  loader: () => Promise<T>,
  deps: unknown[],
  opts: UseArdiaQueryOptions = {},
) {
  const { enabled = true, keepPreviousData = false } = opts;
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(enabled);
  const seq = useRef(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const depsKey = depsKeyOf(deps);

  const run = useCallback(async () => {
    if (!enabled) return;
    const id = ++seq.current;
    setIsLoading(true);
    try {
      const next = await loaderRef.current();
      if (id !== seq.current) return;
      setData(next);
      setError(undefined);
    } catch (e) {
      if (id !== seq.current) return;
      setError(e instanceof Error ? e : new Error(String(e)));
      if (!keepPreviousData) setData(undefined);
    } finally {
      if (id === seq.current) setIsLoading(false);
    }
  }, [enabled, keepPreviousData]);

  useEffect(() => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    void run();
    return () => {
      // Invalidate any in-flight request when deps change or the component unmounts.
      seq.current++;
    };
  }, [enabled, keepPreviousData, run, depsKey]);

  return { data, error, isLoading, revalidate: run };
}
