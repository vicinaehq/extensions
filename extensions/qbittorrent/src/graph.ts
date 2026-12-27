const W = 700;
const H = 120;

// Download (green) and upload (blue) over the last couple of minutes, on a clear background.
export function drawGraph(history: { down: number; up: number }[]): string {
  const top = Math.max(1024, ...history.flatMap((p) => [p.down, p.up]));
  const line = (pick: "down" | "up", colour: string) => {
    const points = history.map((p, i) => `${(W - (history.length - 1 - i) * (W / 59)).toFixed(1)},${(H - 3 - (p[pick] / top) * (H - 6)).toFixed(1)}`);
    return `<polyline points="${points.join(" ")}" fill="none" stroke="${colour}" stroke-width="3" stroke-linejoin="round"/>`;
  };
  const grid = [3, H / 2, H - 3].map((y) => `<rect y="${y}" width="${W}" height="1" fill="#808080" fill-opacity="0.3"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${grid}${line("down", "#2e9d52")}${line("up", "#2f7fd6")}</svg>`;
  return `![Speed](data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")})`;
}
