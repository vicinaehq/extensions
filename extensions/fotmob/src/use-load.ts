import { useEffect, useState } from "react";
import { message } from "./fotmob";

// Keeps showing the last answer while a new one loads or fails.
export function useLoad<T>(run: () => Promise<T>, key: string, every?: number) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key });
  const [isLoading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    const refresh = () => {
      setLoading(true);
      run()
        .then((data) => current && setState({ key, data }))
        .catch((error) => current && setState((s) => ({ key, data: s.key === key ? s.data : undefined, error: message(error) })))
        .finally(() => current && setLoading(false));
    };
    refresh();
    const timer = every ? setInterval(refresh, every) : undefined;
    return () => {
      current = false;
      if (timer) clearInterval(timer);
    };
  }, [key, version]);
  const mine = state.key === key ? state : undefined;
  return { data: mine?.data, error: mine?.error, isLoading, reload: () => setVersion((v) => v + 1) };
}
