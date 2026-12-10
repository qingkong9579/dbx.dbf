import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const mainGo = fs.readFileSync(path.join(root, "backend", "main.go"), "utf8");
const views = fs.readFileSync(path.join(root, "ui", "js", "views.js"), "utf8");

const mainVersion = mainGo.match(/pluginVersion\s*=\s*"([^"]+)"/)?.[1];
const aboutVersion = views.match(/\[T\("dlg\.about\.version"\),\s*"([^"]+)"\]/)?.[1];
const found = { manifest: manifest.version, "backend/main.go": mainVersion, "ui/js/views.js": aboutVersion };
const unique = new Set(Object.values(found));
if (unique.size !== 1 || !manifest.version) {
  console.error("Version mismatch:", found);
  process.exit(1);
}
console.log(`Version OK: ${manifest.version}`);
