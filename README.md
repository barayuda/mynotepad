# mynotepad

A small VS Code-style editor for the browser. The editor is written in [Blood](https://blood-lang.org/) with [blood-web](https://github.com/anomalyco/blood-web) and compiled to WebAssembly. Live at https://mynotepad.barayuda.web.id.

- Explorer with folders, tabs, syntax highlighting, line numbers
- Command palette (`Cmd/Ctrl+Shift+P`), go to file (`Cmd/Ctrl+P`), toggle sidebar (`Cmd/Ctrl+B`)
- Color themes: mynotepad Dark, mynotepad Light, Paper, High Contrast, Classic Dark. The default follows the OS light/dark setting (palette: "Preferences: Color Theme")
- Suggestions while typing code: snippets (e.g. `iferr`, `forr` in Go), language keywords and words from open tabs. Arrows to move, Tab/Enter or click to accept, Escape to close. Off for Plain Text and Markdown
- Files you create are saved in the browser (localStorage, about 5 MB)
- **Open Folder…** edits files on disk (`Cmd/Ctrl+S` saves). Needs Chrome or Edge (File System Access API)

## Build

Needs Blood 0.0.28, Clang 16+ and `wasm-ld` (macOS: `brew install llvm lld`).

```sh
export PATH="$HOME/.blood/bin:/opt/homebrew/opt/llvm/bin:/opt/homebrew/opt/lld/bin:$PATH"
./scripts/build.sh                               # check, lint, test, build -> dist/
python3 -m http.server 8787 --directory dist     # open http://127.0.0.1:8787
```

## Layout

| Path | What |
|---|---|
| `model.blood` | State, tabs, explorer tree, browser persistence |
| `palette.blood` | Commands, fuzzy ranking, language detection |
| `completion.blood` | Suggestions while typing: keywords and snippets per language, words from open tabs |
| `draw.blood` | The view (activity bar, explorer, tabs, editor, status bar, palette) |
| `app.blood` | Messages, update logic, shortcuts, wasm export `bw_call` |
| `app_tests.blood` | Blood tests (`blood test`) |
| `web/` | `index.html`, `style.css` (theme tokens per `[data-theme]`), `theme.js` (applies the theme before first paint), `logo.svg`, `favicon.svg`, `_headers`, `netlify.toml` (for the deploy branch), `fs.js` (disk access, downloads, Tab key, caret, inserting picked suggestions) and the vendored blood-web runtime in `web/bw/` (commit `423c15a8`) |

The editor is a transparent `<textarea>` under a highlighted `<pre>`. `fs.js` talks to Blood by writing JSON into the hidden `#bw-inbox` field (see `Msg.Inbox`).

## Deploy

Netlify cannot build Blood, so GitHub Actions does it (`.github/workflows/deploy.yml`):

- Pull requests: check, lint, test and build only.
- `main`: same, then `scripts/publish.sh` commits `dist/` to the `deploy` branch.

In Netlify: **Add new project → Import from Git → barayuda/mynotepad**, branch `deploy`. The `netlify.toml` on that branch sets publish to `.` with no build, and `_headers` sets the CSP. Then add the custom domain `mynotepad.barayuda.web.id`.
