// Media and feed fixes for SocialConnect.
// Loaded after app.js so these functions replace the original feed/reels handlers.
const MEDIA_BUCKET = "social-media";
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

function mediaKind(fileOrUrl) {
  const type = fileOrUrl?.type || "";
  const name = fileOrUrl?.name || String(fileOrUrl || "").split("?")[0];
  if (type.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(name)) return "video";
  return "image";
}

async function uploadFile(file, folder) {
  if (!file) return null;
  if (!["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","video/quicktime"].includes(file.type)) {
    throw new Error("Choose JPG, PNG, WEBP, GIF, MP4, WEBM or MOV media.");
  }
  if (file.size > MAX_MEDIA_BYTES) throw new Error("File must be smaller than 50 MB.");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${currentUser.id}/${folder}/${Date.now()}-${safeName}`;
  const { error } = await db.storage.from(MEDIA_BUCKET).upload(path, file, {
    cacheControl: "3600", upsert: false, contentType: file.type
  });
  if (error) throw error;
  const { data } = db.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("Upload completed but public media URL could not be created.");
  return data.publicUrl;
}

async function renderFeed() {
  const { data, error } = await db.from("posts")
    .select("*").order("created_at", { ascending: false }).limit(50);
  if (error) throw error;

  const posts = await attachProfiles(data || []);
  const ids = posts.map(p => p.id);
  let likes = [], comments = [];
  if (ids.length) {
    const [likeResult, commentResult] = await Promise.all([
      db.from("post_likes").select("post_id,user_id").in("post_id", ids),
      db.from("comments").select("post_id").in("post_id", ids)
    ]);
    if (likeResult.error) throw likeResult.error;
    if (commentResult.error) throw commentResult.error;
    likes = likeResult.data || [];
    comments = commentResult.data || [];
  }
  const likeCounts = {}, commentCounts = {};
  likes.forEach(x => likeCounts[x.post_id] = (likeCounts[x.post_id] || 0) + 1);
  comments.forEach(x => commentCounts[x.post_id] = (commentCounts[x.post_id] || 0) + 1);
  posts.forEach(p => {
    p.like_count = likeCounts[p.id] || 0;
    p.comment_count = commentCounts[p.id] || 0;
    p.viewer_liked = likes.some(x => x.post_id === p.id && x.user_id === currentUser.id);
  });

  $("main").innerHTML = `
    <section class="panel p-4 space-y-3">
      <div class="flex gap-3">
        <img class="avatar" src="${currentUser.profile.avatar_url || avatar(currentUser.profile.full_name)}" alt="Your profile">
        <textarea id="postText" class="field" rows="2" placeholder="What's happening on campus?"></textarea>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <label class="text-sm text-blue-600 font-semibold cursor-pointer">📷 Photo or video
          <input id="postFile" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" class="hidden">
        </label>
        <span id="mediaFileName" class="text-xs text-slate-400"></span>
        <button class="btn primary" onclick="createPost()">Publish Post</button>
      </div>
    </section>
    <div class="space-y-4">
      ${posts.map(postCard).join("") || '<div class="panel p-8 text-center text-slate-500">No posts yet. Be the first to share an update!</div>'}
    </div>`;
  $("postFile").addEventListener("change", e => {
    $("mediaFileName").textContent = e.target.files[0]?.name || "";
  });
}

function postCard(p) {
  const liked = !!p.viewer_liked;
  const kind = p.media_type || mediaKind(p.media_url);
  const media = p.media_url ? (kind === "video"
    ? `<video controls playsinline preload="metadata" class="w-full max-h-[520px] bg-black" src="${esc(p.media_url)}"></video>`
    : `<img src="${esc(p.media_url)}" class="w-full max-h-[520px] object-contain bg-slate-100" alt="Post image" loading="lazy">`) : "";
  return `
    <article class="panel overflow-hidden">
      <div class="p-4 flex items-center gap-3">
        <img class="avatar" src="${p.profiles?.avatar_url || avatar(p.profiles?.full_name)}" alt="">
        <div><b class="text-sm">${esc(p.profiles?.full_name || "Student")}</b>
          <p class="text-xs text-slate-400">${stamp(p.created_at)}</p></div>
      </div>
      ${p.content ? `<p class="px-4 pb-3 text-sm whitespace-pre-wrap">${esc(p.content)}</p>` : ""}
      ${media}
      <div class="px-4 py-2 text-xs text-slate-400 border-t">${p.like_count || 0} likes · ${p.comment_count || 0} comments</div>
      <div class="grid grid-cols-3 p-2 border-t">
        <button class="btn ${liked ? "soft" : ""}" onclick="toggleLike('${p.id}')">${liked ? "♥ Liked" : "♡ Like"}</button>
        <button class="btn" onclick="commentOn('${p.id}')">Comment</button>
        <button class="btn" onclick="savePost('${p.id}')">🔖 Save</button>
      </div>
    </article>`;
}

async function createPost() {
  try {
    const content = $("postText").value.trim();
    const file = $("postFile").files[0];
    if (!content && !file) throw new Error("Write something or choose a photo/video.");
    const kind = file ? mediaKind(file) : null;
    const media_url = file ? await uploadFile(file, "posts") : null;
    const { error } = await db.from("posts").insert({
      user_id: currentUser.id, content, media_url, media_type: kind
    });
    if (error) throw error;
    toast("Post published successfully");
    await renderFeed();
  } catch (e) {
    console.error("Create post failed:", e);
    toast(e.message || "Could not publish post");
  }
}

async function renderReels() {
  const { data, error } = await db.from("reels").select("*")
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw error;
  const reels = await attachProfiles(data || []);
  $("main").innerHTML = shell("Reels & Short Videos", "Upload and watch campus videos",
    '<button class="btn primary" onclick="openReelForm()">＋ Upload Reel</button>') +
    `<div class="space-y-4">${reels.map(r => `
      <article class="panel overflow-hidden">
        <div class="p-3 flex items-center gap-2">
          <img class="avatar !w-9 !h-9" src="${r.profiles?.avatar_url || avatar(r.profiles?.full_name)}" alt="">
          <div><b class="text-sm">${esc(r.profiles?.full_name || "Student")}</b>
            <p class="text-xs text-slate-400">${stamp(r.created_at)}</p></div>
        </div>
        <video controls playsinline preload="metadata" class="w-full max-h-[650px] bg-black" src="${esc(r.video_url)}"></video>
        <div class="p-4"><p class="text-sm">${esc(r.caption || "")}</p></div>
      </article>`).join("") || '<div class="panel p-8 text-center text-slate-500">No reels yet. Upload your first video!</div>'}</div>`;
}

function openReelForm() {
  modal("Upload a Reel", `
    <form id="reelForm" class="space-y-3">
      <textarea id="reelCaption" class="field" rows="2" placeholder="Write a caption (optional)"></textarea>
      <label class="block text-sm font-semibold">Choose video (MP4, WEBM or MOV; max 50 MB)</label>
      <input id="reelFile" class="field" type="file" accept="video/mp4,video/webm,video/quicktime" required>
      <button class="btn primary w-full">Upload Reel</button>
    </form>`);
  $("reelForm").onsubmit = async e => {
    e.preventDefault();
    const button = e.submitter;
    try {
      const file = $("reelFile").files[0];
      if (!file || !file.type.startsWith("video/")) throw new Error("Please select a valid video file.");
      button.disabled = true; button.textContent = "Uploading...";
      const video_url = await uploadFile(file, "reels");
      const { error } = await db.from("reels").insert({
        user_id: currentUser.id, caption: $("reelCaption").value.trim(), video_url
      });
      if (error) throw error;
      closeModal(); toast("Reel uploaded successfully"); await renderReels();
    } catch (err) {
      console.error("Reel upload failed:", err);
      toast(err.message || "Could not upload reel");
      if (button) { button.disabled = false; button.textContent = "Upload Reel"; }
    }
  };
}


// Reliable Reels uploader: inline form avoids modal/inline-handler issues and
// explicitly exposes handlers on window for GitHub Pages classic scripts.
window.openReelForm = function openReelForm() {
  const host = document.getElementById("reelUploadPanel");
  if (host) {
    host.classList.toggle("hidden");
    host.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const main = document.getElementById("main");
  const panel = document.createElement("section");
  panel.id = "reelUploadPanel";
  panel.className = "panel p-4 space-y-3";
  panel.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <h2 class="font-bold text-lg">Upload a Reel</h2>
      <button type="button" id="cancelReelUpload" class="btn">Close</button>
    </div>
    <label class="block text-sm font-semibold" for="reelFile">Choose a video from your device</label>
    <input id="reelFile" class="field" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" />
    <video id="reelPreview" class="hidden w-full max-h-80 bg-black rounded-xl" controls playsinline></video>
    <textarea id="reelCaption" class="field" rows="2" placeholder="Write a caption (optional)"></textarea>
    <p id="reelUploadStatus" class="text-sm text-slate-500">MP4, WEBM or MOV · Maximum 50 MB</p>
    <button type="button" id="submitReelUpload" class="btn primary w-full">Choose Video and Upload</button>`;
  main.prepend(panel);
  document.getElementById("cancelReelUpload").onclick = () => panel.remove();
  document.getElementById("reelFile").onchange = e => {
    const file = e.target.files && e.target.files[0];
    const preview = document.getElementById("reelPreview");
    if (!file) { preview.classList.add("hidden"); return; }
    const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name);
    if (!isVideo) { toast("Please select a video file (MP4, WEBM or MOV)."); e.target.value = ""; return; }
    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
    document.getElementById("reelUploadStatus").textContent =
      file.name + " · " + (file.size / (1024 * 1024)).toFixed(1) + " MB";
  };
  document.getElementById("submitReelUpload").onclick = async () => {
    const button = document.getElementById("submitReelUpload");
    const status = document.getElementById("reelUploadStatus");
    try {
      const file = document.getElementById("reelFile").files[0];
      if (!file) throw new Error("First choose a video from your device.");
      const valid = file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name);
      if (!valid) throw new Error("Use an MP4, WEBM or MOV video.");
      if (file.size > 50 * 1024 * 1024) throw new Error("Video is larger than 50 MB. Choose a smaller video.");
      if (!currentUser || !currentUser.id) throw new Error("Your session expired. Sign in again.");
      button.disabled = true;
      button.textContent = "Uploading video...";
      status.textContent = "Uploading video to Supabase Storage. Please wait...";
      const video_url = await uploadFile(file, "reels");
      status.textContent = "Saving your Reel...";
      const { data, error } = await db.from("reels").insert({
        user_id: currentUser.id,
        caption: document.getElementById("reelCaption").value.trim(),
        video_url
      }).select().single();
      if (error) throw error;
      toast("Your Reel was uploaded successfully!");
      await renderReels();
    } catch (err) {
      console.error("Reel upload error:", err);
      status.textContent = "Upload failed: " + (err.message || "Unknown error");
      toast(err.message || "Reel upload failed. Check the browser console.");
      button.disabled = false;
      button.textContent = "Try Upload Again";
    }
  };
};

