// Valida um glossario.json: ids únicos, categoria existente, campos obrigatórios e "relacionados" apontando para termos
// que existem. Usado no CI (check-frontend.mjs) e no ./glossario.sh antes de enviar ao S3.
//   node .github/scripts/check-glossario.mjs [arquivo]
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function checkGlossary(file) {
  const glossario = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(glossario.categorias) || !Array.isArray(glossario.termos)) {
    throw new Error(`${file}: faltam as listas "categorias" e "termos"`);
  }
  const cats = new Set(glossario.categorias.map(c => c.id));
  const ids = new Set();
  const erros = [];
  for (const t of glossario.termos) {
    if (!/^[a-z0-9-]+$/.test(t.id ?? "")) erros.push(`id inválido: ${t.id}`);
    if (ids.has(t.id)) erros.push(`id repetido: ${t.id}`);
    ids.add(t.id);
    if (!cats.has(t.categoria)) erros.push(`${t.id}: categoria desconhecida "${t.categoria}"`);
    if (!t.nome || !t.resumo) erros.push(`${t.id}: falta nome ou resumo`);
  }
  for (const t of glossario.termos) {
    for (const r of t.relacionados ?? []) if (!ids.has(r)) erros.push(`${t.id}: relacionado "${r}" não existe`);
  }
  if (erros.length) throw new Error(`${file}:\n` + erros.join("\n"));
  return ids.size;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ?? "src/main/resources/glossario.json";
  console.log(`glossário: ${checkGlossary(file)} termos ok`);
}
