import JSZip from 'jszip';

/**
 * Lê um .zip no navegador e monta um "resumo" em texto (árvore de arquivos +
 * conteúdo dos arquivos de texto mais relevantes) para a IA analisar.
 * Roda no cliente: o zip nunca é enviado inteiro ao servidor.
 */

export const MAX_ZIP_BYTES = 30 * 1024 * 1024; // 30 MB
const MAX_ENTRIES = 5000;
const MAX_FILE_READ_BYTES = 300 * 1024; // não descompacta arquivo maior que isso
const MAX_CHARS_PER_FILE = 1800;
const MAX_TOTAL_CHARS = 7000; // plano grátis da Groq: ~7000 tokens/min por modelo
const MAX_TREE_LINES = 70;

const IGNORED_PATH =
  /(^|\/)(node_modules|\.git|\.next|\.nuxt|\.svelte-kit|dist|build|out|coverage|__pycache__|\.venv|venv|\.idea|\.vscode|target|vendor|__MACOSX)(\/|$)/i;
const IGNORED_FILE =
  /(^|\/)(\.DS_Store|Thumbs\.db|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Cargo\.lock|poetry\.lock|Gemfile\.lock)$/i;
// Segredos: listados na árvore, mas o conteúdo NÃO é lido nem enviado à IA.
const SECRET_FILE =
  /(^|\/)(\.env(\.(?!example|sample|template)[^/]*)?|.*\.(pem|key|p12|pfx|keystore|jks)|id_rsa|id_ed25519|credentials\.json|secrets?\.(json|ya?ml))$/i;
const TEXT_EXT =
  /\.(txt|md|mdx|json|jsonc|csv|tsv|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|swift|php|c|h|cpp|hpp|cs|sh|bash|ps1|sql|html|htm|css|scss|less|xml|yaml|yml|toml|ini|cfg|conf|env\.example|gitignore|dockerignore|prisma|graphql|gql|vue|svelte|lua|r|dart|ex|exs|log)$/i;
const TEXT_NAMES =
  /(^|\/)(Dockerfile|Makefile|Procfile|README|LICENSE|CHANGELOG|AGENTS\.md|CLAUDE\.md|\.env\.example)$/i;

export interface ZipDigest {
  /** Texto pronto para ser enviado à IA como conteúdo do arquivo. */
  text: string;
  totalEntries: number;
  includedFiles: number;
  skippedSecrets: number;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function priority(path: string): number {
  const base = path.split('/').pop() || path;
  const depth = path.split('/').length - 1;
  if (/^readme/i.test(base)) return 0;
  if (
    /^(package\.json|pyproject\.toml|requirements\.txt|go\.mod|cargo\.toml|pom\.xml|build\.gradle|composer\.json|gemfile|dockerfile|docker-compose\.ya?ml|tsconfig\.json|next\.config\.\w+|vite\.config\.\w+|\.env\.example|agents\.md|claude\.md)$/i.test(
      base
    )
  )
    return 1;
  if (/\.(ts|tsx|js|jsx|mjs|py|go|rs|java|kt|php|rb|cs|c|cpp|swift|vue|svelte|dart)$/i.test(base))
    return 2 + Math.min(depth, 6) * 0.1;
  return 4 + Math.min(depth, 6) * 0.1;
}

function looksBinary(text: string): boolean {
  const sample = text.slice(0, 2000);
  let bad = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0 || c === 0xfffd) bad++;
  }
  return sample.length > 0 && bad / sample.length > 0.02;
}

type ZipEntry = JSZip.JSZipObject & {
  _data?: { uncompressedSize?: number };
};

export async function buildZipDigest(file: File): Promise<ZipDigest> {
  if (file.size > MAX_ZIP_BYTES) {
    throw new Error(
      `O zip tem ${formatSize(file.size)}. O limite é ${formatSize(MAX_ZIP_BYTES)}.`
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new Error(
      'Não consegui abrir o zip (arquivo corrompido ou protegido por senha).'
    );
  }

  const entries = Object.values(zip.files) as ZipEntry[];
  if (entries.length > MAX_ENTRIES) {
    throw new Error(
      `O zip tem ${entries.length} arquivos. O limite é ${MAX_ENTRIES}.`
    );
  }

  const files = entries
    .filter((e) => !e.dir)
    .map((e) => ({
      entry: e,
      path: e.name.replace(/\\/g, '/'),
      size: e._data?.uncompressedSize ?? 0,
    }))
    // proteção contra path traversal só no texto exibido
    .filter((f) => !f.path.split('/').includes('..'));

  const visible = files.filter(
    (f) => !IGNORED_PATH.test(f.path) && !IGNORED_FILE.test(f.path)
  );
  const hiddenCount = files.length - visible.length;

  // ---- árvore ----
  const sorted = [...visible].sort((a, b) => a.path.localeCompare(b.path));
  const treeLines = sorted
    .slice(0, MAX_TREE_LINES)
    .map((f) => `${f.path} (${formatSize(f.size)})`);
  if (sorted.length > MAX_TREE_LINES) {
    treeLines.push(`... e mais ${sorted.length - MAX_TREE_LINES} arquivos`);
  }

  // ---- conteúdo ----
  let skippedSecrets = 0;
  const candidates = visible
    .filter((f) => {
      if (SECRET_FILE.test(f.path)) {
        skippedSecrets++;
        return false;
      }
      return TEXT_EXT.test(f.path) || TEXT_NAMES.test(f.path);
    })
    .filter((f) => f.size <= MAX_FILE_READ_BYTES)
    .sort((a, b) => priority(a.path) - priority(b.path) || a.size - b.size);

  let used = 0;
  let included = 0;
  const blocks: string[] = [];
  for (const f of candidates) {
    if (used >= MAX_TOTAL_CHARS) break;
    let content: string;
    try {
      content = await f.entry.async('string');
    } catch {
      continue;
    }
    if (looksBinary(content)) continue;
    const room = Math.min(MAX_CHARS_PER_FILE, MAX_TOTAL_CHARS - used);
    const clipped =
      content.length > room
        ? `${content.slice(0, room)}\n... [cortado: arquivo tem ${content.length} caracteres]`
        : content;
    blocks.push(`### ${f.path}\n\`\`\`\n${clipped}\n\`\`\``);
    used += clipped.length;
    included++;
  }

  const notRead = visible.length - included;
  const header = [
    `Arquivo ZIP: ${file.name} (${formatSize(file.size)})`,
    `${files.length} arquivos no total` +
      (hiddenCount ? `, ${hiddenCount} ignorados (node_modules, .git, build, lockfiles...)` : '') +
      `.`,
    `Conteúdo lido de ${included} arquivos de texto; ${Math.max(0, notRead)} não foram lidos (binários, grandes ou fora do limite).`,
    skippedSecrets
      ? `${skippedSecrets} arquivo(s) sensível(is) (.env, chaves) foram omitidos de propósito.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const text = `${header}\n\n## Estrutura\n${treeLines.join('\n')}\n\n## Conteúdo dos arquivos principais\n${blocks.join('\n\n')}`;

  return {
    text,
    totalEntries: files.length,
    includedFiles: included,
    skippedSecrets,
  };
}
