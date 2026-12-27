import esbuild from "esbuild";

// BRAT only downloads main.js, manifest.json and styles.css, so everything is bundled into main.js.
await esbuild.build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  minify: true,
  external: ["obsidian"],
  format: "cjs",
  target: "es2020",
  jsx: "automatic",
  jsxImportSource: "preact",
  legalComments: "none",
  outfile: "main.js",
});
