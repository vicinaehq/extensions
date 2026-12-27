import { Download } from "./mdm";

export type Segment = { start: number; cursor: number; end: number };

const W = 700;
const box = (x: number, y: number, w: number, h: number, fill: string, more = "") =>
  `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(0, w).toFixed(1)}" height="${h}" fill="${fill}" ${more}/>`;

// MDM's green progress bar and, below it, its connections strip: blue where bytes are here, a red mark where
// each connection started. The background is clear and the tracks are see-through, so they sit on any theme.
export function drawBars(d: Download, segments: Segment[]): string {
  const size = d.size;
  if (!size || d.status === "Complete") return "";
  const track = `fill-opacity="0.22"`;
  const at = (value: number) => Math.min(1, value / size) * W;
  const strip = segments.length > 0;
  const height = strip ? 44 : 18;
  const body = [
    `<defs><clipPath id="bar"><rect width="${W}" height="18" rx="5"/></clipPath><clipPath id="strip"><rect y="30" width="${W}" height="14" rx="4"/></clipPath></defs>`,
    `<g clip-path="url(#bar)">${box(0, 0, W, 18, "#808080", track)}${box(0, 0, at(d.downloaded), 18, "#2e9d52")}</g>`,
  ];
  if (strip)
    body.push(
      `<g clip-path="url(#strip)">${box(0, 30, W, 14, "#808080", track)}`,
      ...segments.map((s) => box(at(s.start), 30, at(s.cursor) - at(s.start), 14, "#2f7fd6")),
      ...segments.map((s) => box(at(s.start), 30, 3, 14, "#e5534b")),
      "</g>",
    );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">${body.join("")}</svg>`;
  return `![Progress](data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")})`;
}
