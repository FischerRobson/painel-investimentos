// Valida os arquivos estáticos do app (src/main/webui/public): o manifest da PWA e os ícones que ele cita; e o glossário.
import { readFileSync } from "node:fs";
import { checkGlossary } from "./check-glossario.mjs";

const base = "src/main/webui/public";

const manifest = JSON.parse(readFileSync(`${base}/manifest.json`, "utf8"));
for (const icon of manifest.icons) readFileSync(`${base}${icon.src}`);

// Glossário: a cópia embutida no jar (a de produção, no S3, passa pelo mesmo teste no ./glossario.sh)
const n = checkGlossary("src/main/resources/glossario.json");

console.log(`manifest e ícones ok · glossário: ${n} termos ok`);
