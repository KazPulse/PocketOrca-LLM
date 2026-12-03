(function () {
  "use strict";
  var KEY = "pocketorca.activeConversation";
  var activeCid = localStorage.getItem(KEY) || "main";
  var activeProfile = null;
  var savedAssistant = null;
  var longPressTimer = 0;
  var suppressClickUntil = 0;
  var originalBridge = window.bridge;
  var originalDone = window.onChatDone;
  var resetLegacyComposer = null;

  function call(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    try { return originalBridge.apply(window, [name].concat(args)); }
    catch (_) { return null; }
  }
  function setActive(cid) {
    activeCid = cid || "main";
    localStorage.setItem(KEY, activeCid);
  }
  function safeJson(raw, fallback) {
    try { return JSON.parse(raw || ""); } catch (_) { return fallback; }
  }
  function toast(message) {
    if (typeof window.toastT === "function") window.toastT(message);
    else if (typeof window.toast === "function") window.toast(message);
  }

  // Route legacy chat persistence calls through the currently selected session.
  window.bridge = function (name) {
    var args = Array.prototype.slice.call(arguments, 1);
    if (name === "chatSave") {
      var role = args[0], content = args[1];
      if (role === "assistant" && savedAssistant && savedAssistant.content === content) {
        var reused = savedAssistant.id;
        savedAssistant = null;
        stampLastBubble(reused);
        return reused;
      }
      var id = call("chatSaveIn", activeCid, role, content);
      stampLastBubble(id, content);
      updateHeaderTitle();
      return id;
    }
    if (name === "chatHistory") return call("chatHistoryFor", activeCid, args[0] || 200);
    if (name === "chatClear") return call("chatClearFor", activeCid);
    return call.apply(null, [name].concat(args));
  };

  function stampLastBubble(id, content) {
    if (!(Number(id) > 0)) return;
    var nodes = document.querySelectorAll("#chatScroll .bubble");
    if (nodes.length) {
      nodes[nodes.length - 1].dataset.messageId = String(id);
      if (typeof content === "string") {
        nodes[nodes.length - 1].dataset.messageContent = content;
      }
    }
  }

  function addStyles() {
    if (document.getElementById("poChatEnhanceCss")) return;
    var style = document.createElement("style");
    style.id = "poChatEnhanceCss";
    style.textContent = [
      "#poChatTop{display:flex;align-items:center;gap:8px;padding:4px 0 8px;flex:none}",
      "#poChatTitle{flex:1;min-width:0;font-size:13px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".poChatBtn{border:1px solid var(--border);background:var(--surface2);color:var(--text);border-radius:10px;padding:8px 11px;font-size:12px}",
      "#poChatDrawer{position:fixed;inset:0;z-index:30;background:rgba(0,0,0,.48);display:none;align-items:flex-end}",
      "#poChatDrawer.open{display:flex}",
      "#poChatSheet{width:100%;max-height:78vh;overflow:auto;background:var(--surface);border:1px solid var(--border);border-radius:18px 18px 0 0;padding:16px;box-sizing:border-box}",
      ".poSheetHead{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;font-weight:700}",
      ".poSession{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--border);background:var(--surface2);color:var(--text);border-radius:12px;padding:11px;margin:7px 0}",
      ".poSession.active{border-color:var(--primary);background:var(--surface2)}",
      ".poSession small{display:block;color:var(--dim);margin-top:3px}",
      ".poSession .poCount{margin-left:auto;color:var(--dim);font-size:11px}",
      "#poMsgActions{position:fixed;inset:0;z-index:40;background:rgba(0,0,0,.4);display:none;align-items:flex-end}",
      "#poMsgActions.open{display:flex}",
      "#poMsgActionSheet{width:100%;background:var(--surface);border-radius:18px 18px 0 0;padding:12px 16px calc(16px + env(safe-area-inset-bottom))}",
      ".poAction{display:block;width:100%;text-align:left;padding:14px 8px;background:transparent;border:0;border-bottom:1px solid var(--border);color:var(--text);font-size:15px}",
      ".poAction.danger{color:var(--err)}",
      ".poAvatar{width:28px;height:28px;min-width:28px;border-radius:50%;border:1px dashed var(--dim);display:inline-flex;align-items:center;justify-content:center;color:var(--dim);font-size:13px;margin-right:8px;vertical-align:middle}",
      ".bubble.bot{max-width:calc(100% - 38px);margin-left:36px;position:relative}",
      ".bubble.bot:before{content:'◉';position:absolute;left:-34px;top:2px;width:26px;height:26px;border:1px dashed var(--dim);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--dim);font-size:12px}",
      ".bubble{padding:9px 12px;border-radius:13px}",
      ".bubble.user{max-width:90%;border-radius:13px}",
      ".bubble.poPressed{outline:2px solid var(--primary-hi)}",
      "@media(prefers-reduced-motion:no-preference){.poSession,.poChatBtn{transition:background .15s,border-color .15s}}"
    ].join("");
    document.head.appendChild(style);
  }

  function buildUi() {
    var chat = document.getElementById("pageChat");
    var scroll = document.getElementById("chatScroll");
    if (!chat || !scroll || document.getElementById("poChatTop")) return;
    addStyles();
    var top = document.createElement("div");
    top.id = "poChatTop";
    top.innerHTML = '<button class="poChatBtn" id="poSessionsBtn" type="button">☰ Chats</button>' +
      '<div id="poChatTitle">Chat · Default</div>' +
      '<button class="poChatBtn" id="poNewChatBtn" type="button">＋</button>';
    chat.insertBefore(top, scroll);

    var drawer = document.createElement("div");
    drawer.id = "poChatDrawer";
    drawer.innerHTML = '<div id="poChatSheet"><div class="poSheetHead"><span>Chats & profiles</span>' +
      '<button class="poChatBtn" id="poCloseDrawer" type="button">Close</button></div>' +
      '<div id="poProfileTools" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
      '<button class="poChatBtn" id="poNewProfile" type="button">＋ New profile</button>' +
      '<button class="poChatBtn" id="poEditProfile" type="button">Edit active profile</button></div>' +
      '<div id="poProfileList"></div><div style="height:1px;background:var(--border);margin:12px 0"></div>' +
      '<div id="poSessionList"></div></div>';
    document.body.appendChild(drawer);
    var actions = document.createElement("div");
    actions.id = "poMsgActions";
    actions.innerHTML = '<div id="poMsgActionSheet"><div class="poSheetHead"><span>Message</span>' +
      '<button class="poChatBtn" id="poCancelMsgAction" type="button">Close</button></div>' +
      '<button class="poAction" id="poEditMessage" type="button">Edit message</button>' +
      '<button class="poAction danger" id="poDeleteMessage" type="button">Delete message and following replies</button></div>';
    document.body.appendChild(actions);

    document.getElementById("poSessionsBtn").onclick = openDrawer;
    document.getElementById("poNewChatBtn").onclick = newConversation;
    document.getElementById("poCloseDrawer").onclick = closeDrawer;
    drawer.addEventListener("click", function (e) { if (e.target === drawer) closeDrawer(); });
    document.getElementById("poCancelMsgAction").onclick = closeActions;
    actions.addEventListener("click", function (e) { if (e.target === actions) closeActions(); });
    document.getElementById("poNewProfile").onclick = newProfile;
    document.getElementById("poEditProfile").onclick = editProfile;
    document.getElementById("poEditMessage").onclick = editSelectedMessage;
    document.getElementById("poDeleteMessage").onclick = deleteSelectedMessage;
    bindLongPress(scroll);
  }

  function openDrawer() {
    refreshDrawer();
    document.getElementById("poChatDrawer").classList.add("open");
  }
  function closeDrawer() {
    var el = document.getElementById("poChatDrawer");
    if (el) el.classList.remove("open");
  }
  function closeActions() {
    var el = document.getElementById("poMsgActions");
    if (el) el.classList.remove("open");
    document.querySelectorAll(".bubble.poPressed").forEach(function (n) { n.classList.remove("poPressed"); });
  }
  function refreshDrawer() {
    var profiles = safeJson(call("chatProfiles"), []);
    var conversations = safeJson(call("chatConversations"), []);
    var profileList = document.getElementById("poProfileList");
    var sessionList = document.getElementById("poSessionList");
    if (!profileList || !sessionList) return;
    profileList.innerHTML = "<div style='font-size:12px;color:var(--dim);margin:8px 2px'>CHARACTER PROFILES</div>";
    profiles.forEach(function (p) {
      var b = document.createElement("button");
      b.className = "poSession" + (activeProfile && p.id === activeProfile.id ? " active" : "");
      b.innerHTML = "<span>◉</span><span style='min-width:0;flex:1'><b></b><small>Reusable system prompt</small></span>";
      b.querySelector("b").textContent = p.name;
      b.onclick = function () {
        if (window.chatStreaming) {
          toast("Finish or stop the current response before changing profiles.");
          return;
        }
        call("chatSetConversationProfile", activeCid, p.id);
        loadConversation(activeCid);
        refreshDrawer();
      };
      profileList.appendChild(b);
    });
    sessionList.innerHTML = "<div style='font-size:12px;color:var(--dim);margin:8px 2px'>CONVERSATIONS</div>";
    conversations.forEach(function (s) {
      var b = document.createElement("button");
      b.className = "poSession" + (s.id === activeCid ? " active" : "");
      b.innerHTML = "<span>▤</span><span style='min-width:0;flex:1'><b></b><small></small></span><span class='poCount'></span>";
      b.querySelector("b").textContent = s.title || "Chat";
      b.querySelector("small").textContent = profileName(s.profile_id, profiles);
      b.querySelector(".poCount").textContent = String(s.message_count || 0);
      b.onclick = function () { closeDrawer(); loadConversation(s.id); };
      sessionList.appendChild(b);
    });
  }
  function profileName(id, profiles) {
    for (var i = 0; i < profiles.length; i++) if (profiles[i].id === id) return profiles[i].name;
    return "Default";
  }
  function displayMessageContent(content) {
    var newline = String.fromCharCode(10);
    var lines = String(content || "").split(newline);
    var visible = [];
    var attachments = 0;
    lines.forEach(function (rawLine) {
      var line = rawLine.replace(String.fromCharCode(13), "");
      if (line.indexOf("media_ref://chatmedia/") >= 0 || line.indexOf("💾SLOT:") === 0) {
        attachments++;
        return;
      }
      visible.push(line);
    });
    var text = visible.join(newline).trim();
    if (attachments) text += (text ? newline + newline : "") + "📎 Attachment";
    return text;
  }

  function updateHeaderTitle() {
    var title = document.getElementById("poChatTitle");
    if (!title) return;
    var sessions = safeJson(call("chatConversations"), []);
    var session = null;
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].id === activeCid) { session = sessions[i]; break; }
    }
    var profileLabel = activeProfile && activeProfile.name ? activeProfile.name : "Chat";
    var chatLabel = session && session.title ? session.title : "Chat";
    title.textContent = profileLabel + " · " + chatLabel;
    title.title = profileLabel + " / " + chatLabel;
  }

  function loadConversation(cid) {
    var nextCid = cid || "main";
    var switching = nextCid !== activeCid;
    // Keep the active stream attached to its originating transcript/session.
    if (switching && window.chatStreaming) {
      toast("Finish or stop the current response before switching chats.");
      return false;
    }
    if (switching && typeof resetLegacyComposer === "function") {
      resetLegacyComposer();
    }
    setActive(nextCid);
    activeProfile = safeJson(call("chatConversationProfile", activeCid), null);
    // One-time migration: move the legacy global system prompt into the default
    // reusable character profile so existing installs keep their current behavior.
    if (activeProfile && activeProfile.id === "default"
        && !localStorage.getItem("pocketorca.defaultPromptMigrated")) {
      var legacyPrompt = typeof window.sysPrompt === "string" ? window.sysPrompt : "";
      if (!String(activeProfile.system_prompt || "").trim() && legacyPrompt.trim()) {
        if (call("chatUpdateProfile", activeProfile.id, activeProfile.name || "Default",
            legacyPrompt, activeProfile.avatar_uri || "")) {
          activeProfile.system_prompt = legacyPrompt;
        }
      }
      localStorage.setItem("pocketorca.defaultPromptMigrated", "1");
    }
    if (activeProfile && typeof window.sysPrompt !== "undefined") {
      window.sysPrompt = activeProfile.system_prompt || "";
    }
    updateHeaderTitle();
    var scroll = document.getElementById("chatScroll");
    if (scroll) scroll.innerHTML = "";
    if (Array.isArray(window.chatMsgs)) window.chatMsgs.length = 0;
    var rows = safeJson(call("chatHistoryFor", activeCid, 200), []);
    rows.forEach(function (m) {
      if (!m || !m.content) return;
      var bubble = window.chatAddBubble
        ? window.chatAddBubble(m.role === "user" ? "user" : "bot", displayMessageContent(m.content))
        : null;
      if (bubble) {
        if (m.id) bubble.dataset.messageId = String(m.id);
        bubble.dataset.messageContent = m.content;
      }
      if (Array.isArray(window.chatMsgs)) window.chatMsgs.push({role:m.role === "user" ? "user" : "assistant",content:m.content});
    });
    if (typeof window.chatScrollToBottom === "function") window.chatScrollToBottom();
    refreshDrawer();
  }
  function newConversation() {
    if (window.chatStreaming) {
      toast("Finish or stop the current response before creating another chat.");
      return;
    }
    var profiles = safeJson(call("chatProfiles"), []);
    var chosen = activeProfile ? activeProfile.id : "default";
    if (profiles.length > 1) {
      var names = profiles.map(function (p, i) { return (i + 1) + ". " + p.name; }).join("\n");
      var pick = prompt("Use profile number:\n" + names, "1");
      if (pick === null) return;
      var index = parseInt(pick, 10) - 1;
      if (profiles[index]) chosen = profiles[index].id;
    }
    var cid = call("chatCreateConversation", chosen, "New chat");
    if (!cid) return toast("Could not create chat");
    closeDrawer();
    loadConversation(cid);
  }
  function newProfile() {
    var name = prompt("Profile name", "New character");
    if (!name) return;
    var promptText = prompt("Reusable system prompt", "") || "";
    var id = call("chatCreateProfile", name, promptText, "");
    if (!id) return toast("Could not create profile");
    refreshDrawer();
    toast("Profile created");
  }
  function editProfile() {
    if (!activeProfile) return;
    var name = prompt("Profile name", activeProfile.name || "Default");
    if (name === null) return;
    var promptText = prompt("Reusable system prompt", activeProfile.system_prompt || "");
    if (promptText === null) return;
    if (call("chatUpdateProfile", activeProfile.id, name, promptText, activeProfile.avatar_uri || "")) {
      loadConversation(activeCid);
      toast("Profile saved");
    }
  }

  var selectedMessage = null;
  function bindLongPress(root) {
    root.addEventListener("contextmenu", function (e) {
      var bubble = e.target.closest && e.target.closest(".bubble");
      if (bubble) { e.preventDefault(); showActions(bubble); }
    });
    root.addEventListener("pointerdown", function (e) {
      var bubble = e.target.closest && e.target.closest(".bubble");
      if (!bubble || e.target.closest(".think")) return;
      clearTimeout(longPressTimer);
      longPressTimer = setTimeout(function () {
        suppressClickUntil = Date.now() + 700;
        showActions(bubble);
      }, 520);
    });
    ["pointerup","pointercancel","pointerleave","scroll"].forEach(function (event) {
      root.addEventListener(event, function () { clearTimeout(longPressTimer); }, {passive:true});
    });
    root.addEventListener("click", function (e) {
      if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }
  function showActions(bubble) {
    if (!bubble.dataset.messageId) return;
    selectedMessage = {
      id: Number(bubble.dataset.messageId),
      role: bubble.classList.contains("user") ? "user" : "assistant",
      content: bubble.dataset.messageContent || bubble.textContent || "",
      displayContent: bubble.textContent || "",
      node: bubble
    };
    document.querySelectorAll(".bubble.poPressed").forEach(function (n) { n.classList.remove("poPressed"); });
    bubble.classList.add("poPressed");
    document.getElementById("poMsgActions").classList.add("open");
  }
  function editSelectedMessage() {
    if (window.chatStreaming) {
      toast("Finish or stop the current response before editing messages.");
      return;
    }
    if (!selectedMessage) return;
    var item = selectedMessage;
    // Media pointers are persisted with the message but intentionally hidden
    // from its compact bubble. Do not turn an edit into an attachment loss.
    if (/media_ref:\/\/chatmedia\//.test(item.content) || /💾SLOT:/.test(item.content)) {
      closeActions();
      return toast("Messages with attachments cannot be edited yet. Delete and resend instead.");
    }
    var updated = prompt("Edit message", item.displayContent || item.content);
    if (updated === null || !updated.trim()) return closeActions();

    if (item.role === "user") {
      // Remove the old user turn and its descendants first; chatSend then writes
      // exactly one replacement turn and regenerates the reply from clean context.
      call("chatDeleteFromMessage", activeCid, item.id);
      closeActions();
      loadConversation(activeCid);
      var input = document.getElementById("chatInput");
      if (input) {
        input.value = updated.trim();
        if (typeof window.chatSend === "function") window.chatSend();
      }
      return;
    }

    if (!call("chatUpdateMessage", activeCid, item.id, updated)) {
      return toast("Could not save edit");
    }
    call("chatDeleteFromMessage", activeCid, item.id + 1);
    closeActions();
    loadConversation(activeCid);
  }
  function deleteSelectedMessage() {
    if (window.chatStreaming) {
      toast("Finish or stop the current response before deleting messages.");
      return;
    }
    if (!selectedMessage) return;
    var item = selectedMessage;
    if (!confirm("Delete this message and every following reply?")) return;
    call("chatDeleteFromMessage", activeCid, item.id);
    closeActions();
    loadConversation(activeCid);
  }

  if (typeof originalDone === "function") {
    window.onChatDone = function (status, details) {
      // app.js keeps chatBody inside its closure. The streaming UI object is the
      // stable public handle for the completed assistant text.
      var ui = window._chatUI;
      var assistantText = ui && ui.body ? String(ui.body.textContent || "") : "";
      if (String(status) === "200" && assistantText.trim()) {
        var id = call("chatSaveIn", activeCid, "assistant", assistantText);
        savedAssistant = {content:assistantText,id:id};
        stampLastBubble(id, assistantText);
      }
      var result = originalDone.apply(this, arguments);
      // With auto-read enabled, the legacy callback also calls chatSave; the
      // bridge wrapper de-duplicates it. With auto-read disabled, clear the
      // de-duplication token here after the one authoritative DB insert.
      if (savedAssistant && savedAssistant.content === assistantText) savedAssistant = null;
      return result;
    };
  }

  // The old memory panel still clears all sessions through chatClear. Keep the
  // visible button scoped to the current session by overriding the confirmation action.
  var oldMemClear = window.memClear;
  window.memClear = function () {
    if (window.chatStreaming) {
      toast("Finish or stop the current response before clearing chat history.");
      return;
    }
    if (!window._memClearArm) {
      window._memClearArm = 1;
      var button = document.getElementById("memClearBtn");
      if (button) button.textContent = "Confirm clear?";
      setTimeout(function () {
        window._memClearArm = 0;
        if (button) button.textContent = "Clear chat history";
      }, 5000);
      return;
    }
    window._memClearArm = 0;
    var count = call("chatClearFor", activeCid);
    toast("Cleared " + count + " messages in this chat");
    loadConversation(activeCid);
    if (typeof window.memStatus === "function") window.memStatus();
  };

  function start() {
    buildUi();
    var legacyNewChat = window.chatApplyNewPending;
    resetLegacyComposer = legacyNewChat;
    window.chatSwitchConversation = function (cid) { loadConversation(cid); };
    window.chatApplyNewPending = function () {
      if (window.chatStreaming) {
        toast("Finish or stop the current response before creating another chat.");
        return;
      }
      var profileId = activeProfile && activeProfile.id ? activeProfile.id : "default";
      var nextId = call("chatCreateConversation", profileId, "New chat");
      if (nextId) { loadConversation(nextId); return; }
      if (typeof legacyNewChat === "function") legacyNewChat();
    };
    activeProfile = safeJson(call("chatConversationProfile", activeCid), null);
    if (!activeProfile) { setActive("main"); activeProfile = safeJson(call("chatConversationProfile", activeCid), null); }
    loadConversation(activeCid);
    if (window._chatAuto === undefined) window._chatAuto = false;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
