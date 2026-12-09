const express = require("express");
const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");

const KEY = process.env.TIKTOK_CLIENT_KEY;
const SECRET = process.env.TIKTOK_CLIENT_SECRET;
const BASE_URL = (process.env.BASE_URL || "").replace(/\/$/, "");
const EMAIL = process.env.CONTACT_EMAIL || "set-CONTACT_EMAIL@example.com";
const REDIRECT = BASE_URL + "/callback";
const API = "https://open.tiktokapis.com/v2";
const MB = 1024 * 1024;

const sessions = new Map();
const states = new Set();
const app = express();
app.set("trust proxy", 1);
app.use(express.static("public"));
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 1024 * MB } });

const sidOf = (req) =>
  (req.headers.cookie || "").split(/;\s*/).map((c) => c.split("=")).find((p) => p[0] === "sid")?.[1];
const sessionOf = (req) => sessions.get(sidOf(req));
const jsonHeaders = (token) => ({
  Authorization: "Bearer " + token,
  "Content-Type": "application/json; charset=UTF-8",
});

const css = `
:root{--bg:#f2f5f9;--ink:#12202f;--mute:#5d6b7a;--card:#fff;--line:#d5dde6;--acc:#0b5fff;--onacc:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#0d1622;--ink:#e9f0f7;--mute:#92a1b1;--card:#152233;--line:#26374b;--acc:#5a9bff;--onacc:#07111f}}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,"SF Pro Text","Segoe UI",Tahoma,sans-serif}
body{padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}
main{max-width:430px;margin:0 auto;padding:28px 20px 40px}
h1{font-size:30px;line-height:1.1;margin:8px 0 6px;letter-spacing:-.02em}
p{margin:0 0 12px}.mute{color:var(--mute);font-size:14px}
.box{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:18px 0}
.btn,button{display:block;width:100%;min-height:50px;border:0;border-radius:12px;background:var(--acc);color:var(--onacc);font:600 16px inherit;text-align:center;line-height:50px;text-decoration:none;cursor:pointer}
button:disabled{opacity:.4}
label.pick{display:block;border:2px dashed var(--line);border-radius:12px;padding:22px 12px;text-align:center;margin-bottom:12px;color:var(--mute)}
.bar{height:8px;background:var(--line);border-radius:8px;overflow:hidden;margin:12px 0}
.bar i{display:block;height:100%;width:0;background:var(--acc);transition:width .2s}
a{color:var(--acc)}footer{margin-top:28px;font-size:14px;color:var(--mute)}
h2{font-size:18px;margin:22px 0 6px}li{margin-bottom:6px}
`;

const shell = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title><style>${css}</style></head><body><main>${body}
<footer><a href="/">Home</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a></footer>
</main></body></html>`;

const home = shell(
  "ROS Quality",
  `<h1>ROS Quality</h1>
