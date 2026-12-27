const W = 700;
const box = (x: number, y: number, w: number, h: number, fill: string, more = "") =>
  `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(0, w).toFixed(1)}" height="${h}" fill="${fill}" ${more}/>`;

// A progress bar and, below it, which pieces are here (blue) or on the way (red). The background is clear and
// the tracks are see-through, so both sit on any theme.
export function drawBars(progress: number, pieces: number[]): string {
  const track = `fill-opacity="0.22"`;
  const strip = pieces.length > 0;
  const height = strip ? 44 : 18;
  const body = [
    `<defs><clipPath id="bar"><rect width="${W}" height="18" rx="5"/></clipPath><clipPath id="strip"><rect y="30" width="${W}" height="14" rx="4"/></clipPath></defs>`,
    `<g clip-path="url(#bar)">${box(0, 0, W, 18, "#808080", track)}${box(0, 0, progress * W, 18, "#2e9d52")}</g>`,
  ];
  if (strip) {
    // Thousands of pieces are folded into at most 140 slices, each as solid as the share it has.
    const slices = Math.min(140, pieces.length);
    body.push(`<g clip-path="url(#strip)">${box(0, 30, W, 14, "#808080", track)}`);
    for (let i = 0; i < slices; i++) {
      const part = pieces.slice(Math.floor((i * pieces.length) / slices), Math.floor(((i + 1) * pieces.length) / slices));
      const have = part.filter((p) => p === 2).length / part.length;
      const [x, w] = [(i * W) / slices, W / slices + 0.3];
      if (have > 0) body.push(box(x, 30, w, 14, "#2f7fd6", `fill-opacity="${(0.25 + 0.75 * have).toFixed(2)}"`));
      if (part.includes(1)) body.push(box(x, 30, w, 14, "#e5534b"));
    }
    body.push("</g>");
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">${body.join("")}</svg>`;
  return `![Progress](data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")})`;
}
