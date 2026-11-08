'use strict';

/**
 * Publica o projeto no GitHub e anexa o instalador Windows a uma Release.
 *
 *   GITHUB_TOKEN   (obrigatório)  Personal Access Token com scope "repo"
 *   GITHUB_OWNER   (opcional)     dono; por omissão o utilizador do token
 *   GITHUB_REPO    (opcional)     nome do repositório; por omissão "mist-toolkit"
 *   RELEASE_TAG    (opcional)     tag; por omissão "v" + versão do package.json
 *
 * Uso:
 *   npm run publish:github               (compila e publica)
 *   npm run publish:github -- --skip-build   (reutiliza o .exe em dist/)
 *   npm run publish:github -- --no-push      (só release + upload)
 *
 * O token nunca é impresso, logado ou escrito em ficheiros.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const pkg = require('../package.json');

const TOKEN = process.env.GITHUB_TOKEN;
const REPO_NAME = (process.env.GITHUB_REPO || 'mist-toolkit').trim();
const TAG = (process.env.RELEASE_TAG || `v${pkg.version}`).trim();
const RELEASE_NAME = process.env.RELEASE_NAME || `${pkg.productName || pkg.name} ${TAG}`;

const args = process.argv.slice(2);
const SKIP_BUILD = args.includes('--skip-build');
const NO_PUSH = args.includes('--no-push');
const API = 'https://api.github.com';

function die(message, hint) {
  console.error(`\n✖ ${message}`);
  if (hint) console.error(`  ${hint}`);
  process.exit(1);
}

function step(label) {
  console.log(`\n▶ ${label}`);
}

function ok(message) {
  console.log(`  ✔ ${message}`);
}

function warn(message) {
  console.log(`  ! ${message}`);
}

/* ── token ── */
if (!TOKEN) {
  die('GITHUB_TOKEN não está definido.',
    'No Replit: Tools → Secrets → New secret, key GITHUB_TOKEN. Nunca o coloques no código.');
}
if (!/^(ghp_|github_pat_)/.test(TOKEN)) {
  warn('O token não parece ser um PAT clássico/fine-grained. Vou tentar mesmo assim.');
}

const headers = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'mist-toolkit-publisher'
};

