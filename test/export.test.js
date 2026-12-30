'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createDiff, renderHtml, batchPaths } = require('../src/export');

function makeRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'export-diff-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const write = (f, c) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), c); };
  const read = (f) => fs.readFileSync(path.join(root, f));
  git('init', '-q');
  for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.invalid'], ['core.autocrlf', 'false'],
    ['commit.gpgsign', 'false'], ['diff.noprefix', 'true'], ['diff.mnemonicPrefix', 'true'], ['color.ui', 'always']]) git('config', k, v);
  write('a.js', 'one\ntwo\nthree\n');
  write('crlf.txt', 'x\r\ny\r\n');
  write('old name.txt', 'same\ncontent\nhere\nfor\nrename\n');
  git('add', '.'); git('commit', '-qm', 'init');
  const diff = (entries, o) => createDiff({ gitPath: 'git', root, entries, ...o });
  const applyToHead = (patch) => {
    git('add', '-A'); git('reset', '-q', '--hard');
    const file = path.join(root, '.git', 'p.patch'); fs.writeFileSync(file, patch); git('apply', file);
  };
  return { root, git, write, read, diff, applyToHead };
}
const entry = (paths, o = {}) => ({ paths: [].concat(paths), staged: false, untracked: false, ...o });

test('staged and unstaged edits of one file export separately', async (t) => {
  const r = makeRepo(t);
  r.write('a.js', 'one\nSTAGED\nthree\n'); r.git('add', 'a.js');
  r.write('a.js', 'one\nSTAGED\nWORKING\n');
  const staged = (await r.diff([entry('a.js', { staged: true })])).toString();
  const working = (await r.diff([entry('a.js')])).toString();
  assert.match(staged, /^diff --git a\/a\.js b\/a\.js/);
  assert.match(staged, /\+STAGED/); assert.doesNotMatch(staged, /WORKING/);
  assert.match(working, /\+WORKING/); assert.doesNotMatch(working, /\+STAGED/);
});

test('mixed patch round-trips CRLF, untracked, binary, unicode and special names', async (t) => {
  const r = makeRepo(t);
  const files = {
    'crlf.txt': Buffer.from('x\r\nchanged\r\n'),
    'new/[id] é.txt': Buffer.from('héllo\nno newline'),
    'img.bin': Buffer.from([0, 1, 2, 255, 0, 13, 10]),
  };
  for (const [f, c] of Object.entries(files)) r.write(f, c);
  const before = r.git('status', '--porcelain');
  const patch = await r.diff([entry('crlf.txt'), entry('new/[id] é.txt', { untracked: true }), entry('img.bin', { untracked: true })]);
  assert.equal(r.git('status', '--porcelain'), before, 'real index must be untouched');
  r.applyToHead(patch);
  for (const [f, c] of Object.entries(files)) assert.deepEqual(r.read(f), c, f);
});

test('staged rename is exported as a rename', async (t) => {
  const r = makeRepo(t);
  r.git('mv', 'old name.txt', 'renamed.txt');
  const patch = await r.diff([entry(['renamed.txt', 'old name.txt'], { staged: true })]);
  assert.match(patch.toString(), /rename from old name\.txt\nrename to renamed\.txt/);
  r.applyToHead(patch);
  assert.ok(!fs.existsSync(path.join(r.root, 'old name.txt')));
});

test('untracked file in a repo without commits', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'export-diff-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'f.txt'), 'hi\n');
  assert.match((await createDiff({ gitPath: 'git', root, entries: [entry('f.txt', { untracked: true })] })).toString(), /\+hi/);
});

test('html is side by side, escaped and self-contained', async (t) => {
  const r = makeRepo(t);
  r.write('a.js', 'one\n<script>alert(1)</script>\nthree\n');
  const page = await renderHtml((await r.diff([entry('a.js')], { binary: false })).toString(), '<b>.js');
  assert.equal(page.match(/class="d2h-file-side-diff"/g).length, 2);
  assert.match(page, /<title>&lt;b&gt;\.js<\/title>/);
  assert.doesNotMatch(page, /<script/i);
  assert.doesNotMatch(page, /<link|url\(["']?https?:/i);
});

test('batches keep rename pairs together', () => {
  const entries = Array.from({ length: 500 }, (_, i) => entry([`new-${i}-${'x'.repeat(60)}`, `old-${i}`]));
  const batches = batchPaths(entries);
  assert.ok(batches.length > 1);
  assert.equal(batches.flat().length, 1000);
  for (const b of batches) assert.equal(b.length % 2, 0);
});
