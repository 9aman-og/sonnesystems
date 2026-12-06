"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const { spikeStep, eosStep, spikeLength } = require("../lab/models");

function run(step, settings) {
  const rows = [];
  let row;
  while ((row = step(rows, settings))) rows.push(row);
  return rows;
}

test("spiking thresholds produce different exits for clear and ambiguous evidence", () => {
  const settings = { sample: "cat", threshold: 1, leak: .72, earlyExit: true };
  const cat = run(spikeStep, settings);
  assert.ok(cat.length < spikeLength);
  assert.equal(cat.at(-1).stoppedEarly, true);
  assert.ok(cat.at(-1).lead >= 2);

  const dog = run(spikeStep, { ...settings, sample: "dog" });
  assert.ok(dog.at(-1).lead <= -2);

  const ambiguous = run(spikeStep, { ...settings, sample: "mixed" });
  assert.equal(ambiguous.length, spikeLength);
  assert.equal(ambiguous.at(-1).lead, 0);

  const fullRun = run(spikeStep, { ...settings, earlyExit: false });
  assert.equal(fullRun.length, spikeLength);
  assert.deepEqual(fullRun.slice(0, cat.length).map(row => row.totals), cat.map(row => row.totals));
});

test("EOS rejects noise, reuses a stored regime, and commits only on fresh evidence", () => {
  const noise = run(eosStep, { sample: "noise", required: 3 });
  assert.ok(noise.some(row => row.action === "Discard"));
  assert.equal(noise.at(-1).receipt, null);
  assert.equal(noise.at(-1).active, .24);

  const recurrence = run(eosStep, { sample: "reuse", required: 3 });
  assert.ok(recurrence.some(row => row.action === "Reuse" && row.active === .62));
  assert.equal(recurrence.at(-1).receipt, null);

  const shift = run(eosStep, { sample: "shift", required: 3 });
  const proposal = shift.find(row => row.action === "Propose");
  const commit = shift.find(row => row.action === "Commit");
  assert.equal(proposal.trialPrediction, null);
  assert.deepEqual(proposal.candidate.confirmed, []);
  assert.equal(commit.prediction, .24);
  assert.equal(commit.trialPrediction, .83);
  assert.deepEqual(commit.receipt.confirmed, [5, 6, 7]);
  assert.equal(shift[commit.tick].prediction, .83);
  const slower = run(eosStep, { sample: "shift", required: 4 });
  assert.equal(slower.at(-1).receipt.acceptedAt, commit.tick + 1);
});

const appOrigin = "https://sonnesystems.test";

function shellHarness() {
  const stores = new Map();
  const cacheStorage = {
    keys: async () => [...stores.keys()],
    delete: async (key) => stores.delete(key),
    async open(key) {
      if (!stores.has(key)) stores.set(key, new Map());
      const cache = stores.get(key);
      return {
        async addAll(urls) {
          for (const url of urls) cache.set(url, fixture(new URL(url).pathname));
        },
        match: async (url) => cache.get(url),
        put: async (url, response) => cache.set(url, response),
      };
    },
  };
  let online = true;
  const statuses = new Map();
  const fixture = (value, status = 200) => ({
    ok: status === 200,
    type: "basic",
    status,
    value,
    clone() { return fixture(value, status); },
  });
  const get = (file) => readFileSync(path.join(__dirname, "..", file), "utf8");

  function createWorker(file) {
    const listeners = new Map();
    const scope = {
      location: new URL(file, appOrigin + "/"),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      addEventListener: (type, handler) => listeners.set(type, handler),
    };
    vm.runInNewContext(get("js/workspace-cache.js") + "\n" + get(file), {
      self: scope,
      importScripts: () => {},
      URL,
      caches: cacheStorage,
      Response,
      fetch: async (request) => {
        if (!online) throw new TypeError("Offline");
        const url = new URL(request.url);
        return fixture(url.pathname + url.search, statuses.get(url.pathname));
      },
    });
    return {
      async lifecycle(type) {
        let work;
        listeners.get(type)({ waitUntil: (promise) => { work = promise; } });
        await work;
      },
      request(route, mode = "navigate", method = "GET") {
        let work;
        listeners.get("fetch")({
          request: { url: new URL(route, appOrigin + "/").href, headers: new Headers(), method, mode },
          respondWith: (promise) => { work = promise; },
        });
        return work;
      },
    };
  }
  return { createWorker, cacheStorage, statuses, offline: () => { online = false; } };
}

test("offline navigation keeps Lyfe, Connect, privacy, and Aero distinct", async () => {
  const { createWorker, cacheStorage, statuses, offline } = shellHarness();
  const lyfe = createWorker("lyfe/sw.js");
  const aero = createWorker("altpsi/app/sw.js");

  for (const key of ["lyfe-aero-core-14-connect-17", "altpsi-aero-clean-room-3", "another-app"]) {
    await cacheStorage.open(key);
  }
  await lyfe.lifecycle("install");
  await lyfe.lifecycle("activate");
  assert.ok((await cacheStorage.keys()).includes("altpsi-aero-clean-room-3"));
  await aero.lifecycle("install");
  await aero.lifecycle("activate");
  assert.deepEqual((await cacheStorage.keys()).sort(), ["altpsi-aero-workspace-1", "another-app", "lyfe-workspace-1"]);

  const privacy = await lyfe.request("/lyfe/privacy.html?mode=guest");
  assert.equal(privacy.value, "/lyfe/privacy.html?mode=guest");
  statuses.set("/lyfe/connect.html", 503);
  assert.equal((await lyfe.request("/lyfe/connect.html")).status, 503);
  assert.equal(lyfe.request("/lyfe/api/private-data", "cors"), undefined);
  assert.equal(lyfe.request("/lyfe/", "navigate", "POST"), undefined);
  assert.equal(lyfe.request("https://example.test/app.js", "cors"), undefined);
  offline();

  assert.equal((await lyfe.request("/lyfe/?offline=1")).value, "/lyfe/index.html");
  assert.equal((await lyfe.request("/lyfe/connect.html?offline=1")).value, "/lyfe/connect.html");
  assert.equal((await lyfe.request("/lyfe/privacy.html")).value, "/lyfe/privacy.html?mode=guest");
  assert.equal((await aero.request("/altpsi/app/?offline=1")).value, "/altpsi/app/index.html");
  assert.equal((await aero.request("/altpsi/app/privacy.html")).value, "/altpsi/app/privacy.html");
});
