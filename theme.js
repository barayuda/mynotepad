// Loaded as a blocking script in <head> so the first paint already uses the right theme.
// Sets <html data-theme> from localStorage "mynotepad:theme", or the OS light/dark setting.
(function () {
  var KEY = "mynotepad:theme";
  var THEMES = { "mn-dark": 1, "mn-light": 1, paper: 1, hc: 1, classic: 1 };
  var dark = window.matchMedia("(prefers-color-scheme: dark)");
  function stored() {
    try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; }
  }
  function apply(pref) {
    var id = THEMES[pref] ? pref : dark.matches ? "mn-dark" : "mn-light";
    document.documentElement.setAttribute("data-theme", id);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  }
  apply(stored());
  dark.addEventListener("change", function () { apply(stored()); });
  // Blood sets data-theme-pref (via Cmds.set_doc_attr) when a theme is picked in the palette.
  new MutationObserver(function () {
    var pref = document.documentElement.getAttribute("data-theme-pref");
    apply(pref === "system" ? "" : pref || stored());
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme-pref"] });
  // Another tab picked a theme.
  window.addEventListener("storage", function (e) { if (e.key === KEY) apply(e.newValue || ""); });
})();
