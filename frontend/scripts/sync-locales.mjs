import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const backendLocalesDir = path.join(repoRoot, 'web', 'locales');
const outDir = path.join(frontendRoot, 'src', 'locales');
const overridesPath = path.join(outDir, 'v2-overrides.json');

fs.mkdirSync(outDir, { recursive: true });

const overrides = fs.existsSync(overridesPath)
  ? JSON.parse(fs.readFileSync(overridesPath, 'utf-8'))
  : {};

for (const lang of ['zh-CN', 'en']) {
  const srcPath = path.join(backendLocalesDir, `${lang}.json`);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing backend locale file: ${srcPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(srcPath, 'utf-8'));
  const merged = {
    ...(raw.translations || {}),
    ...(overrides[lang] || {}),
  };
  fs.writeFileSync(path.join(outDir, `${lang}.json`), JSON.stringify(merged, null, 2) + '\n', 'utf-8');
  console.log(`Synced locale ${lang}.json (${Object.keys(merged).length} keys)`);
}
