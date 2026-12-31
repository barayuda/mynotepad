// Browser-only glue for mynotepad. The editor itself is Blood (app.wasm); this file does what
// Blood's zero-import wasm cannot: File System Access API, downloads, Tab indent, caret position.
// JS -> Blood: write JSON into the hidden #bw-inbox field and fire `input` (see Msg.Inbox).

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", "target", ".next", ".venv", "__pycache__", ".blood"]);
const MAX_FILE = 1024 * 1024; // 1 MB per file
const MAX_FILES = 2000;
const MAX_TOTAL = 20 * 1024 * 1024; // 20 MB per folder

const handles = new Map(); // path -> FileSystemFileHandle of the opened folder

function send(msg) {
  const inbox = document.getElementById("bw-inbox");
  if (!inbox) return;
  inbox.value = JSON.stringify({ t: "", name: "", line: 0, col: 0, files: [], ...msg });
  inbox.dispatchEvent(new Event("input", { bubbles: true }));
  inbox.value = "";
}

const note = (name) => send({ t: "note", name });
const editor = () => document.querySelector("textarea.code-input");

async function walk(dir, prefix, out, budget) {
  for await (const [name, h] of dir.entries()) {
    if (out.length >= MAX_FILES || budget.left <= 0) return;
    const path = prefix ? `${prefix}/${name}` : name;
    if (h.kind === "directory") {
      if (!SKIP_DIRS.has(name)) await walk(h, path, out, budget);
      continue;
    }
    const file = await h.getFile();
    if (file.size > MAX_FILE || file.size > budget.left) continue;
    const text = await file.text();
    if (text.slice(0, 8000).includes("\0")) continue; // binary
    budget.left -= file.size;
    handles.set(path, h);
    out.push({ path, text });
  }
}

async function openFolder() {
  if (!window.showDirectoryPicker) return note("Open Folder needs Chrome or Edge");
  let dir;
  try {
    dir = await window.showDirectoryPicker({ mode: "readwrite" });
  } catch {
    return; // user cancelled
  }
  if (dirty() && !confirm("Unsaved disk changes will be lost. Open another folder?")) return;
  handles.clear();
  const files = [];
  try {
    await walk(dir, "", files, { left: MAX_TOTAL });
  } catch (err) {
    return note(`Could not read folder: ${err.message}`);
  }
  send({ t: "folder", name: dir.name, files });
}

async function save() {
  const ed = editor();
  if (!ed) return;
  const path = ed.dataset.path;
  if (ed.dataset.disk !== "1") return note("Browser files save automatically. Use Download to export.");
  const h = handles.get(path);
  if (!h) return note(`No disk handle for ${path}; reopen the folder`);
  try {
    const w = await h.createWritable();
    await w.write(ed.value);
    await w.close();
    send({ t: "saved", name: path });
  } catch (err) {
    note(`Save failed: ${err.message}`);
  }
}

function download() {
  const ed = editor();
  if (!ed) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ed.value], { type: "text/plain;charset=utf-8" }));
  a.download = ed.dataset.path.split("/").pop();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const actions = { "open-folder": openFolder, save, download };
const run = (name) => actions[name]?.();
const dirty = () => !!document.querySelector("[data-dirty]");

// Clicks on Blood-rendered elements carrying data-js (palette items, "Open Folder…").
document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-js]");
  if (el) run(el.dataset.js);
});

document.addEventListener("keydown", (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.shiftKey && !e.altKey && (e.key === "s" || e.key === "S")) {
    e.preventDefault();
    return void save();
  }
  if (mod && !e.shiftKey && !e.altKey && (e.key === "o" || e.key === "O")) {
    e.preventDefault();
    return void openFolder();
  }
  // Enter on a JS-backed palette item: run it here (keeps the user gesture); Blood closes the palette.
  if (e.key === "Enter" && e.target.classList?.contains("pal-input")) {
    const item = document.querySelector(".pal-item.is-active[data-js]");
    if (item) run(item.dataset.js);
    return;
  }
  if (e.key === "Tab" && !mod && !e.altKey && e.target === editor()) {
    e.preventDefault();
    if (e.shiftKey) return; // shortcut: no outdent yet
    // execCommand keeps native undo and fires `input`, so Blood sees the edit.
    document.execCommand("insertText", false, "    ");
  }
}, true);

let lastCaret = "";
document.addEventListener("selectionchange", () => {
  const ed = editor();
  if (!ed || document.activeElement !== ed) return;
  const before = ed.value.slice(0, ed.selectionStart);
  const line = before.split("\n").length;
  const col = ed.selectionStart - before.lastIndexOf("\n");
  const key = `${ed.dataset.path}:${line}:${col}`;
  if (key === lastCaret) return;
  lastCaret = key;
  send({ t: "caret", line, col });
});

window.addEventListener("beforeunload", (e) => {
  if (dirty()) e.preventDefault();
});
