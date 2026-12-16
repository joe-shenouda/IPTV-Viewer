/* eslint-disable */
// Bilingual EN/NL helper injected into the app (see main.tsx).
(window as unknown as { APP_I18N?: Record<string, string> }).APP_I18N = {
 "Full Screen TV Viewer": "Volledige scherm tv-kijker",
 "Channels": "Kanalen",
 "Search channels (press /)": "Kanalen zoeken (druk op /)",
 "Favourites only": "Alleen favorieten",
 "Recently watched": "Onlangs bekeken",
 "Export favs": "Favorieten exporteren",
 "Import favs": "Favorieten importeren",
 "Clear recents": "Recente wissen",
 "Upload M3U": "M3U uploaden",
 "Install app": "App installeren",
 "Offline - cached shell": "Offline - gecachete app",
 "Movies": "Films",
 "Select a channel to start watching": "Kies een kanaal om te beginnen met kijken",
 "Pick a channel in the list on the left - playback starts when you click it.": "Kies een kanaal in de lijst links - het afspelen start zodra je erop klikt.",
 "Loading custom playlist...": "Aangepaste playlist laden...",
 "Pick a source above or upload an M3U file.": "Kies hierboven een bron of upload een M3U-bestand.",
 "No playlist loaded yet. Pick a source above or upload an M3U file.": "Nog geen playlist geladen. Kies hierboven een bron of upload een M3U-bestand.",
 "No channels match this filter.": "Geen kanalen voldoen aan dit filter.",
 "No recently watched channels yet - play a channel and it will appear here.": "Nog geen onlangs bekeken kanalen - speel een kanaal af en het verschijnt hier.",
 "TV guide": "Tv-gids",
 "Share channel": "Kanaal delen",
 "Link copied!": "Link gekopieerd!",
 "Loading...": "Laden...",
 "Load": "Laden",
 "Mute stream": "Stream dempen",
 "Unmute stream": "Stream dempen opheffen",
 "Full screen": "Volledig scherm",
 "Playlist source": "Playlistbron",
 "Search channels": "Kanalen zoeken"
};
(function () {
  "use strict";
  var dict = window.APP_I18N || {};
  var lang = "en";
  try { lang = localStorage.getItem("app-lang") || "en"; } catch (e) { lang = "en"; }
  if (lang !== "nl") lang = "en";
  var meta = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  function translateTextNode(node) {
    var current = node.nodeValue;
    var original = meta ? (meta.get(node) || current) : current;
    if (meta && !meta.has(node)) meta.set(node, current);
    var trimmed = String(original).trim();
    if (!trimmed) return;
    var out = original;
    if (lang === "nl" && Object.prototype.hasOwnProperty.call(dict, trimmed)) {
      var idx = original.indexOf(trimmed);
      out = original.slice(0, idx) + dict[trimmed] + original.slice(idx + trimmed.length);
    }
    if (node.nodeValue !== out) node.nodeValue = out;
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && /^(SCRIPT|STYLE|NOSCRIPT)$/.test(root.tagName)) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) translateTextNode(n);
    if (root.nodeType === 1) {
      var ph = root.getAttribute("placeholder");
      if (ph) {
        var key = root.getAttribute("data-i18n-ph") || ph;
        root.setAttribute("data-i18n-ph", key);
        var next = lang === "nl" && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
        if (root.placeholder !== next) root.placeholder = next;
      }
    }
  }

  function updateButton() {
    var btn = document.getElementById("lang-toggle");
    if (!btn) return;
    btn.textContent = lang === "nl" ? "EN" : "NL";
    btn.title = lang === "nl" ? "Switch to English" : "Schakel naar Nederlands";
    btn.setAttribute("aria-pressed", lang === "nl" ? "true" : "false");
  }

  function setLang(next) {
    lang = next === "nl" ? "nl" : "en";
    try { localStorage.setItem("app-lang", lang); } catch (e) { /* ignore */ }
    document.documentElement.lang = lang;
    updateButton();
    walk(document.body);
  }

  function addButton() {
    if (document.getElementById("lang-toggle")) return;
    var btn = document.createElement("button");
    btn.id = "lang-toggle";
    btn.type = "button";
    btn.setAttribute("aria-label", "Switch language / Wissel taal");
    btn.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:9999;padding:8px 12px;border-radius:999px;border:1px solid rgba(148,178,255,.4);background:#0f172a;color:#eef3ff;font:600 12px system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.35)";
    btn.addEventListener("click", function () { setLang(lang === "nl" ? "en" : "nl"); });
    document.body.appendChild(btn);
    updateButton();
  }

  function start() {
    addButton();
    document.documentElement.lang = lang;
    if (lang === "nl") walk(document.body);
    if (typeof MutationObserver !== "undefined") {
      var obs = new MutationObserver(function (muts) {
        if (lang !== "nl") return;
        muts.forEach(function (m) {
          if (m.type === "characterData") translateTextNode(m.target);
          m.addedNodes.forEach(function (n) { walk(n); });
        });
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
