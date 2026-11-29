let currentUser = null;
let page = "feed";
let authMode = "login";
let activeChat = null;
let searchTerm = "";

const $ = (id) => document.getElementById(id);

const avatar = (name = "Student") =>
  `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}`;

const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  }[c]));

const stamp = (d) => new Date(d).toLocaleString();

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").classList.remove("hidden");
  setTimeout(() => $("toast").classList.add("hidden"), 2800);
}

function setAuthMode(mode) {
  authMode = mode;
  $("nameWrap").classList.toggle("hidden", mode !== "signup");
  $("bioWrap").classList.toggle("hidden", mode !== "signup");

  $("loginTab").className = "btn " + (mode === "login" ? "primary" : "");
  $("signupTab").className = "btn " + (mode === "signup" ? "primary" : "");
  $("authSubmit").textContent = mode === "login" ? "Log In" : "Create Account";
}

// LOGIN AND SIGNUP
$("authForm").addEventListener("submit", async e => {
  e.preventDefault();

  try {
    const email = $("email").value.trim();
    const password = $("password").value;

    if (authMode === "signup") {
      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: $("fullName").value.trim(),
            bio: $("bio").value.trim()
          }
        }
      });

      if (error) throw error;

      if (!data.session) {
        toast("Account created. Check your email if confirmation is enabled.");
        return;
      }

      await ensureProfile(data.user);
      await startApp(data.user);

    } else {
      const { data, error } = await db.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;

      await ensureProfile(data.user);
      await startApp(data.user);
    }

  } catch (err) {
    toast(err.message || "Authentication failed");
  }
});

// CREATE OR UPDATE USER PROFILE
async function ensureProfile(user) {
  const metadata = user.user_metadata || {};

  const { error } = await db.from("profiles").upsert({
    id: user.id,
    full_name: metadata.full_name || user.email.split("@")[0],
    bio: metadata.bio || "SocialConnect member"
  }, {
    onConflict: "id"
  });

  if (error) throw error;
}

// START APPLICATION
async function startApp(user) {
  currentUser = user;

  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");

  await loadCurrentProfile();
  await loadSidebar();
  await go("feed");

  db.channel("social-live")
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "posts"
    }, () => {
      if (page === "feed") renderFeed();
    })
    .subscribe();
}

// LOAD CURRENT PROFILE
async function loadCurrentProfile() {
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .single();

  if (error) throw error;

  currentUser.profile = data;

  $("topAvatar").src = data.avatar_url || avatar(data.full_name);
  $("sideAvatar").src = data.avatar_url || avatar(data.full_name);
  $("sideName").textContent = data.full_name;
  $("sideBio").textContent = data.bio || data.department || "Campus member";
}

// LOGOUT
async function logout() {
  await db.auth.signOut();
  currentUser = null;

  $("appView").classList.add("hidden");
  $("authView").classList.remove("hidden");
}

// SIDEBAR
async function loadSidebar() {
  const { data: events } = await db
    .from("events")
    .select("*")
    .gte("event_date", new Date().toISOString())
    .order("event_date")
    .limit(3);

  $("sideEvents").innerHTML =
    (events || []).map(e => `
      <div class="py-2 border-b">
        <b>${esc(e.title)}</b>
        <p class="text-xs text-slate-400">${stamp(e.event_date)}</p>
      </div>
    `).join("") || "No upcoming events.";

  const { data: people } = await db
    .from("profiles")
    .select("id,full_name,avatar_url")
    .neq("id", currentUser.id)
    .limit(4);

  $("sidePeople").innerHTML =
    (people || []).map(p => `
      <div class="flex items-center gap-2 py-1">
        <img class="avatar !w-8 !h-8"
          src="${p.avatar_url || avatar(p.full_name)}">
        <span>${esc(p.full_name)}</span>
      </div>
    `).join("") || "No members yet.";
}

