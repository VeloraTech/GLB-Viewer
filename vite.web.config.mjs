import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const at = path => fileURLToPath(new URL(path, import.meta.url));
const outputDirectory = at("./docs/web");
const packageInfo = JSON.parse(readFileSync(at("./package.json"), "utf8"));

const validatorNotices = {
  name: "validator-notices",
  generateBundle() {
    for (const file of ["LICENSE", "NOTICES"]) {
      this.emitFile({
        type: "asset",
        fileName: `gltf_validator.${file}.txt`,
        source: readFileSync(at(`./node_modules/gltf-validator/${file}`)),
      });
    }
  },
};

function listFiles(directory) {
  return readdirSync(directory).flatMap(name => {
    const absolute = join(directory, name);
    if (statSync(absolute).isDirectory()) return listFiles(absolute).map(child => join(name, child));
    return [name];
  });
}

const offlineManifest = {
  name: "offline-asset-manifest",
  writeBundle() {
    const files = listFiles(outputDirectory)
      .map(path => path.split(sep).join("/"))
      .filter(path => path !== "asset-manifest.json" && path !== "service-worker.js")
      .sort();
    const digest = createHash("sha256");
    for (const path of files) digest.update(path).update(readFileSync(join(outputDirectory, path)));
    const version = `${packageInfo.version}-${digest.digest("hex").slice(0, 12)}`;
    writeFileSync(join(outputDirectory, "asset-manifest.json"), JSON.stringify({ version, assets: files }, null, 2) + "\n");
  },
};

export default defineConfig({
  root: at("./ui"),
  base: "./",
  publicDir: at("./web-public"),
  plugins: [react(), tailwindcss(), validatorNotices, offlineManifest],
  resolve: {
    alias: [
      { find: /^three$/, replacement: at("./three/build/three.module.js") },
      { find: /^three\/addons\/(.*)$/, replacement: at("./three/examples/jsm") + "/$1" },
      { find: "@", replacement: at("./ui/src") },
    ],
  },
  build: {
    outDir: outputDirectory,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: at("./ui/index.html"),
      external: id => id.endsWith("/gltf-validator/module.mjs"),
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  worker: { format: "es", rollupOptions: { output: { entryFileNames: "assets/[name]-[hash].js" } } },
});
