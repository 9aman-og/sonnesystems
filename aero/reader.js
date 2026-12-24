/* Aero's request and notes reader. Loaded only when Aero is used.
   Built from the scored engine aero-core.js (sha256 82bc77915906115b...) by build_reader.py, with these corrections:
     - a time such as 5:30 after a day was cut at its colon, in two places
     - the warm-up call is made by aero/engine.js instead
   It proposes and never writes. Its AeroCore is private here: Lyfe keeps its own lyfe/aero-core.js. */
(function (page) {
if (page.AeroReader) return;
var window = {};
/* ============================================================
   Aero Core v0.2
   Clean-room, local-first product intelligence for Lyfe.

   Part 1 is the original core: context, memory, routing and the action check.
   Part 2 reads a request and proposes changes: AeroCore.interpret().
   Part 3 reads meeting notes and lists promises: AeroCore.findPromises().

   A small auditable layer for bounded context, typed user-controlled memory,
   action validation, and communication-compression evaluation.
   ============================================================ */
(function () {
  "use strict";

  var VERSION = "aero-core-v0.2";
  var MEMORY_TYPES = ["episodic", "semantic", "project", "procedural"];
  var ACTION_TYPES = [
    "add_task", "complete_task", "add_note", "add_doc", "log_work",
    "add_goal", "add_education", "add_project", "memory_upsert", "memory_forget"
  ];
  // Changes to things that already exist. The model schema at the end of this part does
  // not offer them, so a connected model cannot propose one before the app can apply it.
  var CHANGE_TYPES = ["update_task", "reopen_task", "remove_task", "update_note"];
  var REPEAT = /^FREQ=(?:DAILY|WEEKLY|MONTHLY|YEARLY)(?:;(?:INTERVAL=\d{1,3}|COUNT=\d{1,3}|UNTIL=\d{8}|BYMONTHDAY=-?\d{1,2}|BYDAY=(?:-?\d)?[A-Z]{2}(?:,[A-Z]{2})*))*$/;
  var DAY = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

  function id(prefix) {
    try { return prefix + "_" + crypto.randomUUID(); }
    catch (error) { return prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  }

  function text(value, max) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max || 500);
  }

  function list(value) { return Array.isArray(value) ? value : []; }

  function freshState() {
    return {
      version: 1,
      memories: [],
      episodes: [],
      lastContext: null,
      createdAt: Date.now(),
    };
  }

  function normalize(raw) {
    var base = freshState();
    if (!raw || typeof raw !== "object") return base;
    base.memories = list(raw.memories).filter(function (memory) {
      return memory && typeof memory === "object" && text(memory.claim, 800);
    }).slice(-300).map(function (memory) {
      return {
        id: text(memory.id, 100) || id("mem"),
        type: MEMORY_TYPES.indexOf(memory.type) >= 0 ? memory.type : "semantic",
        scope: text(memory.scope, 100) || "global",
        claim: text(memory.claim, 800),
        sourceMode: memory.sourceMode === "inferred" ? "inferred" : "explicit",
        status: ["candidate", "provisional", "active", "disputed"].indexOf(memory.status) >= 0 ? memory.status : "active",
        confidence: Math.max(0, Math.min(1, Number(memory.confidence == null ? 1 : memory.confidence))),
        evidence: list(memory.evidence).map(function (item) { return text(item, 120); }).filter(Boolean).slice(-12),
        patternKey: text(memory.patternKey, 240),
        successCount: Math.max(0, Number(memory.successCount) || 0),
        failureCount: Math.max(0, Number(memory.failureCount) || 0),
        distinctDays: list(memory.distinctDays).map(function (day) { return text(day, 10); }).filter(Boolean).slice(-30),
        lastUsed: Number(memory.lastUsed) || 0,
        lastConfirmed: Number(memory.lastConfirmed) || 0,
        contradictions: list(memory.contradictions).map(function (item) { return text(item, 160); }).filter(Boolean).slice(-12),
        episodeOutcomes: list(memory.episodeOutcomes).filter(function (item) {
          return item && typeof item === "object" && text(item.id, 100);
        }).slice(-50).map(function (item) {
          return {
            id: text(item.id, 100),
            polarity: item.polarity === "negative" ? "negative" : "positive",
            outcome: text(item.outcome, 30),
          };
        }),
        wasPromoted: memory.wasPromoted === true,
        createdAt: Number(memory.createdAt) || Date.now(),
        updatedAt: Number(memory.updatedAt) || Number(memory.createdAt) || Date.now(),
      };
    });
    base.episodes = list(raw.episodes).filter(function (episode) {
      return episode && typeof episode === "object" && text(episode.signal, 2000);
    }).slice(-500).map(function (episode) {
      return Object.assign({}, episode, {
        id: text(episode.id, 100) || id("ep"),
        signal: text(episode.signal, 2000),
        surface: text(episode.surface, 50) || "aero",
        family: text(episode.family, 50) || "general",
        wordCount: Math.max(1, Number(episode.wordCount) || 1),
        coldBaseline: Math.max(1, Number(episode.coldBaseline) || Number(episode.wordCount) || 1),
        createdAt: Number(episode.createdAt) || Date.now(),
      });
    });
    base.lastContext = raw.lastContext && typeof raw.lastContext === "object" ? raw.lastContext : null;
    base.createdAt = Number(raw.createdAt) || Date.now();
    return base;
  }

  function activeItems(items, limit, titleKey, detailKey) {
    return list(items).slice(0, limit).map(function (item) {
      return {
        id: text(item.id, 100),
        title: text(item[titleKey] || item.title || item.name, 180),
        detail: text(detailKey ? item[detailKey] : "", 260),
      };
    }).filter(function (item) { return item.title; });
  }

  function addSource(sources, enabled, idValue, label, detail, items, privacy) {
    if (!enabled) return;
    sources.push({
      id: idValue,
      label: label,
      detail: text(detail, 260),
      items: list(items).slice(0, 12),
      privacy: privacy || "private",
    });
  }

  function contextPack(input) {
    input = input || {};
    var lyfe = input.lyfe || {};
    var settings = lyfe.settings || {};
    var sourcePolicy = input.sourcePolicy || {};
    var surface = text(input.surface, 50) || "aero";
    var today = new Date().toISOString().slice(0, 10);
    var openTasks = list(lyfe.tasks).filter(function (task) { return task.status !== "done"; });
    var overdue = openTasks.filter(function (task) { return task.due && task.due < today; });
    var dueToday = openTasks.filter(function (task) { return task.due === today; });
    var activeProjects = list(lyfe.projects).filter(function (project) { return project.status === "active"; });
    var sources = [];

    addSource(sources, sourcePolicy.today !== false, "today", "Today",
      openTasks.length + " open · " + dueToday.length + " due today · " + overdue.length + " overdue",
      activeItems(overdue.concat(dueToday).concat(openTasks).slice(0, 8), 8, "title", "notes"));

    addSource(sources, sourcePolicy.tracking !== false, "tracking", "Tracking",
      activeProjects.length + " active projects · " + list(lyfe.goals).filter(function (goal) { return goal.status !== "achieved"; }).length + " goals",
      activeItems(activeProjects, 6, "name", "description").concat(activeItems(list(lyfe.goals), 4, "title", "why")));

    var activeLibrary = input.activeObject && ["note", "doc", "saved"].indexOf(input.activeObject.type) >= 0
      ? [input.activeObject] : [];
    var recentLibrary = activeItems(list(lyfe.notes).slice(0, 4), 4, "title", "body")
      .concat(activeItems(list(lyfe.docs).slice(0, 4), 4, "title", "body"))
      .concat(activeItems(list(lyfe.saved).slice(0, 4), 4, "title", "body"));
    addSource(sources, sourcePolicy.library !== false, "library", "Library",
      list(lyfe.notes).length + " notes · " + list(lyfe.docs).length + " docs · " + list(lyfe.saved).length + " saved",
      activeLibrary.concat(recentLibrary).slice(0, 10));

    var connect = input.connect || {};
    var suite = input.connectSuite || {};
    var notifications = list(connect.notifications);
    var conversations = list(connect.conversations);
    var connectItems = activeItems(notifications.slice(0, 4), 4, "text", "kind")
      .concat(conversations.slice(0, 4).map(function (thread) {
        var messages = list(thread.messages);
        var last = messages[messages.length - 1] || {};
        return { id: text(thread.id, 100), title: text(thread.context || "Conversation", 180), detail: text(last.text, 260) };
      }));
    addSource(sources, sourcePolicy.connect !== false, "connect", "Connect",
      conversations.length + " notes · " + notifications.length + " follow-ups due",
      connectItems, "private-connect");

    var gmail = list(input.gmail);
    addSource(sources, sourcePolicy.gmail !== false && gmail.length > 0, "gmail", "Gmail",
      gmail.length + " recent messages · metadata and snippets only",
      gmail.slice(0, 8).map(function (message) {
        return { id: text(message.id, 100), title: text(message.subject || "(no subject)", 180), detail: text((message.sender || "") + " · " + (message.snippet || ""), 260) };
      }), "private-gmail");

    addSource(sources, sourcePolicy.profile !== false, "profile", "Profile",
      [settings.name, settings.headline, list(settings.focus).join(", ")].filter(Boolean).join(" · ") || "Profile not completed",
      [], "private-profile");

    var knowledge = list(input.knowledge).slice(0, 8).map(function (item) {
      return {
        id: text(item.id, 160),
        title: text((item.sourceLabel ? item.sourceLabel + " · " : "") + (item.title || "Imported context"), 220),
        detail: text(item.detail, 760),
      };
    }).filter(function (item) { return item.detail; });
    addSource(sources, sourcePolicy.knowledge !== false && knowledge.length > 0, "knowledge", "Knowledge vault",
      knowledge.length + " relevant passage" + (knowledge.length === 1 ? "" : "s") + " · stored on this device",
      knowledge, "device-only");

    var aero = normalize(input.aero);
    var memories = aero.memories.filter(function (memory) {
      return memory.status === "active" || memory.status === "provisional";
    }).sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, 8);
    var activeObject = input.activeObject && typeof input.activeObject === "object" ? {
      type: text(input.activeObject.type, 40),
      id: text(input.activeObject.id, 100),
      title: text(input.activeObject.title, 180),
      detail: text(input.activeObject.detail, 500),
    } : null;
    var pack = {
      id: id("ctx"),
      version: VERSION,
      createdAt: Date.now(),
      surface: surface,
      activeObject: activeObject,
      sources: sources,
      memories: memories,
      missing: [],
      provenanceCoverage: sources.length ? Math.min(1, 0.55 + sources.length * 0.08) : 0,
    };
    return pack;
  }

  function summarizeForPrompt(pack) {
    var lines = [
      "Context id: " + pack.id,
      "Active surface: " + pack.surface,
      "Provenance coverage: " + Math.round(pack.provenanceCoverage * 100) + "%",
    ];
    if (pack.activeObject) {
      lines.push("\n[Active object] " + pack.activeObject.type + ": " + pack.activeObject.title
        + (pack.activeObject.detail ? " - " + pack.activeObject.detail : ""));
    }
    pack.sources.forEach(function (source) {
      lines.push("\n[" + source.label + "] " + source.detail);
      source.items.slice(0, 8).forEach(function (item) {
        lines.push("- " + item.title + (item.detail ? ": " + item.detail : ""));
      });
    });
    if (pack.memories.length) {
      lines.push("\n[User-controlled memory]");
      pack.memories.forEach(function (memory) {
        lines.push("- " + memory.type + " · " + memory.scope + " · " + memory.status + ": " + memory.claim);
      });
    }
    return lines.join("\n");
  }

  function classifyIntent(signal) {
    var value = text(signal, 2000).toLowerCase();
    if (/\b(due|today|next|priority|matters)\b/.test(value)) return "triage";
    if (/\b(compare|research|paper|document|note|library)\b/.test(value)) return "research";
    if (/\b(follow up|reply|email|message|gmail|connect)\b/.test(value)) return "follow-up";
    if (/\b(remind|task|todo|goal|project|log|worked)\b/.test(value)) return "organize";
    if (/\b(remember|forget|prefer|usually|same as last time)\b/.test(value)) return "memory";
    return "general";
  }

  function routePlan(input) {
    input = input || {};
    var signal = text(input.signal, 2000);
    var value = signal.toLowerCase();
    var family = classifyIntent(signal);
    var engines = input.engines || {};
    var steps = signal.split(/\s+(?:and then|then|after that|also)\s+|[;\n]+/i)
      .map(function (step) { return text(step, 500); }).filter(Boolean).slice(0, 6);
    if (!steps.length) steps = [signal];
    var sensitive = /\b(private|personal|gmail|email|message|health|money|account|password|family|inbox|profile|library|lyfe)\b/.test(value);
    var personalContext = /\b(?:my|our|mine)\b.{0,40}\b(?:task|note|doc|project|goal|work|plan|schedule|history|memory|chat|file|people|contact)\b/.test(value);
    var workspaceAction = /^(?:please\s+)?(?:remind|add (?:a )?(?:task|note|goal|project)|create (?:a )?(?:task|note|doc|goal|project)|task|todo|note\s*:|doc\s*:|goal\s*:|learning\s*:|log\s+|done\s+|remember\s+that|forget\s+)/.test(value);
    var privacy = sensitive || personalContext || workspaceAction ? "private" : "standard";
    var preferred = engines.inklingLocal ? "inkling" : engines.ollama ? "ollama" : "built-in";
    var reason = engines.inklingLocal ? "private multimodal endpoint" : engines.ollama ? "local model available" : "local deterministic route";
    if (privacy !== "private" && input.cloudAllowed === true) {
      if (/\b(image|audio|voice|recording|screenshot|diagram|multimodal)\b/.test(value) && engines.inkling) {
        preferred = "inkling"; reason = "multimodal tool route";
      } else if (/\b(code|debug|repository|program|script)\b/.test(value) && engines.gpt) {
        preferred = "gpt"; reason = "coding route";
      } else if (/\b(research|compare|sources?|web|current|latest)\b/.test(value) && engines.gemini) {
        preferred = "gemini"; reason = "research route";
      } else if (engines.groq) {
        preferred = "groq";
        reason = family === "research" ? "cloud-safe research route" : /\b(code|debug|repository|program|script)\b/.test(value) ? "cloud-safe coding route" : "cloud-safe reasoning route";
      } else if (engines.gpt) {
        preferred = "gpt"; reason = "general reasoning route";
      }
    }
    return {
      family: family,
      privacy: privacy,
      engine: preferred,
      reason: reason,
      steps: steps.map(function (step, index) {
        return { id: "step-" + (index + 1), instruction: step, engine: preferred, status: "planned" };
      }),
    };
  }

  function wordCount(signal) {
    var words = text(signal, 2000).match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
    return words ? words.length : 1;
  }

  function beginEpisode(aero, signal, surface, contextId) {
    aero = normalize(aero);
    var family = classifyIntent(signal);
    var episode = {
      id: id("ep"),
      signal: text(signal, 2000),
      surface: text(surface, 50) || "aero",
      family: family,
      wordCount: wordCount(signal),
      coldBaseline: wordCount(signal),
      contextId: text(contextId, 100),
      outcome: "pending",
      createdAt: Date.now(),
    };
    aero.episodes.push(episode);
    if (aero.episodes.length > 500) aero.episodes = aero.episodes.slice(-500);
    return { aero: aero, episode: episode };
  }

  function epistemicDecision(input) {
    input = input || {};
    var signal = text(input.signal, 2000);
    var value = signal.toLowerCase();
    var pack = input.context || { sources: [], activeObject: null };
    var taskCapture = /^(?:please\s+)?(?:remind(?: me)?(?: to)?|add (?:a )?task|create (?:a )?task|new task|task|todo|remember to|i (?:need|have|gotta) to)\b/.test(value);
    var external = !taskCapture && (/\b(send|publish|post|pay|purchase|buy|submit)\b/.test(value)
      || /^(?:please\s+)?(?:email|message|follow up)\b/.test(value));
    var destructive = /\b(delete|erase|remove|cancel|withdraw)\b/.test(value);
    var ambiguousReference = /\b(him|her|them|that|this|it|thing)\b/.test(value);
    var sourceItemCount = list(pack.sources).reduce(function (sum, source) { return sum + list(source.items).length; }, 0);
    var hasObject = !!pack.activeObject;
    var hasSingularContext = hasObject || sourceItemCount === 1;
    var tiny = wordCount(signal) <= 2;
    if ((external || destructive) && ambiguousReference && !hasObject) {
      return { mode: "clarify", confidence: 0.35, question: "who or what exactly do you mean?" };
    }
    if (external) {
      return { mode: "preview", confidence: ambiguousReference ? 0.58 : 0.78, boundary: "draft-only", note: "Aero can prepare this, but cannot send it in v0." };
    }
    if (destructive) {
      return { mode: "clarify", confidence: 0.45, question: "which exact item should change? nothing will be removed without confirmation." };
    }
    if (tiny && !hasSingularContext) {
      return { mode: "clarify", confidence: 0.4, question: "what should i apply that to?" };
    }
    return { mode: "answer", confidence: hasObject ? 0.9 : 0.72 };
  }

  function finishEpisode(aero, episodeId, outcome, metadata) {
    aero = normalize(aero);
    var episode = aero.episodes.find(function (item) { return item.id === episodeId; });
    if (!episode) return aero;
    episode.outcome = ["helpful", "missed", "accepted", "rejected", "undone", "answered"].indexOf(outcome) >= 0 ? outcome : "answered";
    episode.firstPass = episode.outcome === "helpful" || episode.outcome === "accepted";
    episode.completedAt = Date.now();
    if (metadata && typeof metadata === "object") Object.assign(episode, metadata);
    return aero;
  }

  function observeOutcome(aero, episodeId, outcome, metadata) {
    aero = finishEpisode(aero, episodeId, outcome, metadata);
    var episode = aero.episodes.find(function (item) { return item.id === episodeId; });
    if (!episode || episode.wordCount > 8 || !episode.signal) return aero;
    var positive = outcome === "helpful" || outcome === "accepted";
    var negative = outcome === "missed" || outcome === "rejected" || outcome === "undone";
    if (!positive && !negative) return aero;
    var actionTypes = metadata && list(metadata.actionTypes).map(function (item) { return text(item, 60); }).filter(Boolean);
    if ((!actionTypes || !actionTypes.length) && episode.actionTypes) {
      actionTypes = list(episode.actionTypes).map(function (item) { return text(item, 60); }).filter(Boolean);
    }
    var target = actionTypes && actionTypes.length ? actionTypes.join(" + ") : episode.family;
    var signalKey = episode.signal.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, "").replace(/\s+/g, " ").trim();
    var patternKey = episode.surface + "|" + signalKey + "|" + target;
    var memory = aero.memories.find(function (item) { return item.patternKey === patternKey; });
    if (!memory && !positive) return aero;
    if (!memory) {
      memory = {
        id: id("mem"), type: "procedural", scope: episode.surface,
        claim: "On " + episode.surface + ", shorthand ‘" + text(episode.signal, 120) + "’ has meant " + target + ".",
        sourceMode: "inferred", status: "candidate", confidence: 0.45,
        evidence: [], patternKey: patternKey, successCount: 0, failureCount: 0,
        distinctDays: [], contradictions: [], episodeOutcomes: [], wasPromoted: false,
        createdAt: Date.now(), updatedAt: Date.now(),
      };
      aero.memories.push(memory);
    }
    var day = new Date().toISOString().slice(0, 10);
    var polarity = positive ? "positive" : "negative";
    memory.episodeOutcomes = list(memory.episodeOutcomes);
    var prior = memory.episodeOutcomes.find(function (item) { return item.id === episode.id; });
    if (prior && prior.polarity === polarity) return aero;
    if (prior) {
      if (prior.polarity === "positive") memory.successCount = Math.max(0, (memory.successCount || 0) - 1);
      else memory.failureCount = Math.max(0, (memory.failureCount || 0) - 1);
      prior.polarity = polarity;
      prior.outcome = outcome;
    } else {
      memory.episodeOutcomes.push({ id: episode.id, polarity: polarity, outcome: outcome });
    }
    memory.updatedAt = Date.now();
    memory.lastUsed = Date.now();
    if (positive) {
      memory.successCount = (memory.successCount || 0) + 1;
      memory.lastConfirmed = Date.now();
      if (memory.distinctDays.indexOf(day) < 0) memory.distinctDays.push(day);
      memory.evidence.push(outcome + " · " + day);
      memory.confidence = Math.min(0.88, 0.45 + memory.successCount * 0.11 + Math.min(0.1, memory.distinctDays.length * 0.03));
      if (memory.successCount >= 3 && memory.distinctDays.length >= 2 && (memory.failureCount || 0) === 0) {
        memory.status = "provisional";
        memory.wasPromoted = true;
      } else if (memory.status !== "provisional" && memory.status !== "active") {
        memory.status = "candidate";
      }
    } else {
      memory.failureCount = (memory.failureCount || 0) + 1;
      memory.contradictions.push(outcome + " · " + day);
      memory.confidence = Math.max(0.1, memory.confidence - 0.2);
      if (memory.failureCount >= 2 || memory.failureCount >= memory.successCount) memory.status = "disputed";
    }
    memory.evidence = memory.evidence.slice(-12);
    memory.distinctDays = memory.distinctDays.slice(-30);
    memory.contradictions = memory.contradictions.slice(-12);
    memory.episodeOutcomes = memory.episodeOutcomes.slice(-50);
    if (aero.memories.length > 300) aero.memories = aero.memories.slice(-300);
    return aero;
  }

  function metrics(aero) {
    aero = normalize(aero);
    var scored = aero.episodes.filter(function (episode) {
      return ["helpful", "missed", "accepted", "rejected", "undone"].indexOf(episode.outcome) >= 0;
    });
    var successful = scored.filter(function (episode) { return episode.firstPass === true; });
    var avgWords = successful.length ? successful.reduce(function (sum, episode) { return sum + episode.wordCount; }, 0) / successful.length : 0;
    var groups = {};
    successful.slice().sort(function (a, b) { return a.createdAt - b.createdAt; }).forEach(function (episode) {
      var actionTypes = list(episode.actionTypes).map(function (item) { return text(item, 60); }).filter(Boolean).sort();
      var key = actionTypes.length ? "action:" + actionTypes.join("+") : "family:" + episode.family;
      if (!groups[key]) groups[key] = [];
      groups[key].push(episode);
    });
    var comparable = [];
    Object.keys(groups).forEach(function (key) {
      var episodes = groups[key];
      if (episodes.length < 2) return;
      var baseline = episodes[0].wordCount;
      episodes.slice(1).forEach(function (episode) {
        comparable.push({ baseline: baseline, current: episode.wordCount, key: key });
      });
    });
    var avgCold = comparable.length ? comparable.reduce(function (sum, item) { return sum + item.baseline; }, 0) / comparable.length : 0;
    var avgComparable = comparable.length ? comparable.reduce(function (sum, item) { return sum + item.current; }, 0) / comparable.length : 0;
    var inferred = aero.memories.filter(function (memory) { return memory.sourceMode === "inferred"; });
    var promoted = inferred.filter(function (memory) { return memory.wasPromoted === true; });
    var falsePromotions = promoted.filter(function (memory) { return (memory.failureCount || 0) > 0; });
    var activeMemories = aero.memories.filter(function (memory) { return memory.status === "active" || memory.status === "provisional"; });
    var candidateMemories = aero.memories.filter(function (memory) { return memory.status === "candidate"; });
    return {
      episodes: aero.episodes.length,
      scored: scored.length,
      firstPassRate: scored.length ? successful.length / scored.length : null,
      averageWords: avgWords,
      coldBaseline: avgCold,
      compressionSamples: comparable.length,
      compression: avgCold > 0 ? 1 - avgComparable / avgCold : null,
      memories: aero.memories.length,
      activeMemories: activeMemories.length,
      candidateMemories: candidateMemories.length,
      disputedMemories: aero.memories.filter(function (memory) { return memory.status === "disputed"; }).length,
      promotionCount: promoted.length,
      falsePromotions: falsePromotions.length,
      falsePromotionRate: promoted.length ? falsePromotions.length / promoted.length : null,
      proofReady: comparable.length >= 5 && scored.length >= 10 && successful.length / scored.length >= 0.85
        && (!promoted.length || falsePromotions.length / promoted.length <= 0.05),
    };
  }

  function upsertMemory(aero, candidate) {
    aero = normalize(aero);
    candidate = candidate || {};
    var claim = text(candidate.claim, 800);
    if (!claim) return aero;
    var normalizedClaim = claim.toLowerCase();
    var existing = aero.memories.find(function (memory) { return memory.claim.toLowerCase() === normalizedClaim; });
    if (existing) {
      existing.updatedAt = Date.now();
      existing.status = candidate.status || existing.status;
      existing.confidence = Math.max(existing.confidence, Number(candidate.confidence) || 1);
      return aero;
    }
    aero.memories.push({
      id: id("mem"),
      type: MEMORY_TYPES.indexOf(candidate.type) >= 0 ? candidate.type : "semantic",
      scope: text(candidate.scope, 100) || "global",
      claim: claim,
      sourceMode: candidate.sourceMode === "inferred" ? "inferred" : "explicit",
      status: candidate.status || (candidate.sourceMode === "inferred" ? "candidate" : "active"),
      confidence: Math.max(0, Math.min(1, Number(candidate.confidence == null ? (candidate.sourceMode === "inferred" ? 0.55 : 1) : candidate.confidence))),
      evidence: list(candidate.evidence).map(function (item) { return text(item, 120); }).filter(Boolean).slice(-12),
      successCount: 0,
      failureCount: 0,
      distinctDays: [],
      contradictions: [],
      episodeOutcomes: [],
      wasPromoted: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    if (aero.memories.length > 300) aero.memories = aero.memories.slice(-300);
    return aero;
  }

  function forgetMemory(aero, memoryIdOrClaim) {
    aero = normalize(aero);
    var query = text(memoryIdOrClaim, 800).toLowerCase();
    aero.memories = aero.memories.filter(function (memory) {
      return memory.id.toLowerCase() !== query && memory.claim.toLowerCase().indexOf(query) < 0;
    });
    return aero;
  }

  // Changes to an existing item name it by id, so a similar title can never be changed by mistake.
  function validateChange(action) {
    var clean = { type: action.type, id: text(action.id, 100) };
    if (!clean.id) return null;
    if (action.type === "update_note") {
      clean.append = text(action.append, 2000);
      return clean.append ? clean : null;
    }
    if (action.title != null) clean.title = text(action.title, 240);
    if (action.type !== "update_task") return clean;
    if (clean.title === "") return null;
    if (action.due === null || DAY.test(action.due)) clean.due = action.due;
    if (action.dueTime === "" || TIME.test(action.dueTime)) clean.dueTime = action.dueTime;
    if (["High", "Medium", "Low"].indexOf(action.priority) >= 0) clean.priority = action.priority;
    if (action.repeat === null || REPEAT.test(action.repeat)) clean.repeat = action.repeat;
    if (typeof action.alarm === "boolean") clean.alarm = action.alarm;
    return Object.keys(clean).length > 2 ? clean : null;
  }

  function validateAction(action) {
    if (action && typeof action === "object" && CHANGE_TYPES.indexOf(action.type) >= 0) return validateChange(action);
    if (!action || typeof action !== "object" || ACTION_TYPES.indexOf(action.type) < 0) return null;
    var clean = { type: action.type };
    ["title", "name", "body", "text", "why", "description", "provider", "kind", "area", "priority", "date", "due", "horizon", "claim", "scope", "memoryType", "query"].forEach(function (key) {
      if (action[key] != null) clean[key] = text(action[key], key === "body" || key === "text" || key === "claim" ? 2000 : 240);
    });
    if (action.type === "add_task" && clean.due && /^([01]\d|2[0-3]):[0-5]\d$/.test(action.dueTime)) {
      clean.dueTime = String(action.dueTime);
      clean.alarm = action.alarm === true;
    }
    if (action.type === "add_task" && clean.due && REPEAT.test(action.repeat)) clean.repeat = action.repeat;
    if (action.type === "complete_task" && action.id != null) clean.id = text(action.id, 100);
    if (action.hours != null && isFinite(Number(action.hours))) clean.hours = Math.max(0, Math.min(24, Number(action.hours)));
    if (action.type === "memory_upsert" && !clean.claim) return null;
    if (action.type === "memory_forget" && !(clean.query || clean.claim)) return null;
    if (action.type !== "memory_forget" && action.type !== "complete_task" && action.type !== "log_work" && action.type !== "memory_upsert" && !(clean.title || clean.name || clean.body)) return null;
    return clean;
  }

  function actionSummary(actions) {
    actions = list(actions).map(validateAction).filter(Boolean);
    if (!actions.length) return "No change";
    if (actions.length > 1) return actions.length + " proposed changes";
    var action = actions[0];
    var labels = {
      add_task: "Create a task", complete_task: "Complete a task", add_note: "Save a note",
      add_doc: "Create a document", log_work: "Log work", add_goal: "Create a goal",
      add_education: "Add learning", add_project: "Create a project",
      memory_upsert: "Teach Aero", memory_forget: "Forget a memory",
      update_task: "Change a task", reopen_task: "Reopen a task", remove_task: "Delete a task", update_note: "Add to a note",
    };
    return labels[action.type] || "Proposed change";
  }

  function redact(value) {
    return text(value, 8000)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/(?:\+?\d[\s().-]?){8,}\d/g, "[phone]");
  }

  function trainingExamples(aero, chat) {
    aero = normalize(aero);
    chat = list(chat);
    var allowedEpisodes = new Set(aero.episodes.filter(function (episode) {
      return episode.firstPass === true && episode.outcome === "helpful";
    }).map(function (episode) { return episode.id; }));
    var examples = [];
    chat.forEach(function (message, index) {
      if (message.role !== "user" || !message.episodeId || !allowedEpisodes.has(message.episodeId)) return;
      var reply = chat.slice(index + 1).find(function (item) { return item.role !== "user" && item.episodeId === message.episodeId; });
      if (!reply) return;
      examples.push({
        messages: [
          { role: "user", content: redact(message.text) },
          { role: "assistant", content: redact(reply.text) },
        ],
        metadata: { family: classifyIntent(message.text), source: "consented-aero-feedback", schema: VERSION },
      });
    });
    return examples.slice(-500);
  }

  var responseSchema = {
    type: "object",
    properties: {
      bubbles: { type: "array", items: { type: "string" }, maxItems: 4 },
      actions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ACTION_TYPES }, title: { type: "string" }, name: { type: "string" },
            body: { type: "string" }, text: { type: "string" }, claim: { type: "string" }, query: { type: "string" },
            scope: { type: "string" }, memoryType: { type: "string", enum: MEMORY_TYPES }, due: { type: ["string", "null"] },
            date: { type: ["string", "null"] }, hours: { type: ["number", "null"] }, area: { type: "string" }, priority: { type: "string" }
          },
          required: ["type"]
        }
      },
      assumption: { type: "string" }
    },
    required: ["bubbles", "actions"]
  };

  window.AeroCore = {
    version: VERSION,
    freshState: freshState,
    normalize: normalize,
    contextPack: contextPack,
    summarizeForPrompt: summarizeForPrompt,
    classifyIntent: classifyIntent,
    routePlan: routePlan,
    epistemicDecision: epistemicDecision,
    beginEpisode: beginEpisode,
    finishEpisode: finishEpisode,
    observeOutcome: observeOutcome,
    metrics: metrics,
    upsertMemory: upsertMemory,
    forgetMemory: forgetMemory,
    validateAction: validateAction,
    actionSummary: actionSummary,
    trainingExamples: trainingExamples,
    responseSchema: responseSchema,
  };
})();

