// Browser-only glue for mynotepad. The editor itself is Blood (app.wasm); this file does what
// Blood's zero-import wasm cannot: File System Access API, downloads, Tab indent, caret position,
// and inserting picked completions with native undo.
// JS -> Blood: write JSON into the hidden #bw-inbox field and fire `input` (see Msg.Inbox).

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", "target", ".next", ".venv", "__pycache__", ".blood"]);
const MAX_FILE = 1024 * 1024; // 1 MB per file
const MAX_FILES = 2000;
const MAX_TOTAL = 20 * 1024 * 1024; // 20 MB per folder

const STORE_KEY = "mynotepad:v1";
// path -> { handle, crlf, bom, modified } for the opened folder.
let handles = new Map();
const utf8 = new TextDecoder("utf-8", { fatal: true });

function send(msg) {
  const inbox = document.getElementById("bw-inbox");
  if (!inbox) return;
  inbox.value = JSON.stringify({ t: "", name: "", text: "", line: 0, col: 0, files: [], ...msg });
  inbox.dispatchEvent(new Event("input", { bubbles: true }));
  inbox.value = "";
}

const note = (name) => send({ t: "note", name });
const editor = () => document.querySelector("textarea.code-input");

async function walk(dir, prefix, out, map, st) {
  for await (const [name, h] of dir.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (h.kind === "directory") {
      if (!SKIP_DIRS.has(name)) await walk(h, path, out, map, st);
      continue;
    }
    if (out.length >= MAX_FILES) { st.skipped++; continue; }
    const file = await h.getFile();
    if (file.size > MAX_FILE || file.size > st.left) { st.skipped++; continue; }
    let text;
    try {
      text = utf8.decode(await file.arrayBuffer()); // throws on non-UTF-8 bytes
    } catch {
      st.skipped++;
      continue;
    }
    if (text.slice(0, 8000).includes("\0")) { st.skipped++; continue; } // binary
    const bom = text.startsWith("\uFEFF");
    if (bom) text = text.slice(1);
    const crlf = text.includes("\r\n");
    // A textarea only holds "\n"; remember the file's line ending and BOM for saving.
    if (crlf) text = text.replace(/\r\n/g, "\n");
    st.left -= file.size;
    map.set(path, { handle: h, crlf, bom, modified: file.lastModified });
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
  const files = [];
  const map = new Map();
  const st = { left: MAX_TOTAL, skipped: 0 };
  try {
    await walk(dir, "", files, map, st);
  } catch (err) {
    return note(`Could not read folder: ${err.message}`); // old folder and its handles stay usable
  }
  handles = map;
  send({ t: "folder", name: dir.name, files });
  if (st.skipped) note(`Opened ${dir.name}; skipped ${st.skipped} binary, non-UTF-8 or too large files`);
}

async function save() {
  const ed = editor();
  if (!ed) return;
  const path = ed.dataset.path;
  if (ed.dataset.disk !== "1") return note("Browser files save automatically. Use Download to export.");
  const entry = handles.get(path);
  if (!entry) return note(`No disk handle for ${path}; reopen the folder`);
  const text = ed.value; // what we write; Blood clears "dirty" only if it still matches
  try {
    const current = await entry.handle.getFile();
    if (current.lastModified > entry.modified &&
        !confirm(`${path} changed on disk after it was opened. Overwrite it?`)) return;
    let out = entry.crlf ? text.replace(/\n/g, "\r\n") : text;
    if (entry.bom) out = "\uFEFF" + out;
    const w = await entry.handle.createWritable();
    await w.write(out);
    await w.close();
    entry.modified = (await entry.handle.getFile()).lastModified;
    send({ t: "saved", name: path, text });
  } catch (err) {
    note(`Save failed: ${err.message}`);
  }
}

function del() {
  const ed = editor();
  if (!ed) return;
  if (ed.dataset.disk === "1") return note("Disk files are not deleted from here");
  if (confirm(`Delete ${ed.dataset.path}? This cannot be undone.`)) send({ t: "delete", name: ed.dataset.path });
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

const actions = { "open-folder": openFolder, save, download, delete: del };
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
  // Completion list open (Blood handles arrows and Escape): Tab or Enter accepts the active item.
  if ((e.key === "Tab" || e.key === "Enter") && !mod && !e.altKey && !e.shiftKey && !e.isComposing &&
      e.target === editor()) {
    const item = document.querySelector(".comp-item.is-active");
    // After a whole keyword such as `for`, Enter ends the line; Tab still accepts.
    if (item && !(e.key === "Enter" && item.closest(".comp[data-exact]"))) {
      e.preventDefault();
      e.stopPropagation();
      return accept(item);
    }
  }
  if (e.key === "Tab" && !mod && !e.altKey && e.target === editor()) {
    e.preventDefault();
    if (e.shiftKey) return; // shortcut: no outdent yet
    // execCommand keeps native undo and fires `input`, so Blood sees the edit.
    document.execCommand("insertText", false, "    ");
  }
}, true);

