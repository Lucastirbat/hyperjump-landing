// Runs after `vite build`: builds src/prerender.tsx for Node, renders each page and puts the HTML
// into dist/<page>.html's empty #root. See src/prerender.tsx.
import { readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = fileURLToPath(new URL("../.prerender", import.meta.url));

await build({ root, logLevel: "warn", build: { ssr: "src/prerender.tsx", outDir, emptyOutDir: true, rollupOptions: { input: "src/prerender.tsx" } } });
const { renderPages } = await import(pathToFileURL(`${outDir}/prerender.js`).href);
const pages = await renderPages();

/**
 * Empties every inline <svg> (the illustrations are ~250 KB of path data). Crawlers don't read them and
 * the browser renders the page again anyway, so the HTML only keeps the text and structure.
 */
function emptySvgs(html) {
  let out = "", i = 0;
  for (;;) {
    const start = html.indexOf("<svg", i);
    if (start < 0) return out + html.slice(i);
    const open = html.indexOf(">", start) + 1;
    out += html.slice(i, open) + "</svg>";
    let depth = 1, j = open;
    while (depth > 0) {
      const next = html.indexOf("<svg", j), close = html.indexOf("</svg>", j);
      if (close < 0) throw new Error("unclosed <svg>");
      if (next >= 0 && next < close) { depth++; j = next + 4; } else { depth--; j = close + 6; }
    }
    i = j;
  }
}

for (const [page, rendered] of Object.entries(pages)) {
  const html = emptySvgs(rendered);
  const file = fileURLToPath(new URL(`../dist/${page}.html`, import.meta.url));
  const doc = await readFile(file, "utf8");
  if (!doc.includes('<div id="root"></div>')) throw new Error(`${page}.html: no empty #root`);
  await writeFile(file, doc.replace('<div id="root"></div>', () => `<div id="root">${html}</div>`));
  console.log(`prerendered ${page}.html (${Math.round(html.length / 1024)} KB)`);
}
await rm(outDir, { recursive: true, force: true });
