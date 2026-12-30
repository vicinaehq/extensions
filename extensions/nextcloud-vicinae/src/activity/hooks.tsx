import { useCallback, useEffect, useRef, useState } from "react";
import { parseLinkHeader } from "@web3-storage/parse-link-header";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { getApiHeaders, getBaseUrl } from "../config";

class ActivityLoadError extends Error {}

export function useActivity() {
  const [data, setData] = useState<Activity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ cursor: string | null; message: string } | null>(null);
  const loading = useRef(false);

  const fetchPage = useCallback(async (pageCursor: string | null) => {
    if (loading.current) return;
    loading.current = true;
    setIsLoading(true);
    setFailure(null);
    const isNext = pageCursor !== null;
    try {
      const url = pageCursor ?? `${getBaseUrl()}/ocs/v2.php/apps/activity/api/v2/activity?limit=200`;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          ...getApiHeaders(),
          "OCS-APIRequest": "true",
        },
      });

      // Nextcloud uses 204 for an empty feed and 304 for the end of the list.
      if (response.status === 204 || response.status === 304) {
        if (!isNext) setData([]);
        setCursor(null);
        return;
      }

      if (response.status === 401 || response.status === 403) {
        throw new ActivityLoadError("Check your Nextcloud username and app password, then retry.");
      }
      if (response.status === 404) {
        throw new ActivityLoadError("Check your Nextcloud hostname and that the Activity app is enabled.");
      }
      if (!response.ok) throw new ActivityLoadError("Nextcloud returned an error. Try again.");

      const result = await response.text();
      if (XMLValidator.validate(result) !== true) {
        throw new ActivityLoadError("Nextcloud returned an invalid Activity response. Try again.");
      }
      const dom = new XMLParser().parse(result);
      if (dom?.ocs?.meta?.status === "failure") {
        throw new ActivityLoadError("Nextcloud rejected the Activity request. Check that the Activity app is enabled.");
      }
      const res = dom?.ocs?.data;
      if (dom?.ocs?.meta?.status !== "ok" || (res !== "" && (!res || typeof res !== "object"))) {
        throw new ActivityLoadError("Nextcloud returned an invalid Activity response. Try again.");
      }
      const elements = res?.element ? (Array.isArray(res.element) ? res.element : [res.element]) : [];
      const activities = elements.map((element: any) => {
        return {
          activityId: String(element.activity_id),
          app: element.app,
          type: element.type,
          user: element.user,
          subject: element.subject,
          objectType: element.object_type,
          objectName: element.object_name,
          objects: element.objects,
          link: element.link,
          icon: element.icon,
          datetime: element.datetime,
        } as Activity;
      });

      const nextUrl = parseLinkHeader(response.headers.get("Link"))?.next?.url || null;
      if (isNext) {
        setData((prev) => [...prev, ...activities]);
      } else {
        setData(activities);
      }
      // Commit the page only after the response and its pagination were parsed.
      setCursor(nextUrl);
    } catch (error) {
      setFailure({
        cursor: pageCursor,
        message: error instanceof ActivityLoadError ? error.message : "Check your connection to Nextcloud, then retry.",
      });
    } finally {
      loading.current = false;
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPage(null);
  }, [fetchPage]);

  return {
    isLoading,
    activity: data,
    error: failure && {
      title: failure.cursor === null ? "Couldn't load Activity" : "Couldn't load more Activity",
      message: failure.message,
      retry: () => fetchPage(failure.cursor),
    },
    pagination: {
      hasMore: cursor !== null,
      onLoadMore: () => cursor ? fetchPage(cursor) : undefined,
    },
  };
}

export interface Activity {
  activityId: string;
  app: string;
  type: string;
  user: string;
  subject: string;
  objectType: string;
  objectId: string;
  objectName: string;
  objects: Objects;
  link: string;
  icon: string;
  datetime: string;
}

interface Objects {
  element: string[] | string;
}
