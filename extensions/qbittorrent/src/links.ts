// The torrent links in a piece of text. A bare info hash counts as a magnet link.
export function linksIn(text: string, anyWebLink = false): string[] {
  const found = new Set<string>();
  for (const word of text.split(/[\s<>"']+/)) {
    if (/^magnet:\?.*xt=urn:bt[im]h:/i.test(word)) found.add(word);
    else if (/^([0-9a-f]{40}|[0-9a-f]{64})$/i.test(word)) found.add(word.length === 40 ? `magnet:?xt=urn:btih:${word}` : `magnet:?xt=urn:btmh:1220${word}`);
    else if (/^https?:\/\/\S+$/i.test(word) && (anyWebLink || /\.torrent(\?|$)/i.test(word))) found.add(word);
  }
  return [...found];
}
