"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

let requests = [];
let response = {
  ok: true,
  status: 200,
  async json() {
    return {
      result: { bubbles: ["Ready."], actions: [], assumption: "" },
      provider: "groq",
      model: "openai/gpt-oss-120b",
    };
  },
};

const session = {
  access_token: "signed-user-jwt",
  user: { id: "u1", email: "owner@example.com", user_metadata: { name: "Owner" } },
};

const auth = {
  onAuthStateChange() {},
  async getSession() { return { data: { session }, error: null }; },
  async refreshSession() { return { data: { session }, error: null }; },
};

global.window = {
  LYFE_SUPABASE: {
    url: "https://project.supabase.co",
    anonKey: "sb_publishable_test_key_that_is_long_enough",
    aeroGatewayEnabled: true,
  },
  supabase: { createClient: () => ({ auth }) },
  dispatchEvent() {},
};
global.fetch = async (url, options) => {
  requests.push({ url, options });
  return response;
};
global.CustomEvent = function CustomEvent() {};
global.location = { search: "", hash: "", origin: "https://sonnesystems.com", pathname: "/lyfe/" };
global.history = { replaceState() {} };

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "cloud.js"), "utf8"), {
  filename: "cloud.js",
});

(async () => {
  const result = await window.LyfeCloud.invokeAero({ prompt: "Explain routing", date: "2026-08-21", kind: "general" });
  assert.equal(result.provider, "groq");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://project.supabase.co/functions/v1/aero-groq");
  assert.equal(requests[0].options.headers.authorization, "Bearer signed-user-jwt");
  assert.equal(requests[0].options.headers.apikey, window.LYFE_SUPABASE.anonKey);
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    prompt: "Explain routing",
    date: "2026-08-21",
    kind: "general",
  });

  response = {
    ok: false,
    status: 429,
    async json() { return { error: "provider_rate_limited" }; },
  };
  await assert.rejects(
    () => window.LyfeCloud.invokeAero({ prompt: "Again" }),
    (error) => error.status === 429 && error.code === "provider_rate_limited",
  );

  console.log("Lyfe cloud gateway checks passed");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

/* ---- joining two copies of the same workspace ---- */
{
  const { basis, merge } = window.LyfeLedger;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const base = {
    rev: 5, savedAt: 100, settings: { name: "A", theme: "light" }, game: { xp: 10, logins: ["2026-01-01"] },
    tasks: [{ id: "a", title: "A", createdAt: 1 }, { id: "b", title: "B", createdAt: 1 }, { id: "c", title: "C", createdAt: 1 }],
    notes: [{ id: "n", title: "N", body: "first", createdAt: 1, updatedAt: 1 }],
    chat: [{ id: "m1", ts: 1, text: "hi" }], threads: [], aero: { memories: [{ id: "k", claim: "x" }], episodes: [] },
  };
  const known = basis(base), ids = (d, k) => d[k].map((x) => x.id).join();

  // each side does something different: nothing is lost, deletions hold
  let mine = copy(base), theirs = copy(base);
  mine.tasks.splice(0, 1); mine.tasks.push({ id: "mine", title: "M", createdAt: 2 }); mine.settings.name = "Mine";
  theirs.tasks[1].title = "B2"; theirs.tasks.push({ id: "theirs", title: "T", createdAt: 2 }); theirs.settings.theme = "dark"; theirs.rev = 9;
  let out = merge(mine, theirs, known);
  assert.equal(ids(out, "tasks"), "b,c,theirs,mine");
  assert.equal(out.tasks[0].title, "B2");
  assert.deepEqual([out.settings.name, out.settings.theme, out.rev], ["Mine", "dark", 9]);

  // deleted on one side, edited on the other: the edit wins
  mine = copy(base); theirs = copy(base);
  mine.tasks = mine.tasks.filter((t) => t.id !== "a"); theirs.tasks[0].title = "A edited";
  assert.equal(merge(mine, theirs, known).tasks[0].title, "A edited");
  assert.equal(merge(theirs, mine, known).tasks.find((t) => t.id === "a").title, "A edited");

  // the same note rewritten twice: the newer text stays, the other is filed beside it
  mine = copy(base); theirs = copy(base);
  Object.assign(mine.notes[0], { body: "mine", updatedAt: 3 }); Object.assign(theirs.notes[0], { body: "theirs", updatedAt: 2 });
  out = merge(mine, theirs, known);
  assert.deepEqual(out.notes.map((n) => n.body), ["mine", "theirs"]);
  assert.match(out.notes[1].title, /other version/);
  // merging again changes nothing, so two devices settle on the same result
  assert.deepEqual(merge(out, copy(out), basis(out)).notes, out.notes);
  assert.equal(merge(merge(mine, theirs, known), merge(theirs, mine, known), null).notes.length, 2);

  // with no common record nothing is ever dropped
  mine = copy(base); theirs = copy(base); mine.tasks = [{ id: "z", title: "Z" }];
  assert.equal(ids(merge(mine, theirs, null), "tasks"), "a,b,c,z");
  // the database returns keys in another order; that is not a change
  theirs = JSON.parse(JSON.stringify(base), (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v);
  assert.deepEqual(basis(theirs), known);

  // 300 random edits on two devices: every item that either side added or edited survives
  let seed = 3;
  const any = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    mine = copy(base); theirs = copy(base);
    const must = new Set();
    for (const [side, tag] of [[mine, "m"], [theirs, "t"]]) for (let i = 0; i < 4; i++) {
      const act = any(3), t = side.tasks[any(side.tasks.length || 1)];
      if (act === 0 || !t) { const id = tag + round + i; side.tasks.push({ id, title: id, createdAt: 5 }); must.add(id); }
      else if (act === 1) { t.title += tag; t.updatedAt = 5 + i; must.add(t.id); }
      else { side.tasks = side.tasks.filter((x) => x !== t); if (!/^\w\d/.test(t.id)) must.delete(tag + t.id); else must.delete(t.id); }
    }
    const left = new Set(merge(mine, theirs, known).tasks.map((t) => t.id));
    for (const id of must) {
      const held = [mine, theirs].some((s) => s.tasks.some((t) => t.id === id && (t.createdAt === 5 || t.title.length > 1)));
      if (held) assert.ok(left.has(id), "lost " + id);
    }
  }
  console.log("Lyfe merge checks passed");
}
