// Service worker do 7DS: só recebe notificações push e abre o site ao toque. Não guarda páginas nem dados (nada de cache).
// O texto vem do servidor e é sempre genérico; quem abre o site vê os detalhes, depois do login.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title.slice(0, 80) : "7DS E-SPORTS";
  const body = typeof data.body === "string" ? data.body.slice(0, 160) : "Você tem um aviso novo.";
  // só caminhos internos do próprio site
  const url = typeof data.url === "string" && /^\/[A-Za-z0-9/_-]*$/.test(data.url) ? data.url : "/painel";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.tag === "string" ? data.tag.slice(0, 40) : "t7ds",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/painel", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
      for (const c of all) {
        if ("focus" in c) {
          c.navigate(url).catch(() => undefined);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