// PAGE NAVIGATION
async function go(next) {
  page = next;

  document.querySelectorAll("[data-page]").forEach(b =>
    b.classList.toggle("active", b.dataset.page === next)
  );

  const routes = {
    feed: renderFeed,
    reels: renderReels,
    friends: renderFriends,
    groups: renderGroups,
    events: renderEvents,
    saved: renderSaved,
    notifications: renderNotifications,
    messenger: renderMessenger,
    profile: renderProfile,
    search: renderSearch
  };

  try {
    await (routes[next] || renderFeed)();
  } catch (err) {
    $("main").innerHTML = `
      <div class="panel p-5 text-red-600">
        Could not load this section: ${esc(err.message)}
      </div>`;
  }
}

function shell(title, sub = "", action = "") {
  return `
    <section class="panel p-5">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-extrabold">${title}</h1>
          <p class="text-sm text-slate-500 mt-1">${sub}</p>
        </div>
        ${action}
      </div>
    </section>`;
}

// FILE UPLOAD
async function uploadFile(file, folder) {
  if (!file) return null;

  if (file.size > 50 * 1024 * 1024) {
    throw new Error("File must be smaller than 50 MB.");
  }

  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${currentUser.id}/${folder}/${Date.now()}-${safe}`;

  const { error } = await db.storage
    .from("social-media")
    .upload(path, file, {
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  const { data } = db.storage
    .from("social-media")
    .getPublicUrl(path);

  return data.publicUrl;
}

// FIX: LOAD PROFILES SEPARATELY
// This avoids ambiguous posts-to-profiles relationships.
async function attachProfiles(rows, userIdField = "user_id") {
  const ids = [...new Set(
    (rows || []).map(row => row[userIdField]).filter(Boolean)
  )];

  if (!ids.length) {
    return (rows || []).map(row => ({
      ...row,
      profiles: null
    }));
  }

  const { data: profiles, error } = await db
    .from("profiles")
    .select("id, full_name, avatar_url, bio, department")
    .in("id", ids);

  if (error) throw error;

  const byId = new Map(
    (profiles || []).map(profile => [profile.id, profile])
  );

  return (rows || []).map(row => ({
    ...row,
    profiles: byId.get(row[userIdField]) || null
  }));
}

// NEWS FEED
async function renderFeed() {
  const { data, error } = await db
    .from("posts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw error;

  const posts = await attachProfiles(data || []);

  $("main").innerHTML = `
    <section class="panel p-4 space-y-3">
      <div class="flex gap-3">
        <img class="avatar"
          src="${currentUser.profile.avatar_url ||
            avatar(currentUser.profile.full_name)}">

        <textarea id="postText" class="field" rows="2"
          placeholder="What's happening on campus?"></textarea>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <label class="text-sm text-blue-600 font-semibold cursor-pointer">
          📷 Add photo
          <input id="postFile" type="file" accept="image/*" class="hidden">
        </label>

        <button class="btn primary" onclick="createPost()">
          Publish Post
        </button>
      </div>
    </section>

    <div class="space-y-4">
      ${posts.map(postCard).join("") ||
        '<div class="panel p-8 text-center text-slate-500">No posts yet. Be the first to share an update!</div>'}
    </div>`;
}

// POST CARD
function postCard(p) {
  const liked = (p.likes || []).some(x => x.user_id === currentUser.id);

  return `
    <article class="panel overflow-hidden">
      <div class="p-4 flex items-center gap-3">
        <img class="avatar"
          src="${p.profiles?.avatar_url || avatar(p.profiles?.full_name)}">

        <div>
          <b class="text-sm">${esc(p.profiles?.full_name || "Student")}</b>
          <p class="text-xs text-slate-400">${stamp(p.created_at)}</p>
        </div>
      </div>

      <p class="px-4 pb-3 text-sm whitespace-pre-wrap">
        ${esc(p.content || "")}
      </p>

      ${p.media_url
        ? `<img src="${p.media_url}" class="w-full max-h-[460px] object-cover" alt="Post media">`
        : ""}

      <div class="px-4 py-2 text-xs text-slate-400 border-t">
        ${p.like_count || 0} likes · ${p.comment_count || 0} comments
      </div>

      <div class="grid grid-cols-3 p-2 border-t">
        <button class="btn ${liked ? "soft" : ""}"
          onclick="toggleLike('${p.id}')">
          ${liked ? "♥ Liked" : "♡ Like"}
        </button>

        <button class="btn" onclick="commentOn('${p.id}')">
          Comment
        </button>

        <button class="btn" onclick="savePost('${p.id}')">
          🔖 Save
        </button>
      </div>
    </article>`;
}

// CREATE POST
async function createPost() {
  try {
    const content = $("postText").value.trim();
    const file = $("postFile").files[0];

    if (!content && !file) {
      throw new Error("Write something or select a photo.");
    }

    const media_url = await uploadFile(file, "posts");

    const { error } = await db.from("posts").insert({
      user_id: currentUser.id,
      content,
      media_url
    });

    if (error) throw error;

    toast("Post published");
    renderFeed();

  } catch (e) {
    toast(e.message);
  }
}

// LIKE POST
async function toggleLike(postId) {
  try {
    const { data: old } = await db
      .from("post_likes")
      .select("post_id")
      .eq("post_id", postId)
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (old) {
      const { error } = await db.from("post_likes")
        .delete()
        .eq("post_id", postId)
        .eq("user_id", currentUser.id);

      if (error) throw error;

    } else {
      const { error } = await db.from("post_likes").insert({
        post_id: postId,
        user_id: currentUser.id
      });

      if (error) throw error;
    }

    renderFeed();

  } catch (e) {
    toast(e.message);
  }
}

// COMMENT
async function commentOn(postId) {
  const content = prompt("Write your comment:");

  if (!content?.trim()) return;

  const { error } = await db.from("comments").insert({
    post_id: postId,
    user_id: currentUser.id,
    content: content.trim()
  });

  if (error) {
    toast(error.message);
  } else {
    toast("Comment added");
    renderFeed();
  }
}

// SAVE POST
async function savePost(postId) {
  const { error } = await db.from("saved_posts").upsert({
    user_id: currentUser.id,
    post_id: postId
  }, {
    onConflict: "user_id,post_id"
  });

  toast(error ? error.message : "Post saved");
}
// REELS
async function renderReels() {
  const { data, error } = await db
    .from("reels")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;

  const reels = await attachProfiles(data || []);

  $("main").innerHTML =
    shell("Reels & Short Videos", "Watch and share campus clips",
      '<button class="btn primary" onclick="openReelForm()">＋ Post Reel</button>') +

    `<div class="space-y-4">
      ${reels.map(r => `
        <article class="panel overflow-hidden">
          <div class="p-3 flex items-center gap-2">
            <img class="avatar !w-9 !h-9"
              src="${r.profiles?.avatar_url || avatar(r.profiles?.full_name)}">
            <b class="text-sm">${esc(r.profiles?.full_name || "Student")}</b>
          </div>

          <video controls playsinline preload="metadata"
            class="w-full" src="${esc(r.video_url || "")}">
          </video>

          <div class="p-4">
            <p class="text-sm">${esc(r.caption || "")}</p>
            <button class="btn soft mt-3"
              onclick="likeReel('${r.id}')">♥ Like</button>
          </div>
        </article>
      `).join("") ||
      '<div class="panel p-8 text-center text-slate-500">No reels uploaded yet.</div>'}
    </div>`;
}

function openReelForm() {
  modal("Post a Reel", `
    <form id="reelForm" class="space-y-3">
      <input id="reelCaption" class="field" placeholder="Caption">
      <input id="reelFile" class="field" type="file"
        accept="video/mp4,video/webm,video/quicktime" required>
      <button class="btn primary w-full">Upload Reel</button>
    </form>
  `);

  $("reelForm").onsubmit = async e => {
    e.preventDefault();

    try {
      const url = await uploadFile($("reelFile").files[0], "reels");

      const { error } = await db.from("reels").insert({
        user_id: currentUser.id,
        caption: $("reelCaption").value,
        video_url: url
      });

      if (error) throw error;

      closeModal();
      toast("Reel uploaded");
      renderReels();

    } catch (x) {
      toast(x.message);
    }
  };
}

async function likeReel(id) {
  toast("Reel likes can be enabled by adding a reel_likes table; upload and playback are connected.");
}

// FRIENDS
async function renderFriends() {
  const { data: profiles, error } = await db
    .from("profiles")
    .select("*")
    .neq("id", currentUser.id)
    .order("full_name");

  if (error) throw error;

  const { data: requests, error: requestError } = await db
    .from("friendships")
    .select("*")
    .eq("receiver_id", currentUser.id)
    .eq("status", "pending");

  if (requestError) throw requestError;

  const senderIds = [...new Set(
    (requests || []).map(r => r.sender_id).filter(Boolean)
  )];

  let senderProfiles = [];

  if (senderIds.length) {
    const result = await db.from("profiles")
      .select("id, full_name")
      .in("id", senderIds);

    if (result.error) throw result.error;
    senderProfiles = result.data || [];
  }

  const senderMap = new Map(
    senderProfiles.map(p => [p.id, p])
  );

  $("main").innerHTML =
    shell("Friends & Requests", "Find classmates and manage friend requests") +

    `<section class="panel p-4 mb-4">
      <h3 class="font-bold mb-3">Incoming requests</h3>

      ${(requests || []).map(r => `
        <div class="flex items-center justify-between py-2">
          <span>${esc(senderMap.get(r.sender_id)?.full_name || "Student")}</span>
          <button class="btn primary"
            onclick="respondFriend('${r.id}','accepted')">Accept</button>
        </div>
      `).join("") ||
      '<p class="text-sm text-slate-400">No pending requests.</p>'}
    </section>

    <section class="grid sm:grid-cols-2 gap-3">
      ${(profiles || []).map(p => `
        <div class="panel p-4 flex items-center gap-3">
          <img class="avatar" src="${p.avatar_url || avatar(p.full_name)}">

          <div class="min-w-0 flex-1">
            <b class="text-sm">${esc(p.full_name)}</b>
            <p class="text-xs text-slate-400 truncate">
              ${esc(p.bio || p.department || "Campus member")}
            </p>
          </div>

          <button class="btn soft" onclick="sendFriend('${p.id}')">
            Add
          </button>
        </div>
      `).join("")}
    </section>`;
}

async function sendFriend(id) {
  const { error } = await db.from("friendships").insert({
    sender_id: currentUser.id,
    receiver_id: id,
    status: "pending"
  });

  toast(error ? error.message : "Friend request sent");
}

async function respondFriend(id, status) {
  const { error } = await db.from("friendships")
    .update({ status })
    .eq("id", id);

  toast(error ? error.message : "Request updated");
  renderFriends();
}

// GROUPS
async function renderGroups() {
  const { data, error } = await db.from("groups")
    .select("*,group_members(user_id)")
    .order("created_at", { ascending: false });

  if (error) throw error;

  $("main").innerHTML =
    shell("Campus Groups", "Join communities and collaborate",
      '<button class="btn primary" onclick="createGroupForm()">＋ Create Group</button>') +

    `<div class="space-y-3">
      ${(data || []).map(g => `
        <div class="panel p-4">
          <h3 class="font-bold">${esc(g.name)}</h3>
          <p class="text-sm text-slate-500 my-2">${esc(g.description || "")}</p>

          <div class="flex justify-between text-xs text-slate-400">
            <span>${g.group_members?.length || 0} members</span>
            <button class="btn soft" onclick="joinGroup('${g.id}')">
              Join Group
            </button>
          </div>
        </div>
      `).join("") ||
      '<div class="panel p-8 text-center">No groups created yet.</div>'}
    </div>`;
}

function createGroupForm() {
  modal("Create Group", `
    <form id="groupForm" class="space-y-3">
      <input id="groupName" class="field" placeholder="Group name" required>
      <textarea id="groupDesc" class="field" placeholder="Description"></textarea>
      <button class="btn primary w-full">Create</button>
    </form>
  `);

  $("groupForm").onsubmit = async e => {
    e.preventDefault();

    const { data, error } = await db.from("groups")
      .insert({
        name: $("groupName").value,
        description: $("groupDesc").value,
        created_by: currentUser.id
      })
      .select()
      .single();

    if (error) {
      toast(error.message);
      return;
    }

    await db.from("group_members").insert({
      group_id: data.id,
      user_id: currentUser.id
    });

    closeModal();
    renderGroups();
  };
}

async function joinGroup(id) {
  const { error } = await db.from("group_members")
    .upsert({
      group_id: id,
      user_id: currentUser.id
    }, {
      onConflict: "group_id,user_id"
    });

  toast(error ? error.message : "Joined group");
  renderGroups();
}

// EVENTS
async function renderEvents() {
  const { data, error } = await db.from("events")
    .select("*")
    .order("event_date");

  if (error) throw error;

  $("main").innerHTML =
    shell("Campus Events", "Discover workshops, demos and meetups",
      '<button class="btn primary" onclick="createEventForm()">＋ Create Event</button>') +

    `<div class="space-y-3">
      ${(data || []).map(e => `
        <div class="panel p-4">
          <span class="text-xs text-blue-600 font-bold">
            ${esc(e.category || "EVENT")}
          </span>

          <h3 class="font-bold mt-1">${esc(e.title)}</h3>
          <p class="text-sm text-slate-500 my-2">${esc(e.description || "")}</p>

          <p class="text-xs text-slate-400">
            📅 ${stamp(e.event_date)} · 📍 ${esc(e.location || "Campus")}
          </p>

          <button class="btn soft mt-3" onclick="rsvp('${e.id}')">
            I'm Interested
          </button>
        </div>
      `).join("") ||
      '<div class="panel p-8 text-center">No events available.</div>'}
    </div>`;
}

function createEventForm() {
  modal("Create Campus Event", `
    <form id="eventForm" class="space-y-3">
      <input id="eventTitle" class="field" placeholder="Event title" required>
      <textarea id="eventDesc" class="field" placeholder="Description"></textarea>
      <input id="eventDate" class="field" type="datetime-local" required>
      <input id="eventPlace" class="field" placeholder="Location">
      <input id="eventCategory" class="field" placeholder="Category">
      <button class="btn primary w-full">Create Event</button>
    </form>
  `);

  $("eventForm").onsubmit = async e => {
    e.preventDefault();

    const { error } = await db.from("events").insert({
      title: $("eventTitle").value,
      description: $("eventDesc").value,
      event_date: new Date($("eventDate").value).toISOString(),
      location: $("eventPlace").value,
      category: $("eventCategory").value,
      created_by: currentUser.id
    });

    if (error) {
      toast(error.message);
      return;
    }

    closeModal();
    renderEvents();
    loadSidebar();
  };
}

async function rsvp(id) {
  const { error } = await db.from("event_rsvps").upsert({
    event_id: id,
    user_id: currentUser.id
  }, {
    onConflict: "event_id,user_id"
  });

  toast(error ? error.message : "You're interested in this event");
}
// SAVED POSTS
async function renderSaved() {
  const { data, error } = await db
    .from("saved_posts")
    .select("post_id, posts(*)")
    .eq("user_id", currentUser.id);

  if (error) throw error;

  const savedPosts = (data || [])
    .map(item => item.posts)
    .filter(Boolean);

  const posts = await attachProfiles(savedPosts);

  $("main").innerHTML =
    shell("Saved Collections", "Posts you bookmarked") +

    `<div class="space-y-4">
      ${posts.map(postCard).join("") ||
      '<div class="panel p-8 text-center text-slate-400">No saved posts yet.</div>'}
    </div>`;
}

// NOTIFICATIONS
async function renderNotifications() {
  const { data, error } = await db.from("notifications")
    .select("*")
    .eq("user_id", currentUser.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw error;

  $("main").innerHTML =
    shell("Notifications", "Recent activity on your account",
      '<button class="btn soft" onclick="markRead()">Mark all read</button>') +

    `<div class="panel p-4 divide-y">
      ${(data || []).map(n => `
        <div class="py-3 text-sm ${n.is_read ? "text-slate-400" : "font-semibold"}">
          ${esc(n.message)}
          <p class="text-xs text-slate-400 mt-1">${stamp(n.created_at)}</p>
        </div>
      `).join("") ||
      '<p class="text-slate-400">No notifications.</p>'}
    </div>`;
}

async function markRead() {
  const { error } = await db.from("notifications")
    .update({ is_read: true })
    .eq("user_id", currentUser.id);

  toast(error ? "Could not update notifications" : "Notifications marked as read");
  renderNotifications();
}

// MESSENGER
async function renderMessenger() {
  const { data: people, error } = await db.from("profiles")
    .select("id,full_name,avatar_url")
    .neq("id", currentUser.id);

  if (error) throw error;

  $("main").innerHTML =
    shell("Messenger", "Send direct messages to classmates") +

    `<section class="panel p-4">
      <label class="text-xs font-bold">Choose a classmate</label>

      <select id="chatPerson" class="field mt-2"
        onchange="selectChat(this.value)">
        <option value="">Select person</option>
        ${people.map(p => `
          <option value="${p.id}" ${activeChat === p.id ? "selected" : ""}>
            ${esc(p.full_name)}
          </option>
        `).join("")}
      </select>

      <div id="chatMessages" class="my-4 space-y-2 min-h-40"></div>

      <form id="messageForm" class="flex gap-2">
        <input id="messageText" class="field"
          placeholder="Write a message..." required>
        <button class="btn primary">Send</button>
      </form>
    </section>`;

  $("messageForm").onsubmit = async e => {
    e.preventDefault();

    if (!activeChat) {
      toast("Select a classmate first");
      return;
    }

    const { error } = await db.from("messages").insert({
      sender_id: currentUser.id,
      receiver_id: activeChat,
      content: $("messageText").value.trim()
    });

    if (error) {
      toast(error.message);
    } else {
      $("messageText").value = "";
      await loadMessages();
    }
  };

  if (activeChat) await loadMessages();
}

async function selectChat(id) {
  activeChat = id;
  await loadMessages();
}

async function loadMessages() {
  if (!activeChat) return;

  const { data, error } = await db.from("messages")
    .select("*")
    .or(
      `and(sender_id.eq.${currentUser.id},receiver_id.eq.${activeChat}),and(sender_id.eq.${activeChat},receiver_id.eq.${currentUser.id})`
    )
    .order("created_at");

  if (error) {
    toast(error.message);
    return;
  }

  $("chatMessages").innerHTML =
    (data || []).map(m => `
      <div class="max-w-[85%] p-3 rounded-xl text-sm ${
        m.sender_id === currentUser.id
          ? "ml-auto bg-blue-600 text-white"
          : "bg-slate-100"
      }">
        ${esc(m.content)}
        <div class="text-[10px] opacity-60 mt-1">${stamp(m.created_at)}</div>
      </div>
    `).join("") ||
    '<p class="text-center text-xs text-slate-400">Start the conversation.</p>';
}

// PROFILE
async function renderProfile() {
  await loadCurrentProfile();

  const p = currentUser.profile;

  $("main").innerHTML = `
    <section class="panel overflow-hidden">
      <div class="h-36 bg-gradient-to-r from-blue-600 to-violet-500"></div>

      <div class="p-5 -mt-12">
        <img class="avatar !w-24 !h-24 border-4 border-white"
          src="${p.avatar_url || avatar(p.full_name)}">

        <h1 class="text-2xl font-extrabold mt-3">${esc(p.full_name)}</h1>
        <p class="text-sm text-slate-500">${esc(p.department || "Campus member")}</p>
        <p class="my-4 text-sm">${esc(p.bio || "")}</p>

        <button class="btn primary" onclick="editProfile()">Edit Profile</button>
      </div>
    </section>`;
}

function editProfile() {
  const p = currentUser.profile;

  modal("Edit Profile", `
    <form id="profileForm" class="space-y-3">
      <input id="editName" class="field"
        value="${esc(p.full_name)}" placeholder="Full name">

      <input id="editDept" class="field"
        value="${esc(p.department || "")}" placeholder="Department">

      <textarea id="editBio" class="field"
        placeholder="Bio">${esc(p.bio || "")}</textarea>

      <input id="editAvatar" class="field" type="url"
        value="${esc(p.avatar_url || "")}" placeholder="Avatar image URL">

      <button class="btn primary w-full">Save Changes</button>
    </form>
  `);

  $("profileForm").onsubmit = async e => {
    e.preventDefault();

    const updates = {
      full_name: $("editName").value.trim(),
      department: $("editDept").value,
      bio: $("editBio").value,
      avatar_url: $("editAvatar").value || null
    };

    const { error } = await db.from("profiles")
      .update(updates)
      .eq("id", currentUser.id);

    if (error) {
      toast(error.message);
      return;
    }

    closeModal();
    await renderProfile();
    await loadSidebar();
  };
}

// SEARCH
function searchAll(q) {
  searchTerm = q.trim();
  if (searchTerm.length > 1) go("search");
}

async function renderSearch() {
  const q = searchTerm;

  if (!q) {
    $("main").innerHTML = shell(
      "Search",
      "Enter a name or phrase in the search bar."
    );
    return;
  }

  const { data: people, error: peopleError } = await db
    .from("profiles")
    .select("*")
    .ilike("full_name", `%${q}%`)
    .limit(10);

  if (peopleError) throw peopleError;

  const { data: rawPosts, error: postError } = await db
    .from("posts")
    .select("*")
    .ilike("content", `%${q}%`)
    .limit(15);

  if (postError) throw postError;

  const posts = await attachProfiles(rawPosts || []);

  $("main").innerHTML =
    shell("Search Results", `Results for “${esc(q)}”`) +

    `<div class="panel p-4 mb-3">
      <h3 class="font-bold mb-2">People</h3>

      ${(people || []).map(p => `
        <div class="py-2">
          ${esc(p.full_name)}
          <span class="text-xs text-slate-400">
            ${esc(p.department || "")}
          </span>
        </div>
      `).join("") || "No matching people."}
    </div>

    <div class="space-y-3">
      ${posts.map(postCard).join("") ||
      '<div class="panel p-4 text-slate-400">No matching posts.</div>'}
    </div>`;
}

// MODAL
function modal(title, body) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = body;
  $("modal").classList.remove("hidden");
  $("modal").classList.add("flex");
}

function closeModal() {
  $("modal").classList.add("hidden");
  $("modal").classList.remove("flex");
}

// RESTORE EXISTING SESSION
db.auth.getSession().then(async ({ data, error }) => {
  if (error) {
    toast(error.message);
    return;
  }

  if (data.session) {
    try {
      await ensureProfile(data.session.user);
      await startApp(data.session.user);
    } catch (e) {
      toast(e.message);
    }
  }
});

window.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) lucide.createIcons();
});