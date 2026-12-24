/* The installed app only works if the pages and the service worker name the same
   files. Run: node lyfe/tests/shell.test.js */
"use strict";
const assert = require("node:assert/strict");
const { readFileSync, existsSync } = require("node:fs");
const { join, posix } = require("node:path");
const root = join(__dirname, "../.."), read = f => readFileSync(join(root, f), "utf8");

const sw = read("lyfe/sw.js"), cached = new Map();
for (const list of ["NEEDED", "EXTRA"]) {
  const body = new RegExp("const " + list + " = \\[([\\s\\S]*?)\\];").exec(sw)[1];
  for (const [, url] of body.matchAll(/"([^"]+)"/g)) {
    const path = posix.join("/lyfe", url);
    assert.ok(existsSync(join(root, path.split("?")[0])), "sw.js lists a missing file: " + url);
    cached.set(path, list);
  }
}
const local = html => [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|svg|webp|woff2|webmanifest|png)(?:\?[^"]*)?)"/g)].map(m => m[1]).filter(u => !/^https?:/.test(u))
  .map(u => u.startsWith("/") ? u : posix.join("/lyfe", u));
for (const page of ["lyfe/index.html", "lyfe/people.html"]) for (const url of local(read(page))) {
  assert.ok(existsSync(join(root, url.split("?")[0])), page + " needs a missing file: " + url);
  assert.ok(cached.has(url), page + " needs " + url + " but sw.js does not keep it for offline use");
  if (/\.(?:js|css)\?/.test(url)) assert.equal(cached.get(url), "NEEDED", url + " belongs in NEEDED");
}
// Aero opened from Lyfe must be the same Aero as /aero/
const late = [.../const aeroFiles=\[([^\]]*)\]/.exec(read("lyfe/desk.js"))[1].matchAll(/'([^']+)'/g)].map(m => "/aero/" + m[1]);
const aero = local(read("aero/index.html"));
assert.deepEqual(aero.filter(u => u.startsWith("/aero/") && /\.(?:js|css)/.test(u) && !u.includes("workspace")).sort(), late.slice().sort(), "desk.js and aero/index.html load different Aero files");
for (const url of late) assert.ok(cached.has(url), "sw.js does not keep " + url);
for (const url of aero.filter(u => /^\/(?:lyfe|aero)\/.*\.(?:js|css)/.test(u))) assert.ok(cached.has(url), "aero/index.html asks for " + url + ", which differs from sw.js");
console.log("Pages, service worker and Aero agree on " + cached.size + " files");
