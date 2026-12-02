import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appDir = join(root, "example", "app");
const sinkDir = join(root, "example", "sink");

/** Geist woff2 files served next to the page (SIL OFL, geist npm package). */
const fonts: Array<[string, string]> = [
  ["geist-sans/Geist-Variable.woff2", "Geist-Variable.woff2"],
  ["geist-mono/GeistMono-Variable.woff2", "GeistMono-Variable.woff2"],
  ["geist-serif/GeistSerifVF.woff2", "GeistSerifVF.woff2"],
  ["geist-pixel/GeistPixel-Square.woff2", "GeistPixel-Square.woff2"],
];

/** Bundle the example app and inline it into `example/index.html`. */
export const buildExample = async (): Promise<void> => {
  const result = await Bun.build({
    entrypoints: [join(appDir, "main.tsx")],
    external: [],
    minify: true,
    sourcemap: "none",
    target: "browser",
  });
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    throw new Error("example bundle failed");
  }
  const bundle = await result.outputs[0].text();
  let template: string;
  try {
    template = await readFile(join(root, "example", "index.html"), "utf8");
    if (!template.includes("<!--app-->") && !/<script type="module">[\s\S]*<\/script>/u.test(template)) {
      template = `${template}\n<!--app-->\n`;
    }
  } catch {
    // `example/index.html` is gitignored (a local build artifact), so a fresh
    // checkout has no shell to inject into: generate one with every sink
    // stylesheet plus the Geist faces served below.
    const tiles = (await readdir(join(sinkDir, "tiles")))
      .filter((file) => file.endsWith(".css"))
      .sort();
    const links = ["bento.css", ...tiles.map((file) => `tiles/${file}`)]
      .map((href) => `    <link rel="stylesheet" href="/sink/${href}" />`)
      .join("\n");
    template = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ilha-ui-sdk sink</title>
    <style>
      @font-face {
        font-family: "Geist";
        src: url("/fonts/Geist-Variable.woff2") format("woff2");
        font-display: swap;
      }
      @font-face {
        font-family: "Geist Mono";
        src: url("/fonts/GeistMono-Variable.woff2") format("woff2");
        font-display: swap;
      }
      @font-face {
        font-family: "Geist Serif";
        src: url("/fonts/GeistSerifVF.woff2") format("woff2");
        font-display: swap;
      }
      @font-face {
        font-family: "Geist Pixel";
        src: url("/fonts/GeistPixel-Square.woff2") format("woff2");
        font-display: swap;
      }
      :root {
        --font-geist: "Geist";
        --font-geist-mono: "Geist Mono";
        --font-geist-serif-regular: "Geist Serif";
        --font-geist-pixel-square: "Geist Pixel";
      }
    </style>
${links}
  </head>
  <body>
    <div id="app"></div>
    <!--app-->
  </body>
</html>
`;
  }
  const script = `<script type="module">${bundle}</script>`;
  const next = template.includes("<!--app-->")
    ? template.replace("<!--app-->", () => script)
    : template.replace(/<script type="module">[\s\S]*<\/script>/u, () => script);
  await writeFile(join(root, "example", "index.html"), next);
  const fontsDir = join(root, "example", "fonts");
  await mkdir(fontsDir, { recursive: true });
  for (const [from, to] of fonts) {
    await copyFile(
      join(root, "node_modules", "geist", "dist", "fonts", from),
      join(fontsDir, to),
    );
  }
};

if (import.meta.main) {
  await buildExample();
}
