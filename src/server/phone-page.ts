/**
 * The phone page a job's QR code opens (the Planner's TaskMobileScanView), as
 * one self-contained HTML page: no sign-in, no app layout, nothing to load but
 * itself. Take or choose a photo and it is attached to that job. The link is
 * the permission, for this one job, for 15 minutes. Mount it outside the app's
 * sign-in, next to `phoneUploadRoute`:
 *
 *   // app/m/upload/[token]/route.ts
 *   export const { GET } = phoneUploadPage({ appName: "Research Software" });
 */
export function phoneUploadPage(o: { appName: string; api?: string; accent?: string }) {
  const api = (o.api ?? "/api/phone-upload").replace(/\/+$/, "");
  const accent = /^#[0-9a-f]{3,8}$/i.test(o.accent ?? "") ? o.accent! : "#263a58";
  const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
  return {
    async GET(_req: Request, ctx: { params: Promise<{ token?: string }> }): Promise<Response> {
      const token = (await ctx.params).token ?? "";
      const html = page(o.appName, TOKEN.test(token) ? `${api}/${token}` : null, accent);
      return new Response(html, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          // The token is in the address: never send it on.
          "referrer-policy": "no-referrer",
          "x-robots-tag": "noindex, nofollow",
          "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        },
      });
    },
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(appName: string, url: string | null, accent: string): string {
  return `<!doctype html>
<html lang="en-GB"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Add a photo · ${esc(appName)}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;background:#f4f6f8;color:#1d2430;font:15px/1.45 Montserrat,system-ui,-apple-system,"Segoe UI",sans-serif;display:grid;place-items:start center;padding:16px}
main{width:min(28rem,100%);display:grid;gap:10px;padding:18px;background:#fff;border:1px solid #d9dde3;border-radius:10px}
h1{margin:0;font-size:20px}p{margin:0}.eyebrow{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#5b6573}
.quiet{color:#5b6573;font-size:13px}.ok{padding:8px 10px;border-radius:8px;background:#e5f5ee;color:#057c56;font-weight:600}.bad{color:#b42318;font-weight:600}
.buttons{display:grid;gap:8px;grid-template-columns:1fr 1fr}button{font:inherit;font-weight:600;padding:12px;border-radius:8px;border:1px solid #d9dde3;background:#fff;color:inherit}
button.primary{background:${accent};border-color:${accent};color:#fff}button:disabled{opacity:.6}
img{width:100%;max-height:50dvh;object-fit:contain;border-radius:8px;background:#000}input[type=text]{font:inherit;padding:10px;border:1px solid #d9dde3;border-radius:8px;width:100%}
[hidden]{display:none!important}
</style></head>
<body><main id="m">
<p class="eyebrow">${esc(appName)}</p>
<div id="load"><p class="quiet">Loading…</p></div>
<div id="gone" hidden><h1>Can't open this link</h1><p id="gone-why">This upload link has expired. Ask the desktop to refresh the QR.</p></div>
<div id="ready" hidden style="display:grid;gap:10px">
  <p class="eyebrow">Photograph for this job</p>
  <h1 id="job"></h1><p class="quiet" id="meta"></p>
  <p>Add a photo to this job. It is attached so the team can see it on the board.</p>
  <p class="ok" id="sent" role="status" hidden></p>
  <input id="camera" type="file" accept="image/*" capture="environment" hidden>
  <input id="library" type="file" accept="image/*" hidden>
  <div id="pick" class="buttons"><button class="primary" id="take" type="button">Take photo</button><button id="choose" type="button">Choose from library</button></div>
  <div id="review" hidden style="display:grid;gap:10px">
    <img id="preview" alt="The photo to send">
    <input id="title" type="text" maxlength="200" placeholder="Title (optional, e.g. 'before' / 'after')">
    <div class="buttons"><button id="retake" type="button">Retake</button><button class="primary" id="submit" type="button">Submit</button></div>
  </div>
  <p class="bad" id="problem" role="alert" hidden></p>
  <p class="quiet" style="margin-top:6px;font-size:12px">Photos up to 4 MB · This page is locked to one job.</p>
</div>
</main>
<script>
(function(){
var url=${JSON.stringify(url)};var $=function(i){return document.getElementById(i)};var file=null,sent=0,shown=null;
function show(id){["load","gone","ready"].forEach(function(x){$(x).hidden=x!==id})}
function gone(why){if(why)$("gone-why").textContent=why;show("gone")}
function problem(t){$("problem").textContent=t||"";$("problem").hidden=!t}
if(!url){gone();return}
fetch(url,{cache:"no-store"}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){
  if(!r.ok){gone(j.error);return}
  $("job").textContent=j.name||"A job";
  var d=j.date?new Date(j.date+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):"";
  $("meta").textContent=[d,j.assignee].filter(Boolean).join(" · ");show("ready");
})}).catch(function(){gone("This page could not reach the board. Check your signal and try again.")});
function pick(f){if(!f)return;file=f;problem("");if(shown)URL.revokeObjectURL(shown);shown=URL.createObjectURL(f);$("preview").src=shown;$("pick").hidden=true;$("review").hidden=false;$("sent").hidden=true}
function reset(){file=null;$("title").value="";$("pick").hidden=false;$("review").hidden=true}
$("take").onclick=function(){$("camera").click()};$("choose").onclick=function(){$("library").click()};
$("camera").onchange=function(e){pick(e.target.files[0]);e.target.value=""};$("library").onchange=function(e){pick(e.target.files[0]);e.target.value=""};
$("retake").onclick=reset;
function shrink(f){
  if(!/^image\\/(jpeg|png|webp)$/.test(f.type)||f.size<=1500000||!window.createImageBitmap)return Promise.resolve(f);
  return createImageBitmap(f).then(function(b){var s=Math.min(1,2400/Math.max(b.width,b.height));var c=document.createElement("canvas");c.width=Math.round(b.width*s);c.height=Math.round(b.height*s);
    c.getContext("2d").drawImage(b,0,0,c.width,c.height);return new Promise(function(res){c.toBlob(function(x){res(x&&x.size<f.size?new File([x],"photo.jpg",{type:"image/jpeg"}):f)},"image/jpeg",.85)})}).catch(function(){return f});
}
$("submit").onclick=function(){
  if(!file)return;var btn=$("submit");btn.disabled=true;btn.textContent="Uploading…";problem("");
  shrink(file).then(function(f){var fd=new FormData();fd.set("file",f);var t=$("title").value.trim();if(t)fd.set("title",t);
    return fetch(url,{method:"POST",body:fd})}).then(function(r){
    if(r.status===410){gone("Upload link expired. Ask the desktop to refresh the QR.");return}
    return r.json().catch(function(){return{}}).then(function(j){
      if(!r.ok)throw new Error(j.error||("Upload failed ("+r.status+")"));
      sent++;reset();$("sent").textContent=(sent===1?"Photo uploaded.":sent+" photos uploaded.")+" Take another to keep adding photos: this link works for about 15 minutes.";$("sent").hidden=false;
    })}).catch(function(e){problem(e.message||String(e))}).finally(function(){btn.disabled=false;btn.textContent="Submit"});
};
})();
</script>
</body></html>`;
}