window.renderReels = async function renderReels() {
  const { data, error } = await db.from("reels").select("*")
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw error;
  const reels = await attachProfiles(data || []);
  document.getElementById("main").innerHTML =
    shell("Reels & Short Videos", "Upload and watch videos from your device",
      '<button type="button" id="showReelUpload" class="btn primary">＋ Upload Reel</button>') +
    `<div class="space-y-4">${reels.map(r => `
      <article class="panel overflow-hidden">
        <div class="p-3 flex items-center gap-2">
          <img class="avatar !w-9 !h-9" src="${r.profiles?.avatar_url || avatar(r.profiles?.full_name)}" alt="">
          <div><b class="text-sm">${esc(r.profiles?.full_name || "Student")}</b>
            <p class="text-xs text-slate-400">${stamp(r.created_at)}</p></div>
        </div>
        <video controls playsinline preload="metadata" class="w-full max-h-[650px] bg-black" src="${esc(r.video_url)}"></video>
        <div class="p-4"><p class="text-sm">${esc(r.caption || "")}</p></div>
      </article>`).join("") || '<div class="panel p-8 text-center text-slate-500">No reels uploaded yet. Press Upload Reel to choose a video.</div>'}</div>`;
  document.getElementById("showReelUpload").addEventListener("click", window.openReelForm);
};
