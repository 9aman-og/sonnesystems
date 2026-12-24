/* ============================================================
   Lyfe - cloud sync + auth (Supabase).  OPTIONAL layer.

   If supabase-config.js is empty, this module reports itself as
   "unconfigured" and the app runs local-only guest mode, exactly
   as before. Nothing here can break the offline app: every network
   path fails soft back to local.

   When configured, it adds email sign-in and per-user cloud sync. Google and
   Gmail are exposed only when the deployment explicitly enables that provider.
   Security is enforced server-side by Postgres row-level security
   (see schema.sql). The anon key is public by design.

   Public surface (window.LyfeCloud):
     .configured                      bool
     .user                            {id,email,name} | null
     await .init()  -> "cloud" | "gate" | "unconfigured"
     await .signInGoogle()
     await .signInEmail(email)
     await .verifyEmailOtp(email, token)
     await .signOut()
     await .pull()  -> {data,rev} | null
     await .swap(data, rev, expected) -> true | false
     .subscribe(onRemote)             onRemote({data,rev})
     await .pullConnect()             -> {data,rev} | null
     await .invokeAero({prompt,date,kind})
   ============================================================ */

/* Joins two copies of the same workspace without losing either side.
   `basis` is a small record of what both sides last agreed on: a fingerprint
   for each item. With it, an item that only one side touched follows that side,
   deletions included. Without it nothing is ever deleted. Checked by cloud.test.js. */
(function () {
  "use strict";
  var LISTS = ["tasks", "projects", "goals", "education", "worklog", "notes", "docs", "saved", "chat"];
  var AERO_LISTS = ["memories", "episodes"];

  // the order of keys does not count: the database returns them in its own order
  function plain(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value === undefined ? null : value);
    if (Array.isArray(value)) return "[" + value.map(plain).join(",") + "]";
    return "{" + Object.keys(value).sort().filter(function (k) { return value[k] !== undefined; })
      .map(function (k) { return JSON.stringify(k) + ":" + plain(value[k]); }).join(",") + "}";
  }
  function print(value) {
    var s = plain(value), a = 0xdeadbeef, b = 0x41c6ce57;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  function list(value) { return Array.isArray(value) ? value : []; }
  function threadId(thread) { return thread && thread[0] && (thread[0].id || String(thread[0].ts || "")) || print(thread); }
  function prints(items, idOf) {
    var out = {};
    list(items).forEach(function (item) { if (item) out[idOf ? idOf(item) : item.id] = print(item); });
    return out;
  }

  function basis(data) {
    var out = { lists: {}, aero: {}, settings: {}, threads: prints(data.threads, threadId) };
    LISTS.forEach(function (k) { out.lists[k] = prints(data[k]); });
    AERO_LISTS.forEach(function (k) { out.aero[k] = prints(data.aero && data.aero[k]); });
    Object.keys(data.settings || {}).forEach(function (k) { out.settings[k] = print(data.settings[k]); });
    return out;
  }

  function stamp(item) { return Math.max(Number(item.updatedAt) || 0, Number(item.completedAt) || 0, Number(item.savedAt) || 0, Number(item.createdAt) || 0, Number(item.ts) || 0); }

  function joinList(mine, theirs, known, idOf, settle) {
    var id = idOf || function (item) { return item.id; };
    var ours = new Map(list(mine).map(function (x) { return [id(x), x]; }));
    var out = [], seen = new Set();
    list(theirs).forEach(function (t) {
      var key = id(t), m = ours.get(key), was = known && known[key], extra;
      if (seen.has(key)) return;
      seen.add(key);
      if (!m) {
        // gone here: a deletion counts only if the other side left the item alone
        if (!was || was !== print(t)) out.push(t);
        return;
      }
      var mp = print(m), tp = print(t);
      if (mp === tp || tp === was) out.push(m);
      else if (mp === was) out.push(t);
      else {
        out.push(stamp(m) >= stamp(t) ? m : t);
        extra = settle && settle(stamp(m) >= stamp(t) ? m : t, stamp(m) >= stamp(t) ? t : m);
        if (extra) out.push(extra);
      }
    });
    var before = [];
    ours.forEach(function (m, key) {
      if (seen.has(key)) return;
      var was = known && known[key];
      if (was && was === print(m)) return;       // deleted on the other side, untouched here
      before.push(m);
    });
    return { items: out, own: before };
  }

  /* Two people, or two devices, rewrote the same note. Keep the newer text and
     file the other one next to it, so no words are lost. */
  function keepBoth(kept, other) {
    var a = String(kept.body || ""), b = String(other.body || "");
    if (!b.trim() || a.indexOf(b.trim()) >= 0) return null;
    var copy = Object.assign({}, other);
    copy.id = other.id + "~" + print(b);
    copy.title = (String(other.title || "").trim() || "Untitled") + " (other version)";
    copy.pinned = false;
    return copy;
  }

  function merge(mine, theirs, known) {
    known = known && known.lists ? known : null;
    var newer = (mine.savedAt || 0) >= (theirs.savedAt || 0) ? mine : theirs;
    var out = Object.assign({}, theirs, mine);
    LISTS.forEach(function (k) {
      var pad = k === "notes" || k === "docs";
      var joined = joinList(mine[k], theirs[k], known && known.lists[k], null, pad ? keepBoth : null);
      out[k] = pad || k === "saved" ? joined.own.concat(joined.items) : joined.items.concat(joined.own);
    });
    out.chat.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    var talks = joinList(mine.threads, theirs.threads, known && known.threads, threadId);
    out.threads = talks.own.concat(talks.items);
    out.settings = Object.assign({}, theirs.settings, mine.settings);
    Object.keys(out.settings).forEach(function (k) {
      var m = mine.settings && mine.settings[k], t = theirs.settings && theirs.settings[k], was = known && known.settings[k];
      var pick = m === undefined ? t : t === undefined ? m
        : was && print(m) === was ? t : was && print(t) === was ? m : (newer.settings || {})[k];
      out.settings[k] = pick === undefined ? m : pick;
    });
    var g = mine.game || {}, h = theirs.game || {};
    out.game = Object.assign({}, h, g, String(h.lastActiveDay || "") > String(g.lastActiveDay || "") ? { streak: h.streak, lastActiveDay: h.lastActiveDay } : {}, {
      xp: Math.max(Number(g.xp) || 0, Number(h.xp) || 0),
      bestStreak: Math.max(Number(g.bestStreak) || 0, Number(h.bestStreak) || 0),
      logins: Array.from(new Set(list(h.logins).concat(list(g.logins)))).sort().slice(-66),
    });
    if (mine.aero && theirs.aero) {
      out.aero = Object.assign({}, theirs.aero, { lastContext: mine.aero.lastContext });
      AERO_LISTS.forEach(function (k) {
        var joined = joinList(mine.aero[k], theirs.aero[k], known && known.aero[k]);
        out.aero[k] = joined.items.concat(joined.own);
      });
    }
    out.rev = Math.max(Number(mine.rev) || 0, Number(theirs.rev) || 0);
    out.savedAt = Math.max(Number(mine.savedAt) || 0, Number(theirs.savedAt) || 0);
    return out;
  }

  window.LyfeLedger = { basis: basis, merge: merge, print: print };
})();

