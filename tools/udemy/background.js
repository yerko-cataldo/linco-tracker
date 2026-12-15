/* Service worker de la extensión. Recibe un pedido de Lincoyán (app.js), abre el curso en una pestaña de fondo de tu Chrome,
   donde ya tienes la sesión de Udemy, lee el temario y tu avance con las mismas consultas que usa la web de Udemy y cierra la pestaña.
   Si Udemy pide iniciar sesión o una verificación, deja la pestaña abierta y al frente para que la completes. */

// Solo atiende pedidos de las páginas de Lincoyán
const APP = [/^https:\/\/(tracker|jere)\.yerkolincoyan\.cl\//, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//];
const KEEP_OPEN = new Set(["login", "challenge"]);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "udemy-sync") return;
  const from = sender.url || (sender.tab && sender.tab.url) || "";
  if (!sender.tab || !APP.some(r => r.test(from))){ reply({ok: false, error: "origen"}); return; }
  sync(msg.url, sender.tab).then(reply, e => reply({ok: false, error: String((e && e.message) || e)}));
  return true; // la respuesta llega después
});

// https://www.udemy.com/course/<slug>/… (o un subdominio de Udemy Business) → {origin, slug}
function course(url){
  const m = String(url || "").match(/^https:\/\/([a-z0-9-]+\.)?udemy\.com\/course\/([a-z0-9_-]+)/i);
  return m ? {origin: `https://${(m[1] || "www.").toLowerCase()}udemy.com`, slug: m[2].toLowerCase()} : null;
}

async function sync(url, appTab){
  const c = course(url);
  if (!c) return {ok: false, error: "url"};
  const tab = await chrome.tabs.create({url: `${c.origin}/course/${c.slug}/`, active: false, windowId: appTab.windowId, openerTabId: appTab.id});
  let out;
  try {
    await loaded(tab.id, 45000);
    const [r] = await chrome.scripting.executeScript({target: {tabId: tab.id}, world: "MAIN", func: readUdemy, args: [c.slug]});
    out = (r && r.result) || {ok: false, error: "sin respuesta de la página de Udemy"};
  } catch (e) {
    out = {ok: false, error: String((e && e.message) || e)};
  }
  if (KEEP_OPEN.has(out.error)) await chrome.tabs.update(tab.id, {active: true}).catch(() => {});
  else await chrome.tabs.remove(tab.id).catch(() => {});
  return out;
}

// Espera a que la pestaña termine de cargar
function loaded(tabId, ms){
  return new Promise((res, rej) => {
    const done = err => { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); err ? rej(err) : res(); };
    const on = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    const t = setTimeout(() => done(new Error("Udemy tardó demasiado en cargar")), ms);
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then(tb => { if (tb.status === "complete") done(); }, done);
  });
}

/* Corre dentro de la página de Udemy (mundo MAIN, mismo origen y cookies que la web). Debe ser autocontenida.
   Devuelve {ok, id, title, total, done, secs: [{t, n, min, done}], next: {t, sec: título de su sección} | null, approx?}
   o {ok: false, error: "login" | "challenge" | "notfound" | texto}. */
