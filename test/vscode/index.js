'use strict';
// Runs inside VS Code against real Git resource states. See README.
const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
  const { buildExport } = await vscode.extensions.getExtension('local.export-diff').activate();
  const git = await vscode.extensions.getExtension('vscode.git').activate();
  let repo;
  for (let i = 0; i < 100; i++) {
    repo = git.model.repositories[0];
    if (repo && repo.indexChanges.length && repo.workingTreeChanges.length >= 2) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(repo, 'repository opened');
  const commands = await vscode.commands.getCommands(true);
  for (const f of ['patch', 'diff', 'html']) assert.ok(commands.includes(`exportDiff.${f}`));

  const rename = await buildExport('patch', repo.indexChanges);
  assert.match(rename.content.toString(), /rename from old\.txt\nrename to new\.txt/);
  assert.equal(rename.name, 'new.txt.patch');

  const group = await buildExport('diff', [{ resourceStates: repo.workingTreeChanges }]);
  assert.match(group.content.toString(), /\+edited/);
  assert.match(group.content.toString(), /\+untracked/);
  assert.match(group.name, /-changes\.diff$/);

  const page = await buildExport('html', [repo.workingTreeChanges[0]]);
  assert.match(page.content.toString(), /d2h-file-side-diff/);
};
