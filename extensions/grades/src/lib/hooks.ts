import { Toast, showToast } from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";

export interface AsyncState<T> {
  data: T | undefined;
  isLoading: boolean;
  error: Error | undefined;
  revalidate: () => void;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error("Something went wrong. Please try again.");
}

/**
 * Runs `fn(...args)` when the arguments change and keeps the last result while a new one loads. An answer that
 * arrives after newer arguments were requested is dropped, so a slow request never overwrites a newer one.
 */
export function useAsync<T, A extends unknown[]>(
  fn: (...args: A) => Promise<T>,
  args: A,
  options: { execute?: boolean } = {},
): AsyncState<T> {
  const execute = options.execute ?? true;
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [isLoading, setIsLoading] = useState(execute);
  const [tick, setTick] = useState(0);
  const run = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!execute) {
      setIsLoading(false);
      return;
    }
    const id = ++run.current;
    setIsLoading(true);
    setError(undefined);
    fnRef.current(...args).then(
      (value) => {
        if (id === run.current) {
          setData(value);
          setIsLoading(false);
        }
      },
      (err: unknown) => {
        if (id === run.current) {
          setError(toError(err));
          setIsLoading(false);
        }
      },
    );
    // The arguments are the dependencies; `fn` is read from a ref.
  }, [execute, tick, ...args]);

  const revalidate = useCallback(() => setTick((value) => value + 1), []);
  return { data, isLoading, error, revalidate };
}

export interface Page<T> {
  data: T[];
  cursor: string | null;
}

export interface PagedState<T> {
  data: T[];
  isLoading: boolean;
  error: Error | undefined;
  revalidate: () => void;
  pagination: { onLoadMore: () => void; hasMore: boolean } | undefined;
}

/**
 * Cursor pagination: the first page loads when the arguments change, the next pages when the list asks for more.
 * The rows of the previous arguments stay visible until the new first page arrives. A failed next page keeps the
 * rows already shown and says so in a toast.
 */
export function usePaged<T, A extends unknown[]>(
  fn: (args: A, cursor: string | null) => Promise<Page<T>>,
  args: A,
  options: { execute?: boolean } = {},
): PagedState<T> {
  const execute = options.execute ?? true;
  const [data, setData] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<Error>();
  const [isLoading, setIsLoading] = useState(execute);
  const [tick, setTick] = useState(0);
  const run = useRef(0);
  const loadingMore = useRef(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const argsRef = useRef(args);
  argsRef.current = args;

  useEffect(() => {
    if (!execute) {
      setIsLoading(false);
      return;
    }
    const id = ++run.current;
    loadingMore.current = false;
    // An older cursor must not page through the new arguments.
    setCursor(null);
    setIsLoading(true);
    setError(undefined);
    fnRef.current(args, null).then(
      (page) => {
        if (id === run.current) {
          setData(page.data);
          setCursor(page.cursor);
          setIsLoading(false);
        }
      },
      (err: unknown) => {
        if (id === run.current) {
          setError(toError(err));
          setIsLoading(false);
        }
      },
    );
  }, [execute, tick, ...args]);

  const onLoadMore = useCallback(() => {
    if (cursor === null || loadingMore.current) {
      return;
    }
    const id = run.current;
    loadingMore.current = true;
    setIsLoading(true);
    fnRef.current(argsRef.current, cursor).then(
      (page) => {
        if (id === run.current) {
          setData((rows) => [...rows, ...page.data]);
          setCursor(page.cursor);
          setIsLoading(false);
          loadingMore.current = false;
        }
      },
      (err: unknown) => {
        if (id === run.current) {
          // Keep the rows already shown; scrolling down again retries.
          setIsLoading(false);
          loadingMore.current = false;
          void showToast({ style: Toast.Style.Failure, title: "Could not load more", message: toError(err).message });
        }
      },
    );
  }, [cursor]);

  const revalidate = useCallback(() => setTick((value) => value + 1), []);
  return {
    data,
    isLoading,
    error,
    revalidate,
    pagination: execute ? { onLoadMore, hasMore: cursor !== null } : undefined,
  };
}