(function () {
  "use strict";

  var CFG = window.LYFE_SUPABASE || {};
  var SB_URL = String(CFG.url || "").trim();
  var SB_ANON = String(CFG.anonKey || "").trim();
  var configured = /^https:\/\/.+\.supabase\.co\/?$/.test(SB_URL) && SB_ANON.length > 20;
  var googleEnabled = CFG.googleEnabled === true;
  var aeroGatewayEnabled = CFG.aeroGatewayEnabled === true;
  var providerSettingsChecked = false;

  // Exact pin keeps an upstream release from changing the app between deploys.
  var SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.110.2";
  var TABLE = "lyfe_states";
  var CONNECT_TABLE = "lyfe_connect_states";

  var sb = null;        // supabase client (created lazily)
  var current = null;   // { id, email, name }
  var googleProviderToken = ""; // memory-only: never copied into Lyfe data
  var lastAuthError = "";
  var authListenerAttached = false;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = resolve;
      s.onerror = function () { reject(new Error("supabase sdk failed to load")); };
      document.head.appendChild(s);
    });
  }

  async function ensureClient() {
    if (sb) return sb;
    if (!(window.supabase && window.supabase.createClient)) {
      await loadScript(SDK_URL);
    }
    sb = window.supabase.createClient(SB_URL, SB_ANON, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    if (!authListenerAttached) {
      authListenerAttached = true;
      sb.auth.onAuthStateChange(function (event, session) {
        current = userFrom(session);
        googleProviderToken = String(session && session.provider_token || "");
        if (session) {
          lastAuthError = "";
          cleanUrl();
        }
        try {
          window.dispatchEvent(new CustomEvent("lyfe:authchange", {
            detail: { event: event, user: current }
          }));
        } catch (e) { /* older browsers can continue without the event */ }
      });
    }
    return sb;
  }

  async function refreshProviderSettings() {
    if (!configured || providerSettingsChecked) return googleEnabled;
    providerSettingsChecked = true;
    try {
      var response = await fetch(SB_URL.replace(/\/$/, "") + "/auth/v1/settings", {
        headers: { apikey: SB_ANON }
      });
      if (!response.ok) return googleEnabled;
      var settings = await response.json();
      googleEnabled = !!(settings && settings.external && settings.external.google);
    } catch (e) { /* configuration fallback remains available */ }
    return googleEnabled;
  }

  function userFrom(session) {
    if (!session || !session.user) return null;
    var u = session.user;
    var meta = u.user_metadata || {};
    return {
      id: u.id,
      email: u.email || "",
      name: meta.full_name || meta.name || (u.email || "").split("@")[0] || "you"
    };
  }

  function sanitize(data) {
    // strip device-only secrets so they never leave the machine
    var clone;
    try { clone = JSON.parse(JSON.stringify(data)); } catch (e) { return data; }
    if (clone && clone.settings) clone.settings.apiKey = "";
    return clone;
  }

  function cleanUrl() {
    // After Google returns, drop callback credentials or errors from the bar.
    if (/([?&#])(code|access_token|refresh_token|error|error_code|error_description)=/.test(location.search + location.hash)) {
      try { history.replaceState(null, "", location.origin + location.pathname); } catch (e) {}
    }
  }

  function readAuthError() {
    try {
      var query = new URLSearchParams(location.search);
      var hash = new URLSearchParams(location.hash.replace(/^#/, ""));
      var message = query.get("error_description") || hash.get("error_description") ||
        query.get("error") || hash.get("error") || "";
      if (message) {
        lastAuthError = String(message).replace(/\+/g, " ").slice(0, 240);
        cleanUrl();
      }
    } catch (e) { /* malformed callback URLs fail back to the sign-in gate */ }
  }

  function cloudError(message, status, code) {
    var error = new Error(message);
    error.status = Number(status || 0);
    error.code = String(code || "cloud_error");
    return error;
  }

  async function currentAccessToken() {
    await ensureClient();
    var result = await sb.auth.getSession();
    if (result && result.error) throw result.error;
    var session = result && result.data ? result.data.session : null;
    return session && session.access_token ? session.access_token : "";
  }

  async function callAeroGateway(payload, retry) {
    var token = await currentAccessToken();
    if (!token) throw cloudError("Sign in before using the cloud-safe model.", 401, "sign_in_required");
    var response = await fetch(SB_URL.replace(/\/$/, "") + "/functions/v1/aero-groq", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        apikey: SB_ANON,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload || {}),
    });
    if (response.status === 401 && retry !== false) {
      var refreshed = await sb.auth.refreshSession();
      if (!(refreshed && refreshed.error)) return callAeroGateway(payload, false);
    }
    var body = {};
    try { body = await response.json(); } catch (e) { /* a shaped error follows */ }
    if (!response.ok) {
      var code = String(body && body.error || "gateway_unavailable");
      var messages = {
        sign_in_required: "Sign in before using the cloud-safe model.",
        not_allowed: "This Aero gateway is private to its approved account.",
        provider_not_configured: "The Groq route is not configured yet.",
        provider_rate_limited: "The free Groq route is busy. Try again shortly.",
        rate_limited: "Aero is sending too quickly. Try again in a minute.",
      };
      throw cloudError(messages[code] || "The cloud-safe model is unavailable.", response.status, code);
    }
    if (!(body && body.result)) throw cloudError("The cloud-safe model returned an incomplete response.", 502, "invalid_response");
    return body;
  }

  var LyfeCloud = {
    configured: configured,
    get googleEnabled() { return googleEnabled; },
    get aeroGatewayEnabled() { return aeroGatewayEnabled; },
    get user() { return current; },
    get lastError() { return lastAuthError; },

    /* Resolve auth on boot. Never throws.
       "cloud"        - a session exists, caller should sync + run
       "gate"         - configured but signed out, caller shows login screen
       "unconfigured" - no backend set up (or unreachable), run guest as today */
    async init() {
      if (!configured) return "unconfigured";
      try {
        readAuthError();
        await refreshProviderSettings();
        await ensureClient();
        var res = await sb.auth.getSession();
        if (res && res.error) throw res.error;
        var session = res && res.data ? res.data.session : null;
        if (session) {
          current = userFrom(session);
          googleProviderToken = String(session.provider_token || "");
          cleanUrl();
          return "cloud";
        }
        return "gate";
      } catch (e) {
        return "unconfigured"; // backend down: still open the app
      }
    },

    async signInGoogle() {
      lastAuthError = "";
      await refreshProviderSettings();
      if (!googleEnabled) throw new Error("Google sign-in is not ready on this deployment yet.");
      await ensureClient();
      var result = await sb.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: location.origin + location.pathname.replace(/index\.html$/, "") }
      });
      if (result && result.error) throw result.error;
      return result;
    },

    async connectGmail() {
      lastAuthError = "";
      await refreshProviderSettings();
      if (!googleEnabled) throw new Error("Gmail connection is not ready on this deployment yet.");
      await ensureClient();
      var result = await sb.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: location.origin + location.pathname,
          scopes: "openid email profile https://www.googleapis.com/auth/gmail.readonly",
          queryParams: { access_type: "offline", prompt: "consent" }
        }
      });
      if (result && result.error) throw result.error;
      return result;
    },

    get gmailToken() { return googleProviderToken; },

    async invokeAero(payload) {
      if (!configured || !aeroGatewayEnabled) throw cloudError("The Groq route is not enabled on this deployment.", 503, "gateway_disabled");
      return callAeroGateway(payload, true);
    },

    async signInEmail(email) {
      lastAuthError = "";
      await ensureClient();
      var cleanEmail = String(email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error("Enter a valid email address");
      var result = await sb.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: location.origin + location.pathname
        }
      });
      if (result && result.error) throw result.error;
      return result;
    },

    async verifyEmailOtp(email, token) {
      lastAuthError = "";
      await ensureClient();
      var cleanEmail = String(email || "").trim().toLowerCase();
      var cleanToken = String(token || "").replace(/\D/g, "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error("Enter the email address that received the code");
      if (!/^\d{6}$/.test(cleanToken)) throw new Error("Enter the six-digit code");
      var result = await sb.auth.verifyOtp({ email: cleanEmail, token: cleanToken, type: "email" });
      if (result && result.error) throw result.error;
      var session = result && result.data ? result.data.session : null;
      current = userFrom(session);
      googleProviderToken = String(session && session.provider_token || "");
      return result;
    },

    async signOut() {
      try { if (sb) await sb.auth.signOut(); } catch (e) {}
      current = null;
      googleProviderToken = "";
    },

    async pull() {
      if (!sb || !current) return null;
      var r = await sb.from(TABLE).select("data, rev").eq("user_id", current.id).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return null;
      return { data: r.data.data, rev: r.data.rev || 0 };
    },

    /* Write only if the account still holds revision `expected`; null means the
       account has no saved workspace yet. False means another device got there
       first: pull, merge, try again. A stale device can no longer overwrite. */
    async swap(data, rev, expected) {
      if (!sb || !current) throw cloudError("Not signed in", 401, "signed_out");
      var row = { user_id: current.id, data: sanitize(data), rev: rev, updated_at: new Date().toISOString() };
      if (expected == null) {
        var added = await sb.from(TABLE).insert(row);
        if (added.error && String(added.error.code) === "23505") return false;
        if (added.error) throw added.error;
        return true;
      }
      var r = await sb.from(TABLE).update({ data: row.data, rev: row.rev, updated_at: row.updated_at })
        .eq("user_id", current.id).eq("rev", expected).select("rev");
      if (r.error) throw r.error;
      return !!(r.data && r.data.length);
    },

    subscribe: function (onRemote) {
      if (!sb || !current) return;
      try {
        sb.channel("lyfe-" + current.id)
          .on("postgres_changes",
            { event: "*", schema: "public", table: TABLE, filter: "user_id=eq." + current.id },
            function (payload) {
              var n = payload && payload.new;
              if (n && typeof n.rev === "number") onRemote({ data: n.data, rev: n.rev });
            })
          .subscribe();
      } catch (e) { /* realtime is a bonus, never a blocker */ }
    },

    async publicPosts() {
      const client = await ensureClient();
      return client.rpc("lyfe_public_posts");
    },
    async postPublic(wire) {
      if (!sb || !current || !CFG.publicFeedEnabled) throw Error("Sign in to publish");
      return sb.from("lyfe_network_posts").insert({wire});
    },
    async takeDown(id) {
      if (!sb || !current || !CFG.publicFeedEnabled) throw Error("Sign in to remove a post");
      return sb.from("lyfe_network_posts").delete().eq("id", id);
    },

    async pullConnect() {
      if (!sb || !current) return null;
      var r = await sb.from(CONNECT_TABLE).select("data, rev").eq("user_id", current.id).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return null;
      return { data: r.data.data, rev: r.data.rev || 0 };
    }
  };

  window.LyfeCloud = LyfeCloud;
})();