async function gh(method, endpoint, body, extraHeaders, rawBody) {
  const isJson = Boolean(body) && !rawBody;
  const res = await fetch(endpoint.startsWith('http') ? endpoint : `${API}${endpoint}`, {
    method,
    headers: { ...headers, ...(isJson ? { 'Content-Type': 'application/json' } : {}), ...(extraHeaders || {}) },
    body: rawBody || (isJson ? JSON.stringify(body) : undefined)
  });

  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }

  if (!res.ok) {
    const err = new Error(json?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

function run(command, commandArgs, options = {}) {
  return execFileSync(command, commandArgs, {
    stdio: options.quiet ? 'pipe' : 'inherit',
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  });
}

function findExe() {
  const dist = path.join(__dirname, '..', 'dist');
  if (!fs.existsSync(dist)) return null;
  const hit = fs.readdirSync(dist)
    .filter((f) => f.toLowerCase().endsWith('.exe'))
    .map((f) => path.join(dist, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return hit[0] || null;
}

async function main() {
  /* 1. utilizador + repositório */
  step('1/5 — Validar token e repositório');
  let user;
  try {
    user = await gh('GET', '/user');
  } catch (err) {
    if (err.status === 401) die('Token inválido ou expirado.', 'Gera um novo PAT em https://github.com/settings/tokens');
    die(`Falha ao validar o token: ${err.message}`);
  }
  const OWNER = (process.env.GITHUB_OWNER || user.login).trim();
  ok(`autenticado como ${user.login}`);

  let repo;
  let created = false;
  try {
    repo = await gh('GET', `/repos/${OWNER}/${REPO_NAME}`);
    ok(`repositório ${OWNER}/${REPO_NAME} já existe`);
  } catch (err) {
    if (err.status !== 404) die(`Falha ao consultar o repositório: ${err.message}`);
    if (OWNER !== user.login) die('O repositório não existe e a conta do token não pode criá-lo noutra organização.');
    try {
      repo = await gh('POST', '/user/repos', {
        name: REPO_NAME,
        description: pkg.description,
        private: false,
        has_issues: true,
        has_wiki: false,
        auto_init: false
      });
      created = true;
      ok(`repositório criado: ${repo.html_url}`);
    } catch (err) {
      die(`Falha ao criar o repositório: ${err.message}`, err.body?.errors?.[0]?.message);
    }
  }

  /* 2. push do código */
  step('2/5 — Enviar código para a branch main');
  if (NO_PUSH) {
    warn('--no-push: saltei o git push.');
  } else {
    const root = path.join(__dirname, '..');
    const git = (a, o) => run('git', a, o);

    if (!fs.existsSync(path.join(root, '.git'))) git(['init'], { quiet: true });
    try { git(['rev-parse', '--verify', 'HEAD'], { quiet: true }); }
    catch {
      git(['checkout', '-B', 'main'], { quiet: true });
      git(['add', '-A']);
      git(['-c', 'user.name=' + (user.name || user.login), '-c', 'user.email=' + (user.email || `${user.login}@users.noreply.github.com`),
        'commit', '-m', `MIST Toolkit ${TAG}`], { quiet: true });
    }

    const remoteUrl = `https://github.com/${OWNER}/${REPO_NAME}.git`;
    // o token só existe neste URL temporário, nunca em ficheiros
    const authUrl = `https://x-access-token:${TOKEN}@github.com/${OWNER}/${REPO_NAME}.git`;
    try { git(['remote', 'get-url', 'origin'], { quiet: true }); }
    catch { git(['remote', 'add', 'origin', remoteUrl], { quiet: true }); }

    try {
      run('git', ['push', authUrl, 'HEAD:main', '--force'], { quiet: true });
      ok(`push concluído para ${remoteUrl} (branch main)`);
    } catch (err) {
      die('Falha no git push.', (err.stderr || err.message || '').toString().split('\n')[0]);
    } finally {
      try { git(['remote', 'set-url', 'origin', remoteUrl], { quiet: true }); } catch { /* ignore */ }
    }
  }

  /* 3. build Windows */
  step('3/5 — Compilar instalador Windows (.exe)');
  let exe;
  if (SKIP_BUILD) {
    exe = findExe();
    if (!exe) die('--skip-build indicado mas não há .exe em dist/.');
    ok(`a reutilizar ${path.basename(exe)}`);
  } else {
    try {
      run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['electron-builder', '--win', '--x64', '--publish', 'never']);
    } catch (err) {
      die('Falha no build do electron-builder.',
        'No Linux/Replit é preciso Wine para gerar NSIS. Alternativa: criar uma tag e deixar o GitHub Actions compilar.');
    }
    exe = findExe();
    if (!exe) die('Build terminou mas não encontrei nenhum .exe em dist/.');
    ok(`instalador gerado: ${path.basename(exe)} (${(fs.statSync(exe).size / 1048576).toFixed(1)} MB)`);
  }

  /* 4. release */
  step(`4/5 — Criar release ${TAG}`);
  let release;
  try {
    release = await gh('GET', `/repos/${OWNER}/${REPO_NAME}/releases/tags/${encodeURIComponent(TAG)}`);
    ok(`release ${TAG} já existia`);
  } catch (err) {
    if (err.status !== 404) die(`Falha ao consultar a release: ${err.message}`);
    try {
      release = await gh('POST', `/repos/${OWNER}/${REPO_NAME}/releases`, {
        tag_name: TAG,
        target_commitish: 'main',
        name: RELEASE_NAME,
        body: [
          `Instalador Windows (x64) do ${pkg.productName || pkg.name} ${TAG}.`,
          '',
          '- Categorias editáveis (criar / editar / eliminar / reordenar)',
          '- Categorias HTML locais (iframe isolado) e Links externos (webview interno)',
          '- Dados em %APPDATA%\\MIST Toolkit\\'
        ].join('\n'),
        draft: false,
        prerelease: false
      });
      ok(`release criada: ${release.html_url}`);
    } catch (err) {
      die(`Falha ao criar a release: ${err.message}`);
    }
  }

  /* 5. upload do asset */
  step('5/5 — Anexar o .exe à release');
  const name = path.basename(exe);
  const existingAsset = (release.assets || []).find((a) => a.name === name);
  if (existingAsset) {
    try {
      await gh('DELETE', `/repos/${OWNER}/${REPO_NAME}/releases/assets/${existingAsset.id}`);
      ok(`asset antigo "${name}" removido`);
    } catch (err) {
      warn(`não consegui remover o asset antigo: ${err.message}`);
    }
  }

  const data = fs.readFileSync(exe);
  const uploadUrl = `https://uploads.github.com/repos/${OWNER}/${REPO_NAME}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`;
  try {
    const asset = await gh('POST', uploadUrl, undefined, {
      'Content-Type': 'application/octet-stream'
    }, data);
    ok(`asset publicado: ${asset.browser_download_url}`);
  } catch (err) {
    die(`Falha no upload do instalador: ${err.message}`);
  }

  console.log(`\n✔ Pronto.`);
  console.log(`  Repositório: ${repo.html_url}`);
  console.log(`  Release:     ${release.html_url}`);
  if (created) console.log('  (repositório acabado de criar — o primeiro build do Actions pode ser preciso)');
}

main().catch((err) => die(err.message));
