'use strict';
// Diff generation. Deliberately free of any `vscode` import so plain Node can test it.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Windows limits a command line to 32,767 characters, so long file lists are split.
const MAX_ARG_CHARS = 20000;

function runGit(gitPath, cwd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(gitPath, args, { cwd, env: { ...process.env, ...env }, windowsHide: true });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(Buffer.concat(err).toString('utf8').trim() || `git exited with code ${code}`));
    });
  });
}

/** Split entries into batches, never separating the two paths of a rename. */
function batchPaths(entries) {
  const batches = [];
  let current = [];
  let size = 0;
  for (const { paths } of entries) {
    const length = paths.reduce((n, p) => n + p.length + 3, 0);
    if (current.length && size + length > MAX_ARG_CHARS) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(...paths);
    size += length;
  }
  if (current.length) batches.push(current);
  return batches;
}

/**
 * Entries: { paths: string[] (repo-relative, forward slashes), staged: boolean, untracked: boolean }
 * Returns raw bytes: patches must not be re-encoded or have line endings changed.
 */
async function createDiff({ gitPath, root, entries, binary = true }) {
  // Explicit flags override user config that would make the patch impossible to apply.
  const diffArgs = [
    '--literal-pathspecs', '-c', 'core.quotepath=false', 'diff',
    '--no-color', '--no-ext-diff', '--no-textconv', '--no-relative',
    '--src-prefix=a/', '--dst-prefix=b/', '--find-renames',
    ...(binary ? ['--binary'] : []),
  ];
  const chunks = [];
  const collect = async (list, extra, env) => {
    for (const batch of batchPaths(list)) {
      chunks.push(await runGit(gitPath, root, [...diffArgs, ...extra, '--', ...batch], env));
    }
  };

  await collect(entries.filter((e) => e.staged), ['--cached']);

  const working = entries.filter((e) => !e.staged);
  const untracked = working.filter((e) => e.untracked);
  if (!untracked.length) {
    await collect(working, []);
  } else {
    // `git diff` ignores untracked files. Mark them intent-to-add in a throwaway
    // copy of the index, leaving the real index untouched.
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'export-diff-'));
    try {
      const tmpIndex = path.join(tmp, 'index');
      const real = (await runGit(gitPath, root, ['rev-parse', '--git-path', 'index'])).toString('utf8').trim();
      await fs.copyFile(path.resolve(root, real), tmpIndex).catch((e) => {
        if (e.code !== 'ENOENT') throw e; // a brand-new repo has no index yet
      });
      const env = { GIT_INDEX_FILE: tmpIndex };
      for (const batch of batchPaths(untracked)) {
        await runGit(gitPath, root, ['--literal-pathspecs', 'add', '--intent-to-add', '--', ...batch], env);
      }
      await collect(working, [], env);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  }
  return Buffer.concat(chunks);
}

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Self-contained page: no scripts and no network requests. */
async function renderHtml(diffText, title) {
  const { html } = require('diff2html');
  const css = await fs.readFile(require.resolve('diff2html/bundles/css/diff2html.min.css'), 'utf8');
  const body = html(diffText, {
    outputFormat: 'side-by-side',
    drawFileList: true,
    matching: 'lines',
    colorScheme: 'auto',
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${css}</style>
<style>
:root { color-scheme: light dark; }
body { margin: 0; padding: 16px; font-family: system-ui, sans-serif; background: #fff; color: #1f2328; }
h1 { font-size: 18px; margin: 0 0 16px; }
@media (prefers-color-scheme: dark) { body { background: #0d1117; color: #e6edf3; } }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}
</body>
</html>
`;
}

module.exports = { createDiff, renderHtml, batchPaths };