/* ============================================================
   Aero Core, part 2: reading a request

   interpret() turns one request into proposed changes, a question, or nothing.
   It is plain rules: no network, no model, no stored state. It never changes the
   planner itself. The person approves every proposal first.

   When the request could mean two things, it asks. A wrong guess costs more
   trust than a short question.
   ============================================================ */
(function () {
  "use strict";

  // ---------- Dates ----------
  // Calendar days are "YYYY-MM-DD" strings. Arithmetic uses noon UTC, so clock changes cannot shift a day.
  const DAY_MS = 86400000;
  const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const noon = iso => Date.parse(iso + "T12:00:00Z");
  const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
  const addDays = (iso, n) => isoDay(noon(iso) + n * DAY_MS);
  const weekdayOf = iso => new Date(noon(iso)).getUTCDay();
  const pad = n => String(n).padStart(2, "0");

  function makeDay(year, month, day) {
    const iso = year + "-" + pad(month) + "-" + pad(day);
    const ms = noon(iso);
    return Number.isFinite(ms) && isoDay(ms) === iso ? iso : null;
  }
  const lastDayOfMonth = (year, month) => isoDay(Date.UTC(year, month, 0, 12));
  function addMonths(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    const index = y * 12 + m - 1 + n, year = Math.floor(index / 12), month = index % 12 + 1;
    return makeDay(year, month, d) || lastDayOfMonth(year, month);
  }

  const formatters = new Map();
  function localMoment(ms, timezone) {
    if (!formatters.has(timezone)) {
      formatters.set(timezone, new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }));
    }
    const p = Object.fromEntries(formatters.get(timezone).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return { day: p.year + "-" + p.month + "-" + p.day, time: p.hour + ":" + p.minute };
  }

  // ---------- Words ----------
  const WEEKDAYS = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tues: 2, tue: 2, wednesday: 3, weds: 3, wed: 3, thursday: 4, thurs: 4, thur: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
  const MONTHS = { january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12 };
  const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, couple: 2, few: 3 };
  const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, last: -1 };
  const alt = map => Object.keys(map).sort((a, b) => b.length - a.length).join("|");
  const WD = "(?:" + alt(WEEKDAYS) + ")", MON = "(?:" + alt(MONTHS) + ")";
  const NUM = "(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
  const toNumber = w => (/^\d+$/.test(w) ? Number(w) : NUMBERS[w]);

  // Slips are corrected only towards command and date words, never inside a quoted title.
  const FIXABLE = ["task", "tasks", "remind", "reminder", "remember", "move", "mark", "done", "complete", "completed", "finish", "finished", "postpone", "reschedule", "change", "rename", "delete", "remove", "cancel",
    "today", "tomorrow", "tonight", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march", "april", "august", "september", "october", "november", "december",
    "every", "priority", "high", "about", "push", "shift", "snooze", "schedule", "morning", "evening", "afternoon", "weekly", "monthly", "overdue", "urgent"];
  const REAL_WORDS = new Set(("ask asks mask masks mind minds minder love mode made more make mare bark dark park mask marks marked marking market one gone none dine tone don dune completes finishes finishing chance charge charges changed changes changing range renamed deleted removed remote removes " +
    "cancels cancelled toddy toy many money sundry match marsh much arch april augustus ever very even event events evenings mornings afternoons night nights eight might sight right light thigh hug above abort shout bush rush pushed pushes posh gift shifts shifted sheet snoozed scheduled schedules " +
    "remained remains rewind reminded reminders members member remembered week weeks weekday weekdays weekend month months over due agent moved moves movie moving mover movers stove cove dove move finch finnish fish competed compete days day tasked tax taxi tack tank talk sunny mends mend mark mary mars").split(" "));
  const SHORTHAND = { tsk: "task", tmrw: "tomorrow", tmr: "tomorrow", tmw: "tomorrow", tomo: "tomorrow", tomoz: "tomorrow", tonite: "tonight", "2nite": "tonight", wk: "week", wks: "weeks", "2moro": "tomorrow", "2morrow": "tomorrow", tdy: "today", "2day": "today", pls: "please", plz: "please", rn: "now", ur: "your", u: "you", hr: "hour", hrs: "hours", mins: "minutes", min: "minutes", b4: "before", abt: "about", remid: "remind", evry: "every", mov: "move", del: "delete", hgih: "high", hihg: "high" };

  // Edit distance with swapped neighbours, capped for speed.
  function distance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let before = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const row = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(row[j - 1] + 1, last[j] + 1, last[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      }
      before = last; last = row;
    }
    return last[b.length];
  }

  function fixSlips(text, known) {
    const seen = new Map();
    let quoted = false;
    return text.split(/(\s+|["“”]|(?<=\w)[,.;:!?]+(?=\s|$))/).map(part => {
      if (/^["“”]$/.test(part)) { quoted = !quoted; return part; }
      const word = part.toLowerCase();
      if (quoted || !/^[a-z0-9]{3,}$/.test(word) && !SHORTHAND[word]) return part;
      if (Object.prototype.hasOwnProperty.call(SHORTHAND, word)) return SHORTHAND[word];
      if (/\d/.test(word) || word.length < 4 || FIXABLE.includes(word.replace(/s$/, "")) || REAL_WORDS.has(word) || known.has(word) || FIXABLE.includes(word)) return part;
      if (seen.has(word)) return seen.get(word);
      let best = null, score = 3;
      for (const target of FIXABLE) {
        const limit = target.length >= 7 ? 2 : 1;
        const d = distance(word, target, limit);
        if (d <= limit && d < score && (word[0] === target[0] || word[1] === target[0])) { best = target; score = d; }
      }
      if (score === 2 && best && word.slice(0, 2) !== best.slice(0, 2)) best = null;
      seen.set(word, best || part);
      return best || part;
    }).join("");
  }

  // ---------- Hindi written in English letters ----------
  // Date and command words are put into their English form. Everything else stays as typed.
  const HINDI_SIGN = /\b(?:kal|aaj|parso|parson|hai|hain|hoon|kar|karo|karna|kya|baje|subah|shaam|dopahar|raat|yaad|wala|wali|gaya|gayi|diya|mujhe|roz|agle|hafte|tareekh|jaana|mat|bana|hata|usko|isko|somvar|mangalwar|budhwar|guruwar|shukrawar|shaniwar|ravivar|itwar|\w+(?:unga|ungi))\b/i;
  const HINDI = [
    [/\b(?:mujhe|yaar|bhai|arre|zara|na|ji haan)\b[\s,]*/gi, ""],
    [/\bparson?\b/gi, "day after tomorrow"], [/\bkal\b/gi, "tomorrow"], [/\baaj\b/gi, "today"], [/\babhi\b/gi, "now"],
    [/\bhar\s+subah\b/gi, "every morning"], [/\bhar\s+sha+m\b/gi, "every evening"], [/\bhar\s+raat\b/gi, "every night"],
    [/\bsubah(?:\s+ko)?\b/gi, "in the morning"], [/\bdopahar(?:\s+ko)?\b/gi, "in the afternoon"], [/\bsha+m(?:\s+ko)?\b/gi, "in the evening"], [/\braat(?:\s+ko)?\b/gi, "at night"],
    [/\broz(?:ana|aana)?\b/gi, "every day"], [/\bhar\s+din\b/gi, "every day"], [/\bhar\s+hafte\b/gi, "every week"], [/\bhar\s+mahine\b/gi, "every month"], [/\bhar\b/gi, "every"],
    [/\bsomvaa?r\b/gi, "Monday"], [/\bmangalvaa?r|\bmangalwaa?r\b/gi, "Tuesday"], [/\bbudhvaa?r|\bbudhwaa?r\b/gi, "Wednesday"], [/\b(?:guruvaa?r|guruwaa?r|veervaa?r)\b/gi, "Thursday"], [/\b(?:shukravaa?r|shukrawaa?r)\b/gi, "Friday"], [/\b(?:shanivaa?r|shaniwaa?r)\b/gi, "Saturday"], [/\b(?:ravivaa?r|raviwaa?r|itwaa?r)\b/gi, "Sunday"],
    [/\b(?:sab\s+kuch|saar[ae]\s+(?:kaam|tasks?)|sabhi\s+(?:kaam|tasks?))\b/gi, "everything"], [/\bagle\s+hafte\b/gi, "next week"], [/\bagle\s+mahine\b/gi, "next month"], [/\bagle\b/gi, "next"],
    [/\bek\b(?=\s+(?:din|hafte|ghante|minute|task|reminder))/gi, "1"], [/\bdo\b(?=\s+(?:din|hafte|ghante|minute))/gi, "2"], [/\bteen\b(?=\s+(?:din|hafte|ghante|minute))/gi, "3"], [/\bchaa?r\b(?=\s+(?:din|hafte|ghante|minute))/gi, "4"], [/\bpaa?nch\b(?=\s+(?:din|hafte|ghante|minute))/gi, "5"],
    [/\b(\d+)\s+din\s+(?:baad|mein|me)\b/gi, "in $1 days"], [/\b(\d+)\s+hafte\s+(?:baad|mein|me)\b/gi, "in $1 weeks"], [/\b(\d+)\s+ghante\s+(?:baad|mein|me)\b/gi, "in $1 hours"], [/\b(\d+)\s+minute\s+(?:baad|mein|me)\b/gi, "in $1 minutes"],
    [/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s+tareekh(?:\s+ko)?\b/gi, "on the $1th"],
    [/\b(\d{1,2})(?::(\d{2}))?\s+baje\b/gi, (m, h, min) => "at " + h + ":" + (min || "00") + " o'clock"],
    [new RegExp("\\b(" + WD + "|today|tomorrow|morning|evening|night|afternoon|day after tomorrow)\\s+(?:ko|hi|pe|par|tak|ka|ki|ke)\\b", "gi"), "$1\u0004"],
  ];
  function readHindi(text) {
    if (!HINDI_SIGN.test(text)) return { text, hindi: false };
    let out = text;
    for (const [from, to] of HINDI) out = out.replace(from, to);
    return { text: out.replace(/\s+/g, " ").trim(), hindi: true };
  }

  // ---------- When ----------
  // findWhen() reads dates, times and repeats out of a clause and returns the words that are left.
  const LEAD = "(?:(?:is\\s+)?(?:deadline:?(?:\\s+is)?|due:?|by|on|for|before|until|till|til|at|from|starting|to|to\\s+be\\s+done|set\\s+for|scheduled\\s+for|around|this\\s+coming|coming)\\s+)*(?:the\\s+)?";
  const PART = "(?:early\\s+)?(?:morning|afternoon|evening|night)";
  // A weekday inside a name ("the Friday report", "tomorrow's workshop") is not a date for the task.
  const ENDS = "(?=\\s*(?:$|[,.;:!?)\\-\\u0002\\u0004]|(?:to|at|by|for|about|and|in|on|with|instead|please|from|every|itself|only|because|so|if|even|or|as|before|after|until|till|i|when|then|also|\\d+|noon|midnight|today|tomorrow|same|half|quarter|remind|now)\\b))";
  const re = source => new RegExp(source, "gi");

  const REPEATS = [
    [re("\\bevery\\s+(?:now and then|now and again|so often|once in a while)\\b"), () => ({ problem: "How often should this repeat?" })],
    [re("\\b(?:every\\s+(?:hour|half\\s+hour|minute|few\\s+hours|" + NUM + "\\s+(?:hours?|minutes?))|hourly)\\b"), () => ({ problem: "Lyfe repeats tasks by day, not by hour. Which days and what time suit you?" })],
    [re("\\b(?:on\\s+)?(?:the\\s+)?last\\s+day\\s+of\\s+(?:every|each|the)\\s+month\\b(?=.*)"), (m) => (/every|each/i.test(m[0]) ? { rule: "FREQ=MONTHLY;BYMONTHDAY=-1" } : null)],
    [re("\\b(?:on\\s+)?(?:the\\s+)?(?:every\\s+)?(first|second|third|fourth|last)\\s+(" + WD + ")\\s+(?:of|in)\\s+(?:the|every|each)\\s+month\\b"), m => ({ rule: "FREQ=MONTHLY;BYDAY=" + ORDINALS[m[1].toLowerCase()] + DAY_CODES[WEEKDAYS[m[2].toLowerCase()]] })],
    [re("\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2}|first|second|third)(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:every|each)\\s+month\\b"), m => ({ rule: "FREQ=MONTHLY;BYMONTHDAY=" + (ORDINALS[m[1].toLowerCase()] || Number(m[1])) })],
    [re("\\b(?:twice|two\\s+times|three\\s+times|thrice|\\d\\s*(?:x|times))\\s+(?:a|per|every|each)\\s+(?:day|week|month)\\b"), () => ({ problem: "Which days suit you for that?" })],
    [re("\\b(?:(?:every|each)\\s+month|monthly)\\s+on\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b"), m => ({ rule: "FREQ=MONTHLY;BYMONTHDAY=" + Number(m[1]) })],
    [re("\\b(?:every|each)\\s+(\\d{1,2})(?:st|nd|rd|th)\\b(?:\\s+of\\s+the\\s+month)?"), m => ({ rule: "FREQ=MONTHLY;BYMONTHDAY=" + Number(m[1]) })],
    [re("\\b(?:(?:every|each)\\s+year|yearly|annually)\\s+on\\b"), () => ({ rule: "FREQ=YEARLY", keepDate: true, trim: 3 })],
    [re("\\b(?:every|each)\\s+(?:week|working|business)\\s*day\\b|\\b(?:on\\s+)?weekdays\\b"), () => ({ rule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" })],
    [re("\\b(?:every|each)\\s+weekend\\b|\\b(?:on\\s+)?weekends\\b"), () => ({ rule: "FREQ=WEEKLY;BYDAY=SU,SA" })],
    [re("\\b(?:every|each)\\s+(?:other|second|alternate)\\s+(" + WD + ")\\b|\\b(?:fortnightly|every\\s+(?:two|2)\\s+weeks|every\\s+(?:other|second)\\s+week)\\s+on\\s+(" + WD + ")s?\\b"), m => ({ rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=" + DAY_CODES[WEEKDAYS[(m[1] || m[2]).toLowerCase()]] })],
    [re("\\b(?:(?:every|each|weekly\\s+on)\\s+|on\\s+(?=" + WD + "s\\b))(" + WD + ")s?((?:\\s*(?:,|and|&|,\\s*and)\\s*(?:on\\s+)?" + WD + "s?)*)\\b"), m => ({ rule: "FREQ=WEEKLY;BYDAY=" + dayList(m[1] + " " + m[2]) })],
    [re("\\b(" + WD + ")s\\s+(?:and|&)\\s+(" + WD + ")s\\b"), m => ({ rule: "FREQ=WEEKLY;BYDAY=" + dayList(m[1] + " " + m[2]) })],
    [re("\\b(?:every|each)\\s+(?:other|second|alternate)\\s+(day|week|month|year)\\b"), m => ({ rule: "FREQ=" + freq(m[1]) + ";INTERVAL=2" })],
    [re("\\bevery\\s+(" + NUM + ")\\s+(day|week|month|year)s?\\b"), m => ({ rule: "FREQ=" + freq(m[2]) + ";INTERVAL=" + toNumber(m[1].toLowerCase()) })],
    [re("\\b(?:fortnightly|every\\s+fortnight|biweekly)\\b"), () => ({ rule: "FREQ=WEEKLY;INTERVAL=2" })],
    [re("\\b(?:quarterly|every\\s+quarter)\\b(?!\\s+[a-z])"), () => ({ rule: "FREQ=MONTHLY;INTERVAL=3" })],
    [re("\\b(?:every|each)\\s+(morning|afternoon|evening|night)\\b"), m => ({ rule: "FREQ=DAILY", part: m[1].toLowerCase() })],
    [re("\\b(?:every|each)\\s*(day|week|month|year)\\b|\\bonce\\s+(?:a|every)\\s+(day|week|month|year)\\b"), m => ({ rule: "FREQ=" + freq(m[1] || m[2]) })],
    [re("\\b(daily|weekly|monthly|yearly|annually)\\b" + "(?!\\s+(?:report|review|sync|meeting|standup|update|shop|planner|newsletter|digest|call|backup|budget|status|sales))"), m => ({ rule: "FREQ=" + { daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY", annually: "YEARLY" }[m[1].toLowerCase()] })],
  ];
  function freq(unit) { return { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" }[unit.toLowerCase()]; }
  function dayList(text) {
    const days = new Set((text.toLowerCase().match(re("\\b" + WD + "(?=s?\\b)")) || []).map(d => WEEKDAYS[d]));
    return [...days].sort((a, b) => a - b).map(d => DAY_CODES[d]).join(",");
  }

  const DATES = [
    // "12-14 August" starts on the 12th. "Monday the 15th" is the 15th.
    [re("\\b(" + LEAD + ")(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|\u2013|to)\\s*\\d{1,2}(?:st|nd|rd|th)?\\s+(" + MON + ")\\b"), (m, c) => fixed(m, monthDay(+m[2], m[3], null, c), c)],
    [re("\\b(" + LEAD + ")(" + MON + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|\u2013|to)\\s*\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\s*(?:am|pm|:))"), (m, c) => fixed(m, monthDay(+m[3], m[2], null, c), c)],
    [re("\\b(" + LEAD + ")(" + WD + "),?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s+(?:of\\s+)?" + MON + ")"), (m, c) => { const d = nextMonthday(+m[3], c); return d && weekdayOf(d) !== WEEKDAYS[m[2].toLowerCase()] ? { problem: niceDay(d) + " is not a " + m[2] + ". Which day did you mean?" } : fixed(m, d, c); }],
    [re("\\b(" + LEAD + ")(\\d{4})-(\\d{2})-(\\d{2})\\b"), (m, c) => fixed(m, makeDay(+m[2], +m[3], +m[4]), c)],
    [re("\\b(" + LEAD + ")(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(" + MON + ")\\b\\.?(?:,?\\s+(20\\d{2}))?"), (m, c) => fixed(m, monthDay(+m[2], m[3], m[4], c), c)],
    [re("\\b(" + LEAD + ")(?:first|second|third|fourth|last|\\d(?:st|nd|rd|th))\\s+(?:week|weekend|half)\\s+of\\s+(?:the\\s+)?(?:next\\s+)?(?:month|" + MON + ")\\b"), () => ({ vague: "Which day that week?" })],
    [re("\\b(" + LEAD + ")(first|second|third)\\s+of\\s+(" + MON + ")\\b"), (m, c) => fixed(m, monthDay(ORDINALS[m[2].toLowerCase()], m[3], null, c), c)],
    [re("\\b(" + LEAD + ")(" + MON + ")\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:|\\s*(?:am|pm)\\b)(?:,?\\s+(20\\d{2}))?"), (m, c) => fixed(m, monthDay(+m[3], m[2], m[4], c), c)],
    [re("\\b(" + LEAD + ")(\\d{1,2})[/.](\\d{1,2})(?:[/.](20\\d{2}|\\d{2}))?(?![\\d/:%]|\\s*(?:am|pm|hours?|kg|km)\\b)\\.?"), slashDate],
    [re("\\b(" + LEAD + ")day\\s+after\\s+tomorrow\\b"), (m, c) => fixed(m, addDays(c.today, 2), c)],
    // "End of day Friday" is Friday.
    [re("\\b(" + LEAD + ")(?:end\\s+of\\s+(?:the\\s+)?day|end\\s+of\\s+play|eod|close\\s+of\\s+business|cob),?\\s+(?:on\\s+)?(" + WD + ")\\b"), (m, c) => ({ date: nextWeekday(c.today, WEEKDAYS[m[2].toLowerCase()]) })],
    [re("\\b(" + LEAD + ")(?:end\\s+of\\s+(?:the\\s+)?day|eod|close\\s+of\\s+business|cob)(?=\\s+(?:on\\s+)?(?:the\\s+)?(?:\\d|" + MON + "\\b))"), () => ({ soft: true })],
    [re("\\b(" + LEAD + ")tomorrow\\s+(?:eod|end\\s+of\\s+(?:the\\s+)?day)\\b|\\b(" + LEAD + ")(?:eod|end\\s+of\\s+(?:the\\s+)?day)\\s+tomorrow\\b"), (m, c) => ({ date: addDays(c.today, 1) })],
    [re("\\b(" + LEAD + ")(?:end\\s+of\\s+(?:the\\s+)?day|eod|close\\s+of\\s+business|cob)(?:\\s+today)?\\b(?!\\s+tomorrow)"), (m, c) => ({ date: c.today, soft: true })],
    [re("\\b(" + LEAD + ")end\\s+of\\s+next\\s+week\\b"), (m, c) => ({ date: addDays(nextWeekday(c.today, 1), 4) })],
    [re("\\b(" + LEAD + ")end\\s+of\\s+(" + MON + ")\\b"), (m, c) => { const first = monthDay(1, m[2], null, c), same = +c.today.slice(5, 7) === MONTHS[m[2].toLowerCase()]; return { date: lastDayOfMonth(+(same ? c.today : first).slice(0, 4), MONTHS[m[2].toLowerCase()]) }; }],
    [re("\\b(before|by)\\s+(" + WD + "|tomorrow)'s\\s+[a-z]+\\b"), (m, c) => { const day = m[2].toLowerCase() === "tomorrow" ? addDays(c.today, 1) : nextWeekday(c.today, WEEKDAYS[m[2].toLowerCase()]); return { date: /before/i.test(m[1]) && day > addDays(c.today, 1) ? addDays(day, -1) : day }; }],
    [re("\\b(" + LEAD + ")(?:end\\s+of\\s+(?:the\\s+|this\\s+)?month|eom|month\\s+end|last\\s+day\\s+of\\s+(?:the|this)\\s+month)\\b"), (m, c) => ({ date: lastDayOfMonth(+c.today.slice(0, 4), +c.today.slice(5, 7)) })],
    [re("\\b(" + LEAD + ")(?:end\\s+of\\s+(?:the\\s+|this\\s+)?week|eow|week\\s*end\\s+itself)\\b"), (m, c) => ({ date: nextWeekday(c.today, 5, true) })],
    [re("\\b(" + LEAD + ")(?:" + NUM + "|a|an)\\s+(?:days?|weeks?|months?|fortnights?)\\s+from\\s+(?:today|now)\\b"), (m, c) => ({ date: ahead(m[0], c) })],
    [re("\\b(" + LEAD + ")(?:a|one)\\s+week\\s+from\\s+(" + WD + ")\\b"), (m, c) => ({ date: addDays(nextWeekday(c.today, WEEKDAYS[m[2].toLowerCase()]), 7) })],
    [re("\\b(?:in|within|after)\\s+(?:about\\s+)?(?:(?:a|the\\s+next)\\s+)?(?:" + NUM + "|a|an|couple\\s+of|few)\\s+(?:days?|weeks?|months?|fortnights?)(?:'s?\\s+time)?\\b"), (m, c) => ({ date: ahead(m[0], c) })],
    [re("\\b(?:" + NUM + "|a|an)\\s+(?:days?|weeks?|months?)\\s+later\\b"), (m, c) => ({ later: ahead(m[0], { today: "2000-01-01" }) })],
    [re("\\b(" + LEAD + ")(?:next|this|the|coming|following)?\\s*\\b(?:weekend)\\b"), () => ({ vague: "Saturday or Sunday?" })],
    [re("\\b(" + LEAD + ")(?:next|following|coming)\\s+(week|month|year)\\b"), m => ({ vague: "Which day next " + m[2].toLowerCase() + "?", span: m[2].toLowerCase() })],
    [re("\\b(?:sometime|some\\s+time|some\\s+day|someday|at\\s+some\\s+point|soon|later|one\\s+of\\s+these\\s+days)\\b(?!\\s+(?:than|on))"), () => ({ someday: true })],
    [re("\\b(" + LEAD + ")next\\s+(" + WD + ")\\b" + "(?!'s)"), (m, c) => nextNamed(m[2], c)],
    [re("\\b(" + LEAD + ")(?:this\\s+|the\\s+)?(" + WD + ")(?!'s|’s)(?:\\s+(" + PART + "))?\\b" + ENDS), weekdayDate],
    [re("\\b(" + LEAD + ")(?:later\\s+)?(today|tomorrow|yesterday)(?!'s|’s)(?:\\s+(" + PART + "))?\\b(?:\\s+itself|\\s+only)?"), relativeDay],
    [re("\\b(?:by\\s+|for\\s+)?tonight\\b"), (m, c) => ({ date: c.today, part: "night" })],
    [re("\\bthis\\s+(morning|afternoon|evening)\\b"), (m, c) => ({ date: c.today, part: m[1].toLowerCase() })],
    [re("\\b((?:(?:due|by|on|for|before|until|till|to|make it)\\s+)*)(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s+(?:floor|street|avenue|birthday|anniversary|grade|class|draft|chapter|century))"), (m, c) => fixed(m, nextMonthday(+m[2], c), c)],
  ];
  function fixed(m, date, c) {
    if (!date) return { problem: "That date does not exist. Which day did you mean?" };
    const before = /\bbefore\b/i.test(m[1] || "");
    if (before && date > c.today) date = addDays(date, -1);
    return date < c.today ? { problem: "That date has already passed. Which day did you mean?" } : { date };
  }
  function monthDay(day, month, year, c) {
    const m = MONTHS[month.toLowerCase()], y = Number(c.today.slice(0, 4));
    if (year) return makeDay(+year, m, day);
    const now = makeDay(y, m, day);
    if (now && now >= c.today) return now;
    if (!now && day <= 29 && m === 2) return null;
    return makeDay(y + 1, m, day);
  }
  function nextMonthday(day, c) {
    if (day < 1 || day > 31) return null;
    for (let i = 0; i < 3; i += 1) {
      const [y, m] = addMonths(c.today.slice(0, 8) + "01", i).split("-").map(Number), d = makeDay(y, m, day);
      if (d && d >= c.today) return d;
    }
    return null;
  }
  // 3/2 is 3 February in most of the world and 2 March in the United States.
  function slashDate(m, c) {
    let day = +m[2], month = +m[3];
    if (/^America\/(?!Sao|Argentina|Bogota|Lima|Santiago|Mexico)/.test(c.timezone) || day <= 12 && month > 12) [day, month] = [month, day];
    if (month > 12 || month < 1 || day < 1 || day > 31) return null;
    const y = +c.today.slice(0, 4), year = m[4] ? (m[4].length === 2 ? 2000 + +m[4] : +m[4]) : null;
    let date = makeDay(year || y, month, day);
    if (!year && date && date < c.today) date = makeDay(y + 1, month, day);
    return fixed(m, date, c);
  }
  function nextWeekday(from, day, sameDayCounts) {
    const gap = (day - weekdayOf(from) + 7) % 7;
    return addDays(from, gap || (sameDayCounts ? 0 : 7));
  }
  // "Next Friday" said on a Tuesday means different days to different people, so it is asked.
  function nextNamed(name, c) {
    const near = nextWeekday(c.today, WEEKDAYS[name.toLowerCase()]);
    const monday = addDays(c.today, 7 - (weekdayOf(c.today) + 6) % 7);
    if (near >= monday) return { date: near };
    return { either: [near, addDays(near, 7)], ask: "Do you mean " + niceDay(near) + " or " + niceDay(addDays(near, 7)) + "?" };
  }
  function weekdayDate(m, c) {
    const day = WEEKDAYS[m[2].toLowerCase()];
    // Short forms such as "sun" and "mar" are also ordinary words.
    if (/^(?:sun|sat|wed|mon)$/i.test(m[2]) && !(m[1] || "").trim() && !/^[A-Z]/.test(m[0].trim())) if (!c.short) return null;
    let date = nextWeekday(c.today, day);
    if (/\bbefore\b/i.test(m[1] || "") && date > addDays(c.today, 1)) date = addDays(date, -1);
    return { date, part: m[3] && m[3].toLowerCase().replace(/^early\s+/, "") };
  }
  function relativeDay(m, c) {
    const word = m[2].toLowerCase();
    if (word === "yesterday") return { problem: "Yesterday has passed. Which day did you mean?", past: true };
    const date = addDays(c.today, word === "tomorrow" ? 1 : 0);
    return { date, part: m[3] && m[3].toLowerCase().replace(/^early\s+/, "") };
  }
  function ahead(phrase, c) {
    const m = phrase.toLowerCase().match(new RegExp("(" + NUM + "|\\ba\\b|\\ban\\b|couple|few)\\s+(?:of\\s+)?(day|week|month|fortnight)"));
    const n = toNumber(m[1]);
    return m[2] === "month" ? addMonths(c.today, n) : addDays(c.today, n * { day: 1, week: 7, fortnight: 14 }[m[2]]);
  }

  const HOUR = "(\\d{1,2}|" + Object.keys(NUMBERS).filter(w => NUMBERS[w] >= 1 && w.length > 2 && !["couple", "few"].includes(w)).join("|") + ")";
  const AT = "(?:(?:at|by|@|around|about|from|to|for|till|until|is|it's|starting|starts)\\s+|@)";
  const TIMES = [
    [re("\\bin\\s+(?:about\\s+)?(?:(half\\s+an?|an?|" + NUM + ")\\s+(hour|minute)s?)(?:\\s+and\\s+(?:a\\s+half|(" + NUM + ")\\s+minutes?))?\\b|\\b(an?|" + NUM + ")\\s+(hour|minute)s?\\s+from\\s+now\\b"), fromNow],
    [re("\\b(?:at\\s+|by\\s+)?(noon|midday|midnight)\\b"), m => (m[1].toLowerCase() === "midnight" ? { time: "00:00", midnight: true } : { time: "12:00" })],
    [re("\\b(?:at\\s+)?half\\s+past\\s+" + HOUR + "\\b(?:\\s*(am|pm|in\\s+the\\s+(?:morning|afternoon|evening)))?"), m => hour(m[1], 30, m[2])],
    [re("\\b(?:at\\s+)?(?:a\\s+)?quarter\\s+(to|past)\\s+" + HOUR + "\\b(?:\\s*(am|pm))?"), m => (m[1].toLowerCase() === "past" ? hour(m[2], 15, m[3]) : hour((toNumber(m[2].toLowerCase()) + 10) % 12 + 1, 45, m[3]))],
    [re("(?:\\b|(?=@))" + AT + "?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?\\s*(?:-|\u2013|to)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)\\b"), m => hour(m[1], m[2], m[3] || (+m[1] <= +m[4] || +m[4] === 12 ? m[6] : null), true)],
    [re("(?:\\b|(?=@))" + AT + "?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.?|p\\.m\\.?)(?=\\W|$)"), m => hour(m[1], m[2], m[3], true)],
    [re("(?:\\b|(?=@))" + AT + "?(\\d{1,2}):(\\d{2})(?:\\s+o'?clock)?\\b(?:\\s+(?:hours|hrs))?(?:\\s+in\\s+the\\s+(morning|afternoon|evening))?"), m => hour(m[1], m[2], m[3] || (/o'?clock/i.test(m[0]) ? "" : +m[1] >= 13 || /^0/.test(m[1]) ? "24" : null))],
    [re("(?:\\b|(?=@))" + AT + "?([01]\\d|2[0-3])([0-5]\\d)\\s*(?:hours|hrs|h)\\b"), m => ({ time: m[1] + ":" + m[2] })],
    [re("(?:\\b|(?=@))" + AT + "?" + HOUR + "\\s+o'?clock\\b(?:\\s+in\\s+the\\s+(morning|afternoon|evening))?"), m => hour(m[1], 0, m[2])],
    [re("(?:\\bat|@)\\s*" + HOUR + "\\b(?!\\s*(?:%|days?|weeks?|months?|hours?|minutes?|people|tasks?|pages?|[/.]\\d))(?:\\s+in\\s+the\\s+(morning|afternoon|evening))?"), m => hour(m[1], 0, m[2])],
    [re("\\bin\\s+the\\s+(morning|afternoon|evening)\\b|\\bat\\s+(night)\\b"), m => ({ part: (m[1] || m[2]).toLowerCase() })],
  ];
  function fromNow(m, c) {
    const word = (m[1] || m[4]).toLowerCase(), unit = (m[2] || m[5]).toLowerCase();
    const n = /half/.test(word) ? 0.5 : toNumber(word) + (/and\s+a\s+half/i.test(m[0]) ? 0.5 : 0);
    const extra = m[3] ? toNumber(m[3].toLowerCase()) : 0;
    const at = localMoment(c.now + (n * (unit === "hour" ? 60 : 1) + extra) * 60000, c.timezone);
    return { date: at.day, time: at.time };
  }
  // A bare hour from 1 to 6 is read as afternoon. From 7 to 11 it stays open until the context settles it.
  function hour(h, minutes, mark) {
    let value = toNumber(String(h).toLowerCase());
    const min = pad(Number(minutes) || 0), m = String(mark || "").toLowerCase().replace(/[.\s]/g, "");
    if (!Number.isFinite(value) || value > 23 || Number(min) > 59) return null;
    if (m === "24" || value === 0 || value > 12) return { time: pad(value) + ":" + min };
    if (/^am|morning/.test(m)) return { time: pad(value % 12) + ":" + min };
    if (/^pm|afternoon|evening/.test(m)) return { time: pad(value % 12 + 12) + ":" + min };
    if (value === 12) return { time: "12:" + min };
    // Written with minutes, 9:30 to 11:45 reads as a morning time.
    if (minutes && value >= 9 && mark === null) return { time: pad(value) + ":" + min, assumed: true };
    return { open: [pad(value) + ":" + min, pad(value + 12) + ":" + min], small: value <= 6 };
  }

  function niceDay(iso) {
    const d = new Date(noon(iso));
    return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getUTCDay()] + " " + d.getUTCDate() + " " + ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getUTCMonth()];
  }

  // Replace quoted text with blanks of the same length, so its words are never read as commands.
  function hideQuotes(text) {
    return text.replace(/"[^"]*"|“[^”]*”|(?<=^|[\s:(])'(?:[^']|'(?=\w))+'(?=$|[\s,.;:!?)])/g, q => "\u0001".repeat(q.length));
  }

  function findWhen(text, context) {
    let hidden = hideQuotes(text);
    const found = { dates: [], times: [] }, spans = [];
    const scan = (patterns, take) => {
      for (const [pattern, read] of patterns) {
        pattern.lastIndex = 0;
        let m;
        while ((m = pattern.exec(hidden))) {
          if (!m[0].trim()) { pattern.lastIndex += 1; continue; }
          // "the 8pm show" names a thing. It does not set the time.
          if (patterns === TIMES && /\bthe\s+$/i.test(hidden.slice(0, m.index)) && /^\s+(?!to\b|on\b|at\b|for\b|and\b|today|tomorrow)[a-z]/i.test(hidden.slice(m.index + m[0].length))) continue;
          const value = read(m, context);
          if (!value) continue;
          const length = m[0].length - (value.trim || 0);
          take(value, m);
          spans.push([m.index, m.index + length]);
          hidden = hidden.slice(0, m.index) + "\u0002".repeat(length) + hidden.slice(m.index + length);
        }
      }
    };
    const when = { date: null, time: null, part: null, rule: null, problem: null, vague: null, someday: false, ask: null };
    scan(REPEATS, v => { if (v.problem) when.problem = v.problem; else if (!when.rule) { when.rule = v.rule; when.part = v.part || null; } });
    scan([[re("\\b(?:until|till|for)\\s+(?:the\\s+)?(?:next\\s+)?(" + NUM + ")\\s+(day|week|month|time)s?\\b|\\b(" + NUM + ")\\s+times\\b"), m => (when.rule ? { m } : null)],
      [re("\\b(?:until|till)\\s+(?:the\\s+end\\s+of\\s+)?(" + MON + ")\\b(?!\\s+\\d)"), m => (when.rule ? { m, month: m[1] } : null)],
      [re("\\bexcept\\b.*$"), m => (when.rule ? { except: true } : null)]], v => {
      if (v.except) { when.problem = "Lyfe cannot skip single dates in a repeat. Which day should it start?"; return; }
      if (v.month) { const last = monthDay(1, v.month, null, context); when.until = lastDayOfMonth(+last.slice(0, 4), +last.slice(5, 7)); return; }
      const n = toNumber((v.m[1] || v.m[3]).toLowerCase()), unit = (v.m[2] || "time").toLowerCase();
      if (unit === "time" || when.rule === "FREQ=" + freq(unit)) when.count = n;
      else when.untilDays = n * { day: 1, week: 7, month: 30 }[unit];
    });
    scan(TIMES, v => found.times.push(v));
    scan(DATES, (v, m) => found.dates.push({ ...v, at: m.index }));
    // "tomorrow 9": a bare number straight after a date is an hour.
    if (!found.times.some(t => t.time || t.open) && found.dates.length) {
      scan([[re("(?<=\\u0002\\s?)\\b(\\d{1,2})\\b(?=\\s*(?:$|[,.;]|to\\b))"), m => hour(m[1], 0, null)]], v => found.times.push(v));
    }

    const parts = [when.part, ...found.dates.map(d => d.part), ...found.times.map(t => t.part)].filter(Boolean);
    when.part = parts[0] || null;
    for (const d of found.dates) {
      if (d.problem && !when.problem) { when.problem = d.problem; when.past = d.past; }
      if (d.vague && !when.vague) { when.vague = d.vague; when.span = d.span; }
      if (d.someday) when.someday = true;
      if (d.later) when.later = Math.round((noon(d.later) - noon("2000-01-01")) / DAY_MS);
      if (d.either && !when.date) { when.either = d.either; when.ask = d.ask; }
      if (d.date && !when.date) when.date = d.date;
      else if (d.date && d.date !== when.date) when.others = (when.others || []).concat(d.date);
    }
    const now = found.times.find(t => t.time && t.date);
    if (now) { when.date = now.date; when.time = now.time; when.exact = true; }
    const clock = found.times.find(t => t.time || t.open);
    if (!now && clock) {
      if (clock.time) { when.time = clock.time; when.midnight = clock.midnight; }
      else if (when.part) when.time = when.part === "morning" ? clock.open[0] : clock.open[1];
      else when.open = clock;
    }
    when.extraTimes = found.times.filter(t => t.time || t.open).length - (clock ? 1 : 0);

    // What is left once the date words are gone.
    let rest = "";
    let cursor = 0;
    for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) { if (a >= cursor) { rest += text.slice(cursor, a) + " \u0002 "; } cursor = Math.max(cursor, b); }
    rest += text.slice(cursor);
    when.rest = rest.replace(/(?:\s*\u0002\s*)+/g, " \u0002 ").trim();
    when.found = spans.length > 0;
    return when;
  }
  const dropMarks = text => tidy(String(text).replace(/[\u0002\u0004]/g, " "));
  function tidy(text) {
    let out = String(text).replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
    for (let last = null; last !== out;) {
      last = out;
      out = out.replace(/^[\s,;:.!\-\u2013\u2014]+|[\s,;:.!\-\u2013\u2014]+$/g, "").replace(/\s+(?:on|by|at|for|due|from|before|until|till|this|and|to be|also|then|,)$/i, "").replace(/^(?:and|then|also|so|plus|to|that|please|about)\s+(?=\S)/i, "").trim();
    }
    const quoted = out.match(/^(?:"([^"]+)"|“([^”]+)”|'(.+)')$/);
    return quoted ? (quoted[1] || quoted[2] || quoted[3]).trim() : out;
  }

  // Settle an open hour: use the part of the day, the task's present time, or meal words. Otherwise ask.
  function settleTime(when, title, context, nearTime) {
    if (!when.open) return;
    const [early, late] = when.open.open;
    const near = t => Math.abs(minutesOf(t) - minutesOf(nearTime));
    if (nearTime && Math.min(near(early), near(late)) <= 240) when.time = near(early) <= near(late) ? early : late;
    else if (/\b(?:dinner|supper|drinks|party|movie|night)\b/i.test(title)) when.time = late;
    else if (/\b(?:breakfast|brunch|sunrise|wake)\b/i.test(title)) when.time = early;
    else if (/\b(?:lunch)\b/i.test(title)) when.time = minutesOf(early) >= 660 ? early : late;
    else if (when.open.small) when.time = late;
    else if (/\b(?:appointment|doctor|dentist|meeting|interview|class|lecture|exam|bank|office|school)\b/i.test(title) && minutesOf(early) >= 480 && (when.date && when.date > context.today || early > context.clock)) when.time = early;
    else when.ask = when.ask || "Is that " + clockLabel(early) + " or " + clockLabel(late) + "?";
    when.guessedHour = true;
  }
  const minutesOf = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const timeOf = m => pad(Math.floor((m % 1440 + 1440) % 1440 / 60)) + ":" + pad((m % 60 + 60) % 60);
  const clockLabel = t => { const h = Number(t.slice(0, 2)); return (h % 12 || 12) + (t.slice(3) === "00" ? "" : ":" + t.slice(3)) + (h < 12 ? " am" : " pm"); };

  // Give a task its first date, and finish the repeat rule.
  function schedule(when, context) {
    const { today, clock } = context;
    let due = when.date, time = when.time || "";
    if (when.rule) {
      const passed = d => d === today && time && time <= clock;
      const byDay = (when.rule.match(/BYDAY=([^;]+)/) || [])[1], byMonthDay = (when.rule.match(/BYMONTHDAY=(-?\d+)/) || [])[1];
      const nth = byDay && byDay.match(/^(-?\d)([A-Z]{2})$/);
      if (nth) for (let i = 0; i < 3 && (!due || due < today); i += 1) due = nthWeekday(addMonths(today.slice(0, 8) + "01", i), Number(nth[1]), DAY_CODES.indexOf(nth[2]), today) || due;
      else if (byDay && (!due || !byDay.split(",").includes(DAY_CODES[weekdayOf(due)]))) {
        let d = due || today;
        const start = context.startTomorrow && !due ? 1 : 0;
        for (let i = start; i < 8; i += 1) { const day = addDays(d, i); if (byDay.split(",").includes(DAY_CODES[weekdayOf(day)]) && !passed(day)) { due = day; break; } }
      } else if (byMonthDay && !due) {
        due = Number(byMonthDay) < 0 ? lastDayOfMonth(+today.slice(0, 4), +today.slice(5, 7)) : nextMonthday(Number(byMonthDay), context);
        // Months without a 31st use their last day.
        if (Number(byMonthDay) > 28 && due > lastDayOfMonth(+today.slice(0, 4), +today.slice(5, 7))) due = lastDayOfMonth(+today.slice(0, 4), +today.slice(5, 7));
      } else if (!due) due = passed(today) ? addDays(today, 1) : today;
      let rule = when.rule;
      if (when.count) rule += ";COUNT=" + when.count;
      if (when.until || when.untilDays) rule += ";UNTIL=" + (when.until || addDays(due, when.untilDays - 1)).replace(/-/g, "");
      return { due, time, repeat: rule };
    }
    if (time && !due) {
      if (when.midnight) due = addDays(today, 1);
      else if (time > clock) due = today;
      else { due = addDays(today, 1); when.rolled = true; }
    } else if (due && when.midnight && due === today) due = addDays(today, 1);
    else if (due === today && time && time <= clock && !when.exact) when.passedToday = true;
    return { due, time, repeat: null };
  }
  function nthWeekday(monthStart, n, day, today) {
    const [y, m] = monthStart.split("-").map(Number);
    const first = makeDay(y, m, 1);
    let date = addDays(first, (day - weekdayOf(first) + 7) % 7 + (n > 0 ? (n - 1) * 7 : 0));
    if (n < 0) { date = lastDayOfMonth(y, m); date = addDays(date, -((weekdayOf(date) - day + 7) % 7)); }
    return date >= today && Number(date.slice(5, 7)) === m ? date : null;
  }

  // ---------- Which task do they mean? ----------
  const IRREGULAR = { paid: "pay", bought: "buy", sent: "send", met: "meet", wrote: "write", written: "write", made: "make", got: "get", went: "go", took: "take", gave: "give", told: "tell", spoke: "speak", did: "do", done: "do", brought: "bring", built: "build", chose: "choose", drove: "drive", found: "find", left: "leave", put: "put", read: "read", ran: "run", rang: "ring", saw: "see", sold: "sell", swam: "swim", taught: "teach", thought: "think", signed: "sign", held: "hold", registration: "register", submission: "submit", payment: "pay", groceries: "grocery", chapters: "chapter", mom: "mum", mother: "mum" };
  function stem(word) {
    if (IRREGULAR[word]) return IRREGULAR[word];
    let w = word.replace(/'s$/, "");
    if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + "y";
    else if (w.length > 3 && /[^s]s$/.test(w)) w = w.slice(0, -1);
    if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3);
    else if (w.length > 4 && /ed$/.test(w)) w = w.slice(0, -2);
    if (w.length > 3 && /([bdgmnprt])\1$/.test(w)) w = w.slice(0, -1);
    return w.replace(/e$/, "");
  }
  const REF_FILLER = new Set("the a an my our your to task tasks item reminder entry please for of on about and up at in is was one thing do it again wala wali wale kaam ko ka ki ke se with today's off over that's i me".split(" "));
  const SOFT = new Set(["call", "meet", "session", "appointment", "work", "book", "event", "visit", "job", "errand", "trip", "submit", "stuff", "date", "deadline", "date", "wal", "review", "list"]);
  const wordsOf = text => (String(text).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}']*/gu) || []);
  const contentStems = text => wordsOf(text).filter(w => !REF_FILLER.has(w)).map(stem).filter(Boolean);

  function sameStem(a, b) {
    if (a === b) return true;
    if (/\d/.test(a) || /\d/.test(b)) return false;
    const shorter = Math.min(a.length, b.length);
    if (shorter >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
    if (shorter < 3 || a[0] !== b[0] && a[1] !== b[0]) return false;
    if (shorter === 3 && a.length !== b.length) return Math.abs(a.length - b.length) === 1 && a[0] === b[0] && a.slice(-1) === b.slice(-1) && distance(a, b, 1) === 1;
    if (shorter === 3) return a.length === 3 && b.length === 3 && [...a].sort().join("") === [...b].sort().join("");
    return distance(a, b, 1) <= 1 || shorter >= 8 && distance(a, b, 2) <= 2;
  }

  // Result: { task } for one clear match, { many } when several fit, { vague } for "it", or { none }.
  function findTask(phrase, context, options) {
    options = options || {};
    const clean = tidy(dropMarks(phrase)).replace(/^(?:the\s+)?(?:task|reminder)\s+(?:called|named|to|for)?\s*(?=\S)/i, "");
    if (context.added && /^(?:it|that|this|that one|this one)$/i.test(clean)) return { task: context.added };
    if (!clean || /^(?:it|that|this|them|those|these|him|her|one|this one|that one|usko|isko|(?:the\s+)?(?:task|thing|stuff|other one|same|usual))(?:\s+(?:one|task|thing))?$/i.test(clean)) {
      const last = context.last || context.active;
      return last && !/^(?:them|those|these|him|her)$/i.test(clean) ? { task: last } : { vague: true };
    }
    const pool = context.tasks.filter(t => (options.done ? t.status === "done" : t.status !== "done"));
    const flatten = t => wordsOf(t).filter(w => !/^(?:the|a|an|my|our|to)$/.test(w)).join(" ");
    const literal = pool.filter(t => flatten(t.title) === flatten(clean));
    if (literal.length === 1) return { task: literal[0], exact: true };
    // "tomorrow's standup" narrows the choice to that day.
    let day = null, wanted = clean;
    const owned = clean.match(/^(today|tomorrow|yesterday)(?:'s|’s|\s+ka|\s+ki)?\s+(.+)$/i);
    if (owned) { day = addDays(context.today, { today: 0, tomorrow: 1, yesterday: -1 }[owned[1].toLowerCase()]); wanted = owned[2]; }
    const stems = contentStems(wanted);
    if (!stems.length) return { vague: true };
    const scored = pool.filter(t => !day || t.due === day).map(task => {
      const title = contentStems(task.title);
      const hit = stems.filter(s => title.some(t => sameStem(s, t)));
      const missing = stems.filter(s => !hit.includes(s));
      return { task, hits: hit.length, full: missing.length === 0, soft: hit.some(s => !SOFT.has(s)) && missing.every(s => SOFT.has(s)) };
    });
    const full = scored.filter(s => s.full);
    if (full.length === 1) return { task: full[0].task };
    if (full.length > 1) return { many: full.map(s => s.task) };
    const soft = scored.filter(s => s.soft);
    if (soft.length === 1) return { task: soft[0].task };
    if (soft.length > 1) return { many: soft.map(s => s.task) };
    return { none: true, phrase: clean };
  }

  // "everything due today", "my low priority tasks", "the overdue stuff"
  const SET_WORDS = /\b(?:everything|all|tasks|things|stuff|work|ones|items|todos|to-dos)\b/i;
  function findSet(phrase, context) {
    const text = phrase.toLowerCase().replace(/’/g, "'");
    if (!SET_WORDS.test(text) && !/^(?:the\s+)?overdue$/.test(text)) return null;
    const priorities = ["high", "medium", "low"].filter(p => new RegExp("\\b" + p + "\\b").test(text)).map(p => p[0].toUpperCase() + p.slice(1));
    const overdue = /\boverdue|late\b/.test(text), today = /\btoday\b/.test(text), tomorrow = /\btomorrow\b/.test(text);
    const weekday = text.match(re("\\b" + WD + "\\b"));
    const left = text.replace(/'s\b/g, "").replace(/\b(?:everything|every thing|all|of|my|the|tasks?|things|stuff|work|ones|items|todos|to-dos|that|is|are|that's|due|from|on|for|today|tomorrow|overdue|late|priority|high|medium|low|and|or|open|remaining|currently|scheduled|planned|which|was|were|also|pending|in)\b/g, " ").replace(re("\\b" + WD + "\\b"), " ").replace(/[\s,&'-]+/g, "");
    if (left) return null;
    if (!priorities.length && !overdue && !today && !tomorrow && !weekday) return { tasks: [], unfiltered: true };
    const day = today ? context.today : tomorrow ? addDays(context.today, 1) : weekday ? nextWeekday(context.today, WEEKDAYS[weekday[0]], true) : null;
    const tasks = context.tasks.filter(t => t.status !== "done"
      && (!priorities.length || priorities.includes(t.priority || "Medium"))
      && (overdue ? t.due && t.due < context.today || day && t.due === day : !day || t.due === day));
    return { tasks };
  }

  // ---------- Building the reply ----------
  const ask = question => ({ actions: [], question });
  const nothing = () => ({ actions: [] });
  const propose = (...actions) => ({ actions });
  const quote = title => "“" + title + "”";
  const which = many => ask("Which one do you mean: " + many.slice(0, 4).map(t => quote(t.title)).join(", ").replace(/, ([^,]+)$/, " or $1") + "?");
  function missing(found, doing) {
    if (found.many) return which(found.many);
    if (found.vague) return ask("Which task should I " + doing + "?");
    return ask("I can’t find an open task called " + quote(found.phrase || "that") + ". Which task should I " + doing + "?");
  }
  function update(task, changes, context) {
    context.last = task;
    return { type: "update_task", id: task.id, title: undefined, ...changes };
  }

  const VAGUE_TITLE = /^(?:(?:about\s+)?(?:it|that|this|them|these|those|him|her|something(?:\s+\w+)?|anything|things?|stuff|everything|(?:the\s+)?(?:rest|others|everything\s+else)|the\s+(?:thing|stuff|usual|same)s?(?:\s+.*)?|that\s+(?:thing|one)|a\s+(?:task|reminder)|task|reminder|me|some\s+(?:stuff|things)))$/i;
  const NEEDS_OBJECT = /^(?:call|phone|email|message|text|send|buy|pay|get|do|finish|tell|ask|book|bring|check|fix|write|follow up|ping|chase|submit|return|change|update|move|make|see)$/i;
  const PRONOUN_END = /\b(?:it|him|her|them|that|this|one)$/i;

  const PRIORITY = { high: "High", top: "High", urgent: "High", important: "High", medium: "Medium", normal: "Medium", low: "Low" };
  const LEVEL = "(high|top|urgent|important|medium|normal|low)";
  const AREAS = { work: "Work", personal: "Personal", health: "Health", research: "Research", education: "Education" };

  function pullPriority(text) {
    let priority = null, out = text;
    const patterns = [
      /[\s,(]*\b(?:and\s+)?(?:it'?s|it\s+is|this\s+is|that'?s)\s+(?:very\s+|really\s+|super\s+)?(urgent|important|high\s+priority|low\s+priority)\b[)!.]*/i,
      /[\s,(\-]*\b(?:with\s+|as\s+(?:a\s+)?|at\s+|marked\s+)?(high|top|medium|normal|low)[\s-]+priority\b\)?/i,
      /[\s,(\-]*\bpriority\s*:?\s*(high|medium|low)\b\)?/i,
      /^\s*(urgent|important)\s*[:!\-,]\s*/i, /\s*[,(\-]\s*(urgent|important)\)?\s*!*$/i, /\s*!{2,}\s*$/,
    ];
    for (const p of patterns) {
      const m = out.match(p);
      if (!m) continue;
      if (m[1]) priority = priority || PRIORITY[m[1].toLowerCase().split(/\s/)[0]];
      out = out.slice(0, m.index) + " " + out.slice(m.index + m[0].length);
    }
    return { priority, text: out };
  }

  // Turn "buy milk tomorrow at 5" into an add_task action, or a question if part of it is unclear.
  function addTask(text, context, options) {
    options = options || {};
    let body = text.replace(/[,\s]+(?:remind me|please|thanks|ok|instead)(?:\s+please)?\s*[.!]*$/i, "");
    const p = pullPriority(hideAndKeep(body));
    const quoted = body.match(/"[^"]+"|“[^”]+”|(?<=^|[\s:])'[^']+(?:'\w[^']*)*'(?=$|[\s,.;:!?])/);
    body = p.text.replace(/\u0003(\d+)\u0003/g, (m, i) => hideAndKeep.saved[i]);
    const beforeTask = body.match(new RegExp("^(?:(" + NUM + "|half\\s+an|an?)\\s+(minute|hour|day|week)s?|(?:the\\s+)?(day|just|right))\\s+(before|after)\\s+(.+?)(?:\\s+to\\s+(.+))?$", "i"));
    if (beforeTask) {
      const near = findTask(beforeTask[5], context);
      if (near.many) return which(near.many);
      if (near.task && !beforeTask[6]) return ask("What should the reminder say?");
      if (near.task) return besideTask(near.task, beforeTask, context);
      if (beforeTask[6] && !findWhen(beforeTask[5], context).found) return ask("I can’t find " + quote(beforeTask[5]) + " in your tasks. When should I remind you?");
    }
    const anchored = anchorToTask(body, context);
    if (anchored && anchored.question) return anchored;
    if (anchored) body = anchored.text;
    const when = findWhen(body, context);
    if (anchored) when.date = anchored.date;
    let title = dropMarks(when.rest).replace(/^(?:also|then)\s+/i, "");
    // A quoted name is the whole title.
    if (quoted && /^[\s\u0002,.]*$/.test(when.rest.replace(quoted[0], "").replace(/\b(?:task|called|named|reminder|to|for)\b/gi, ""))) title = quoted[0].slice(1, -1);
    title = title.replace(/^(?:"([^"]+)"|“([^”]+)”|'(.+)')$/, (m, a, b, c) => a || b || c).replace(/\s*,\s*,\s*/g, ", ");
    title = tidy(title.replace(/^(?:a|an)\s+(?:(?:task|reminder)\s+(?:to|for|about)\s+)?(?=\S{2})/i, ""));
    settleTime(when, title, context);
    if (!title || VAGUE_TITLE.test(title) || /^(?:if|unless|when)\b/i.test(title)) return ask(when.found ? "What should I add for then?" : "What should the task say?");
    if (NEEDS_OBJECT.test(title) && !context.earlier) return ask("Who or what is that for: " + quote(title) + "?");
    if (PRONOUN_END.test(title) && !context.earlier && contentStems(title).length < 3) return ask("Who or what do you mean in " + quote(title) + "?");
    if (when.problem) return ask(when.problem);
    if (when.others && !when.rule) return ask("Which day should I use: " + [when.date, ...when.others].map(niceDay).join(" or ") + "?");
    if (when.ask) return ask(when.ask);
    if (when.extraTimes > 0) return ask("I see more than one time there. Which one is for " + quote(title) + "?");
    if (when.vague && !when.date) return ask(when.vague);
    const s = schedule(when, context);
    if (s.due && when.passedToday) return ask(clockLabel(s.time) + " has already passed today. Which day did you mean?");
    const twin = context.tasks.find(t => t.status !== "done" && wordsOf(t.title).join(" ") === wordsOf(title).join(" ") && (!s.due || t.due === s.due));
    // Same task, new date: it is more likely a move than a second copy.
    const own = !twin && s.due && !s.repeat && findTask(title.replace(/^(?:finish|complete|do)\s+(?=\S+\s*\S)/i, ""), context);
    if (own && own.task && own.task.due !== s.due && (own.exact || /^(?:finish|complete)\s/i.test(title))) return ask(quote(own.task.title) + " is already on your list" + (own.task.due ? " for " + niceDay(own.task.due) : "") + ". Move it to " + niceDay(s.due) + ", or add a second one?");
    if (twin && !s.repeat) return ask(quote(twin.title) + " is already on your list" + (twin.due ? " for " + niceDay(twin.due) : "") + ". Add another one?");
    const action = { type: "add_task", title, due: s.due || null };
    if (s.time) action.dueTime = s.time;
    if (p.priority) action.priority = p.priority;
    if (options.area) action.area = options.area;
    if (options.alarm) action.alarm = true;
    if (s.repeat) action.repeat = s.repeat;
    return propose(action);
  }
  function hideAndKeep(text) {
    hideAndKeep.saved = [];
    return text.replace(/"[^"]*"|“[^”]*”/g, q => "\u0003" + (hideAndKeep.saved.push(q) - 1) + "\u0003");
  }
  // "remind me 30 minutes before standup to print the agenda"
  function besideTask(task, m, context) {
    const n = (m[1] ? (/half/i.test(m[1]) ? 0.5 : toNumber(m[1].toLowerCase())) : 1) * (/before/i.test(m[4]) ? -1 : 1), unit = (m[2] || m[3]).toLowerCase();
    if (!task.due) return ask(quote(task.title) + " has no date yet. When should I remind you?");
    const action = { type: "add_task", title: tidy(m[6]), due: task.due };
    if (unit === "minute" || unit === "hour" || unit === "just" || unit === "right") {
      if (!task.dueTime) return ask(quote(task.title) + " has no time yet. When should I remind you?");
      const at = minutesOf(task.dueTime) + (unit === "hour" ? 60 * n : unit === "minute" ? n : 0);
      action.due = addDays(task.due, Math.floor(at / 1440)); action.dueTime = timeOf(at);
    } else action.due = addDays(task.due, n * (unit === "week" ? 7 : 1));
    return action.due < context.today ? ask("That time has already passed. When should I remind you?") : propose(action);
  }
  // "two days after the contract review" takes its date from that task.
  function anchorToTask(text, context) {
    const m = text.match(new RegExp("\\s*\\b(?:(" + NUM + "|a|an)\\s+(day|week)s?|the\\s+day)\\s+(after|before)\\s+(?!tomorrow\\b|that\\b|this\\b|it\\b)(.+)$", "i"));
    if (!m) return null;
    const found = findTask(m[4], context);
    if (!found.task) return found.many ? which(found.many) : null;
    if (!found.task.due) return ask(quote(found.task.title) + " has no date yet. Which day should I use?");
    const n = (m[1] ? toNumber(m[1].toLowerCase()) : 1) * (/week/i.test(m[2] || "") ? 7 : 1) * (/before/i.test(m[3]) ? -1 : 1);
    return { text: text.slice(0, m.index), date: addDays(found.task.due, n) };
  }

  // ---------- Changing a task that exists ----------
  // Split "X to Friday 5pm" at the first joining word whose right side is only a date or time.
  function splitTarget(text, context) {
    const joins = /\s+(?:over\s+|back\s+|up\s+|forward\s+|out\s+)?(?:to|until|till|til|for|on|by|at|into)\s+/gi;
    const hidden = hideQuotes(text);
    let m;
    while ((m = joins.exec(hidden))) {
      const right = text.slice(m.index + m[0].length), left = text.slice(0, m.index);
      const bare = right.match(/^(\d{1,2})$/);
      if (bare && Number(bare[1]) >= 1 && Number(bare[1]) <= 12 && /\bto\s+$/i.test(m[0])) return { left, when: { ...findWhen("", context), found: true, open: hour(bare[1], 0, "").open ? hour(bare[1], 0, "") : null, time: bare[1] === "12" ? "12:00" : null } };
      const early = right.match(/^(\d{1,2})\s+(.+)$/);
      if (early && Number(early[1]) >= 1 && Number(early[1]) <= 12) {
        const day = findWhen("on " + early[2], context);
        if (day.date && !day.time && !dropMarks(day.rest).replace(/^on$/i, "")) return { left, when: { ...day, open: hour(early[1], 0, "") && hour(early[1], 0, "").open ? hour(early[1], 0, "") : null, time: early[1] === "12" ? "12:00" : null } };
      }
      const when = findWhen("to " + right.replace(/[,\s]*(?:instead|please|too|as well|now|same time|at the same time)\s*[.!]*$/i, ""), context);
      if (when.found && !dropMarks(when.rest).replace(/^to$/i, "")) return { left, when, by: /\bby\s+$/i.test(m[0]) };
      joins.lastIndex = m.index + m[0].length - 1;
    }
    return null;
  }

  function applyWhen(task, when, context, by) {
    if (when.problem) return ask(when.problem);
    if (when.rule) { const s = schedule({ ...when, date: when.date || null }, { ...context }); return propose(update(task, { repeat: s.repeat, ...(when.date || !task.due ? { due: s.due } : {}), ...(when.time ? { dueTime: when.time } : {}) }, context)); }
    settleTime(when, task.title, context, task.dueTime);
    if (when.ask) return ask(when.ask);
    if (when.vague && !when.date) return ask(when.vague);
    if (when.others) return ask("Which day should I use: " + [when.date, ...when.others].map(niceDay).join(" or ") + "?");
    const changes = {};
    if (when.date) changes.due = when.date;
    if (when.time) changes.dueTime = when.time;
    if (when.time && !when.date && !task.due) changes.due = when.time > context.clock ? context.today : addDays(context.today, 1);
    if (!Object.keys(changes).length) return ask("When should " + quote(task.title) + " move to?");
    return propose(update(task, changes, context));
  }

  // "by two days", "30 minutes later", "an hour earlier"
  const SHIFT_BY = new RegExp("^(.*?)\\s*\\b(?:back\\s+|forward\\s+|out\\s+)?(?:by\\s+)?(?:(" + NUM + "|half\\s+an|an?|a\\s+couple\\s+of|a\\s+few)\\s+(minute|hour|day|week|month)s?)(?:\\s+(later|earlier|back|forward|sooner))?$", "i");
  function shiftBy(text, context, verb) {
    const m = text.match(SHIFT_BY);
    if (!m || !m[1].trim()) return null;
    const found = findTask(m[1], context);
    if (!found.task) return found.none ? null : missing(found, "move");
    const task = found.task, word = m[2].toLowerCase(), unit = m[3].toLowerCase();
    if (/few/.test(word)) return ask("How many " + unit + "s?");
    let n = /half/.test(word) ? 0.5 : /couple/.test(word) ? 2 : toNumber(word);
    if (/earlier|sooner|forward/i.test(m[4] || "") || !m[4] && /^(?:bring|prepone|advance)/i.test(verb)) n = -n;
    if (unit === "minute" || unit === "hour") {
      if (!task.dueTime) return ask(quote(task.title) + " has no time yet. What time should it be?");
      const minutes = minutesOf(task.dueTime) + n * (unit === "hour" ? 60 : 1), days = Math.floor(minutes / 1440);
      return propose(update(task, { dueTime: timeOf(minutes), ...(days ? { due: addDays(task.due, days) } : {}) }, context));
    }
    // An overdue task moves from today, not from a day that has gone.
    const base = task.due && task.due >= context.today ? task.due : context.today;
    const due = unit === "month" ? addMonths(base, n) : addDays(base, n * (unit === "week" ? 7 : 1));
    return due < context.today ? ask("That would put " + quote(task.title) + " in the past. Which day did you mean?") : propose(update(task, { due }, context));
  }

  const MOVE = /^(?:move|shift|push|reschedule|re-schedule|postpone|delay|defer|bump|bring(?:\s+forward)?|prepone|advance|put\s+off|put|change|update|set|switch|make|carry|drag|do)\s+/i;
  function moveTasks(text, context) {
    const verb = text.match(MOVE);
    if (!verb) return null;
    const name = verb[0].trim().toLowerCase();
    const strict = /^(?:put|change|update|set|switch|make|do|bring)$/.test(name);
    let body = text.slice(verb[0].length).replace(/\s*,?\s*(?:instead|please)\s*[.!]*$/i, "").replace(/\s*,\s*(?:same time|at the same time|keep(?:ing)? the (?:same )?time)$/i, "").replace(/\s+forward(?=\s+to\b)/i, "");
    // "make it the 20th for the school fees"
    const late = body.match(/^it\s+(.+?)\s+for\s+(?!\d)(.+)$/i);
    if (late) {
      const when = findWhen("to " + late[1], context), found = findTask(late[2], context);
      if (when.found && !dropMarks(when.rest).replace(/^to$/i, "") && found.task) return applyWhen(found.task, when, context);
    }
    const by = shiftBy(body, context, name);
    if (by) return by;
    const target = splitTarget(body.replace(/\s+from\s+(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?|yesterday)\s+(?=to\s)/i, " "), context);
    if (target) {
      const left = target.left.replace(/\s+(?:time|start time|due date|deadline|date)$/i, "").replace(/^(?:the\s+)?(?:time|date|due date|deadline)\s+(?:of|for)\s+/i, "");
      const right = moveSeveral(left, target, body, context);
      if (right) return right;
      const set = findSet(left, context);
      if (set) {
        if (set.unfiltered) return ask("Which tasks should I move?");
        if (!set.tasks.length) return { actions: [], message: "There is nothing to move there." };
        const each = set.tasks.map(t => applyWhen(t, { ...target.when }, context));
        return each.find(r => r.question) || { actions: each.flatMap(r => r.actions) };
      }
      const found = findTask(left, context);
      if (found.task) return applyWhen(found.task, target.when, context);
      const several = splitList(left).map(part => findTask(part, context));
      if (several.length > 1 && several.every(f => f.task)) {
        const each = several.map(f => applyWhen(f.task, { ...target.when }, context));
        return each.find(r => r.question) || { actions: each.flatMap(r => r.actions) };
      }
      if (strict && found.none) return null;
      if (/^(?:the\s+)?(?:rest|others?|extras?|everything else|whatever|what)\b/i.test(left)) return ask("Which tasks should stay, and which should move?");
      return missing(found, "move");
    }
    const when = findWhen(body, context), object = dropMarks(when.rest);
    if (when.found) {
      const found = findTask(object, context);
      if (found.task && (when.date || when.time || when.vague || when.open || when.problem)) return applyWhen(found.task, when, context);
      if (strict && found.none) return null;
      return missing(found, "move");
    }
    if (strict) return null;
    const set = findSet(object, context);
    const found = set ? { vague: true } : findTask(object, context);
    return found.task ? ask("When should " + quote(found.task.title) + " move to?") : missing(found, "move");
  }
  // "X to Friday and Y to Monday", or "X to Friday and Y too"
  function moveSeveral(left, target, body, context) {
    const pieces = hideQuotes(body).split(/\s*(?:,\s*and\s+|,\s*|\s+and\s+)/i);
    if (pieces.length < 2) return null;
    const actions = [];
    let shared = null, waiting = [];
    let at = 0;
    for (const piece of pieces) {
      const start = body.indexOf(piece.replace(/\u0001+.*$/, ""), at), text = body.slice(start < 0 ? at : start, (start < 0 ? at : start) + piece.length);
      at = (start < 0 ? at : start) + piece.length;
      const t = splitTarget(text, context);
      const found = findTask((t ? t.left : text).replace(/\s+(?:too|as well|also)$/i, ""), context);
      if (!found.task || context.tasks.length === 0) return null;
      if (t) { shared = t.when; waiting.concat(found.task).forEach(task => actions.push([task, { ...t.when }])); waiting = []; }
      else if (shared) actions.push([found.task, { ...shared }]);
      else waiting.push(found.task);
    }
    if (waiting.length || new Set(actions.map(a => a[0].id)).size !== pieces.length) return null;
    const each = actions.map(([task, when]) => applyWhen(task, when, context));
    return each.find(r => r.question) || { actions: each.flatMap(r => r.actions) };
  }
  const splitList = text => text.split(/\s*,\s*(?:and\s+)?|\s+(?:and|&|aur)\s+/i).map(s => s.replace(/^(?:both|either)\s+/i, "").trim()).filter(Boolean);

  function editTask(text, context) {
    let m;
    if (/^(?:replace|exchange)\s+(.+?)\s+(?:with|by|for)\s+/i.test(text)) return ask("Should I rename the old task, or delete it and add a new one?");
    const one = (phrase, doing, then) => { const f = findTask(phrase, context); return f.task ? then(f.task) : missing(f, doing); };
    // Titles. Quoted names first, because a name can contain "to".
    const Q = "(?:\"([^\"]+)\"|“([^”]+)”|'((?:[^']|'(?=\\w))+)')";
    if ((m = text.match(new RegExp("^(?:rename|retitle|change|update|edit)\\s+(?:the\\s+)?(?:(?:title|name)\\s+of\\s+|task\\s+)?" + Q + "\\s+(?:to|as|into)\\s+(.+)$", "i"))))
      return one(m[1] || m[2] || m[3], "rename", t => propose(update(t, { title: tidy(m[4]) }, context)));
    if ((m = text.match(/^(?:rename|retitle|reword)\s+(.+?)\s+(?:to|as|into)\s+(.+)$/i)) || (m = text.match(/^(?:change|update|edit)\s+(?:the\s+)?(?:title|name|wording)\s+(?:of|for|on)\s+(.+?)\s+to\s+(.+)$/i)))
      return one(m[1], "rename", t => propose(update(t, { title: tidy(m[2]) }, context)));
    if ((m = text.match(/^(?:rename|retitle|reword)\s+(.+)$/i))) return one(m[1], "rename", t => ask("What should " + quote(t.title) + " be called?"));
    // Dates and repeats that go away
    if ((m = text.match(/^(?:remove|clear|delete|drop|take|get rid of|lose)\s+(?:the\s+)?(due date|due time|deadline|date|time|day)\s+(?:on|from|off|of|for)\s+(?:of\s+)?([^,]+)(?:,.*)?$/i)))
      return one(m[2], "change", t => propose(update(t, /time/i.test(m[1]) ? { dueTime: "" } : { due: null, dueTime: "" }, context)));
    if ((m = text.match(/^(?:stop|end)\s+(.+?)\s+(?:from\s+)?(?:repeating|recurring)$/i)) || (m = text.match(/^(?:stop|end|cancel)\s+(?:repeating|the\s+repeats?\s+(?:on|for|of))\s+(.+)$/i)) || (m = text.match(/^(?:make\s+)?(.+?)\s+(?:should\s+)?(?:not\s+repeat|stop\s+repeating|no longer repeats?)(?:\s+any\s?more)?$/i)))
      return one(m[1], "change", t => propose(update(t, { repeat: null }, context)));
    // Priority
    if ((m = text.match(new RegExp("^(?:lower|reduce|decrease|raise|increase|change|set|bump up|drop)\\s+(?:the\\s+)?priority\\s*(?:(?:of|for|on)\\s+(.+?))?(?:\\s+to\\s+" + LEVEL + ")?$", "i")))) {
      const verb = text.split(" ")[0].toLowerCase();
      return one(m[1] || "it", "change", t => {
        if (m[2]) return propose(update(t, { priority: PRIORITY[m[2].toLowerCase()] }, context));
        const steps = ["Low", "Medium", "High"], at = steps.indexOf(t.priority || "Medium");
        if (/^(?:change|set)$/.test(verb)) return ask("Should " + quote(t.title) + " be high, medium or low priority?");
        const next = steps[at + (/^(?:raise|increase|bump)$/.test(verb) ? 1 : -1)];
        return next ? propose(update(t, { priority: next }, context)) : { actions: [], message: quote(t.title) + " is already " + steps[at].toLowerCase() + " priority." };
      });
    }
    if ((m = text.match(new RegExp("^(?:change|set|update|make|turn)\\s+(?:the\\s+)?(.+?)(?:'s)?\\s+priority\\s+(?:to|as|=)?\\s*" + LEVEL + "$", "i"))))
      return one(m[1], "change", t => propose(update(t, { priority: PRIORITY[m[2].toLowerCase()] }, context)));
    if ((m = text.match(new RegExp("^(?:the\\s+)?priority\\s+(?:of|for|on)\\s+(.+?)\\s+(?:should\\s+be|is|to|must\\s+be)\\s+(?:now\\s+)?" + LEVEL + "$", "i"))))
      return one(m[1], "change", t => propose(update(t, { priority: PRIORITY[m[2].toLowerCase()] }, context)));
    if ((m = text.match(new RegExp("^(?:make|mark|set|put|change|bump|turn|move|keep)\\s+(.+?)\\s+(?:(?:as|to|at|in|on|down|up|a|back)\\s+)*" + LEVEL + "([\\s-]+priority)?(?:\\s+(?:now|please))?$", "i"))) && (m[3] || !/^(?:put|move|turn)/i.test(text)))
      return one(m[1], "change", t => propose(update(t, { priority: PRIORITY[m[2].toLowerCase()] }, context)));
    if ((m = text.match(new RegExp("^(.+?)\\s+(?:should\\s+(?:now\\s+)?be|is(?:\\s+now)?|needs\\s+to\\s+be|must\\s+be|has|ko)\\s+(?:a\\s+)?(high|top|medium|normal|low)[\\s-]+priority(?:\\s+(?:now|please|kar\\s?do|karo|kardo))*$", "i")))) {
      const f = findTask(m[1], context);
      if (f.task) return propose(update(f.task, { priority: PRIORITY[m[2].toLowerCase()] }, context));
      if (!f.none) return missing(f, "change");
    }
    if ((m = text.match(/^(.+?)\s+(?:isn'?t|is\s+not|is\s+no\s+longer|no\s+longer|aren'?t)\s+(?:that\s+|so\s+|a\s+)?(?:urgent|important|high[\s-]+priority)(?:\s+any\s?more|\s+now)?$/i)))
      return one(m[1], "change", t => propose(update(t, { priority: "Medium" }, context)));
    // Alarm on a task that exists
    if ((m = text.match(/^(?:set|put|turn on|add)\s+(?:an?\s+)?alarm\s+(?:on|for)\s+(.+)$/i))) {
      const f = findTask(m[1], context);
      if (f.task) return propose(update(f.task, { alarm: true }, context));
      if (f.many) return which(f.many);
    }
    // "add 4pm to the call the bank task", "give groceries a due date of Saturday"
    if ((m = text.match(/^add\s+(.+?)\s+to\s+(.+)$/i)) && !/\blist\b/i.test(m[2])) {
      const when = findWhen("at " + m[1].replace(/^at\s+/i, ""), context);
      if (when.found && !dropMarks(when.rest).replace(/^at$/i, "")) return one(m[2], "change", t => applyWhen(t, when, context));
    }
    if ((m = text.match(/^give\s+(.+?)\s+(?:a|the)\s+(?:due\s+date|deadline|date|time)\s+(?:of|on)?\s*(.+)$/i)))
      return one(m[1], "change", t => applyWhen(t, findWhen("on " + m[2], context), context));
    // Repeats that change
    if ((m = text.match(/^(?:make|set|have|let|change)\s+(.+?)(?:\s+instead\s+of\s+.+)?$/i))) {
      const when = findWhen(m[1], context);
      if (when.rule) { const f = findTask(dropMarks(when.rest).replace(/\s+(?:repeat|repeats|recur|happen|to)$/i, ""), context); if (f.task) return applyWhen(f.task, when, context); if (f.many) return which(f.many); }
    }
    // Renaming with "change A to B", when B is neither a date nor a priority
    if ((m = text.match(/^(?:change|update|edit)\s+(.+?)\s+to\s+(.+)$/i))) {
      const when = findWhen("to " + m[2], context);
      if (!when.found || dropMarks(when.rest).replace(/^to$/i, "")) return one(m[1], "rename", t => propose(update(t, { title: tidy(m[2]) }, context)));
    }
    if (/^(?:change|update|edit|alter)\s+\S+/i.test(text) && !splitTarget(text, context) && !findWhen(text, context).found) {
      const f = findTask(text.replace(/^\S+\s+/, ""), context);
      return f.task ? ask("What should change about " + quote(f.task.title) + "?") : missing(f, "change");
    }
    return null;
  }

  // Statements about a task that exists: "the dentist is at 5pm, not 4", "pitch deck to Thursday"
  function statedChange(text, context) {
    let m;
    const only = phrase => { const w = findWhen("to " + phrase, context); return w.found && !dropMarks(w.rest).replace(/^to$/i, "") ? w : null; };
    const strong = phrase => { const f = findTask(phrase, context); return f.task || f.many ? f : null; };
    const settle = (f, when) => (f.task ? applyWhen(f.task, when, context) : which(f.many));
    // "gym tomorrow instead of today": the first date is the new one.
    if ((m = text.match(/^(.+?)\s+(?:instead\s+of|rather\s+than)\s+(.+)$/i)) && (only(m[2]) || /^\d{1,2}$/.test(m[2]))) {
      const when = findWhen(m[1], context), f = when.found && strong(dropMarks(when.rest));
      if (f) return settle(f, when);
    }
    const body = text.replace(/,?\s+(?:not|instead\s+of|rather\s+than)\s+(?:at\s+)?[\w:. ]+$/i, "").replace(/\s+(?:now|instead|please)$/i, "");
    if ((m = body.match(/^(.+?)\s+(?:is|starts|will\s+be|has\s+moved|moved|got\s+moved|has\s+been\s+moved)\s+(?:now\s+)?(?:(?:at|on|to)\s+)?(.+)$/i))) {
      const when = only(m[2]), f = when && strong(m[1]);
      // "The plumber is coming on Wednesday" is about the visit, not about the task "Call plumber".
      const contact = f && f.task && contentStems(f.task.title).find(t => /^(?:call|phon|email|messag|text|ring|ask|tell|remind)$/.test(t));
      if (f && (contact && !contentStems(m[1]).includes(contact) || /\b(?:coming|arriving|visiting)\b/i.test(body))) return f.task ? ask("Should I move " + quote(f.task.title) + ", or add a new task?") : which(f.many);
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^(.+?)\s*[:,\-]\s*(?:set|move|push|do|make|put|shift|reschedule|change)\s+(?:it\s+)?(?:(?:to|for|on|by)\s+)?(.+)$/i))) {
      const when = only(m[2]), f = when && strong(m[1]);
      if (f) return settle(f, when);
    }
    if ((m = body.match(/(?:can'?t|cannot|won'?t|not\s+able\s+to|unable\s+to)\s+(?:make\s+(?:it\s+(?:to|for)\s+)?|do\s+|go\s+to\s+|get\s+to\s+|attend\s+|be\s+at\s+)?(.+?)(?:\s+(?:today|tomorrow|tonight|this\s+\w+))?\s*[,;.\-]\s*(?:can\s+we\s+(?:do|move\s+it\s+to)\s+|let'?s\s+(?:do|say)\s+|how\s+about\s+|make\s+it\s+|move\s+it\s+to\s+)?(.+)$/i))) {
      const when = only(m[2]), f = when && strong(m[1]);
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^(.+?)\s+(?:today|abhi|now)\s+nahi+n?\s*,?\s*(.+?)(?:\s+(?:kar\w*|hoga|hogi))?$/i))) {
      const when = only(m[2]), f = when && strong(m[1]);
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^([^:]+?)\s*:(?!\d)\s*(.+)$/)) && !/^(?:add|task|todo|remind)/i.test(m[1])) {
      const when = only(m[2]), f = when && strong(m[1]);
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^(.+?)\s+can\s+(?:wait|go|be\s+done|happen)\s+(?:until|till|to|on|by)?\s*(.+)$/i))) {
      const when = only(m[2]), f = when && strong(m[1]);
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^(.+?)\s+(?:is|was|got|has\s+been)\s+(?:cancell?ed|called\s+off)\b/i))) {
      const f = strong(m[1]);
      return f && f.task ? ask("Should I delete " + quote(f.task.title) + "?") : f ? which(f.many) : nothing();
    }
    if (/\binstead$/i.test(text)) {
      const when = findWhen(body, context), f = when.found && strong(dropMarks(when.rest));
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^(?:let'?s\s+)?do\s+(.+)$/i))) {
      const when = findWhen(m[1], context), f = when.date && strong(dropMarks(when.rest));
      if (f) return settle(f, when);
    }
    if ((m = body.match(/^(.+?)\s+(?:goes\s+|go\s+)?to\s+(.+)$/i))) {
      const when = only(m[2]);
      if (when) {
        const set = findSet(m[1], context);
        if (set && set.tasks.length) return { actions: set.tasks.flatMap(t => applyWhen(t, { ...when }, context).actions) };
        const f = strong(m[1]);
        if (f) return settle(f, when);
      }
    }
    // Hindi order: "gym kal subah 7 baje kar do", "pitch deck ko Friday pe shift karo"
    if ((m = text.match(/^(.+?)\s+(?:shift\s+|move\s+|postpone\s+)?(?:kar\s?do|kardo|karo|kar\s?dena|rakh\s?do)$/i))) {
      const when = findWhen(m[1], context);
      if (when.found) { const f = findTask(dropMarks(when.rest).replace(/\s+(?:ko|ka|ki|pe|par)$/i, ""), context); if (f.task || f.many) return settle(f, when); if (f.vague) return missing(f, "move"); }
    }
    return null;
  }

  const DONE_WORDS = "(?:done|finished|complete|completed|sorted|over|sent|paid|fixed|submitted|booked|bought|returned|sold|cleaned|ready|taken\\s+care\\s+of|off\\s+my\\s+(?:list|plate))";
  function completeTasks(text, context) {
    if (/\b(?:not|never|n't)\s+(?:\w+\s+)?(?:done|finished|complete|completed|ready)\b/i.test(text)) return nothing();
    let m, phrase = null, sure = true;
    if ((m = text.match(/^(?:✅|☑️?|✔️?|\[x\])\s*(.+)$/iu))) phrase = m[1];
    else if ((m = text.match(/^(?:mark|set)\s+(.+?)\s+(?:(?:as|to)\s+)?(?:done|complete|completed|finished|closed)(?:\s+(?:please|now))?$/i))) phrase = m[1];
    else if ((m = text.match(/^(?:tick|check|cross|strike)\s+off\s+(.+)$/i)) || (m = text.match(/^(?:tick|check|cross|strike)\s+(.+?)\s+off(?:\s+(?:my|the)\s+list)?$/i))) phrase = m[1];
    else if ((m = text.match(/^(?:i(?:'ve|\s+have|\s+am|'m)?\s+)?(?:just\s+|already\s+|now\s+)?(?:done|finished|completed|complete|close|closed)(?:\s+with)?\s*[:\-]?\s+(.+)$/i))) phrase = m[1];
    else if ((m = text.match(new RegExp("^(.+?)\\s*(?:[,\\-:\u2013\u2014]\\s*)?(?:(?:is|are|was|were|has\\s+been|have\\s+been|both|all|now|already|that's|it's|that\\s+is|got|gets)\\s+)*" + DONE_WORDS + "(?:\\s+(?:now|already|today|yesterday))?$", "i")))) { phrase = m[1]; sure = !/\bready$/i.test(text); }
    else if ((m = text.match(/^(.+?)\s+(?:ho\s*(?:gaya|gayi|gaye|chuka)|(?:kar|bhar|bhej|de|khareed|nipta|jama\s+kar)\s*(?:di|diya|diye|li|liya|chuka)|le\s+(?:aaya|aayi|liya|li)|khatam(?:\s+ho\s+gaya)?)(?:\s+hai)?$/i))) phrase = m[1];
    else {
      // "paid the electricity bill": a past verb whose task exists
      const past = text.replace(/^(?:i(?:'ve|\s+have)?|we(?:'ve)?)\s+/i, "").replace(/^(?:just|already|finally)\s+/i, "");
      const first = (wordsOf(past)[0] || "");
      if (!(IRREGULAR[first] && !["registration", "submission", "payment", "groceries", "chapters", "mom", "mother", "put", "read", "left"].includes(first)) && !(first.length > 4 && /ed$/.test(first) && !/^(?:need|feed|speed|bleed|breed|embed|exceed|proceed|succeed|unit|hundred|shed|red|bed)/.test(first))) return null;
      const f = findTask(past.replace(/\s+(?:yesterday|today|this\s+(?:morning|afternoon|evening)|last\s+night|earlier|already|,?\s*done)$/i, ""), context);
      if (f.task) return completed([f.task], context);
      if (f.many) return which(f.many);
      const several = splitList(past).map(part => findTask(part, context));
      return several.length > 1 && several.every(x => x.task) ? completed(several.map(x => x.task), context) : null;
    }
    phrase = phrase.replace(/^(?:off\s+)?(?:the\s+)?task\s+(?=\S)/i, "").replace(/\s+(?:yesterday|today|this\s+(?:morning|afternoon|evening)|last\s+night|already)$/i, w => (/\btoday/i.test(w) && SET_WORDS.test(phrase) ? w : ""));
    const set = findSet(phrase, context);
    if (set) return set.unfiltered ? ask("Which tasks are done?") : set.tasks.length ? completed(set.tasks, context) : { actions: [], message: "There is nothing open there." };
    const found = findTask(phrase, context);
    if (found.task) return sure ? completed([found.task], context) : ask("Is " + quote(found.task.title) + " done?");
    const parts = splitList(phrase).map(part => findTask(part.replace(new RegExp("\\s+(?:is\\s+|are\\s+)?" + DONE_WORDS + "$", "i"), ""), context));
    if (!found.many && parts.length > 1 && parts.every(p => p.task)) return completed(parts.map(p => p.task), context);
    if (found.none && findTask(phrase, context, { done: true }).task) return { actions: [], message: "That one is already done." };
    return missing(found, "mark as done");
  }
  function completed(tasks, context) {
    context.last = tasks[tasks.length - 1];
    return { actions: tasks.map(t => ({ type: "complete_task", id: t.id, title: t.title })) };
  }

  function reopenTask(text, context) {
    let m;
    if (!(m = text.match(/^(?:reopen|re-open|uncheck|untick|unmark|restore|bring\s+back)\s+(.+)$/i)) && !(m = text.match(/^mark\s+(.+?)\s+(?:as\s+)?(?:not\s+done|undone|open|incomplete|not\s+finished)(?:\s+again)?$/i))
      && !(m = text.match(/(?:didn'?t|did\s+not|haven'?t|have\s+not|not)\s+(?:actually\s+|really\s+)?(.+?)\s*[,.;]\s*(?:please\s+)?(?:put|add|move)\s+(?:it|that)\s+back\b.*$/i))) return null;
    const f = findTask(m[1], context, { done: true });
    if (f.task) { context.last = f.task; return propose({ type: "reopen_task", id: f.task.id, title: f.task.title }); }
    return f.many ? which(f.many) : ask("Which finished task should I reopen?");
  }

  function removeTask(text, context) {
    const cleared = text.match(/^(?:clear|empty|wipe)\s+(?:out\s+)?(.+)$/i);
    if (cleared && findSet(cleared[1], context)) return ask("Should those be deleted, or moved to another day?");
    let m = text.match(/^(?:delete|remove|cancel|scrap|drop|erase|get\s+rid\s+of|bin|trash)\s+(.+)$/i) || text.match(/^(.+?)\s+(?:(?:ko\s+)?(?:cancel|delete|remove)\s+(?:kar\s?do|karo|kardo)|hata\s*(?:do|dena|o))$/i);
    if (!m) return null;
    const phrase = m[1].replace(/\s+(?:from|off)\s+(?:my|the)\s+(?:list|tasks|planner)$/i, "").replace(/\s+(?:ka|ki|ko|instead)$/i, "");
    if (/^(?:all|everything|every|both)\b/i.test(phrase) || findSet(phrase, context)) return ask("Deleting several tasks at once is easy to regret. Which one should go?");
    const when = findWhen(phrase, context), f = findTask(when.date ? dropMarks(when.rest) : phrase, context);
    if (!f.task) return missing(f, "delete");
    context.last = f.task;
    return propose({ type: "remove_task", id: f.task.id, title: f.task.title });
  }

  function swapTasks(text, context) {
    const m = text.match(/^swap\s+(?:the\s+(?:dates?|days?|times?)\s+(?:of|for)\s+)?(.+?)\s+(?:and|with|for)\s+(.+)$/i);
    if (!m) return /^swap\b/i.test(text) ? ask("Which two tasks should I swap?") : null;
    const a = findTask(m[1], context), b = findTask(m[2], context);
    if (!a.task) return missing(a, "swap");
    if (!b.task) return missing(b, "swap");
    const slot = t => ({ due: t.due || null, dueTime: t.dueTime || "" });
    return propose(update(a.task, slot(b.task), context), update(b.task, slot(a.task), context));
  }

  // ---------- A day with limits ----------
  function planWithLimits(text, context) {
    const rest = text.match(/\b(?:move|push|shift|send|put|reschedule|bump)\s+(?:the\s+|all\s+the\s+|any\s+)?(?:rest|others|other\s+(?:ones|tasks)|extras?|remaining(?:\s+\w+)?|remainder|everything\s+else|whatever\s+(?:doesn'?t|does\s+not|won'?t)\s+fit|what\s+(?:doesn'?t|won'?t)\s+fit)\s+(?:over\s+)?(?:to|until|till|for|on)\s+(.+)$/i) || text.match(/[,;]\s*(?:and\s+)?(?:the\s+)?(?:rest|others|everything\s+else)\s+(?:to\s+|goes?\s+to\s+|can\s+(?:wait\s+(?:until|till)|go\s+to)\s+|on\s+)?(.+)$/i);
    if (!rest) return null;
    const when = findWhen("to " + rest[1].replace(/\s*(?:please|instead)?[.!]*$/i, ""), context);
    if (!when.date) return ask(when.vague || when.ask || "Which day should the rest move to?");
    const order = { High: 0, Medium: 1, Low: 2 };
    const day = context.tasks.filter(t => t.status !== "done" && t.due === context.today).sort((a, b) => order[a.priority || "Medium"] - order[b.priority || "Medium"]);
    const head = text.slice(0, rest.index);
    const count = head.match(new RegExp("\\b(?:only|just|no\\s+more\\s+than|at\\s+most|max(?:imum)?(?:\\s+of)?|up\\s+to|limit\\s+\\w+\\s+to)\\s+(?:\\w+\\s+){0,2}?(" + NUM + ")\\s+(?:things?|tasks?|items?)\\b", "i"));
    const hours = head.match(new RegExp("\\b(?:have|got|with|only)\\s+(?:only\\s+|just\\s+|about\\s+|around\\s+)?(half\\s+an|an?|" + NUM + ")\\s+(hour|minute)s?", "i"));
    const keep = head.match(/^\s*(?:just|only)\s+(?!\d|one\b|two\b|three\b|do\b|have\b)(.+?)\s+today\b()/i) || head.match(/\bkeep\s+(?:only\s+|just\s+)?(.+?)(?:\s+(?:for\s+|on\s+)?today)?\s*(?:,|\band\b|$)/i);
    let stay = null;
    if (keep) {
      const set = findSet(keep[1], context);
      if (set && !set.unfiltered) stay = set.tasks.map(t => t.id);
      else { const parts = splitList(keep[1]).map(p => findTask(p, context)); const bad = parts.find(p => !p.task); if (bad) return missing(bad, "keep"); stay = parts.map(p => p.task.id); }
    } else if (count) {
      const n = toNumber(count[1].toLowerCase());
      if (day.length > n && n > 0 && (day[n - 1].priority || "Medium") === (day[n].priority || "Medium")) return ask("Several tasks today have the same priority. Which " + n + " should stay?");
      stay = day.slice(0, n).map(t => t.id);
    } else if (hours) {
      if (day.some(t => !t.minutes)) return ask("I don’t know how long each task takes. Which ones should stay today?");
      let left = (/half/i.test(hours[1]) ? 0.5 : toNumber(hours[1].toLowerCase())) * (/hour/i.test(hours[2]) ? 60 : 1);
      stay = [];
      for (const t of day) { if (t.minutes > left) break; left -= t.minutes; stay.push(t.id); }
    }
    if (!stay) return ask("Which tasks should stay today?");
    const moving = day.filter(t => !stay.includes(t.id));
    if (!moving.length) return { actions: [], message: "Everything already fits today." };
    const each = moving.map(t => applyWhen(t, { ...when }, context));
    return each.find(r => r.question) || { actions: each.flatMap(r => r.actions) };
  }

  // ---------- Notes and pasted lists ----------
  const BULLET = /^\s*(?:[-*•\u2013]|\d{1,2}[.)]|\[\s?\]|☐)\s*(?:\[\s?\]\s*)?/;
  function taskLines(body) {
    const lines = String(body).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.some(l => /^\[[ x]?\]/i.test(l.replace(/^[-*]\s*/, "")))) return lines.filter(l => /^(?:[-*]\s*)?\[\s?\]/.test(l)).map(l => l.replace(BULLET, ""));
    const marked = lines.filter(l => /^(?:todo|to do|action)\s*[:\-]/i.test(l));
    if (marked.length) return marked.map(l => l.replace(/^(?:todo|to do|action)\s*[:\-]\s*/i, ""));
    return lines.filter(l => BULLET.test(l)).map(l => l.replace(BULLET, ""));
  }
  function listToTasks(raw, context) {
    // The list is in the message itself.
    let m = raw.match(/^(?:please\s+)?(?:here'?s\s+(?:my|the|a)\s+list\s*[,:.]?\s*)?(?:(?:can|could)\s+you\s+)?(?:turn|make|convert|create|add|split)\b[^:\n]*\b(?:tasks?|todos?|to-dos)\b[^:\n]*:\s*([\s\S]+)$/i);
    if (m && /\n|;/.test(m[1])) {
      const parts = /\n/.test(m[1]) ? m[1].split(/\n/).map(l => l.replace(BULLET, "").trim()) : m[1].split(";");
      return addAll(parts, context);
    }
    if (!/\b(?:turn|make|convert|create|copy|add|pull|get|extract|put)\b/i.test(raw) || !/\b(?:tasks?|todos?|to-dos|list)\b/i.test(raw)) return null;
    m = raw.match(/\b(?:notes?|todos?|to-dos|action\s+items)\b/i);
    if (!m || !context.notes.length && !/\bnotes?\b/i.test(raw) || /^\s*(?:note|save)\b/i.test(raw)) return null;
    if (/\bas\s+one\s+task\b/i.test(raw)) return null;
    // "add butter to the shopping note" adds to the note, not to the tasks.
    const stems = contentStems(raw.replace(/\b(?:turn|make|convert|create|copy|add|pull|get|extract|put|into|tasks?|notes?|todos?|to-dos|action|items?|from|my|the|unticked|unchecked|open|as|them|list|all|due|each|every|line|for)\b/gi, " "));
    const named = context.notes.map(note => ({ note, hits: contentStems(note.title).filter(t => stems.some(s => sameStem(s, t))).length })).filter(x => x.hits);
    const best = Math.max(0, ...named.map(x => x.hits)), top = named.filter(x => x.hits === best);
    if (!top.length) return ask(context.notes.length ? "Which note should I use?" : "I can’t find that note. Which one do you mean?");
    if (top.length > 1) return ask("Which note do you mean: " + top.map(x => quote(x.note.title)).join(" or ") + "?");
    const note = top[0].note;
    let lines = taskLines(note.body);
    if (!lines.length) return ask(quote(note.title) + " has no list in it. What should the task say?");
    // Lines that name another person belong to that person.
    if (lines.some(l => /^me\b/i.test(l))) lines = lines.filter(l => /^me\b/i.test(l)).map(l => l.replace(/^me\s*(?::|to\b|-)\s*/i, ""));
    const chosen = lines.filter(l => { const have = contentStems(l); return have.length && have.every(h => stems.some(s => sameStem(s, h))); });
    if (chosen.length) lines = chosen;
    const shared = findWhen(raw.replace(new RegExp(note.title.replace(/[^\w\s]/g, "."), "i"), "note"), context);
    return addAll(lines, context, shared.date || null);
  }
  function addAll(parts, context, date) {
    const results = parts.map(p => p.trim()).filter(Boolean).map(p => addTask(p, { ...context, earlier: true }));
    const actions = results.flatMap(r => r.actions);
    if (date) actions.forEach(a => { a.due = date; });
    const open = results.find(r => r.question);
    return actions.length || open ? { actions, question: open && open.question } : null;
  }

  // ---------- One clause ----------
  const COURTESY = /^(?:do\s+one\s+thing\b[\s,:]*|(?:hey|hi|hello|yo|ok|okay|so|well|right|oh|um|also|and|then|plus|but)\b[\s,!.]*|(?:aero|lyfe)\b[\s,!:]*|(?:please|kindly|pls|just)\s+|(?:can|could|will|would)\s+(?:you|u)\s+(?:please\s+|kindly\s+|just\s+)?|(?:would\s+it\s+be|is\s+it)\s+(?:possible|ok|okay|alright)\s+(?:for\s+you\s+)?to\s+(?=(?:add|move|push|shift|mark|set|delete|cancel|rename|postpone|reschedule|make)\b)|i(?:'d|\s+would)\s+like\s+(?:you\s+)?to\s+|i\s+want\s+you\s+to\s+|(?:go\s+ahead\s+and|let'?s|(?:can|could|shall)\s+we)\s+(?=(?:add|move|push|shift|mark|set|delete|cancel|rename|postpone|reschedule|snooze|do\s+.+\binstead)\b))/i;
  function stripCourtesy(text) {
    let out = text.trim();
    for (let i = 0; i < 6; i += 1) {
      const next = out.replace(COURTESY, "").trim();
      if (!next || next === out) break;
      out = next;
    }
    return out.replace(/[\s,]+(?:please|pls|thanks|thank you|thx|kindly|ok\??|will you|would you|for me)\s*[.!?]*$/i, "").trim() || out;
  }

  const SMALL_TALK = /^(?:thanks?(?:\s+(?:you|a lot|so much|again))?|thank\s+you.*|thx|ty|cheers|great|nice|cool|perfect|awesome|good\s+(?:morning|afternoon|evening|night|day)|hi+|hello+|hey+|yo|ok(?:ay)?|k|no|nope|nah|yes|yep|yeah|sure|fine|got\s+it|bye|see\s+you.*|lol|haha.*|happy\s+.+|merry\s+.+|congrats.*|hope\s+.+|how\s+are\s+you.*|never\s?mind(?:\s+.*)?|forget\s+(?:it|that|about\s+it)|cancel\s+that|stop|wait)[\s!.,]*$/i;
  const QUESTION = /^(?:what|what'?s|whats|when|when'?s|where|where'?s|who|who'?s|whom|which|why|how|how'?s|is|are|am|was|were|do\s+(?:i|we|you|they|my|any|the\s+\w+\s+(?:have|need))|does|did|has|have\s+i|had|should|would|could|can\s+(?:i|we)|may\s+i|shall|will\s+(?:i|it|there)|any|kya|kab|kitn[ei]|kaun|kahan)\b/i;
  const LOOK_UP = /^(?:read|find|search|look|compare|open|view|see|review|check)\b.*\b(?:my|notes?|tasks?|list|calendar|aloud|out|which|what)\b/i;
  const READ_ONLY = /^(?:show|list|tell\s+me|summari[sz]e|explain|count|give\s+me|display|recap|(?:check|see|find\s+out)\s+(?:if|whether|when|what|who|how)|plan\s+(?:out\s+|for\s+)?(?:(?:my|the|this|next|our)\s+)?(?:whole\s+|entire\s+)?(?:day|week|weekend|month|today|tomorrow|morning|afternoon|evening|schedule|tasks)|help\b|remind\s+me\s+(?:what|when|who|where|why|how|which|of\s+(?:what|my)))\b/i;
  const LEAVE_ALONE = /^(?:do\s+not|don'?t|dont|never|no\s+need\s+to\s+(?:add|move|change|remind))\s+(?!let\s+me\s+forget|forget)|^(?:add|change|do|move|delete)\s+nothing\b|^nothing\b|^leave\s+.+\s+(?:where|as|alone|how)\b|^(?:leave|keep)\s+(?:it|everything|things)\b|\bmat\s+(?:karo|karna|kar|add|hatao|dena)\b|\b(?:kuch|abhi)\s+mat\b/i;
  const MUSING = /^(?:(?:yesterday|last\s+(?:night|week|month))\b.*|(?:i|we)\s+(?:might|may|wish|love|hate|like|enjoy|think|thought|feel|felt|usually|always|often|never|sometimes|wonder|guess|hope|was|were|am\s+(?:so|really|very|just|not|thinking)|had|used\s+to|could|would)\b.*|i'?m\s+(?:so|really|very|just|not|thinking|tired|sad|bored|happy|stressed|busy|sick|travelling|traveling|away|free|done\s+for)\b.*|maybe\b.*|perhaps\b.*|what\s+if\b.*|if\s+i\b.*|(?:almost|nearly|half|partly|not\s+yet|still\s+not)\s+(?:done|finished|there|complete)?\b.*|(?:i|we)\s+(?:haven'?t|have\s+not|didn'?t|did\s+not|couldn'?t|hadn'?t|am\s+not|can'?t)\b.*)$/i;

  function readClause(raw, context) {
    let text = stripCourtesy(raw);
    if (!text || SMALL_TALK.test(text)) return nothing();
    let m;

    // Text to keep exactly as written. These come first, so dates inside them stay put.
    if ((m = text.match(/^(?:(?:add|make|take|save|create)\s+(?:this\s+)?(?:as\s+)?(?:a\s+)?note|note(?:\s+down)?|jot(?:\s+down)?|write\s+down|save\s+(?:this|that)\s+as\s+a\s+note)\b\s*(?:that\b|of\b|to\s+self\b|:|-|,)*\s*(.+)$/i)) && !/^notes\b/i.test(text)) return propose({ type: "add_note", body: m[1].trim() });
    if (/^(?:note|take a note|make a note|new note)\W*$/i.test(text)) return ask("What should the note say?");
    if ((m = text.match(/^(?:remember|learn|teach\s+aero)\s+that\b\s*:?\s*(.+)$/i))) return propose({ type: "memory_upsert", claim: tidy(m[1]), memoryType: "semantic", scope: "global" });
    if ((m = text.match(/^forget\s+(?:that|about|what\s+i\s+said\s+about)\s+(.+)$/i))) return propose({ type: "memory_forget", query: tidy(m[1]) });
    if ((m = text.match(/^(?:(?:my|a|our)\s+(?:new\s+)?goal\s+is\s+(?:to\s+)?|(?:add\s+(?:a\s+)?)?(?:new\s+)?goal\s*(?::|-|to\b)\s*|set\s+a\s+goal\s+(?:to|of)\s+)(.+)$/i))) return propose({ type: "add_goal", title: tidy(m[1]) });
    if ((m = text.match(/^(?:start|create|add|make|new|open|set\s+up)\s+(?:a\s+|an\s+)?(?:new\s+)?project\s*(?:called|named|for|:|-)?\s*(.+)$/i))) return propose({ type: "add_project", name: tidy(m[1].replace(/^["“']|["”']$/g, "")) });
    if ((m = text.match(/^(?:start|create|add|new|open)\s+(?:a\s+)?(?:new\s+)?doc(?:ument)?\s*(?:called|named|about|on|:|-)?\s*(.+)$/i))) return propose({ type: "add_doc", title: tidy(m[1]), body: "" });
    if ((m = text.match(/^(?:i'?m|i\s+am)\s+(?:learning|studying)\s+(.+?)(?:\s*,.*)?$/i)) || (m = text.match(/^add\s+(.+?)\s+to\s+my\s+learning$/i))) return propose({ type: "add_education", title: tidy(m[1]) });
    if ((m = text.match(/^(?:log|logged|i\s+(?:worked|spent)|worked|spent)\s+(?:on\s+)?(.+)$/i))) return logWork(m[1]);

    // One sentence this long is a pasted text, not a request.
    if (text.length > 320) return ask("That is a lot of text for one request. Should I read it as meeting notes?");
    const polite = context.polite || COURTESY.test(raw.trim());
    text = text.replace(polite ? /[\s.!?]+$/ : /[\s.!]+$/, "") || text;
    text = text.replace(/\s*\b(?:even\s+if\s+(?:it|there'?s|there\s+is).*|(?:i\s+)?don'?t\s+mind\s+(?:the\s+)?(?:clash|overlap).*|ignore\s+(?:the\s+)?(?:clash|conflict).*)$/i, () => { context.clashAllowed = true; return ""; });
    text = text.replace(/[,\s]+(?:but\s+only\s+)?(?:if|as\s+long\s+as|provided|unless)\s+(?:i'?m|i\s+am|that'?s|the\s+slot\s+is|it'?s|it\s+is|it)\s+(?:free|available|open|busy|not\s+free|booked|taken|clashes)\b.*$/i, () => { context.onlyIfFree = true; return ""; });
    text = text.replace(/[\s,]+(?:yaad\s+dila\s*(?:na|dena|do)?|(?:task\s+)?(?:bana|add\s+kar|daal)\s*(?:do|dena|lo)|note\s+kar\s*lo)[.!]*$/i, () => { context.hindiAdd = true; return ""; });

    if (LEAVE_ALONE.test(text) || context.hindi && /\b(?:kya|kab|kaun|kitn[aei]|kahan)\b/i.test(text)) return nothing();
    if ((m = reopenTask(text, context))) return m;
    // "On Thursday I need to pick up the suit": put the date after the request.
    if ((m = text.match(/^(.+?)[\s,]+((?:(?:i|we)\s+(?:also\s+)?(?:need|have|must|should|want|gotta|got)|remind\s+me|add|please)\b.+)$/i))) {
      const head = findWhen(m[1], context);
      if (head.found && !dropMarks(head.rest)) text = stripCourtesy(m[2]) + " " + m[1];
    }
    if (LOOK_UP.test(text) && !findWhen(text, context).found) return nothing();
    if (READ_ONLY.test(text) || QUESTION.test(text) || /\?\s*$/.test(raw) && !polite) return nothing();
    if ((m = statedChange(text, context))) return m;
    if ((m = text.match(/^(?:i|we)\s+(?:don'?t|do\s+not|no\s+longer)\s+(?:need|have|want)\s+(?:to\s+)?(.+?)(?:\s+any\s?more)?$/i))) {
      const f = findTask(m[1], context);
      return f.task ? ask("Should I delete " + quote(f.task.title) + "?") : nothing();
    }
    // "Can't do gym today, move it to tomorrow": remember which task the next part is about.
    if ((m = text.match(/^(?:(?:i|we)\s+)?(?:can'?t|cannot|won'?t|couldn'?t)\s+(?:do|make(?:\s+it\s+to)?|go\s+to|get\s+to|attend)\s+(.+)$/i))) {
      const f = findTask(dropMarks(findWhen(m[1], context).rest), context);
      if (f.task) context.last = f.task;
      return nothing();
    }
    if (MUSING.test(text)) return nothing();
    // "I sent the proposal today" reports something. It only matters if it finishes a task.
    const past = text.match(/^(?:i|we)(?:'ve|\s+have)?\s+(?:just\s+|already\s+|finally\s+)?(\w+)/i);
    if (past && !/^(?:need|got|have|left|put|read)$/i.test(past[1]) && (IRREGULAR[past[1].toLowerCase()] || /ed$/i.test(past[1]))) return completeTasks(text, context) || nothing();
    if ((m = text.match(/^(?:i|we)(?:'ll|\s+will|'m\s+going\s+to|\s+am\s+going\s+to|\s+shall)\s+(.+)$/i))) {
      const when = findWhen(m[1], context), found = findTask(dropMarks(when.rest), context);
      if (found.task) return when.date && when.date !== found.task.due ? ask("Should I move " + quote(found.task.title) + " to " + niceDay(when.date) + "?") : nothing();
      return ask("Should I add " + quote(dropMarks(when.rest) || m[1]) + " as a task?");
    }

    if ((m = planWithLimits(text, context))) return m;
    if ((m = swapTasks(text, context))) return m;
    if ((m = explicitAdd(text, context))) return m;
    if ((m = editTask(text, context))) return m;
    if ((m = completeTasks(text, context))) return m;
    if ((m = removeTask(text, context))) return m;
    if ((m = text.match(/^(?:skip|miss)\s+(.+)$/i))) {
      const found = findTask(dropMarks(findWhen(m[1], context).rest), context);
      if (found.task) return ask("Should I delete " + quote(found.task.title) + " or move it to another day?");
    }
    if (/^snooze\b/i.test(text)) {
      const when = findWhen(text.replace(/^snooze\s+/i, ""), context), found = findTask(dropMarks(when.rest).replace(/^snooze$/i, "it"), context);
      if (!found.task) return missing(found, "snooze");
      return when.found ? applyWhen(found.task, when, context) : propose(update(found.task, { due: addDays(context.today, 1) }, context));
    }
    if ((m = moveTasks(text, context))) return m;
    return looseAdd(text, context);
  }

  function logWork(text) {
    let hours = 0, body = text.replace(/[.!]+$/, "");
    const take = (pattern, factor) => { const m = body.match(pattern); if (m) { hours += (toNumber(m[1].toLowerCase()) || parseFloat(m[1])) * factor; body = body.replace(m[0], " "); } };
    take(/\b(\d+(?:\.\d+)?|an?|one|two|three|four|five|six)\s*(?:h|hrs?|hours?)\b/i, 1);
    take(/\b(\d+)\s*(?:m|mins?|minutes?)\b/i, 1 / 60);
    if (/\band\s+a\s+half\b/i.test(body)) { hours += 0.5; body = body.replace(/\band\s+a\s+half\b/i, " "); }
    body = tidy(body).replace(/^(?:on|of|for|doing|to)\s+/i, "").replace(/\s+(?:on|for|of)$/i, "").trim();
    return propose({ type: "log_work", text: body || "work session", hours: hours ? Math.round(hours * 100) / 100 : null });
  }

  const ADD_HEAD = new RegExp("^(?:add|create|make|set(?:\\s+up)?|new|put|give\\s+me|enter|record)\\s+(?:me\\s+)?(?:in\\s+)?(?:a\\s+|an\\s+|another\\s+|one\\s+|the\\s+)?(?:new\\s+)?(?:(" + LEVEL.slice(1, -1) + ")(?:[\\s-]+priority)?\\s+)?(?:(work|personal|health|research|education)\\s+)?(task|to-?do|reminder|alarm)\\b\\s*(?:called|named|titled|saying)?\\s*[:\\-]?\\s*(.*)$", "i");
  const REMIND = /^(?:remind\s+me(?:\s+again)?|nudge\s+me|ping\s+me|alert\s+me|wake\s+me(?:\s+up)?|reminder|remember|don'?t\s+(?:let\s+me\s+)?forget|do\s+not\s+(?:let\s+me\s+)?forget|make\s+sure\s+(?:that\s+)?i|to-?do|task|new\s+task)\b\s*[:\-]?\s*(.*)$/i;
  const NEED = /^(?:i|we)(?:'ve|\s+have|\s+also|\s+really)?\s*(?:'m\s+gonna\s+)?(?:still\s+|also\s+|just\s+|probably\s+)?(?:need|have|want|must|should|ought|gotta|got|has)\s*(?:got\s+)?(?:to\s+)?(.+)$|^(?:gonna\s+need\s+to|gotta|need\s+to|have\s+to|must|got\s+to)\s+(.+)$/i;

  function explicitAdd(text, context) {
    let m;
    // "add 3 tasks: a, b and c"
    if ((m = text.match(new RegExp("^(?:add|create|make|new)\\s+(?:these\\s+|the\\s+following\\s+)?(?:" + NUM + "\\s+)?(?:new\\s+)?(?:tasks|to-?dos|reminders|things)\\s*(?::|-|to\\s+do:)\\s*(.+)$", "i")))) return addAll(splitList(m[1]), context);
    if ((m = text.match(ADD_HEAD))) {
      const options = { area: m[2] && AREAS[m[2].toLowerCase()], alarm: /alarm/i.test(m[3]) };
      if (options.alarm) { const f = findTask(m[4].replace(/^(?:on|for)\s+/i, ""), context); if (f.task || f.many) return null; }
      const body = m[4].replace(/^(?:to|for|about|of|that\s+says)\s+(?=\S)/i, "$&");
      const result = addMany(stripAddLink(body), context, options);
      if (m[1] && result.actions[0]) result.actions[0].priority = PRIORITY[m[1].toLowerCase()];
      return result;
    }
    // "if Priya hasn't replied by Friday, remind me to call her"
    if ((m = text.match(/^(?:if|unless|when|once|after)\s+(.+?),\s*(?:please\s+)?(?:remind|nudge|ping)\s+me\s+(?:to\s+)?(.+)$/i))) {
      const own = findWhen(m[2], context), head = findWhen(m[1], context);
      if (!own.found && !head.date) return ask("When should I remind you?");
      const result = addTask(m[2], { ...context, earlier: true });
      if (!own.found && result.actions[0]) result.actions[0].due = head.date;
      return result;
    }
    if (/^wake\s+me\b/i.test(text)) return addTask("wake up " + text.replace(/^wake\s+me(?:\s+up)?\s*/i, ""), context, { alarm: true });
    if ((m = text.match(/^remind\s+me\s+(?:about|of)\s+(.+)$/i)) && !findWhen(m[1], context).found) {
      const f = findTask(m[1], context);
      if (f.task) return ask("When should I remind you about " + quote(f.task.title) + "?");
    }
    if ((m = text.match(REMIND))) return addMany(stripAddLink(m[1]), context, { alarm: /^wake/i.test(text) });
    // "remind me" after the date words: "tomorrow remind me to water the lawn"
    if ((m = text.match(/^(.+?)[\s,]+(?:remind|nudge|ping)\s+me\s+(?:to\s+|about\s+)?(.*)$/i))) {
      const head = findWhen(m[1], context);
      if (head.found && !dropMarks(head.rest)) return addMany(m[2] + " " + m[1], context);
      if (!m[2]) return addMany(m[1], context);
    }
    if ((m = text.match(NEED))) {
      const body = m[1] || m[2], when = findWhen(body, context);
      if (/^(?:a\s+|some\s+)?(?:break|rest|help|coffee|more\s+time|time|holiday)\b/i.test(body)) return nothing();
      return addMany(body, context, { when });
    }
    // "put X on my list", "put X on tomorrow"
    if ((m = text.match(/^(?:add|put|stick|get)\s+(.+?)\s+(?:on|to|in|onto)\s+(?:(today|tomorrow)(?:'s|’s)\s+|my\s+|the\s+)?(?:to-?do\s+)?(?:list|tasks|planner|agenda|schedule|calendar|plate)\b\s*(.*)$/i))) {
      const day = m[2] ? " " + m[2] : "";
      const f = findTask(m[1], context);
      if (day && f.task && (f.exact || /^put/i.test(text))) return applyWhen(f.task, findWhen("on" + day, context), context);
      return addMany(m[1] + day + (m[3] ? " " + m[3] : ""), context);
    }
    if (/^put\s/i.test(text)) return null;
    if ((m = text.match(/^add\s+(.+?)\s+(?:to|in|into)\s+(?:the\s+|my\s+)?(.+?)\s+note$/i))) {
      const stems = contentStems(m[2]), hits = context.notes.filter(n => contentStems(n.title).some(t => stems.some(s => sameStem(s, t))));
      return hits.length === 1 ? propose({ type: "update_note", id: hits[0].id, append: tidy(m[1]) }) : ask("Which note should I add that to?");
    }
    if ((m = text.match(/^add\s*:?\s+(.+)$/i))) {
      if (/^(?:it|that|this|them)\b/i.test(m[1])) return ask("What should I add?");
      const probe = findWhen("at " + m[1].split(/\s+to\s+/i)[0], context);
      if (/\s+to\s+/i.test(m[1]) && probe.found && !dropMarks(probe.rest).replace(/^at$/i, "")) return null;
      return addMany(m[1], context);
    }
    if ((m = text.match(/^(?:schedule|pencil\s+in|plan)\s+(.+)$/i))) {
      const when = findWhen(m[1], context), f = findTask(dropMarks(when.rest), context);
      if (f.task && f.exact && when.found) return applyWhen(f.task, when, context);
      return addMany(m[1].replace(/^(?:a|an)\s+/i, ""), context);
    }
    return null;
  }
  // "to call mum", "for Diwali shopping", "about rent": drop the joining word, but keep "for tomorrow".
  function stripAddLink(text) {
    const m = text.match(/^(?:to|that|about|of)\s+(.+)$/i) || text.match(/^for\s+(?!the\s+\d|\d|today|tomorrow|tonight|next|this|noon|midnight|yesterday)(.+)$/i);
    if (m && new RegExp("^" + WD + "\\b", "i").test(m[1])) return text;
    return m ? m[1] : text;
  }

  // One sentence can hold several tasks when each has its own date or its own quotes.
  function addMany(text, context, options) {
    const halves = splitDated(text, context);
    if (!halves) return addTask(text, context, options);
    const first = addTask(halves[0], context, options), rest = addMany(halves[1], { ...context, earlier: true }, options);
    return { actions: [...first.actions, ...rest.actions], question: first.question || rest.question };
  }
  function splitDated(text, context) {
    const hidden = hideQuotes(text);
    const cuts = [...hidden.matchAll(/\s*(?:,\s*and\s+|,\s*|\s+and\s+)(?=\S)/gi)];
    for (const cut of cuts) {
      const left = text.slice(0, cut.index), right = text.slice(cut.index + cut[0].length);
      const bothQuoted = /\u0001/.test(hidden.slice(0, cut.index)) && hidden[cut.index + cut[0].length] === "\u0001";
      const a = findWhen(left, context), b = findWhen(right, context);
      const joined = /\band\b/i.test(cut[0]);
      const dated = w => w.date || w.either || joined && (w.time || w.open) || w.vague && w.span;
      if (bothQuoted || dated(a) && dated(b) && contentStems(dropMarks(b.rest)).length && !/^(?:it|high|low|medium|due|remind)\b/i.test(right) && contentStems(dropMarks(a.rest)).length) {
        // "call the vet on Monday and the groomer on Tuesday": the second one needs the verb too.
        const verb = left.match(/^(\w+)\s+(?:the|a|an|my)\s/i);
        const second = !bothQuoted && verb && /^(?:the|a|an|my)\s/i.test(right) ? verb[1] + " " + right : right;
        return [left, second];
      }
    }
    return null;
  }

  // Short forms: "dentist tomorrow 4pm", "tomorrow: gym at 7am, lunch at 1pm"
  function looseAdd(text, context) {
    let m;
    if ((m = text.match(/^([^:,]+):(?!\d)\s*(.+)$/))) {
      const head = findWhen(m[1], context);
      if (head.date && !dropMarks(head.rest)) {
        const result = addAll(m[2].split(/\s*,\s*(?:and\s+)?|\s+and\s+(?=[^,]*\d)/i), { ...context });
        if (result) result.actions.forEach(a => { a.due = head.date; });
        return result || ask("What should I add for then?");
      }
    }
    const halves = splitDated(text, context);
    if (halves) {
      const read = half => statedChange(half, context) || looseAdd(half, context);
      const first = read(halves[0]), rest = read(halves[1]);
      return { actions: [...first.actions, ...rest.actions], question: first.question || rest.question };
    }
    text = text.replace(/^(?:put|set)\s+(?=["“'])/i, "").replace(/\s+instead$/i, "");
    if (/^(?:set|move|push|shift|change|update|reschedule|postpone|delay|cancel|delete|remove|mark|rename|edit)\b/i.test(text)) return ask("Which task do you mean?");
    if (pullPriority(text).priority) {
      const named = splitList(tidy(pullPriority(text).text).replace(/\s+(?:both|all|are|is)$/i, "")).map(part => findTask(part, context));
      if (named.length && named.every(f => f.task)) return { actions: named.map(f => update(f.task, { priority: pullPriority(text).priority }, context)) };
    }
    if (pullPriority(text).priority && startsLikeTask(pullPriority(text).text)) return addTask(text, context);
    // "Put lunch at 10" adds lunch, but "put the bins out" is the task itself.
    if (/^put\s/i.test(text) && !/\b(?:out|away|up|down|back|together|on|off|in)\b/i.test(dropMarks(findWhen(text, context).rest))) text = text.replace(/^put\s+/i, "");
    const when = findWhen(text, context), title = dropMarks(when.rest).replace(/\s+(?:hai|hain|hoon)$/i, "");
    const need = /\b(?:(?:kar|ja|de|la|le|mil|bhej|bhar|khareed|lena|dena)n?[aei]+)\s*(?:hai|hain|padega|hoga)?\s*$/i.test(dropMarks(when.rest)) && /\b(?:hai|hain|padega|hoga)\s*$/i.test(dropMarks(when.rest));
    // The exact name of an open task, or "finish <task>", with a new date moves that task.
    if (when.found && !context.hindiAdd) {
      const own = findTask(title.replace(/^(?:finish|complete|do)\s+/i, ""), context);
      if (own.task && (own.exact || /^(?:finish|complete|do)\s/i.test(title))) return applyWhen(own.task, when, context);
    }
    if (context.hindiAdd || need) return addTask(dropMarks(when.rest) === title ? text : text.replace(/\s+(?:hai|hain|padega|hoga)\s*$/i, "").replace(/\s+(?:hai|hain)(?=\s)/i, " "), context);
    if (/\b(?:kar\s?do|karo|rakh\s?do)$/i.test(text) || /\bnahi+n?\b/i.test(text)) return ask("Which task should change, and how?");
    const looksLikeStatement = /^(?:the\s+\w+\s+(?:is|was|are|were|has|had|called|said)|it|this|that|there|he|she|they|you|is|was|are|were|will|has|had|nothing|everyone|someone|nobody)\b/i.test(title) || /\s(?:is|was|are|were|went|felt|has\s+been)\b/i.test(hideQuotes(title));
    if (when.found && !when.past && title && !looksLikeStatement && !/^(?:make|do|change|fix|sort|clear|free|finish\s+(?:it|up)|handle|book\s+it|not)\b/i.test(title)) return addTask(text, context);
    if (context.inList && title && wordsOf(title).length > 1) return addTask(text, context);
    if (/^(?:the|we|it|there|he|she|they|you|today|tomorrow|this|that)\s+(?:\w+\s+){0,3}(?:is|are|was|were|has|had|called|said|came|went|looks|seems|feels|will)\b/i.test(text)) return nothing();
    if (IRREGULAR[wordsOf(text)[0]] && /^(?:paid|bought|sent|met|wrote|made|got|went|took|gave|told|spoke|did|brought|rang|sold)\b/i.test(text) || /^\w{3,}ed\b/i.test(text)) return ask("I can’t find an open task for that. Which one did you finish?");
    // A plain instruction with no date: offer it as a task rather than guess.
    if (/^\w+\s+\w+/.test(text) && contentStems(title).length > 1 && !VAGUE_TITLE.test(title) && !/\b(?:it|this|that|them|thing|stuff|something|one)\b/i.test(title)) return ask("Should I add " + quote(tidy(text)) + " as a task?");
    return ask("I’m not sure what to change. Which task, and what should happen to it?");
  }

  const startsLikeTask = text => /^\W*(?!it\b|this\b|that\b|the\b|i\b|we\b|is\b|my\b)\p{L}+\s+\S/iu.test(text);

  // ---------- Several requests at once ----------
  const COMMAND = "(?:add|create|remind\\s+me|mark|rename|tick\\s+off|check\\s+off|reopen|log\\s+\\d|note:|make\\s+(?:it|the|\\w+(?:\\s+\\w+){0,4}\\s+(?:high|low|medium))|set\\s+(?:it|the|\\w+(?:\\s+\\w+){0,3}\\s+(?:to|for)\\s)|change\\s|take\\s+the\\s+(?:time|date|due)|remove\\s+the\\s+(?:time|date|due)|what'?s|show\\s+me|(?:move|push|shift|postpone|reschedule|bring|prepone)\\s+it)\\b";
  const RISKY = "(?:move|push|shift|postpone|reschedule|delay|cancel|delete|remove|snooze|bring\\s+forward|prepone)\\s+";
  const ABBREVIATION = /(?:^|\s)(?:mr|mrs|ms|dr|prof|st|vs|no|approx|dept|a\.m|p\.m|e\.g|i\.e|etc)\.$/i;

  function splitClauses(text, context) {
    // Blank out quotes so punctuation inside a title never splits it.
    const hidden = hideQuotes(text), cuts = [];
    for (const m of hidden.matchAll(/\n+|\s*;\s*|(?<=[.!?])\s+/g)) if (!ABBREVIATION.test(hidden.slice(0, m.index)) && !/^\W*(?:urgent|important|asap)\W*$/i.test(hidden.slice(0, m.index))) cuts.push([m.index, m.index + m[0].length, /;/.test(m[0])]);
    const join = "(?:\\s*,\\s*|\\s+)(?:(?:and|also|then|but|plus|after\\s+that)\\s+)+|\\s*,\\s*";
    // "If Priya has not replied by Friday, remind me to call her" is one request.
    const conditional = index => /(?:^|[.;\n]\s*)(?:if|when|once|unless|after)\b[^.;\n]*$/i.test(hidden.slice(0, index));
    for (const m of hidden.matchAll(new RegExp("(?:" + join + ")(?=(?:please\\s+|also\\s+|can\\s+you\\s+)*" + COMMAND + ")", "gi"))) if (!conditional(m.index)) cuts.push([m.index, m.index + m[0].length, false]);
    for (const m of hidden.matchAll(new RegExp("(?:" + join + "|\\s*:\\s*)(?=(" + RISKY + ")(.+?)(?:,|\\band\\b|$))", "gi"))) {
      // "remind me to pay rent and cancel Netflix" is one reminder unless Netflix is a task here.
      if (/^(?:it\s+)?(?:to|by|until|till|for|on)\b/i.test(text.slice(m.index + m[0].length + m[1].length)) || conditional(m.index)) continue;
      const object = text.slice(m.index + m[0].length + m[1].length).split(/\s+(?:to|by|until|till|for|on|and)\s+|,/i)[0];
      const found = findTask(object, context), set = findSet(object, context);
      if (found.task || found.many || set || !/^(?:add|remind|create|i\s+(?:need|have))/i.test(stripCourtesy(text))) cuts.push([m.index, m.index + m[0].length, false]);
    }
    cuts.sort((a, b) => a[0] - b[0]);
    const parts = [];
    let at = 0;
    for (const [from, to] of cuts) { if (from < at) continue; parts.push(text.slice(at, from)); at = to; }
    parts.push(text.slice(at));
    const clauses = parts.map(p => p.trim()).filter(Boolean);
    clauses.list = cuts.some(c => c[2]);
    return clauses;
  }

  // ---------- Clashes and limits ----------
  function warnings(actions, context) {
    const out = [];
    const open = context.tasks.filter(t => t.status !== "done" && !actions.some(a => a.type === "remove_task" && a.id === t.id));
    const after = open.map(t => ({ ...t, ...Object.fromEntries(Object.entries(actions.filter(a => a.type === "update_task" && a.id === t.id).reduce((x, a) => ({ ...x, ...a }), {})).filter(([k, v]) => v !== undefined && ["due", "dueTime"].includes(k))) }));
    const changed = [
      ...actions.filter(a => a.type === "add_task").map(a => ({ ...a, id: null })),
      ...after.filter(t => actions.some(a => a.type === "update_task" && a.id === t.id && (a.due !== undefined || a.dueTime !== undefined))),
    ];
    for (const item of changed) {
      if (!item.due) continue;
      if (item.dueTime) {
        const start = minutesOf(item.dueTime), length = item.minutes || 1;
        const clash = after.concat(changed.filter(c => c.id === null && c !== item)).find(t => t !== item && (t.id === null || t.id !== item.id) && t.due === item.due && t.dueTime
          && minutesOf(t.dueTime) < start + length && start < minutesOf(t.dueTime) + (t.minutes || 1));
        if (clash) out.push({ type: "conflict", with: clash.id || null, message: quote(clash.title) + " is already at " + clockLabel(clash.dueTime) + " that day." });
      }
      const cap = context.limits && Number(context.limits.maxTasksPerDay);
      const before = item.id && context.tasks.find(t => t.id === item.id);
      if (cap && !(before && before.due === item.due)) {
        const load = after.filter(t => t.due === item.due).length + changed.filter(c => c.id === null && c.due === item.due).length;
        if (load > cap) out.push({ type: "over_limit", day: item.due, message: "That makes " + load + " tasks on " + niceDay(item.due) + ". Your limit is " + cap + "." });
      }
    }
    return out;
  }

  /* interpret({ request, now, timezone, tasks, notes, limits, activeTaskId })
     returns { mode: "propose" | "ask" | "none", actions, question, warnings, message }.
     "none" means no change was asked for. The caller can then answer the question another way. */
  function interpret(input) {
    const raw = String(input.request || "").slice(0, 2000).trim();
    const now = typeof input.now === "number" ? input.now : Date.parse(input.now || "") || Date.now();
    const timezone = input.timezone || "UTC";
    const local = localMoment(now, timezone);
    const tasks = Array.isArray(input.tasks) ? input.tasks : [];
    const context = { now, timezone, today: local.day, clock: local.time, tasks, notes: Array.isArray(input.notes) ? input.notes : [], limits: input.limits || null,
      active: tasks.find(t => t.id === input.activeTaskId) || null, last: null, earlier: false };
    const reply = result => {
      const actions = mergeUpdates(result.actions || []);
      const found = actions.length ? warnings(actions, context) : [];
      if (context.onlyIfFree && found.some(w => w.type === "conflict")) return { mode: "none", actions: [], question: null, warnings: [], message: found[0].message + " I left your plan as it is." };
      return { mode: result.question ? "ask" : actions.length ? "propose" : "none", actions, question: result.question || null, warnings: context.clashAllowed ? found.filter(w => w.type !== "conflict") : found, message: result.message || "" };
    };
    if (!raw) return reply(ask("What would you like to do?"));

    const known = new Set(tasks.flatMap(t => wordsOf(t.title)));
    // "Could you add milk?" is a request, although it ends with a question mark.
    context.polite = /^\W*(?:(?:hey|hi|hello|ok|please|aero)\b[\s,!]*)*(?:(?:can|could|will|would)\s+(?:you|u)|(?:would\s+it\s+be|is\s+it)\s+(?:possible|ok|okay|alright)|(?:can|could|shall)\s+we\s+(?:add|move|push|shift|postpone|reschedule|do\s+.+\sinstead))\b/i.test(raw);
    const list = listToTasks(stripCourtesy(raw.replace(/[’‘]/g, "'")), context);
    if (list) return reply(list);
    // Text to be saved word for word is not corrected.
    const verbatim = /^\W*(?:please\s+)?(?:note\b|jot|write\s+down|save\s+(?:this|that)|remember\s+that|(?:make|take|add)\s+a\s+note)/i.test(raw);
    const plain = raw.replace(/[’‘]/g, "'").replace(/[^\S\n]+/g, " ");
    const fixed = verbatim ? plain : fixSlips(addApostrophes(plain.replace(/\bme 2 (?!(?:days?|weeks?|months?|hours?|hrs?|min\w*)\b)(?=[a-z])/gi, "me to ")), known);
    // "Hey Aero, ..." goes before the sentence is split, so the comma cannot make it a request of its own.
    const hindi = readHindi(stripCourtesy(fixed) || fixed), text = hindi.text;
    context.hindi = hindi.hindi;

    const limited = text.length <= 600 && planWithLimits(stripCourtesy(text.replace(/\n/g, " ")), context);
    if (limited) return reply(limited);
    const clauses = splitClauses(text, context);
    const all = { actions: [], question: null, message: "" };
    clauses.forEach((clause, i) => {
      context.inList = clauses.list && all.actions.some(a => a.type === "add_task");
      const result = readClause(clause, context);
      all.actions.push(...result.actions);
      // "add a meeting and make it high priority": "it" is the task just added.
      const added = result.actions.length === 1 && result.actions[0].type === "add_task" ? result.actions[0] : null;
      if (added) { context.added = { ...added, id: "new:" + all.actions.indexOf(added), dueTime: added.dueTime || "" }; context.last = null; }
      else if (result.actions.some(a => a.id && !String(a.id).startsWith("new:"))) context.added = null;
      all.question = all.question || result.question || null;
      all.message = all.message || result.message || "";
      if (i >= 0) context.earlier = true;
    });
    return reply(all);
  }
  // Fast typing drops apostrophes: "ive paid", "whats due", "todays tasks".
  const APOSTROPHES = { ive: "I've", im: "I'm", dont: "don't", cant: "can't", wont: "won't", didnt: "didn't", doesnt: "doesn't", havent: "haven't", hasnt: "hasn't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", whats: "what's", thats: "that's", todays: "today's", tomorrows: "tomorrow's", youre: "you're", theres: "there's" };
  function addApostrophes(text) {
    return text.replace(/\b(?:ive|im|dont|cant|wont|didnt|doesnt|havent|hasnt|isnt|arent|wasnt|whats|thats|todays|tomorrows|youre|theres)\b/gi, w => APOSTROPHES[w.toLowerCase()])
      .replace(/(^|[.,;!?]\s+|\band\s+)ill\s+(?=[a-z]+)/gi, "$1I'll ");
  }
  function mergeUpdates(all) {
    const out = [], actions = all.map(a => ({ ...a }));
    for (const a of actions.slice()) {
      if (a.type !== "update_task" || !a.id.startsWith("new:")) continue;
      const { type, id, ...changes } = a;
      Object.assign(actions[Number(id.slice(4))], Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)));
      actions.splice(actions.indexOf(a), 1);
    }
    for (const a of actions) {
      const clean = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined));
      const same = clean.type === "update_task" && out.find(o => o.type === "update_task" && o.id === clean.id);
      if (same) Object.assign(same, clean); else out.push(clean);
    }
    return out;
  }

  window.AeroCore.interpret = interpret;

  /* ============================================================
     Aero Core, part 3: reading meeting notes

     findPromises() lists what people said they would do. Each result carries the exact
     words it came from. When the notes do not say who or when, that field stays blank.
     Decisions, finished work, ideas and cancelled promises are left out.
     ============================================================ */

  const FIRST = "(?:i\\s+told\\s+\\w+\\s+(?:that\\s+)?(?:i'd|i\\s+would|i'll)|i'll|i\\s+will|i'm\\s+going\\s+to|i\\s+am\\s+going\\s+to|i'm\\s+gonna|i\\s+need\\s+to|i\\s+have\\s+to|i\\s+must|i\\s+promised\\s+to|i\\s+promise\\s+to|i\\s+agreed\\s+to|i\\s+offered\\s+to|i\\s+said\\s+(?:that\\s+)?(?:i'd|i\\s+would|i'll)|i\\s+shall|let\\s+me)";
  const PLEDGE = "(?:will\\s+also|will|is\\s+going\\s+to|are\\s+going\\s+to|has\\s+(?:offered|agreed|promised|volunteered)\\s+to|(?:offered|agreed|promised|volunteered|undertook)\\s+to|(?:has\\s+)?promised|(?:said|says)\\s+(?:that\\s+)?(?:(?:s?he|they)(?:'d|'ll|\\s+would|\\s+will)|yes,?\\s+(?:s?he|they)(?:'ll|\\s+will))|(?:is|are)\\s+(?:happy|willing|due|supposed)\\s+to|needs\\s+to|has\\s+to|must|also\\s+to|to|should\\s+have|takes\\s+care\\s+of|(?:s?he|they)(?:'ll|\\s+will))";
  const NOT_A_PROMISE = /\b(?:won't|will\s+not|can't|cannot|not\s+going\s+to|definitely\s+not|might|may\s+(?:be|look|do)|maybe|perhaps|no\s+promises|try\s+to\s+join|would\s+like\s+to|'d\s+like\s+to|would\s+love\s+to|thinking\s+of|thinking\s+about|some\s?day|if\s+there(?:'s|\s+is)\s+time|if\s+i\s+(?:have|get)\s+time|was\s+going\s+to|were\s+going\s+to|was\s+supposed\s+to|was\s+meant\s+to|had\s+planned|had\s+wanted|wanted\s+to|used\s+to|not\s+needed|no\s+longer|don'?t\s+need|no\s+need|not\s+necessary|not\s+in\s+scope|can\s+wait|nothing\s+(?:this|for|to)|should\s+probably|decided\s+(?:not|against|to\s+leave)|has\s+decided\s+against)\b/i;
  const CANCEL_NEXT = /^(?:(?:oh|ah|sorry|actually|wait),?\s+)*(?:no\b[,.]?\s+(?!problem|worries)|scratch\s+that|never\s?mind|forget\s+(?:it|that)|cancel(?:led)?\b|not\s+needed|actually,?\s+no\b|on\s+second\s+thou?ght|dropped)/i;
  const DONE_ALREADY = /\b(?:already\s+(?:did|done|has|have|sent|paid)|(?:did|has\s+done|have\s+done)\s+(?:it|that|this|the\s+\w+)\s+already|has\s+(?:already|been)\b|have\s+already|is\s+done|are\s+done|\bdone$|\bdone\b\s+while|finished,|signed\s+off|turns\s+out)\b/i;
  const NOT_PEOPLE = new Set("the a an i you he she we they it this that these those there and but or so if when all everyone everybody nobody noone someone somebody anyone people client action actions todo decision decisions decided agreed next meeting notes note topic subject date time status budget plan cancelled canceled parked aob update question answer q a re also then yes no ok okay good great thanks hi hello monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december need needs priority not old new paper deadline attendees present website funding server location summary training export import mapping welcome our their his her my your".split(" "));
  // Words that head a topic rather than name a person: "Food: ask two caterers".
  const TOPICS = new Set("food drinks bus transport travel hotel venue room rooms place location games music photos photo pictures video poster posters flyer newsletter invitation invitations party event launch opening demo workshop course exam survey interview interviews recruitment staffing rota shifts payroll contract contracts lease insurance permit permits licence license ethics consent safety risk risks legal tax vat invoice invoices money costs prices pricing payment payments fees finance grant proposal report reports paper papers abstract thesis chapter figure figures table tables slides deck talk presentation review reviews feedback data dataset code model models software hardware tools equipment sensors samples sample lab field site plots greenhouse wheat animals plants freezer microscope camera cameras drone battery batteries cables computer laptop laptops printer phone phones email emails post mail calendar schedule timeline deadline dates design logo brand branding colours colors text copy content menu shop store stock inventory supplier suppliers delivery orders order customers customer clients marketing sales social ads press media partners partner council school hospital office warehouse kitchen garden roof plumbing heating electricity gas water internet wifi domain hosting login password passwords security backup backups testing tests test experiment experiments analysis results method methods process policy policies rules handbook onboarding hiring volunteers members team staff users user issues issue bugs bug blockers progress goals ideas idea questions misc general other extra outreach conference reading literature references vacuum lasers optics".split(" "));
  const TITLE = "(?:Dr|Mr|Mrs|Ms|Prof|Professor|Father|Sister|Nurse|Captain|Judge|Sir)\\.?";
  const STATIVE = /^(?:is|was|has|thinks|wants|says|likes|knows|needs|seems|looks|feels|means|hates|loves|agrees|disagrees|suggests|believes|asks|hopes|works|costs|starts|ends|runs|stays|remains|comes|gets\s+to|shows|reports|lives|owns|prefers|sounds|yes|this|its|us|plus|as|status|happens|keeps|stands|wonders|worries|expects)$/i;

  // Who is in the room? Speakers, attendee lists, "KB = Karin Bauer", and the reader.
  function readPeople(lines, me) {
    const starts = new Map();
    const people = new Map();                      // lower-case name -> name to show
    const add = (key, name) => { const k = key.toLowerCase().replace(/\.$/, ""); if (k && !NOT_PEOPLE.has(k)) people.set(k, name); };
    const mine = String(me || "").trim();
    ["me", "i", "myself", mine, mine.split(/\s+/)[0]].forEach(k => k && people.set(k.toLowerCase(), "me"));
    const short = mine.split(/\s+/).map(w => w[0]).join("");
    if (short.length >= 2 && lines.some(l => new RegExp("(?:^|[^\\p{L}])" + short.toUpperCase() + "(?=$|[^\\p{L}])", "u").test(l))) people.set(short.toLowerCase(), "me");
    const known = name => people.get(name.toLowerCase()) || people.get(name.split(/\s+/)[0].toLowerCase());
    for (const line of lines) {
      for (const m of line.matchAll(/(?:^|[\s,(;:])((?:[A-Z]\.?){1,3})\s*=\s*([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)*)/gu)) add(m[1].replace(/\s/g, ""), known(m[2]) || m[2]);
      for (const m of line.matchAll(/(?:^|[\s,(;:])([A-Z]{2,3})\s+([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)+)/gu)) if (m[2].split(/\s+/).map(w => w[0]).join("") === m[1]) add(m[1], known(m[2]) || m[2]);
      for (const m of line.matchAll(/(?:^|[\s,(;:])([A-Z]{1,3})\s*\((?:me|that's me)\)/g)) people.set(m[1].toLowerCase(), "me");
      for (const m of line.matchAll(/\b([\p{L}'-]{2,})\s*=\s*me\b/giu)) people.set(m[1].toLowerCase(), "me");
      // A line that is only names: "Ugo, Thandi, Marc"
      const row = line.match(new RegExp("^\\s*((?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+(?:\\s*(?:,|,?\\s+and|&|\\+)\\s*(?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+)+)\\s*(?:$|\\.$|:|\\s[-\u2013\u2014]\\s)", "u"));
      if (row) row[1].split(/\s*(?:[,&+]|\band\b)\s*/).filter(Boolean).forEach(p => { const n = p.replace(new RegExp("^" + TITLE + "\\s+"), ""); add(n, known(n) || p.trim()); });
      // A short list that includes the reader is the list of who was there: "rosa, imke, dr. walsh"
      const items = line.trim().replace(/\.$/, "").split(/\s*(?:,|&|\+|\band\b)\s*/);
      if (items.length >= 2 && items.every(p => /^(?:\p{L}{2,}\.?\s+)?[\p{L}'-]{2,}$/u.test(p)) && items.some(p => people.get(p.toLowerCase()) === "me")) {
        items.forEach(p => { const n = p.replace(new RegExp("^" + TITLE + "\\s+", "i"), ""); if (!known(n)) add(n, n[0].toUpperCase() + n.slice(1)); });
      }
      // The same capitalised word leading two or more statements is a person: "Emil finishes ...", "Emil was ..."
      for (const m of line.matchAll(/(?:^\W*|[.!?]\s+)([A-Z][\p{L}'-]+)\s+(?:will|was|is|has|had|to|\p{Ll}{2,}(?:s|ed))\s/gu)) starts.set(m[1], (starts.get(m[1]) || 0) + 1);
      // "Diego finished set C. He'll start on set D": the next sentence says he is a person.
      for (const m of line.matchAll(/(?:^\W*|[.!?]\s+)([A-Z][\p{L}'-]+)\s[^.!?]*[.!?]\s+(?:He|She)\b/gu)) if (!known(m[1]) && !IRREGULAR[m[1].toLowerCase()] && !/ed$/.test(m[1]) && !new RegExp("^\\W*" + m[1] + "\\s+(?:with|to|at|about|on|in|of|for|the|a)\\b").test(line)) add(m[1], m[1]);
      const list = line.match(/\b(?:present|attendees|attending|participants|people|with|others|team|who)\s*[:=]\s*(.+)$/i);
      if (list) list[1].split(/\s*(?:[,;&+]|\band\b)\s*/).forEach(p => {
        const name = p.replace(/\(.*?\)|\.$/g, "").replace(new RegExp("^" + TITLE + "\\s+"), "").trim();
        if (/^[\p{L}'-]+(?:\s+[\p{L}'-]+)?$/u.test(name) && !/=/.test(p)) { const show = known(name) || name; add(name, show); add(name.split(/\s+/)[0], show); }
      });
    }
    // "Imke is away." followed by a line that starts with "She"
    lines.forEach((line, i) => {
      const m = i && /^\W*(?:He|She)\b/.test(line) && lines[i - 1].match(/^\W*([A-Z][\p{L}'-]+)\s+(?:is|was|has|will|\p{Ll}+s)\s/u);
      if (m && !known(m[1])) add(m[1], m[1]);
    });
    for (const [name, count] of starts) if (count >= 2 && !TOPICS.has(name.toLowerCase()) && !known(name)) add(name, name);
    return people;
  }

  const NOT_NAMES = new Set("need want going have trying hoping happy able ready time how what where whether used plan plans meant supposed due glad sure likely unable refuse things stuff work people others both each every some any one two three back up down out in on at by for from with about into over than like just only even still soon later maybe perhaps again too very really quite much many few most more less now today tomorrow yesterday tonight weekend week month year morning afternoon evening night noon talked spoke met".split(" "));
  function capitaliseNames(text) {
    const starts = text.split("\n").map(l => l.replace(/^[^\p{L}]+/u, "")).filter(Boolean);
    if (starts.length < 2 || starts.filter(l => /^\p{Lu}/u.test(l)).length > starts.length * 0.2) return text;
    const names = new Set(), initials = new Set(), counts = new Map();
    const usable = w => w && w.length > 1 && !NOT_PEOPLE.has(w) && !TOPICS.has(w) && !NOT_NAMES.has(w) && !VERBS.has(w) && !WEEKDAYS[w] && !MONTHS[w];
    const note = w => { if (usable(w)) names.add(w); };
    for (const m of text.matchAll(/(?:^|[\s,(;])([a-z]{1,3})\s*=\s*([a-z'-]+)(\s+[a-z'-]+)?/gm)) { initials.add(m[1]); note(m[2]); if (m[3]) note(m[3].trim()); }
    for (const m of text.matchAll(/(?:^|[\s,(;])([a-z]{1,3})\s*\(me\)/gm)) initials.add(m[1]);
    for (const m of text.matchAll(/\b(?:dr|mr|mrs|ms|prof)\.?\s+([a-z'-]+)/g)) names.add(m[1]);
    for (const line of text.split("\n")) {
      const body = readLine(line).body;
      const label = body.match(/^([a-z'-]+)(\s+[a-z'-]+)?\s*:\s*(.*)$/);
      if (label && usable(label[1])) {
        const n = (counts.get(label[1]) || 0) + 1; counts.set(label[1], n);
        if (n > 1 || new RegExp("^\\W*" + FIRST + "\\b", "i").test(label[3]) || /^will\s/.test(label[3])) { note(label[1]); if (label[2]) note(label[2].trim()); }
      }
      for (const m of body.matchAll(new RegExp("(?:^|[.,;:>]\\s+|\\bso\\s+|\\band\\s+|\\()([a-z][a-z'-]+)\\)?\\s+(?:will\\s+(?!be\\b)|(?:has\\s+)?(?:promised|offered|agreed|volunteered)\\s|said\\s|also\\s+to\\s|to\\s+(?=([a-z-]+)))", "g"))) if (!m[2] || VERBS.has(m[2])) note(m[1]);
      const plan = body.match(/^([a-z][a-z'-]+)\s+([a-z]+s)\s+(.+)$/);
      if (plan && usable(plan[1]) && startsWithVerb(plan[2]) && /\b(?:today|tomorrow|tonight|by|on)\b/.test(plan[3])) note(plan[1]);
    }
    let out = text;
    for (const n of names) out = out.replace(new RegExp("(?<![\\p{L}'-])" + n.replace(/[^\p{L}'-]/gu, "") + "(?![\\p{L}])", "gu"), w => w[0].toUpperCase() + w.slice(1));
    for (const i of initials) out = out.replace(new RegExp("(?<![\\p{L}'])" + i + "(?=\\s*(?:=|:|\\(me\\)|\\s(?:to|will|does)\\b))", "gu"), w => w.toUpperCase());
    return out.replace(/\b(dr|mr|mrs|ms|prof)(?=\.?\s+\p{Lu})/gu, w => w[0].toUpperCase() + w.slice(1));
  }

  function findPromises(input) {
    const typed = String(input.text || "").replace(/\r\n/g, "\n").slice(0, 60000);
    // Hurried notes are often all lower case. Names are then given their capital letters for
    // reading only: the length stays the same, so each source is still cut from the text as typed.
    const text = capitaliseNames(typed);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(input.date || "") ? input.date : localMoment(Date.now(), input.timezone || "UTC").day;
    const context = { today: day, clock: "00:00", now: noon(day), timezone: input.timezone || "UTC", short: true };
    const rawLines = text.split("\n");
    const lines = rawLines.map(readLine);
    const people = readPeople(lines.map(l => (l.body ? l.raw.slice(l.at) : "")), input.me);

    // Names used as speakers or before "will" and "to" count as people too.
    for (const l of lines) {
      const m = l.body.match(new RegExp("^((?:" + TITLE + "\\s+)?[\\p{L}][\\p{L}.'-]*(?:\\s+[A-Z][\\p{L}'-]+)?)\\s*(?::|(?<=\\s)[-\u2013\u2014|>](?=\\s))\\s*\\S", "u"));
      if (m && looksLikeName(m[1], l, lines)) learn(m[1]);
      for (const s of l.body.matchAll(new RegExp("(?:^|[.,;:>\\-\u2013\u2014]\\s+|\\bso\\s+|\\band\\s+|@)((?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+|[A-Z]{2,3})\\s+(?:will|to|also\\s+to|has\\s+(?:offered|promised|agreed)|promised|agreed|offered|volunteered|said|must|has\\s+to|needs\\s+to|is\\s+(?:going|happy|willing)\\s+to)\\s", "gu"))) learn(s[1]);
      // "Spoke to Priti", "call with Dr Allen"
      for (const s of l.body.matchAll(new RegExp("\\b(?:spoke|met|talked|call|called|meeting|chat|chatted|lunch|coffee|catch[\\s-]?up)\\s+(?:to|with|w/)\\s+((?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+)(?!\\s+[A-Z])", "gu"))) learn(s[1]);
      for (const s of l.body.matchAll(/(?:^|[.;]\s+)([A-Z][\p{L}'-]+\s+[A-Z][\p{L}'-]+)\s+(?:will|has\s+(?:offered|promised|agreed)|promised|agreed|offered|volunteered|is\s+going)\s/gu)) learn(s[1]);
      for (const s of l.body.matchAll(/(?:^|\|\s*)(?:owner|who|lead|assignee|assigned\s+to)\s*:\s*([A-Z][\p{L}'-]+)/giu)) learn(s[1]);
      if (l.bullet) for (const s of l.body.matchAll(/(?:\s[-\u2013\u2014]\s*|\(|,\s*)([A-Z][\p{L}'-]+)(?=\s*(?:$|\)|\s[-\u2013\u2014]\s|,\s*(?:by|due|on|\d|mon|tue|wed|thu|fri|sat|sun|today|tomorrow|next)))/giu)) if (/^[A-Z]/.test(s[1]) && !TOPICS.has(s[1].toLowerCase()) && startsWithVerb(l.body)) learn(s[1]);
      const arrow = l.body.match(new RegExp("^((?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+)\\s*(?:->|→|=>)\\s*\\S", "u"));
      if (arrow && !TOPICS.has(arrow[1].toLowerCase()) && !/^(?:tbd|tbc)$/i.test(arrow[1])) learn(arrow[1]);
      const cells = l.body.split(/\s*\|\s*/);
      if (cells.length >= 3 && /^[A-Z][\p{L}'-]+$/u.test(cells[0]) && !TOPICS.has(cells[0].toLowerCase()) && !/^(?:name|who|owner|task|what|person|item)$/i.test(cells[0])) learn(cells[0]);
      for (const s of l.body.matchAll(/\(([A-Z][\p{L}'-]+)\)\s+(?:will|to|promised|agreed|offered|has|said)\s/gu)) learn(s[1]);
      for (const s of l.body.matchAll(/@([\p{L}][\p{L}'-]*)/gu)) if (!/^all$/i.test(s[1])) learn(s[1]);
    }
    function learn(name) {
      const bare = name.replace(new RegExp("^" + TITLE + "\\s+"), ""), key = bare.toLowerCase().replace(/\.$/, "");
      if (NOT_PEOPLE.has(key) || NOT_PEOPLE.has(key.split(/\s/)[0]) || people.has(key)) return;
      const shown = people.get(key.split(/\s+/)[0]) || name.trim();
      people.set(key, shown);
      const first = key.split(/\s+/)[0];
      if (!people.has(first)) people.set(first, shown);
    }

    const out = [];
    const spoken = lines.filter(l => speakerOf(l.body, people));
    const written = lines.filter(l => l.raw.trim()), allBullets = written.length > 2 && written.filter(l => l.bullet).length >= written.length * 0.8;
    const talk = spoken.filter(l => (!l.bullet || allBullets) && /\b(?:i|i'll|i'm|you|we)\b|\?|\b(?:ok|okay|thanks|great|yes|good)\b/i.test(l.body.replace(/^[^:]+:/, ""))).length;
    const transcript = talk >= 2 && talk >= spoken.length * 0.4;
    let section = "", previousPerson = null, question = null;
    const state = { out, people, context, transcript, allBullets };
    lines.forEach((line, index) => {
      if (!line.body) { if (section !== "actions" || !line.raw.trim()) section = line.raw.trim() ? section : ""; return; }
      const heading = line.body.match(/^(actions?|action\s+items|to-?dos?|next\s+steps|decisions?|parked|parking\s+lot|cancelled|not\s+doing|done|completed|attendees|present)\s*:?\s*$/i);
      if (heading) { section = /action|to-?do|next/i.test(heading[1]) ? "actions" : "skip"; return; }
      if (section === "skip" && line.bullet || line.closed) return;
      const found = readNoteLine(line, { ...state, section, previousPerson, question, index });
      previousPerson = found.person || previousPerson;
      question = found.question || null;
    });
    return out.filter(p => !p.cancelled).map(p => {
      const at = text === typed ? -1 : text.indexOf(p.source);
      return { title: p.title, owner: p.owner, due: p.due, dueText: p.dueText, source: at < 0 ? p.source : typed.slice(at, at + p.source.length) };
    });

    function looksLikeName(name, line, all) {
      const bare = name.replace(new RegExp("^" + TITLE + "\\s+"), "");
      if (NOT_PEOPLE.has(bare.toLowerCase()) || TOPICS.has(bare.toLowerCase()) || people.has(bare.toLowerCase())) return false;
      const words = bare.split(/\s+/);
      if (words.length === 2 && !/^[A-Z]/.test(words[1])) return false;
      const rest = line.body.slice(name.length).replace(/^\s*[:\-\u2013\u2014|>]\s*/, "");
      const repeats = all.filter(l => l.body.toLowerCase().startsWith(name.toLowerCase() + ":") || l.body.toLowerCase().startsWith(name.toLowerCase() + " -")).length;
      // "Food: ask two caterers" is a topic. "Marta: price list" is a person when Marta appears elsewhere too.
      if (bare !== name) return true;
      if (new RegExp("^[\"“']?" + FIRST + "\\b", "i").test(rest) || /^(?:will|to|said)\s/i.test(rest)) return true;
      if (repeats >= 2) return true;
      if (words.length === 1 && line.bullet && startsWithVerb(rest)) return true;
      const word = new RegExp("(?:^|[^\\p{L}])" + bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[^\\p{L}])", "u");
      return /^[A-Z]/.test(bare) && all.filter(l => word.test(l.raw)).length >= 2 && !new RegExp("^" + WD + "$", "i").test(bare);
    }
  }

  // Peel bullets, tick boxes, time stamps and quote marks off a line. Keep where the words start.
  function readLine(raw) {
    let at = 0, bullet = false, closed = false;
    for (let i = 0; i < 6; i += 1) {
      const rest = raw.slice(at);
      const m = rest.match(/^\s+/) || rest.match(/^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/) || rest.match(/^\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s+(?=[A-Z])/) || rest.match(/^\[[ ]?\]\s*/) || rest.match(/^\[[xX\-~]\]\s*/) || rest.match(/^(?:[-*•\u2013\u2014>#+]|->|→|\d{1,2}[.)])\s+/) || rest.match(/^(?:→|->)\s*/);
      if (!m) break;
      if (/^\[[xX\-~]\]/.test(m[0])) closed = true;
      if (!/^\s+$/.test(m[0]) && !/^\[?\(?\d{1,2}:\d{2}/.test(m[0])) bullet = true;
      at += m[0].length;
    }
    let body = raw.slice(at);
    // Text that was struck out no longer counts.
    if (/~~[^~]+~~/.test(body)) { closed = true; body = body.replace(/~~[^~]+~~/g, x => " ".repeat(x.length)); }
    if (/^(?:decision|decided|dec|cancelled|canceled|not\s+doing|not\s+needed|parked|subject|next\s+meeting|present|attendees|attending|participants|client)\b\s*(?::|=|->|-)/i.test(body)) closed = true;
    return { raw, at, body: body.trimEnd(), bullet, closed };
  }

  const nameOf = (name, people) => { const k = name.replace(new RegExp("^" + TITLE + "\\s+"), "").toLowerCase().replace(/\.$/, "").trim(); return people.get(k) || people.get(k.replace(/\./g, "")) || null; };
  function speakerOf(body, people) {
    const m = body.match(new RegExp("^@?((?:" + TITLE + "\\s+)?[\\p{L}][\\p{L}.'-]*(?:\\s+[A-Z][\\p{L}'-]+)?)\\s*(:|->|→|=>|\\s[-\u2013\u2014|](?=\\s))\\s*", "u"));
    const two = body.match(/^([A-Z][\p{L}'-]+)\s*(?:&|\+|and|,|\/)\s*([A-Z][\p{L}'-]*)\s*(:|->|→|\s[-\u2013\u2014](?=\s))\s*/u);
    if (two && nameOf(two[1], people) && nameOf(two[2], people)) return { who: two[1] + " and " + two[2], length: two[0].length, mark: two[3].trim() };
    if (!m) return null;
    const who = nameOf(m[1], people);
    if (!who) return null;
    // Show the shorter form when the notes use it: "Bakker" for "Prof. Bakker".
    const written = m[1].replace(new RegExp("^" + TITLE + "\\s+"), "");
    return { who: who !== "me" && written === m[1] && written.length > 2 && who.endsWith(" " + written) ? written : who, length: m[0].length, mark: m[2].trim() };
  }

  // Sentences with their positions, so the source can be copied out exactly.
  function sentencesOf(body, offset) {
    const list = [];
    let start = 0;
    for (const m of body.matchAll(/[.!?]+["”')]*(?=\s+|$)/g)) {
      const end = m.index + m[0].length;
      if (ABBREVIATION.test(body.slice(0, end)) || new RegExp("(?:^|\\s)" + TITLE + "$").test(body.slice(0, end)) || /\b\d{1,2}\.$/.test(body.slice(0, end)) && /^\s+[a-z\d]/.test(body.slice(end)) || /(?:^|[A-Z][\p{L}.]*\s)[A-Z]\.$/u.test(body.slice(0, end))) continue;
      list.push([start, end]);
      start = end + (body.slice(end).match(/^\s*/) || [""])[0].length;
    }
    if (start < body.length) list.push([start, body.length]);
    return list.map(([a, b]) => ({ text: body.slice(a, b), at: offset + a })).filter(s => s.text.trim());
  }

  const PRONOUN_OBJECT = /\b(?:it|them|this|these|those|that|one|him|her)\b/i;

  function readNoteLine(line, state) {
    const { people, context, out, transcript } = state;
    let body = line.body, base = line.at, person = null;
    const result = {};
    // Table rows: Who | What | When
    if (/\|/.test(body)) {
      const cells = body.split("|").map(c => c.trim().replace(/^(?:owner|who|name|lead|assignee|task|what|action|item|due|when|by|deadline)\s*:\s*/i, ""));
      const at = cells.findIndex(c => nameOf(c, people));
      if (at < 0 || cells.length < 2) return result;
      const others = cells.filter((c, i) => i !== at && c), when = findWhen("by " + (others[1] || ""), context);
      keep({ owner: nameOf(cells[at], people), title: others[0], exact: true, when, source: body.trim() });
      return result;
    }
    const nobody = body.match(/^(?:\?+|tbd|tbc|unassigned|nobody\s+yet)\s*(?::|->|→|\s[-\u2013\u2014])\s*/i);
    const marker = nobody || body.match(/^(?:action(?:\s+(?:item|point))?|ap|to-?do|task)\b\s*(?:for\s+)?(?:([\p{L}][\p{L}'-]*)\s*)?[:\-]\s*/iu);
    const label = marker ? null : speakerOf(body, people);
    let owner = null, assigned = state.section === "actions";
    if (marker) {
      assigned = true;
      owner = marker[1] && !nobody ? nameOf(marker[1], people) || marker[1] : null;
      const inner = speakerOf(body.slice(marker[0].length), people);
      const skip = marker[0].length + (inner ? inner.length : 0);
      if (inner) owner = inner.who;
      base += skip; body = body.slice(skip);
    } else if (label) { if (/^(?:->|→|=>)$/.test(label.mark) || /^\s*(?:[-*]\s*)?\[\s?\]/.test(line.raw)) assigned = true; person = owner = label.who; base += label.length; body = body.slice(label.length); }
    else if (/^@/.test(body)) {
      const m = body.match(/^@([\p{L}][\p{L}'-]*)[\s,:]+/u);
      if (m) { person = owner = /^all$/i.test(m[1]) ? "" : nameOf(m[1], people); assigned = true; base += m[0].length; body = body.slice(m[0].length); }
    }
    if (!body.trim()) return result;
    const whole = line.raw.slice(line.at).trimEnd();
    const talking = !!label && transcript && (!line.bullet || state.allBullets);
    const sentences = sentencesOf(body, base);

    // A short yes to a question makes the question a promise: "Beth, will you share the map?" "Yes. By tomorrow."
    const answers = label && state.question && state.question.by !== person && (!state.question.asked || state.question.asked === person);
    if (answers && /^(?:yes|yep|yeah|sure|ok|okay|of\s+course|no\s+problem)\b/i.test(body.trim()) && new RegExp("\\b(?:" + FIRST + "\\s+(?:do|sort|handle|send|bring|get)|you(?:'ll|\\s+will)\\s+(?:have|get))\\s+(?:it|that|this|them)\\b", "i").test(body.replace(/[’‘]/g, "'"))) {
      const when = findWhen(tidyShort(body), context), own = findWhen(state.question.title, context);
      keep({ owner: person, title: dropMarks(own.rest), exact: true, when: when.date ? when : own, source: sentences[0].text.trim().length > 6 ? sentences[0].text.trim() : body.trim() });
      return { person };
    }
    if (answers && state.question.asked === person && /^(?:yes|yep|yeah|sure|ok|okay|will\s+do|of\s+course|no\s+problem|happy\s+to)\b/i.test(body.trim())
      && !sentences.some(s => new RegExp("\\b" + FIRST + "\\b", "i").test(s.text)) && !NOT_A_PROMISE.test(body)) {
      const when = findWhen(body.replace(/^\w+[.,!]?\s*/, ""), context), own = findWhen(state.question.title, context);
      keep({ owner: person, title: dropMarks(own.rest), exact: true, when: when.date ? when : own, source: state.question.source });
      return { person };
    }

    let last = null, subject = person;
    sentences.forEach((s, i) => {
      const next = sentences[i + 1], text = s.text.trim();
      if (last && /^(?:update|edit|correction)\s*:/i.test(text)) { const moved = findWhen(text, context); if (moved.date) last.due = moved.date; else last.cancelled = true; return; }
      if (last && CANCEL_NEXT.test(text)) { last.cancelled = true; last = null; }
      else if (i === 0 && label && /\b(?:scratch\s+that|never\s?mind|forget\s+(?:it|that))\b/i.test(text)) { const mine = out.filter(p => p.owner === person && !p.cancelled).slice(-1)[0]; if (mine) mine.cancelled = true; }
      cancelEarlier(text);
      const wish = text.match(/^(?:(?:and|so|ok(?:ay)?),?\s+)*(?:can|could|may)\s+(?:we|i)\s+(?:please\s+)?(?:have|get)\s+(.+)\?$/i);
      if (wish) result.question = { asked: null, by: person, title: "send " + wish[1], source: s.text };
      const asked = text.match(/^(?:and\s+|so\s+|ok(?:ay)?,?\s+)?(?:([\p{L}][\p{L}'-]*),\s*)?(?:can|could|will|would)\s+you\s+(?:please\s+|also\s+)?(.+)\?$/iu) || text.match(/^(.*?)(?:can|could|will|would)\s+you\s+(?:please\s+|also\s+)?(.+?),\s*([\p{L}][\p{L}'-]*)\?$/iu);
      if (asked) {
        const who = asked.length > 3 && asked[3] ? asked[3] : asked[1];
        if (person && person !== "me") asked[2] = asked[2].replace(/\bme\b/i, person);
        result.question = { asked: who && nameOf(who, people) || null, by: person, title: asked[2], source: s.text };
      }
      if (/\?\s*$/.test(text)) return;
      // "Should have them by Friday." and "Tomorrow." give the date for the promise just made.
      const when = findWhen(text, context);
      const left = dropMarks(when.rest);
      const earlier = last || (label && out.filter(p => p.owner === person && !p.cancelled).slice(-1)[0]);
      if (when.date && earlier && !earlier.due && (!left || /^(?:(?:it\s+)?should\s+(?:have|be)\b.{0,30}|(?:probably|hopefully|latest)|ready)$/i.test(left))) { earlier.due = when.date; return; }
      if (earlier && when.date && /\b(?:corrected|changed|moved|make\s+that|rather)\b/i.test(text) && !new RegExp("\\b" + FIRST + "\\b", "i").test(text)) { const all = [when.date, ...(when.others || [])]; earlier.due = all[all.length - 1]; return; }
      let made = null;
      for (const piece of splitPledges(s)) made = readSentence(piece, { subject, owner, assigned, talking, first: i === 0, next, line, whole, before: i ? sentences[i - 1].text : "" }) || made;
      if (made) last = made;
      const named = [...text.matchAll(/[\p{L}][\p{L}.'-]*/gu)].map(m => (/^(?:i|me)$/i.test(m[0]) ? null : nameOf(m[0], people))).filter(Boolean);
      if (named.length) subject = named[0];
    });
    result.person = person || subject;
    return result;

    // "She'll review it and I'll fix it" holds two promises. Both keep the whole sentence as their source.
    function splitPledges(s) {
      const whole = s.text.trim(), parts = [];
      const cut = new RegExp("\\s*(?:,\\s*|;\\s*|\\s)(?:and\\s+|but\\s+|while\\s+|then\\s+)?(?=(?:" + FIRST + "|(?:he|she|they)(?:'ll|\\s+will)|(?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+(?:'ll|\\s+(?:will|to|is\\s+going\\s+to)))\\s)", "giu");
      let at = 0;
      const plain = whole.replace(/[’‘]/g, "'");
      for (const m of plain.matchAll(cut)) {
        const left = plain.slice(at, m.index);
        if (!new RegExp("(?:" + FIRST + "|\\b(?:will|'ll|is\\s+going\\s+to|to))\\s+\\p{L}{2,}.*", "iu").test(left) || /\b(?:asked|told|wants|said|says|so|that|if|because|whether|with|by|for|from|before|after|when|once|until|and|or)\s*$/i.test(left)) continue;
        if (!/^[A-Z]|^(?:i|he|she|they)\b/i.test(plain.slice(m.index + m[0].length))) continue;
        const next = plain.slice(m.index + m[0].length).match(/^((?:Dr\.?\s+)?[\p{L}'-]+)/u)[1];
        if (!/^(?:i|i'll|i'm|he|she|they|he'll|she'll|they'll|let)$/i.test(next) && !nameOf(next.replace(/'ll$/, ""), people)) continue;
        parts.push(plain.slice(at, m.index)); at = m.index + m[0].length;
      }
      parts.push(plain.slice(at));
      return parts.length < 2 ? [s] : parts.map(text => ({ text, at: s.at, source: whole }));
    }

    // "No need to send the lease" takes back an earlier promise about the lease.
    function cancelEarlier(text) {
      const m = text.match(/\b(?:no\s+need\s+(?:to|for)|don'?t\s+(?:need\s+to\s+|bother\s+(?:to\s+|with\s+)?)?|skip|forget|leave|drop|cancel)\s+(.+)$/i);
      if (!m) return;
      const stems = contentStems(m[1]);
      for (const p of out.slice(-6)) {
        const have = contentStems(p.title), hits = have.filter(h => stems.some(x => sameStem(h, x)));
        const named = /no\s+need|don'?t\s+need/i.test(m[0]) && stems.length <= 2 && stems.every(x => have.some(h => sameStem(h, x)));
        if (have.length && (hits.length >= have.length * 0.6 || named)) p.cancelled = true;
      }
    }

    function readSentence(s, info) {
      const text = s.text.replace(/[’‘]/g, "'"), clean = text.replace(/^["“'\s]+|["”'\s]+$/g, "").replace(/\b(he|she|they|[A-Z][a-z]+)'ll\b/g, "$1 will").replace(/\b(he|she)'s\s+(?=(?:going|happy)\s+to\b|\p{L}+ing\b)/giu, "$1 is ").replace(/\bill\s+(?=(\p{L}+))/giu, (m, w) => (VERBS.has(w.toLowerCase()) ? "I'll " : m)).split(/(\s+)/).map(tidyShort).join("");
      const source = s.source || s.text.trim();
      const hindi = context.short && /\b(?:main|mai|mein)?\b.*\b\w*(?:unga|ungi|oonga|oongi|dunga|dungi|lunga|lungi)\b/i.test(text);
      if (hindi && !/\bnahi/i.test(text)) {
        const plain = readHindi(clean).text, when = findWhen(plain, context);
        const title = dropMarks(when.rest).replace(/(?:^|\s)(?:main|mai|mein)\s+/i, " ").trim().replace(/\s*\b(?:kar\s+)?(?:\w*(?:unga|ungi|oonga|oongi))\b/i, "").trim();
        return keep({ owner: info.owner || "me", title: title.replace(/^(?:ko|tak|pe|par)\s+|\s+(?:ko|tak|pe|par)(?=\s|$)/gi, " ") || plain, exact: true, when, source, info });
      }
      // "Colm was meant to do it, Beatriz has taken this over": read the part about the new owner.
      const takeover = clean.match(new RegExp("([\\p{L}][\\p{L}'-]*)\\s+(?:has\\s+taken\\s+(?:this|it|that)\\s+over|took\\s+(?:this|it|that)\\s+over|takes\\s+(?:this|it|that)\\s+over|is\\s+doing\\s+(?:this|it|that)\\s+instead)", "iu"));
      if (takeover && nameOf(takeover[1], people)) {
        const what = clean.slice(0, takeover.index).replace(/^.*?\b(?:to|do|doing)\s+(?:do\s+)?/i, "");
        return keep({ owner: nameOf(takeover[1], people), title: what, exact: true, when: findWhen(clean.slice(takeover.index), context), source, info });
      }

      // First person: "I'll send the plot script tomorrow"
      const mine = clean.match(new RegExp("(?:^|.*?[\\s,;:\"“])(" + FIRST + ")\\s+(.+)$", "i"))
        || info.owner && clean.match(/^.*?[,;]\s*(?:and\s+)?(will)\s+(.+)$/i);
      const doing = !mine && clean.match(/(?:^|.*?[\s,;])(i'm|i\s+am)\s+(\p{L}+ing\s+.+)$/iu);
      if (doing && !/^(?:going|trying|hoping|thinking|working|waiting|feeling|having|being|planning|looking)\b/i.test(doing[2]) && findWhen(doing[2], context).date > context.today) return keep({ owner: info.owner || "me", title: doing[2], when: findWhen(doing[2], context), source, info });
      const plain = !mine && clean.match(/(?:^|.*?[\s,;])i\s+(\p{L}+)\s+(.+)$/iu);
      if (plain && VERBS.has(plain[1].toLowerCase()) && !IRREGULAR[plain[1].toLowerCase()] && findWhen(plain[2], context).date > context.today && !NOT_A_PROMISE.test(clean)) return keep({ owner: info.owner || "me", title: plain[1] + " " + plain[2], when: findWhen(plain[1] + " " + plain[2], context), source, info });
      const offer = !mine && clean.match(/(?:^|.*?[\s,;])(i\s+can|you(?:'ll|\s+will)\s+(?:have|get))\s+(.+)$/i);
      const said = mine || offer;
      if (said) {
        const tail = said[1] + " " + said[2];
        if (NOT_A_PROMISE.test(tail) || /^(?:definitely\s+)?not\b|^(?:never|see|think|be\s+(?:late|away|back|there|honest|out)|have\s+to\s+see|know|let\s+you\s+know\s+if)\b/i.test(said[2])) return null;
        // A quote belongs to the person named before it: Stan: "I'll talk to the union rep".
        const when = findWhen(said[2], context);
        if (/^i\s+can$/i.test(said[1]) && !when.found) return null;
        const who = info.owner || "me";
        const object = /^you/i.test(said[1]) ? "give " + said[2] : said[2];
        const repeat = /^(?:do|handle|sort)\s+(?:it|that|this)\b/i.test(said[2]) && out.filter(p => p.owner === who && !p.cancelled).slice(-1)[0];
        if (repeat) { if (!repeat.due && when.date) repeat.due = when.date; return repeat; }
        return keep({ owner: who, title: object, when, source, info, lead: clean.slice(0, clean.length - said[2].length - said[1].length - 1) });
      }

      // Someone has to do it, but nobody is named.
      const open = clean.match(/^(?:someone|somebody|one\s+of\s+us)\s+(?:needs\s+to|has\s+to|must|will\s+have\s+to|to)\s+(.+)$/i) || clean.match(/^(?:need|needed|to\s+do|still\s+to\s+do)\s*:\s*(.+)$/i);
      if (open) return keep({ owner: "", title: open[1], when: findWhen(open[1], context), source, info });

      // Third person: "Marek will rerun the calibration by Friday", "so Zofia will find a student"
      const told = clean.match(/(?:^|[,;]\s*|\band\s+)((?:\p{L}+\.?\s+)?[\p{L}'-]+)\s+(?:said|says|promised|agreed|confirmed)\s+(?:that\s+)?(?:he|she|they)(?:'d|\s+would|\s+will|'ll)\s+(.+)$/iu);
      if (told && !NOT_A_PROMISE.test(told[2])) {
        const name = told[1].split(/\s+/).pop(), who = nameOf(told[1], people) || nameOf(name, people);
        if (who || !NOT_PEOPLE.has(name.toLowerCase())) return keep({ owner: who || name[0].toUpperCase() + name.slice(1), title: told[2], when: findWhen(told[2], context), source, info });
      }
      const third = matchThird(clean, info);
      if (third) return third.skip ? null : keep({ ...third, source, info });

      if (DONE_ALREADY.test(clean) || NOT_A_PROMISE.test(clean)) return null;

      // "Test import: Friday 12 March, Patrick" and "update the budget (Priya, Friday)"
      const topic = clean.match(/^([^:]{3,40}):\s+(.+)$/);
      if (topic && !info.owner && info.first) {
        const when = findWhen(topic[2], context), who = nameOf(dropMarks(when.rest).replace(/[().]/g, ""), people);
        if (who && when.date) return keep({ owner: who, title: topic[1], exact: true, when, source, info });
      }
      const tail = clean.match(/^(.+?)\s*(?:\(|\s[-\u2013\u2014]\s|,\s*)([\p{L}][\p{L}.'-]*)\)?(?:\s*[,\-\u2013\u2014(]\s*(.+?)\)?)?[.]?$/u);
      const inline = [...clean.matchAll(/([^(),;:]+?)\s*\(([A-Z][\p{L}'-]+)(?:,\s*([^)]+))?\)/gu)].filter(m => nameOf(m[2], people));
      if (inline.length >= 2 && !info.owner) return inline.map(m => keep({ owner: nameOf(m[2], people), title: m[1], exact: true, when: findWhen("by " + (m[3] || ""), context), source: m[0].trim(), info })).pop();
      if (tail && line.bullet && !info.owner && nameOf(tail[2], people) && !/\(/.test(tail[1]) && (/\([^)]*\)[.]?$/.test(clean) || startsWithVerb(tail[1]) || info.assigned)) return keep({ owner: nameOf(tail[2], people), title: dropMarks(findWhen(tail[1], context).rest), exact: true, when: findWhen(clean, context), source, info });

      // "Marcus: send the template by Thursday", or a bullet in an action list
      if ((info.owner !== null && info.owner !== undefined || info.assigned) && !info.talking && info.first) {
        const verb = /^(?:will\s+(?:also\s+)?|to\s+|also\s+)/i, rest = clean.replace(verb, "");
        const when = findWhen(rest, context);
        const isTask = info.assigned || verb.test(clean) || startsWithVerb(rest) || when.found && !/\b(?:is|are|was|were|has|have|had)\b/i.test(rest);
        if (isTask && !(/^(?:is|are|was|were|has|had|asked|said|says|thinks|wants|on\s+leave|away)\b/i.test(rest))) return keep({ owner: info.owner || "", title: rest, when, source, info });
      }
      if (info.talking && info.first && /^will\s+/i.test(clean)) return keep({ owner: info.owner, title: clean.replace(/^will\s+(?:also\s+)?/i, ""), when: findWhen(clean, context), source, info });
      return null;
    }

    function matchThird(clean, info) {
      const NAME = "((?:" + TITLE + "\\s+)?(?:[A-Z][\\p{L}.'-]*(?:(?:\\s+(?:and|\\+|&)\\s+|/)[A-Z][\\p{L}'-]*|\\s+[A-Z][\\p{L}'-]+)|[\\p{L}][\\p{L}.'-]*))";
      const role = clean.match(/^(?:.*?[,;]\s*|.*?\b(?:so|discussion|then)\s+)?(the\s+(?:team\s+lead|office|head|landlord|boss|council|school|clinic|agency|(?!computer|printer|server|paper|number|order|weather|letter|newsletter|folder|poster|router|water|timer|counter|sticker|container|trailer|calendar|error|motor|sensor|monitor|floor|door|colou?r|current|account|plant)\p{L}+(?:er|or|ant|ist|ian|ary|man|woman)))\s+(?:will|(?:has\s+)?(?:agreed|offered|promised)\s+to|(?:has\s+)?promised)\s+(.+)$/iu);
      if (role && !NOT_A_PROMISE.test(role[2])) return { owner: role[1].toLowerCase(), title: role[2], when: findWhen(role[2], context) };
      const starts = [...clean.matchAll(new RegExp("(?:^|[,;:>(\\-]\\s*|\\b(?:so|and|but|then|instead)\\s+|\\s)" + NAME + "(?:\\)|\\s*\\([^)]*\\))?\\s+(?=" + PLEDGE + "\\b|also\\b|then\\b|[\\p{L}-]+s\\b)", "gu")), ...clean.matchAll(new RegExp("(?:^|[\\s,(])\\(?" + NAME + "\\)\\s+(?=" + PLEDGE + "\\b)", "gu"))];
      let skipped = false;
      for (const m of starts) {
        let who = nameOf(m[1], people);
        // "She" is someone just named, never the reader. If that is unclear the owner stays blank.
        if (/^(?:he|she|they)$/i.test(m[1])) { 
          const head = [...clean.slice(0, m.index + 1).matchAll(new RegExp("(?:" + TITLE + "\\s+)?[A-Z][\\p{L}'-]+", "gu"))].filter(h => nameOf(h[0], people) || h.index > 0 && /[a-z]/.test(h[0]) || new RegExp("^" + TITLE).test(h[0])).map(h => h[0]).pop();
          who = head ? nameOf(head, people) || head : info.subject || state.previousPerson;
          if (!who || who === "me") who = "";
        }
        const pair = m[1].match(/^([\p{L}'-]+)(?:\s+(?:and|\+|&)\s+|\/)([\p{L}'-]+)$/u);
        if (!who && pair && nameOf(pair[1], people) && nameOf(pair[2], people)) who = pair[1] + " and " + pair[2];
        if (!who && who !== "") continue;
        const show = !who || who === "me" || who.includes(" and ") ? who : nameOf(m[1], people) ? displayName(m[1], who) : who;
        const rest = clean.slice(m.index + m[0].length), head = clean.slice(0, m.index + 1);
        // "Lucy asked Deepak to share it" is a request until he says yes.
        if (/^to\s/i.test(rest) && /\b(?:asked|asks|told|wants?|reminded|expects?|would\s+like|needs?|waiting\s+for)\s*$/i.test(head) && !/\b(?:he|she|they)\s+(?:said\s+(?:he|she|they)\s+would|said\s+(?:yes|ok)|agreed|will|accepted)\b/i.test(rest)) { skipped = true; continue; }
        const pledge = rest.match(new RegExp("^(?:also\\s+|then\\s+)?(" + PLEDGE + ")\\s+(.+)$", "i"));
        if (pledge) {
          if (NOT_A_PROMISE.test(pledge[0]) || /^not\b/i.test(pledge[2])) { skipped = true; continue; }
          if (/^to$/i.test(pledge[1]) && !startsWithVerb(pledge[2]) && (who === "" || !/^(?!the\b|a\b|an\b|my\b|our\b|his\b|her\b|be\b|me\b|us\b)\p{Ll}{3,}\s/u.test(pledge[2]))) continue;
          if (/^should\s+have$/i.test(pledge[1])) continue;
          pledge[2] = pledge[2].replace(/,?\s+(?:and\s+)?(?:he|she|they)\s+(?:said\s+(?:he|she|they)\s+would|said\s+(?:yes|ok)|agreed)\b.*$/i, "");
          return { owner: show, title: pledge[2], when: findWhen(pledge[2], context), lead: clean.slice(0, m.index) };
        }
        const soon = rest.match(/^is\s+(?:also\s+)?(\p{L}+ing\s+.+)$/iu);
        if (soon && !/^(?:going|trying|hoping|thinking|working|waiting|having|being|looking)\b/i.test(soon[1]) && findWhen(soon[1], context).date) return { owner: show, title: soon[1], when: findWhen(soon[1], context), lead: clean.slice(0, m.index) };
        // Present tense for a plan: "Judith rings the roofer tomorrow"
        const plan = rest.match(/^(?:also\s+)?(?:re-)?([\p{L}-]+s)\s+(.+)$/iu);
        if (plan && !STATIVE.test(plan[1]) && !/'s$/.test(m[1]) && !DONE_ALREADY.test(rest)) {
          const when = findWhen(plan[2], context);
          if (when.date || when.vague || when.either || line.bullet || info.owner != null && !info.talking || /^(?:then|also)\b/i.test(rest)) return { owner: show, title: rest.replace(/^also\s+/i, ""), when: findWhen(rest, context), lead: clean.slice(0, m.index) };
        }
      }
      return skipped ? { skip: true } : null;
    }
    // Show the name as the notes wrote it, with its title: "Dr Sato".
    function displayName(written, who) { return new RegExp("^" + TITLE + "\\s").test(written) ? written : who; }

    function keep(item) {
      const { info } = item;
      const when = item.when || findWhen("", context);
      let title = !item.exact && /\u0002/.test(when.rest) ? dropMarks(when.rest) : dropMarks(item.title);
      title = tidy(title.replace(/\(\s*[!.]*\s*\)/g, "").replace(/\s*(?:->|→)\s*$/, "").replace(/,?\s+(?:he|she|they)\s+said\s*$/i, "").replace(/\s+first\s+thing$/i, "").replace(/,\s*([\p{L}'-]+)$/u, (m, w) => (/^[A-Z]/.test(w) && nameOf(w, people) ? "" : m)).replace(/^(?:"|“)|(?:"|”)$/g, "").replace(/,?\s*\b(?:no\s+(?:date|deadline)(?:\s+(?:given|yet|set))?|date\s+tbc|tbc|tbd|deadline)\s*$/i, "").replace(/\s*[,(]\s*[!.]*\)?$/, "").replace(/^([^(]*)\)$/, "$1"));
      if (!title || !contentStems(title).length && !/\w{3}/.test(title)) return null;
      let source = item.source;
      // "I'll fix it" says little alone. Add what "it" was, and let the source include it.
      if (info && (PRONOUN_OBJECT.test(title) && contentStems(title).length <= 2 || /^[\p{L}-]+\s+(?:it|them|this|these|those|that)\b/iu.test(title) || contentStems(title).length <= 1 && item.lead)) {
        const useful = t => contentStems(t.replace(/\b(?:yep|yeah|actually|also|well|sorry|hi|then|so|thanks|thank|great|ok|okay|sure|yes|no|good|perfect|fine|right|cool)\b/gi, "")).length > 0 && !/\?\s*$/.test(t);
        const lead = tidy(String(item.lead || "").replace(/\s*(?:->|→)\s*$/, "")), before = tidy(info.before);
        const start = info.line.raw.indexOf(info.before), end = info.line.raw.indexOf(item.source) + item.source.length;
        if (useful(lead)) title += " (" + lead + ")";
        else if (useful(info.before) && start >= 0 && end > start) { title += " (" + before + ")"; source = info.line.raw.slice(start, end); }
      }
      const promise = { title, owner: item.owner == null ? "" : item.owner, due: when.date || "", dueText: when.date ? "" : spokenDate(item.source), source };
      const same = out.find(p => !p.cancelled && p.owner === promise.owner && contentStems(p.title).join(" ") === contentStems(promise.title).join(" ") && p.due === promise.due);
      if (same) return same;
      out.push(promise);
      return promise;
    }
  }
  // Common short forms: "tmrw", "tonite", "wk".
  function tidyShort(text) {
    return text.replace(/\b(?:tmrw|tmr|tmw|tomo|tomoz|2moro|2morrow|tdy|2day|tonite|2nite|wk|wks)\b/gi, w => SHORTHAND[w.toLowerCase()]);
  }
  // Words like "next week" are kept as they were said, because they do not name a day.
  function spokenDate(source) {
    const m = source.match(/\b(?:(?:by|before|in|over|on|within|after)\s+)?(?:the\s+)?(?:next\s+(?:week|month|year|\w+day)|this\s+(?:week|month)|(?:this\s+)?weekend|first\s+week\s+of\s+\w+|soon|overnight|(?:end\s+of\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i);
    return m ? m[0] : "";
  }
  const VERBS = new Set(("add adjust analyse analyze announce answer apply approve arrange ask assemble assign attach audit back bake book bring build buy calculate calibrate call cancel change chase check choose clean clear close collect compare compile complete compute confirm contact convert copy correct count create cut date decide deliver describe design discuss do download draft draw email enter estimate explain export extend extract fill finalise finalize find finish fix follow forward gather get give go hand help hire host import include inform inspect install interview invite label launch lead list listen locate look mail make map mark measure meet mend merge message model move note notify order organise organize pack paint pay phone photograph pick plan polish post prepare present print produce propose proofread provide publish pull purchase push put question re-label re-run read record redo redraft reduce register relabel remind remove rename renew repair replace reply report request rerun research reschedule reserve resend restart return review revise rewrite ring run scan schedule search select sell send set setup share shorten show sign sketch solder sort sow speak start stop store submit summarise summarize supply swap take talk tell test tidy train transcribe transfer translate try turn type update upgrade upload verify visit wash watch weigh work wrap write").split(" "));
  function startsWithVerb(text) {
    const first = (wordsOf(text.replace(/^(?:also|then|please|to|re-)\s*/i, ""))[0] || "").replace(/'.*$/, "");
    return VERBS.has(first) || VERBS.has("re" + first) || first.length > 3 && /s$/.test(first) && (VERBS.has(first.slice(0, -1)) || VERBS.has(first.slice(0, -2)));
  }

  // Which approved promises need attention? "late", "due soon" (within three days), "no date" or "on track".
  function promiseStatus(promise, today) {
    if (promise.done) return "done";
    if (!promise.due) return "no date";
    if (promise.due < today) return "late";
    return promise.due <= addDays(today, 3) ? "due soon" : "on track";
  }

  window.AeroCore.findPromises = findPromises;
  window.AeroCore.promiseStatus = promiseStatus;
})();

page.AeroReader = {interpret: window.AeroCore.interpret, findPromises: window.AeroCore.findPromises, validateAction: window.AeroCore.validateAction, version: 'planbench-1'};
if (typeof module !== 'undefined' && module.exports) module.exports = page.AeroReader;
})(typeof window !== 'undefined' ? window : globalThis);
