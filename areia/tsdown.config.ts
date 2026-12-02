import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "dom/index": "src/dom/index.ts",
    "dom/jsx-runtime": "src/dom/jsx-runtime.ts",
    "dom/jsx-dev-runtime": "src/dom/jsx-dev-runtime.ts",
    "render/index": "src/render/index.ts",
    "alchemy/index": "src/alchemy/index.ts",
    "testing/index": "src/testing/index.ts",
    "export/index": "src/export/index.ts",
    "renderer/html-canvas": "src/renderer/html-canvas.ts",
    cli: "src/cli.ts",
  },
  dts: { tsconfig: "./tsconfig.lib.json" },
  format: "esm",
  platform: "node",
  minify: false,
  clean: true,
  external: [
    /^effect(\/|$)/,
    "@alchemy.run/domain",
    /^@alchemy\.run\//,
    "alchemy",
    "@stylexjs/stylex",
    "@stylexjs/unplugin",
    "playwright",
    "mediabunny",
    "vite",
  ],
});