// Replaces the typed word with the item's text: "$0" marks the caret, new lines keep the indent.
function accept(item) {
  const ed = editor();
  const list = item.closest(".comp");
  if (!ed || !list) return;
  const end = ed.selectionStart;
  // Measure the word now: the list may lag behind fast typing by one caret report.
  const start = end - (ed.value.slice(0, end).match(/[A-Za-z0-9_]+$/) || [""])[0].length;
  const lineStart = ed.value.lastIndexOf("\n", start - 1) + 1;
  const indent = ed.value.slice(lineStart).match(/^[ \t]*/)[0];
  let text = item.dataset.insert.replace(/\n/g, "\n" + indent);
  const mark = text.indexOf("$0");
  text = text.replace("$0", "");
  ed.setSelectionRange(start, end);
  document.execCommand("insertText", false, text); // keeps native undo; fires `input` -> Blood
  if (mark >= 0) ed.setSelectionRange(start + mark, start + mark);
  typed = false; // the next caret report closes the list instead of reopening it
  lastCaret = "";
}

// Keep focus in the editor when clicking a suggestion.
document.addEventListener("mousedown", (e) => {
  const item = e.target.closest?.(".comp-item");
  if (!item || e.button !== 0) return;
  e.preventDefault();
  accept(item);
});

// Suggestions open after typing (and stay open on Backspace), never after plain caret moves.
let typed = false;
document.addEventListener("input", (e) => {
  if (e.target !== editor()) return;
  typed = e.inputType === "insertText" ||
    (e.inputType === "deleteContentBackward" && !!document.querySelector(".comp"));
}, true);

let lastCaret = "";
document.addEventListener("selectionchange", () => {
  const ed = editor();
  if (!ed || document.activeElement !== ed) return;
  const pos = ed.selectionStart;
  const before = ed.value.slice(0, pos);
  const line = before.split("\n").length;
  const col = pos - before.lastIndexOf("\n");
  // Only complete at the end of a word, with nothing selected.
  const wasTyped = typed;
  typed = false;
  const word = wasTyped && pos === ed.selectionEnd && !/[A-Za-z0-9_]/.test(ed.value[pos] || "")
    ? (before.match(/[A-Za-z0-9_]+$/) || [""])[0] : "";
  // Blood's re-render fires a second selectionchange at the same spot; it must not close the list.
  const key = `${ed.dataset.path}:${line}:${col}`;
  if (key === lastCaret && !wasTyped) return;
  lastCaret = key;
  send({ t: "caret", line, col, text: word });
});

// blood-web ignores localStorage errors; surface a full quota instead of claiming "Saved".
const setItem = Storage.prototype.setItem;
Storage.prototype.setItem = function (key, value) {
  try {
    return setItem.call(this, key, value);
  } catch (err) {
    if (key === STORE_KEY) note("Browser storage is full; changes are NOT saved. Download your files.");
    throw err;
  }
};

// Another tab writing the same key would overwrite this tab's files on its next save.
window.addEventListener("storage", (e) => {
  if (e.key === STORE_KEY) note("mynotepad is open in another tab; the last tab to save wins");
});

window.addEventListener("beforeunload", (e) => {
  if (dirty()) e.preventDefault();
});
