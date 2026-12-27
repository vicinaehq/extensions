import { Cache } from "@vicinae/api";
import { useEffect, useState } from "react";

// Drawings can't load pictures from the web, so crests and photos are put inside them.
export type Images = Record<string, string>;

const cache = new Cache({ namespace: "images", capacity: 20 * 1024 * 1024 });
const loading = new Map<string, Promise<string | undefined>>();

const root = "https://images.fotmob.com/image_resources";
export const crest = (id: string | number) => `${root}/logo/teamlogo/${id}_small.png`;
export const smallCrest = (id: string | number) => `${root}/logo/teamlogo/${id}_xsmall.png`;
export const photo = (id: string | number) => `${root}/playerimages/${id}.png`;

async function fetchImage(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return undefined;
    const image = `data:image/png;base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
    cache.set(url, image);
    return image;
  } catch {
    return undefined;
  } finally {
    loading.delete(url);
  }
}

function loadImage(url: string) {
  const current = loading.get(url) ?? fetchImage(url);
  loading.set(url, current);
  return current;
}

export function useImages(urls: string[]): Images {
  const wanted = [...new Set(urls)].sort();
  const key = wanted.join();
  const [images, setImages] = useState<Images>({});
  useEffect(() => {
    let current = true;
    const found: Images = {};
    const missing: string[] = [];
    for (const url of wanted) {
      const image = cache.get(url);
      if (image) found[url] = image;
      else missing.push(url);
    }
    setImages((old) => ({ ...old, ...found }));
    // a few at a time, drawing each group as it arrives
    void (async () => {
      for (let i = 0; i < missing.length && current; i += 16) {
        const group = missing.slice(i, i + 16);
        const loaded = await Promise.all(group.map(async (url) => [url, await loadImage(url)] as const));
        if (current) setImages((old) => ({ ...old, ...Object.fromEntries(loaded.flatMap(([url, image]) => (image ? [[url, image]] : []))) }));
      }
    })();
    return () => {
      current = false;
    };
  }, [key]);
  return images;
}
