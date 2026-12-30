# Export Diff

Adds **Export Changes** to the right-click menu in VS Code's Source Control view, for files, folders (tree view) and the Staged Changes / Changes headings.

- **.patch / .diff**: identical content, can be re-applied with `git apply`.
- **.html**: self-contained side-by-side page for reading.

Staged files export the staged version; files under Changes export the unstaged edits. Files with merge conflicts are not supported.

## Development

    npm install
    npm test
    npm run package
    code --install-extension export-diff.vsix --force

`test/vscode` is an integration test run with `--extensionTestsPath`. It expects a repo with a staged rename of `old.txt` to `new.txt`, an unstaged edit adding `edited`, and an untracked file containing `untracked`.
