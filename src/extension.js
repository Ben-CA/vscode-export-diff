'use strict';
const vscode = require('vscode');
const os = require('node:os');
const path = require('node:path');
const { createDiff, renderHtml } = require('./export');

const LAST_FOLDER = 'lastFolder';
const FILTERS = {
  patch: { 'Patch file': ['patch'] },
  diff: { 'Diff file': ['diff'] },
  html: { 'HTML page': ['html'] },
};

// Values from the built-in Git extension's API (git.d.ts, enum Status).
const STATUS_INDEX_COPIED = 4;
const STATUS_UNTRACKED = 7;
const GROUP_INDEX = 1; // ResourceGroupType.Index

async function getGitApi() {
  const extension = vscode.extensions.getExtension('vscode.git');
  if (!extension) throw new Error('The built-in Git extension is not available.');
  const exports = extension.isActive ? extension.exports : await extension.activate();
  return exports.getAPI(1);
}

/** Files and folders arrive as resource states; a group header arrives as the group. */
function flattenArgs(args) {
  const states = args.flat().flatMap((a) => (a && a.resourceStates ? a.resourceStates : [a]));
  return [...new Set(states.filter((s) => s && s.resourceUri))];
}

async function buildExport(format, args) {
  const states = flattenArgs(args);
  if (!states.length) throw new Error('No changes selected.');

  const api = await getGitApi();
  const repo = api.getRepository(states[0].resourceUri);
  if (!repo) throw new Error('Could not find the Git repository for the selected file.');
  // Compare roots, not objects: the API returns a new wrapper on every call.
  const rootKey = repo.rootUri.toString();
  if (states.some((s) => api.getRepository(s.resourceUri)?.rootUri.toString() !== rootKey)) {
    throw new Error('The selected files belong to different repositories. Export them separately.');
  }

  const root = repo.rootUri.fsPath;
  const relative = (uri) => path.relative(root, uri.fsPath).split(path.sep).join('/');
  const entries = states.map((s) => {
    const paths = [relative(s.resourceUri)];
    // A rename needs both paths, or Git reports only the added half.
    if (s.original && s.type !== STATUS_INDEX_COPIED) {
      const original = relative(s.original);
      if (original !== paths[0]) paths.push(original);
    }
    return { paths, staged: s.resourceGroupType === GROUP_INDEX, untracked: s.type === STATUS_UNTRACKED };
  });

  const diff = await createDiff({ gitPath: api.git.path, root, entries, binary: format !== 'html' });
  if (!diff.length) throw new Error('There are no differences to export.');

  const label = entries.length === 1 ? path.posix.basename(entries[0].paths[0]) : `${path.basename(root)}-changes`;
  const content = format === 'html' ? Buffer.from(await renderHtml(diff.toString('utf8'), label), 'utf8') : diff;

  const workingFiles = new Set(
    states.filter((s) => s.resourceGroupType !== GROUP_INDEX).map((s) => s.resourceUri.toString()));
  const unsaved = vscode.workspace.textDocuments.some((d) => d.isDirty && workingFiles.has(d.uri.toString()));
  return { content, name: `${label}.${format}`, unsaved };
}

async function startFolder(context) {
  const last = context.globalState.get(LAST_FOLDER);
  for (const folder of [last, path.join(os.homedir(), 'Downloads')]) {
    if (!folder) continue;
    try {
      await vscode.workspace.fs.stat(vscode.Uri.file(folder));
      return folder;
    } catch { /* folder no longer exists; try the next one */ }
  }
  return os.homedir();
}

async function runExport(context, format, args) {
  try {
    const { content, name, unsaved } = await buildExport(format, args);
    const target = await vscode.window.showSaveDialog({
      title: 'Export Changes',
      saveLabel: 'Export',
      defaultUri: vscode.Uri.file(path.join(await startFolder(context), name)),
      filters: FILTERS[format],
    });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, content);
    await context.globalState.update(LAST_FOLDER, path.dirname(target.fsPath));

    const message = `Exported ${path.basename(target.fsPath)}.`;
    const choice = unsaved
      ? await vscode.window.showWarningMessage(`${message} Unsaved editor changes were not included.`, 'Open', 'Show in Folder')
      : await vscode.window.showInformationMessage(message, 'Open', 'Show in Folder');
    if (choice === 'Open') {
      if (format === 'html') await vscode.env.openExternal(target);
      else await vscode.window.showTextDocument(target);
    } else if (choice === 'Show in Folder') {
      await vscode.commands.executeCommand('revealFileInOS', target);
    }
  } catch (error) {
    vscode.window.showErrorMessage(`Export failed: ${error.message}`);
  }
}

function activate(context) {
  for (const format of Object.keys(FILTERS)) {
    context.subscriptions.push(
      vscode.commands.registerCommand(`exportDiff.${format}`, (...args) => runExport(context, format, args)));
  }
  return { buildExport }; // used by the integration test
}

module.exports = { activate };