async function readUdemy(slug){
  if (/just a moment|un momento/i.test(document.title)) return {ok: false, error: "challenge"};
  const tok = (document.cookie.match(/(?:^|;\s*)access_token=([^;]+)/) || [])[1];
  const headers = {"Accept": "application/json, text/plain, */*", "X-Requested-With": "XMLHttpRequest"};
  if (tok){ headers.Authorization = `Bearer ${tok}`; headers["X-Udemy-Authorization"] = `Bearer ${tok}`; }
  const get = async path => {
    const r = await fetch(path.startsWith("http") ? path : location.origin + path, {credentials: "include", headers});
    if (!(r.headers.get("content-type") || "").includes("json")) return {status: r.status, html: true};
    return {status: r.status, data: await r.json().catch(() => null)};
  };

  // 1) El id del curso: por la API, por la página o buscándolo entre tus cursos
  let id = null, title = null, r = await get(`/api-2.0/courses/${slug}/?fields[course]=id,title`);
  if (r.html && r.status === 403) return {ok: false, error: "challenge"};
  if (r.status === 200 && r.data && r.data.id){ id = r.data.id; title = r.data.title; }
  if (!id){
    const el = document.querySelector("[data-clp-course-id]");
    const m = el ? [0, el.getAttribute("data-clp-course-id")] : document.documentElement.innerHTML.match(/"course_?[iI]d"\s*:\s*(\d+)/);
    if (m && m[1]) id = Number(m[1]);
  }
  if (!id){
    let next = "/api-2.0/users/me/subscribed-courses/?page_size=100&fields[course]=id,title,url";
    while (next && !id){
      r = await get(next);
      if (r.status === 401 || r.status === 403) return {ok: false, error: "login"};
      if (r.status !== 200 || !r.data) break;
      const hit = (r.data.results || []).find(x => String(x.url || "").includes(`/course/${slug}/`));
      if (hit){ id = hit.id; title = hit.title; }
      next = r.data.next;
    }
  }
  if (!id) return {ok: false, error: "notfound"};

  // 2) Temario: secciones (chapter) con sus clases, cuestionarios y prácticas, y la duración estimada de cada una
  const items = [];
  let next = `/api-2.0/courses/${id}/subscriber-curriculum-items/?page_size=200`
    + "&fields[lecture]=title,object_index,asset&fields[quiz]=title,object_index&fields[practice]=title,object_index"
    + "&fields[chapter]=title,object_index&fields[asset]=time_estimation,asset_type";
  while (next){
    r = await get(next);
    if (r.html) return {ok: false, error: "challenge"};
    if (r.status === 401 || r.status === 403) return {ok: false, error: "login"};
    if (r.status === 404) return {ok: false, error: "notfound"};
    if (r.status !== 200 || !r.data) return {ok: false, error: `temario: HTTP ${r.status}`};
    items.push(...(r.data.results || []));
    next = r.data.next;
  }
  if (!title){ const t = await get(`/api-2.0/courses/${id}/?fields[course]=title`); title = (t.data && t.data.title) || slug; }

  // 3) Avance: ids de lo que marcaste como completo
  r = await get(`/api-2.0/users/me/subscribed-courses/${id}/progress/?fields[course]=completed_lecture_ids,completed_quiz_ids,completed_assignment_ids`);
  let doneSet = null, ratio = null;
  if (r.status === 200 && r.data && Array.isArray(r.data.completed_lecture_ids)){
    doneSet = new Set([
      ...r.data.completed_lecture_ids.map(x => `lecture:${x}`),
      ...(r.data.completed_quiz_ids || []).map(x => `quiz:${x}`),
      ...(r.data.completed_assignment_ids || []).map(x => `practice:${x}`)]);
  } else {
    // Respaldo: solo el porcentaje del curso, sin el detalle por sección
    const c = await get(`/api-2.0/users/me/subscribed-courses/${id}/?fields[course]=completion_ratio`);
    if (c.status === 401 || c.status === 403) return {ok: false, error: "login"};
    ratio = c.data && typeof c.data.completion_ratio === "number" ? c.data.completion_ratio / 100 : null;
    if (ratio === null) return {ok: false, error: `avance: HTTP ${r.status}`};
  }

  // Secciones en el orden del curso; lo que esté antes del primer capítulo va a "Introducción"
  const secs = [];
  let next1 = null;
  for (const it of items){
    if (it._class === "chapter"){ secs.push({t: it.title || `Sección ${secs.length + 1}`, n: 0, sec: 0, done: 0}); continue; }
    if (!["lecture", "quiz", "practice"].includes(it._class)) continue;
    if (!secs.length) secs.push({t: "Introducción", n: 0, sec: 0, done: 0});
    const s = secs[secs.length - 1], ok = doneSet ? doneSet.has(`${it._class}:${it.id}`) : false;
    s.n++; s.sec += (it.asset && it.asset.time_estimation) || 0;
    if (ok) s.done++;
    else if (doneSet && !next1) next1 = {t: it.title || "", sec: s.t};
  }
  const out = secs.filter(s => s.n > 0).map(s => ({t: s.t, n: s.n, ...(s.sec > 0 ? {min: Math.max(1, Math.round(s.sec / 60))} : {}), ...(doneSet ? {done: s.done} : {})}));
  const total = out.reduce((a, s) => a + s.n, 0);
  if (!total) return {ok: false, error: "el curso no tiene clases publicadas"};
  const done = doneSet ? out.reduce((a, s) => a + s.done, 0) : Math.round(ratio * total);
  return {ok: true, id, title, total, done, secs: out, next: next1, ...(doneSet ? {} : {approx: true})};
}
