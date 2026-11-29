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
  if (!currentUser || !currentUser.id) throw new Error("Please sign in again before uploading.");
  if (file.size > MAX_MEDIA_BYTES) throw new Error("File must be smaller than 50 MB.");
  const extension = (file.name.split(".").pop() || "").toLowerCase();
  const mimeByExtension = {
    jpg:"image/jpeg", jpeg:"image/jpeg", png:"image/png", webp:"image/webp", gif:"image/gif",
    mp4:"video/mp4", m4v:"video/mp4", webm:"video/webm", mov:"video/quicktime"
  };
  const contentType = file.type && file.type !== "application/octet-stream"
    ? file.type : mimeByExtension[extension];
  const allowed = ["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","video/quicktime"];
  if (!allowed.includes(contentType)) throw new Error("Choose JPG, PNG, WEBP, GIF, MP4, WEBM or MOV media.");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${currentUser.id}/${folder}/${Date.now()}-${safeName}`;
  const { error } = await db.storage.from(MEDIA_BUCKET).upload(path, file, {
    cacheControl: "3600", upsert: false, contentType
  });
  if (error) throw new Error("Storage upload failed: " + error.message);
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


// Sample campus content: display-only examples appear until students publish real content.
const SC_DEMO_POSTS = [
 {name:"Aarav Kumar",dept:"Computer Science",avatar:"https://i.pravatar.cc/100?img=12",caption:"A beautiful day on campus! Working on our new web development project. 💻✨",image:"https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1100&q=85",likes:24,comments:5,time:"2 hours ago"},
 {name:"Priya Sharma",dept:"Information Technology",avatar:"https://i.pravatar.cc/100?img=47",caption:"Weekend nature break 🌿 Fresh air, good friends, and great memories!",image:"https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1100&q=85",likes:38,comments:8,time:"5 hours ago"},
 {name:"Rahul Verma",dept:"Electronics",avatar:"https://i.pravatar.cc/100?img=14",caption:"Teamwork makes the dream work! Our campus hackathon preparation is going strong. 🚀",image:"https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1100&q=85",likes:17,comments:3,time:"Yesterday"},
 {name:"Divya Menon",dept:"Computer Science",avatar:"https://i.pravatar.cc/100?img=32",caption:"Coffee, code, and a little creativity. Building something exciting! ☕",image:"https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1100&q=85",likes:29,comments:6,time:"Yesterday"},
 {name:"Rohan Das",dept:"Campus Life",avatar:"https://i.pravatar.cc/100?img=53",caption:"Golden hour on campus. Taking a moment to enjoy the view. 🌅",image:"https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1100&q=85",likes:42,comments:9,time:"2 days ago"},
 {name:"Ishita Rao",dept:"Design Club",avatar:"https://i.pravatar.cc/100?img=25",caption:"A little inspiration from today's creative workshop. 🎨",image:"https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=1100&q=85",likes:31,comments:4,time:"2 days ago"},
 {name:"Nikhil Shah",dept:"Sports Club",avatar:"https://i.pravatar.cc/100?img=59",caption:"Team spirit and game day energy! 🏀",image:"https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=1100&q=85",likes:56,comments:11,time:"3 days ago"},
 {name:"Sana Ali",dept:"Travel Club",avatar:"https://i.pravatar.cc/100?img=44",caption:"A peaceful escape into nature this weekend. 🌿",image:"https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1100&q=85",likes:47,comments:7,time:"3 days ago"}
];
const SC_DEMO_REELS = [
 {name:"Campus Moments",avatar:"https://i.pravatar.cc/100?img=11",caption:"A little look at a beautiful day outdoors 🌳",video:"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",poster:"https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=900&q=80"},
 {name:"Tech Club",avatar:"https://i.pravatar.cc/100?img=13",caption:"A short sample clip for the campus video feed 🎬",video:"https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4",poster:"https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80"},
 {name:"Student Life",avatar:"https://i.pravatar.cc/100?img=44",caption:"Watch a sample short video and try the player controls ✨",video:"https://media.w3.org/2010/05/sintel/trailer.mp4",poster:"https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=900&q=80"},
 {name:"Nature Escape",avatar:"https://i.pravatar.cc/100?img=21",caption:"Take a peaceful break and enjoy this nature clip 🌼",video:"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",poster:"https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=900&q=80"},
 {name:"Creative Studio",avatar:"https://i.pravatar.cc/100?img=36",caption:"A little inspiration for your next creative project 🎨",video:"https://media.w3.org/2010/05/bunny/trailer.mp4",poster:"https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=900&q=80"},
 {name:"Adventure Club",avatar:"https://i.pravatar.cc/100?img=52",caption:"A short adventure break between classes 🏞️",video:"https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",poster:"https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=80"},
 {name:"Weekend Vibes",avatar:"https://i.pravatar.cc/100?img=28",caption:"Sharing a few fun moments from the weekend 🎬",video:"https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4",poster:"https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=900&q=80"},
 {name:"Tech Talks",avatar:"https://i.pravatar.cc/100?img=18",caption:"Explore, learn, and keep building cool things 💻",video:"https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4",poster:"https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80"}
];
const SC_DEMO_FRIENDS = [
 ["Ananya Reddy","Computer Science",12],["Arjun Patel","Information Technology",14],
 ["Meera Nair","Electronics & Communication",47],["Karthik Rao","Computer Science",15],
 ["Sneha Iyer","Business Administration",44],["Vikram Singh","Mechanical Engineering",13]
];
SC_DEMO_FRIENDS[5][2]=13;

window.renderFeed = async function() {
 const {data,error}=await db.from("posts").select("*").order("created_at",{ascending:false}).limit(50);
 if(error) throw error;
 const posts=await attachProfiles(data||[]), ids=posts.map(p=>p.id);
 let likes=[],comments=[];
 if(ids.length){
  const [lr,cr]=await Promise.all([db.from("post_likes").select("post_id,user_id").in("post_id",ids),db.from("comments").select("post_id").in("post_id",ids)]);
  if(lr.error)throw lr.error;if(cr.error)throw cr.error;likes=lr.data||[];comments=cr.data||[];
 }
 const lc={},cc={};likes.forEach(x=>lc[x.post_id]=(lc[x.post_id]||0)+1);comments.forEach(x=>cc[x.post_id]=(cc[x.post_id]||0)+1);
 posts.forEach(p=>{p.like_count=lc[p.id]||0;p.comment_count=cc[p.id]||0;p.viewer_liked=likes.some(x=>x.post_id===p.id&&x.user_id===currentUser.id);});
 const demo=SC_DEMO_POSTS.map(p=>'<article class="panel overflow-hidden"><div class="p-4 flex items-center gap-3"><img class="avatar" src="'+p.avatar+'"><div><b class="text-sm">'+p.name+'</b><p class="text-xs text-slate-400">'+p.dept+' · '+p.time+' · Demo</p></div></div><p class="px-4 pb-3 text-sm">'+p.caption+'</p><img src="'+p.image+'" alt="Campus sample post" loading="lazy" class="w-full max-h-[520px] object-cover"><div class="px-4 py-2 text-xs text-slate-400 border-t">'+p.likes+' likes · '+p.comments+' comments · Sample post</div></article>').join("");
 $("main").innerHTML='<section class="panel p-4 space-y-3"><div class="flex gap-3"><img class="avatar" src="'+(currentUser.profile.avatar_url||avatar(currentUser.profile.full_name))+'"><textarea id="postText" class="field" rows="2" placeholder="What is happening on campus?"></textarea></div><div class="flex flex-wrap items-center justify-between gap-2"><label class="text-sm text-blue-600 font-semibold cursor-pointer">📷 Photo or video<input id="postFile" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" class="hidden"></label><span id="mediaFileName" class="text-xs text-slate-400"></span><button class="btn primary" onclick="createPost()">Publish Post</button></div></section><div class="space-y-4">'+(posts.map(postCard).join("")||'<p class="text-xs font-bold text-slate-500">SAMPLE CAMPUS POSTS</p>'+demo)+'</div>'+(posts.length?'<p class="text-xs font-bold text-slate-500">MORE CAMPUS INSPIRATION</p><div class="space-y-4">'+demo+'</div>':"");
 $("postFile").addEventListener("change",e=>$("mediaFileName").textContent=e.target.files[0]?.name||"");
};

window.renderReels = async function() {
 const {data,error}=await db.from("reels").select("*").order("created_at",{ascending:false}).limit(50);
 if(error)throw error;
 const reels=await attachProfiles(data||[]);
 const real=reels.map(r=>'<article class="panel overflow-hidden"><div class="p-3 flex items-center gap-2"><img class="avatar !w-9 !h-9" src="'+(r.profiles?.avatar_url||avatar(r.profiles?.full_name))+'"><div><b class="text-sm">'+esc(r.profiles?.full_name||"Student")+'</b><p class="text-xs text-slate-400">'+stamp(r.created_at)+'</p></div></div><video controls playsinline preload="metadata" class="w-full max-h-[650px] bg-black object-contain" src="'+esc(r.video_url)+'"><p>Your browser cannot play this video. Please upload MP4 (H.264) format.</p></video><div class="p-4 text-sm">'+esc(r.caption||"")+'</div></article>').join("");
 const demo=SC_DEMO_REELS.map((r,i)=>'<article class="panel overflow-hidden"><div class="p-3 flex items-center gap-2"><img class="avatar !w-9 !h-9" src="'+r.avatar+'"><div><b class="text-sm">'+r.name+'</b><p class="text-xs text-slate-400">Sample campus reel · Demo video</p></div></div><video controls playsinline preload="metadata" poster="'+r.poster+'" class="w-full max-h-[650px] bg-black object-contain" src="'+r.video+'" data-demo-reel="'+i+'"><p>Your browser cannot play this video. Try another browser or video format.</p></video><div class="p-4 text-sm">'+r.caption+'</div></article>').join("");
 $("main").innerHTML=shell("Reels & Short Videos","Watch campus clips or upload your own video",'<button type="button" id="showReelUpload" class="btn primary">＋ Upload Reel</button>')+'<div class="space-y-4">'+real+demo+'</div>';
 document.getElementById("showReelUpload").addEventListener("click",window.openReelForm);
 document.querySelectorAll("#main video").forEach(video=>{
  video.addEventListener("error",()=>{if(!video.dataset.errorShown){video.dataset.errorShown="1";const note=document.createElement("p");note.className="px-4 py-2 text-sm text-amber-700";note.textContent="This sample video could not load from its host. Try another sample or upload your own MP4 video.";video.after(note);}});
 });
};

window.renderFriends = async function() {
 const {data:profiles,error}=await db.from("profiles").select("*").neq("id",currentUser.id).order("full_name");if(error)throw error;
 const {data:requests,error:reqError}=await db.from("friendships").select("*").eq("receiver_id",currentUser.id).eq("status","pending");if(reqError)throw reqError;
 const ids=[...new Set((requests||[]).map(r=>r.sender_id).filter(Boolean))];let senders=[];
 if(ids.length){const res=await db.from("profiles").select("id,full_name").in("id",ids);if(res.error)throw res.error;senders=res.data||[];}
 const sm=new Map(senders.map(p=>[p.id,p]));
 const real=(profiles||[]).map(p=>'<article class="panel p-4 flex items-center gap-3"><img class="avatar !w-14 !h-14" src="'+(p.avatar_url||avatar(p.full_name))+'"><div class="min-w-0 flex-1"><b class="text-sm">'+esc(p.full_name||"Student")+'</b><p class="text-xs text-slate-400">'+esc(p.bio||p.department||"Campus member")+'</p></div><button class="btn soft" onclick="sendFriend(\''+p.id+'\')">Add Friend</button></article>').join("");
 const demo=SC_DEMO_FRIENDS.map(f=>'<article class="panel p-4 flex items-center gap-3"><img class="avatar !w-14 !h-14" src="https://i.pravatar.cc/120?img='+f[2]+'"><div class="min-w-0 flex-1"><b class="text-sm">'+f[0]+'</b><p class="text-xs text-slate-400">'+f[1]+'</p><span class="text-[10px] text-slate-400">Suggested demo profile</span></div><span class="text-xs text-slate-400">Demo</span></article>').join("");
 $("main").innerHTML=shell("Friends & Classmates","Discover students and connect with your campus community")+'<section class="panel p-4 mb-4"><h3 class="font-bold mb-3">Friend Requests</h3>'+((requests||[]).map(r=>'<div class="flex items-center justify-between py-2"><span class="text-sm">'+esc(sm.get(r.sender_id)?.full_name||"Student")+'</span><button class="btn primary" onclick="respondFriend(\''+r.id+'\',\'accepted\')">Accept</button></div>').join("")||'<p class="text-sm text-slate-400">No pending requests.</p>')+'</section><h3 class="font-bold mb-3">People you may know</h3><div class="grid sm:grid-cols-2 gap-3">'+real+demo+'</div>';
};


// Final resilient renderers: sample cards stay visible even if Supabase is empty or temporarily unavailable.
window.renderFeed = async function() {
 let posts=[], feedWarning="";
 try {
  const q=await db.from("posts").select("*").order("created_at",{ascending:false}).limit(50);
  if(q.error) throw q.error;
  posts=await attachProfiles(q.data||[]);
  const ids=posts.map(p=>p.id);let likes=[],comments=[];
  if(ids.length){
   const [lr,cr]=await Promise.all([db.from("post_likes").select("post_id,user_id").in("post_id",ids),db.from("comments").select("post_id").in("post_id",ids)]);
   if(lr.error)throw lr.error;if(cr.error)throw cr.error;likes=lr.data||[];comments=cr.data||[];
  }
  const lc={},cc={};likes.forEach(x=>lc[x.post_id]=(lc[x.post_id]||0)+1);comments.forEach(x=>cc[x.post_id]=(cc[x.post_id]||0)+1);
  posts.forEach(p=>{p.like_count=lc[p.id]||0;p.comment_count=cc[p.id]||0;p.viewer_liked=likes.some(x=>x.post_id===p.id&&x.user_id===currentUser.id);});
 } catch(err) { console.warn("Feed database read failed; showing sample posts:",err);feedWarning="Live posts could not be loaded right now. Sample posts are shown below."; }
 const demo=SC_DEMO_POSTS.map(p=>'<article class="panel overflow-hidden"><div class="p-4 flex items-center gap-3"><img class="avatar" src="'+p.avatar+'" alt="'+p.name+'"><div><b class="text-sm">'+p.name+'</b><p class="text-xs text-slate-400">'+p.dept+' · '+p.time+' · Sample</p></div></div><p class="px-4 pb-3 text-sm">'+p.caption+'</p><img src="'+p.image+'" alt="Campus community photo" loading="lazy" class="w-full max-h-[520px] object-cover"><div class="px-4 py-2 text-xs text-slate-400 border-t">'+p.likes+' likes · '+p.comments+' comments · Sample post</div></article>').join("");
 $("main").innerHTML='<section class="panel p-4 space-y-3"><div class="flex gap-3"><img class="avatar" src="'+(currentUser.profile.avatar_url||avatar(currentUser.profile.full_name))+'" alt="Your profile"><textarea id="postText" class="field" rows="2" placeholder="What is happening on campus?"></textarea></div><div class="flex flex-wrap items-center justify-between gap-2"><label class="text-sm text-blue-600 font-semibold cursor-pointer">📷 Photo or video<input id="postFile" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" class="hidden"></label><span id="mediaFileName" class="text-xs text-slate-400"></span><button class="btn primary" onclick="createPost()">Publish Post</button></div></section>'+(feedWarning?'<p class="text-xs text-amber-700 px-1">'+feedWarning+'</p>':"")+'<div class="space-y-4">'+posts.map(postCard).join("")+demo+'</div>';
 $("postFile").addEventListener("change",e=>$("mediaFileName").textContent=e.target.files[0]?.name||"");
};

window.renderReels = async function() {
 let reels=[],warning="";
 try {const q=await db.from("reels").select("*").order("created_at",{ascending:false}).limit(50);if(q.error)throw q.error;reels=await attachProfiles(q.data||[]);}
 catch(err){console.warn("Reels database read failed; showing sample reels:",err);warning="Uploaded reels could not be loaded right now. Sample videos are shown below.";}
 const real=reels.map(r=>'<article class="panel overflow-hidden"><div class="p-3 flex items-center gap-2"><img class="avatar !w-9 !h-9" src="'+(r.profiles?.avatar_url||avatar(r.profiles?.full_name))+'" alt=""><div><b class="text-sm">'+esc(r.profiles?.full_name||"Student")+'</b><p class="text-xs text-slate-400">'+stamp(r.created_at)+'</p></div></div><video controls playsinline preload="metadata" class="w-full max-h-[650px] bg-black" src="'+esc(r.video_url)+'"></video><div class="p-4 text-sm">'+esc(r.caption||"")+'</div></article>').join("");
 const demo=SC_DEMO_REELS.map(r=>'<article class="panel overflow-hidden"><div class="p-3 flex items-center gap-2"><img class="avatar !w-9 !h-9" src="'+r.avatar+'" alt=""><div><b class="text-sm">'+r.name+'</b><p class="text-xs text-slate-400">Sample campus reel</p></div></div><video controls playsinline preload="metadata" class="w-full max-h-[650px] bg-black" src="'+r.video+'"></video><div class="p-4 text-sm">'+r.caption+'</div></article>').join("");
 $("main").innerHTML=shell("Reels & Short Videos","Watch sample videos and upload your own campus reels",'<button type="button" id="showReelUpload" class="btn primary">＋ Upload Reel</button>')+(warning?'<p class="text-xs text-amber-700">'+warning+'</p>':"")+'<div class="space-y-4">'+real+demo+'</div>';
 document.getElementById("showReelUpload").addEventListener("click",window.openReelForm);
};

window.renderFriends = async function() {
 let profiles=[],requests=[],senders=[],warning="";
 try {
  const p=await db.from("profiles").select("*").neq("id",currentUser.id).order("full_name");if(p.error)throw p.error;profiles=p.data||[];
  const rq=await db.from("friendships").select("*").eq("receiver_id",currentUser.id).eq("status","pending");if(rq.error)throw rq.error;requests=rq.data||[];
  const ids=[...new Set(requests.map(r=>r.sender_id).filter(Boolean))];
  if(ids.length){const sr=await db.from("profiles").select("id,full_name").in("id",ids);if(sr.error)throw sr.error;senders=sr.data||[];}
 } catch(err){console.warn("Friends database read failed; showing sample classmates:",err);warning="Live friend suggestions could not be loaded. Sample classmates are shown below.";}
 const sm=new Map(senders.map(p=>[p.id,p]));
 const real=profiles.map(p=>'<article class="panel p-4 flex items-center gap-3"><img class="avatar !w-14 !h-14" src="'+(p.avatar_url||avatar(p.full_name))+'" alt=""><div class="min-w-0 flex-1"><b class="text-sm">'+esc(p.full_name||"Student")+'</b><p class="text-xs text-slate-400">'+esc(p.bio||p.department||"Campus member")+'</p></div><button class="btn soft" onclick="sendFriend(\''+p.id+'\')">Add Friend</button></article>').join("");
 const demo=SC_DEMO_FRIENDS.map(f=>'<article class="panel p-4 flex items-center gap-3"><img class="avatar !w-14 !h-14" src="https://i.pravatar.cc/120?img='+f[2]+'" alt="'+f[0]+'"><div class="min-w-0 flex-1"><b class="text-sm">'+f[0]+'</b><p class="text-xs text-slate-400">'+f[1]+'</p><span class="text-[10px] text-slate-400">Sample profile</span></div><span class="text-xs text-slate-400">Demo</span></article>').join("");
 $("main").innerHTML=shell("Friends & Classmates","Discover students and connect with your campus community")+(warning?'<p class="text-xs text-amber-700">'+warning+'</p>':"")+'<section class="panel p-4 mb-4"><h3 class="font-bold mb-3">Friend Requests</h3>'+requests.map(r=>'<div class="flex items-center justify-between py-2"><span class="text-sm">'+esc(sm.get(r.sender_id)?.full_name||"Student")+'</span><button class="btn primary" onclick="respondFriend(\''+r.id+'\',\'accepted\')">Accept</button></div>').join("")+(requests.length?"":'<p class="text-sm text-slate-400">No pending requests.</p>')+'</section><h3 class="font-bold mb-3">People you may know</h3><div class="grid sm:grid-cols-2 gap-3">'+real+demo+'</div>';
};