<p class="mute">Send your video to TikTok without extra compression.<br>أرسل مقطعك لتيك توك بدون ضغط إضافي.</p>
<div class="box" id="login"><a class="btn" href="/login">Log in with TikTok · الدخول بتيك توك</a></div>
<div class="box" id="tool" hidden>
<p id="who" class="mute"></p>
<label class="pick" for="f">Choose a video · اختر المقطع</label>
<input id="f" type="file" accept="video/*" hidden>
<p id="info" class="mute"></p>
<div class="bar"><i id="p"></i></div>
<button id="go" disabled>Send to TikTok · إرسال</button>
<p id="msg" style="margin-top:12px"></p>
<p class="mute"><a href="/logout">Log out · خروج</a></p>
</div>
<script>
var $=function(i){return document.getElementById(i)},file;
fetch("/me").then(function(r){return r.json()}).then(function(m){
 if(m.loggedIn){$("login").hidden=true;$("tool").hidden=false;$("who").textContent="Logged in as "+m.name}
});
$("f").onchange=function(e){
 file=e.target.files[0];if(!file)return;
 $("info").textContent=file.name+" · "+(file.size/1048576).toFixed(1)+" MB";
 $("go").disabled=false;$("msg").textContent="";$("p").style.width="0";
};
function fail(t){$("msg").textContent=t;$("go").disabled=false}
function poll(id,n){
 fetch("/status?id="+encodeURIComponent(id)).then(function(r){return r.json()}).then(function(s){
  if(s.status==="SEND_TO_USER_INBOX"||s.status==="PUBLISH_COMPLETE"){
   $("msg").textContent="Done. Open TikTok, find the draft notification, then edit and post. تم، افتح تيك توك وأكمل النشر.";$("go").disabled=false}
  else if(s.status==="FAILED"){fail("TikTok rejected the video: "+(s.fail||"unknown reason"))}
  else if(n<60){setTimeout(function(){poll(id,n+1)},3000)}
  else{fail("Still processing. Check the TikTok app.")}
 }).catch(function(){fail("Could not check status.")});
}
$("go").onclick=function(){
 var x=new XMLHttpRequest(),fd=new FormData();fd.append("video",file);
 x.open("POST","/upload");$("go").disabled=true;
 x.upload.onprogress=function(e){
  if(!e.lengthComputable)return;var c=Math.round(e.loaded/e.total*100);
  $("p").style.width=c+"%";$("msg").textContent=c<100?"Uploading "+c+"%":"Sending to TikTok, please wait...";
 };
 x.onload=function(){
  var j={};try{j=JSON.parse(x.responseText)}catch(_){}
  if(x.status===200){$("msg").textContent="Processing...";poll(j.publish_id,0)}
  else{fail(j.error||"Upload failed")}
 };
 x.onerror=function(){fail("Network error")};
 x.send(fd);
};
</script>`
);

const privacy = shell(
  "Privacy Policy",
  `<h1>Privacy Policy</h1><p class="mute">Last updated: December 2026</p>
<p>ROS Quality ("the Service") is a web tool that lets you send your own videos to your TikTok account as a draft.</p>
<h2>What we collect</h2>
<ul><li>Your TikTok display name and open ID, received when you log in with TikTok.</li>
<li>An access token that lets the Service send your video to TikTok on your behalf.</li>
<li>The video file you choose to send.</li></ul>
<h2>How we use it</h2>
<p>Only to log you in and deliver the video you selected to your TikTok account. We do not use it for advertising or analytics.</p>
<h2>Storage and retention</h2>
<p>Your video is held temporarily on our server while it is sent to TikTok and is deleted right after. Your access token is kept in server memory for your session only and is discarded when you log out, after about 24 hours, or when the server restarts. We do not keep a database of users or videos.</p>
<h2>Sharing</h2>
<p>We share data only with TikTok, as needed to deliver your video. We do not sell or share it with anyone else.</p>
<h2>Your choices</h2>
<p>You can log out at any time, and you can revoke the Service's access in TikTok under Settings and privacy, Security and permissions, Apps and services. To ask about your data, write to <a href="mailto:${EMAIL}">${EMAIL}</a>.</p>`
);

const terms = shell(
  "Terms of Service",
  `<h1>Terms of Service</h1><p class="mute">Last updated: December 2026</p>
<p>By using ROS Quality ("the Service") you agree to these terms.</p>
<h2>Use of the Service</h2>
<p>The Service sends videos you choose to your own TikTok account as drafts. You must be allowed to use TikTok and you must follow TikTok's Terms of Service and Community Guidelines.</p>
<h2>Your content</h2>
<p>You keep all rights to your videos. You confirm that you own them or have permission to use them, and that they do not break the law or anyone's rights. We may block use that does.</p>
<h2>Video quality</h2>
<p>The Service sends your file as it is, without extra compression. TikTok may still process or re-encode the video after upload, and we do not control the final quality.</p>
<h2>No warranty</h2>
<p>The Service is provided "as is" without warranties. We are not liable for lost data, failed uploads, or changes to TikTok's services.</p>
<h2>Changes and contact</h2>
<p>We may update these terms or stop the Service at any time. Questions: <a href="mailto:${EMAIL}">${EMAIL}</a>.</p>`
);

