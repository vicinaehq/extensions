import { LocalStorage, getPreferenceValues } from "@vicinae/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Business, GradesClient } from "./api";
import { useAsync } from "./hooks";

const LAST_BUSINESS_KEY = "lastBusinessId";

interface GradesPreferences {
  apiKey: string;
}

export function client(): GradesClient {
  const { apiKey } = getPreferenceValues<GradesPreferences>();
  return new GradesClient(apiKey);
}

/**
 * The businesses the API key reaches and the one the user chose last (kept in LocalStorage). Falls back to the first
 * business when nothing was chosen yet or the saved one is no longer reachable.
 */
export function useBusinesses() {
  const businesses = useAsync(() => client().listBusinesses(), []);
  const [saved, setSaved] = useState<string | undefined>();
  const [loadingSaved, setLoadingSaved] = useState(true);

  useEffect(() => {
    let active = true;
    LocalStorage.getItem<string>(LAST_BUSINESS_KEY)
      .then((value) => {
        if (active) {
          setSaved(typeof value === "string" ? value : undefined);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setLoadingSaved(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const business = useMemo<Business | undefined>(() => {
    const list = businesses.data ?? [];
    return list.find((item) => item.uuid === saved) ?? list[0];
  }, [businesses.data, saved]);

  const setBusiness = useCallback(async (uuid: string) => {
    setSaved(uuid);
    await LocalStorage.setItem(LAST_BUSINESS_KEY, uuid);
  }, []);

  return {
    businesses: businesses.data ?? [],
    business,
    isLoading: businesses.isLoading || loadingSaved,
    error: businesses.error,
    revalidate: businesses.revalidate,
    setBusiness,
  };
}
