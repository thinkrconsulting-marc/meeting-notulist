// The bot's camera in the meeting is this web page (Recall output_media.camera kind "webpage").
// It shows the avatar (or a loop video, if src/assets/bot-loop.mp4 exists) with the bot's name. If the loop video is
// missing it shows the still poster, so the bot always has a picture.
import fs from "node:fs/promises";

const assetUrl = (name) => new URL(`./assets/${name}`, import.meta.url);
const cache = new Map();
export async function readBotAsset(name) {
  if (!["bot-poster.jpg", "bot-loop.mp4"].includes(name)) return null;
  if (!cache.has(name)) {
    try { cache.set(name, await fs.readFile(assetUrl(name))); } catch { cache.set(name, null); }
  }
  return cache.get(name);
}

const BOT_PAGE_TEMPLATE = `<!doctype html><html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=1280,height=720">
<title>{{BOT_NAME}}</title>
<style>
  html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#d9c8ea;font-family:"Segoe UI",system-ui,sans-serif}
  img,video{position:absolute;inset:0;width:1280px;height:720px;object-fit:cover}
  #label{position:absolute;right:75px;bottom:58px;display:flex;align-items:center;gap:22px;
    background:rgba(16,24,40,.88);color:#fff;border-radius:46px;padding:18px 34px 18px 28px;font-weight:700;font-size:44px}
  #dot{width:26px;height:26px;border-radius:50%;background:#e5484d;animation:blink 1.2s steps(2,start) infinite}
  @keyframes blink{to{opacity:.35}}
  #bars{display:flex;gap:6px;align-items:center;height:40px}
  #bars i{display:block;width:7px;border-radius:4px;background:#9fb0ff;animation:eq 1.1s ease-in-out infinite}
  #bars i:nth-child(2){animation-delay:.15s}#bars i:nth-child(3){animation-delay:.3s}#bars i:nth-child(4){animation-delay:.45s}#bars i:nth-child(5){animation-delay:.6s}
  @keyframes eq{0%,100%{height:8px}50%{height:30px}}
</style></head><body>
<img src="/bot-camera/poster.jpg" alt="">
<video id="v" src="/bot-camera/loop.mp4" autoplay loop muted playsinline></video>
<div id="label"><div id="dot"></div><span>{{BOT_NAME}}</span><div id="bars"><i></i><i></i><i></i><i></i><i></i></div></div>
<script>const v=document.getElementById('v');v.addEventListener('error',()=>v.remove());</script>
</body></html>`;

export function botCameraOutputMedia(publicBaseUrl) {
  return { camera: { kind: "webpage", config: { url: `${publicBaseUrl}/bot-camera` } } };
}

const escHtml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function botPageHtml(botName) {
  return BOT_PAGE_TEMPLATE.replaceAll("{{BOT_NAME}}", escHtml(botName));
}
