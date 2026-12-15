// Corre en las páginas de Lincoyán: avisa que la extensión está instalada y lleva los pedidos de la app al service worker.
// La app pide con window.postMessage({src: "lincoyan", type: "udemy-sync", id, url}) y recibe {src: "lincoyan-udemy", id, result}.
document.documentElement.dataset.lincoyanUdemy = chrome.runtime.getManifest().version;

const reply = (id, result) => window.postMessage({src: "lincoyan-udemy", id, result}, location.origin);

window.addEventListener("message", e => {
  const m = e.data;
  if (e.source !== window || !m || m.src !== "lincoyan" || m.type !== "udemy-sync") return;
  chrome.runtime.sendMessage({type: "udemy-sync", url: m.url})
    .then(result => reply(m.id, result), err => reply(m.id, {ok: false, error: String((err && err.message) || err)}));
});
