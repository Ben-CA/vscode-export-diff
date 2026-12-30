# Export Diff

Export uncommitted Git changes straight from VS Code's Source Control view, as a patch you can re-apply or a side-by-side HTML page anyone can open in a browser.

![Right-clicking a changed file and choosing Export Changes](images/menu-file.png)

## Usage

1. Open the **Source Control** view.
2. Right-click a file, a multi-file selection, a folder (in tree view), or the **Staged Changes** / **Changes** heading.
3. Choose **Export Changes**, pick a format, and choose where to save.

![Exporting everything under Staged Changes](images/menu-staged.png)

When the export finishes, you can open the file or show it in its folder. The save dialog starts in the last folder you exported to, or Downloads the first time.

![Notification with Open and Show in Folder buttons](images/notification.png)

## Formats

| Format | Best for | Notes |
| --- | --- | --- |
| `.patch` | Re-applying changes with `git apply` | Includes binary files |
| `.diff` | Tools that expect a `.diff` extension | Same content as `.patch` |
| `.html` | Reading, reviewing and sharing | Does not include binary file contents; cannot be re-applied |

### Side-by-side HTML

The page is a single file with no scripts and no network requests, so it can be emailed or archived. It lists the changed files, highlights changes within lines, and follows the reader's light or dark preference.

![Side-by-side HTML export in light mode](images/html-light.png)

<details>
<summary>Dark mode</summary>

![Side-by-side HTML export in dark mode](images/html-dark.png)

</details>

### Patch

![Exported patch opened in VS Code](images/patch.png)

To apply a patch, run this from the root of the target repository:

    git apply --check weather-app-changes.patch
    git apply weather-app-changes.patch

The first command only checks that the patch applies cleanly.

## What gets exported

| You export from | Compared | Equivalent to |
| --- | --- | --- |
| **Staged Changes** | Last commit → staged version | `git diff --cached` |
| **Changes** | Staged version → file on disk | `git diff` |

- If a file has both staged and unstaged edits, each entry exports only its own part. A patch of the unstaged part builds on the staged part, so apply the staged one first.
- **Untracked files** are exported as new files.
- **Staged renames** are exported as renames, not as a delete and an add.
- **Unsaved edits** are not included, because Git reads files from disk. You get a warning if an exported file has any.

### Limitations

- Files with merge conflicts cannot be exported.
- One export covers one repository. In a multi-repository workspace, export each separately.
- HTML pages are decoded as UTF-8, so text in other encodings may display incorrectly. Patches keep the original bytes.

## How it works

1. **Collect.** VS Code passes the selected files, folder contents or group to the extension, which notes whether each file is staged, untracked or renamed.
2. **Diff.** The extension runs `git diff`, using the same Git executable as VS Code's built-in Git extension. It overrides settings such as `diff.noprefix`, `color.ui` and external diff tools, which could otherwise produce a patch that won't apply.
3. **Include untracked files.** `git diff` normally ignores these. The extension copies the Git index to a temporary folder, marks the files there with `git add --intent-to-add`, and diffs against the copy. Your real index and staged changes are not touched.
4. **Write.** Patches are saved exactly as Git produced them, preserving line endings and binary data. For HTML, [diff2html](https://github.com/rtfpessoa/diff2html) renders the diff and its styles are embedded in the page.

Everything runs locally, and the extension sends nothing over the network.

The code is split in two: [`src/export.js`](src/export.js) generates the diffs and HTML without depending on VS Code, and [`src/extension.js`](src/extension.js) handles menus, dialogs and notifications.

## Installation

Requires VS Code 1.90 or later, Git, and Node.js with npm to build. The extension is not on the Marketplace, so build and install it from source:

    git clone https://github.com/Ben-CA/vscode-export-diff.git
    cd vscode-export-diff
    npm install
    npm run package
    code --install-extension export-diff.vsix --force

Then reload VS Code.

## Development

    npm test

This runs the unit tests, which create temporary repositories and check that exported patches re-apply exactly.

`test/vscode` is an integration test run with `--extensionTestsPath`. It expects a repo with a staged rename of `old.txt` to `new.txt`, an unstaged edit adding `edited`, and an untracked file containing `untracked`.

## License

[MIT](LICENSE)