app.get("/", (req, res) => res.send(home));
app.get("/privacy", (req, res) => res.send(privacy));
app.get("/terms", (req, res) => res.send(terms));

app.get("/login", (req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  states.add(state);
  const q = new URLSearchParams({
    client_key: KEY,
    scope: "user.info.basic,video.upload",
    response_type: "code",
    redirect_uri: REDIRECT,
    state,
  });
  res.redirect("https://www.tiktok.com/v2/auth/authorize/?" + q);
});

app.get("/callback", async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !states.delete(state)) return res.status(400).send("Login failed. Go back and try again.");
    const t = await fetch(API + "/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: KEY,
        client_secret: SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: REDIRECT,
      }),
    }).then((r) => r.json());
    if (!t.access_token) throw new Error(t.error_description || "no token");
    const u = await fetch(API + "/user/info/?fields=display_name", {
      headers: { Authorization: "Bearer " + t.access_token },
    }).then((r) => r.json()).catch(() => ({}));
    const sid = crypto.randomBytes(24).toString("hex");
    sessions.set(sid, { token: t.access_token, name: u.data?.user?.display_name || "TikTok user" });
    setTimeout(() => sessions.delete(sid), 24 * 3600 * 1000);
    res.setHeader("Set-Cookie", "sid=" + sid + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=86400");
    res.redirect("/");
  } catch (e) {
    res.status(500).send("Login error: " + e.message);
  }
});

app.get("/me", (req, res) => {
  const s = sessionOf(req);
  res.json({ loggedIn: !!s, name: s?.name });
});

app.get("/logout", (req, res) => {
  sessions.delete(sidOf(req));
  res.redirect("/");
});

app.post("/upload", upload.single("video"), async (req, res) => {
  const f = req.file;
  try {
    const s = sessionOf(req);
    if (!s) return res.status(401).json({ error: "Session expired. Log in again." });
    if (!f) return res.status(400).json({ error: "No video received." });

    const size = f.size;
    let chunk = size, total = 1;
    if (size > 64 * MB) {
      chunk = 32 * MB;
      total = Math.floor(size / chunk);
    }
    const init = await fetch(API + "/post/publish/inbox/video/init/", {
      method: "POST",
      headers: jsonHeaders(s.token),
      body: JSON.stringify({
        source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunk, total_chunk_count: total },
      }),
    }).then((r) => r.json());
    if (init.error?.code !== "ok") throw new Error(init.error?.message || "TikTok refused the upload");

    const { publish_id, upload_url } = init.data;
    const type = f.mimetype && f.mimetype.startsWith("video/") ? f.mimetype : "video/mp4";
    const fh = await fs.promises.open(f.path, "r");
    try {
      for (let i = 0; i < total; i++) {
        const start = i * chunk;
        const end = i === total - 1 ? size - 1 : start + chunk - 1;
        const buf = Buffer.alloc(end - start + 1);
        await fh.read(buf, 0, buf.length, start);
        const put = await fetch(upload_url, {
          method: "PUT",
          headers: { "Content-Type": type, "Content-Range": "bytes " + start + "-" + end + "/" + size },
          body: buf,
        });
        if (!put.ok) throw new Error("Upload to TikTok failed (" + put.status + ")");
      }
    } finally {
      await fh.close();
    }
    res.json({ publish_id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  } finally {
    if (f) fs.unlink(f.path, () => {});
  }
});

app.get("/status", async (req, res) => {
  const s = sessionOf(req);
  if (!s) return res.status(401).json({});
  try {
    const j = await fetch(API + "/post/publish/status/fetch/", {
      method: "POST",
      headers: jsonHeaders(s.token),
      body: JSON.stringify({ publish_id: req.query.id }),
    }).then((r) => r.json());
    res.json({ status: j.data?.status, fail: j.data?.fail_reason });
  } catch (e) {
    res.status(500).json({});
  }
});

app.use((err, req, res, next) => res.status(500).json({ error: err.message }));

app.listen(process.env.PORT || 3000, () => console.log("Running"));
