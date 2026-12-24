/* Runs before the first paint: sets light or dark, and keeps Lyfe installed for
   offline use. Kept out of index.html so the page needs no inline scripts. */
(function () {
  "use strict";
  var set = "system";
  try {
    var saved = JSON.parse(localStorage.getItem("lyfe.v1"));
    if (saved && saved.settings && saved.settings.theme) set = saved.settings.theme;
  } catch (e) { /* first visit, or storage is off */ }
  var hour = new Date().getHours(), dark = set === "dark" || set === "night"
    || set === "auto" && !(hour >= 7 && hour < 18)
    || set === "system" && matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  var bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.setAttribute("content", dark ? "#0b0c0d" : "#f5f5f2");

  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/lyfe/sw.js?v=lyfe-12").catch(function () { /* Lyfe still works online */ });
    });
  }
})();
