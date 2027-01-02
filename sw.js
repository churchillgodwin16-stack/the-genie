const APP_SCOPE = new URL("./", self.location.href);
const APP_HOME = new URL("./", self.location.href).href;

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
  })());
});
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      payload = event.data ? event.data.json() : {};
    } catch (_) {
      payload = { body: event.data ? event.data.text() : "You have a new CAM ERA notification." };
    }
    const openClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const visibleClients = openClients.filter(client => client.visibilityState === "visible");
    if (visibleClients.length && payload.test !== true) {
      for (const client of visibleClients) client.postMessage({ type: "CAM_ERA_PUSH_RECEIVED", kind: payload.kind || "message" });
      return;
    }
    const title = String(payload.title || "CAM ERA notification").slice(0, 90);
    const options = {
      body: String(payload.body || "Open CAM ERA to view your notification.").slice(0, 180),
      icon: new URL("./cam-era-icon.svg", self.location.href).href,
      badge: new URL("./cam-era-icon.svg", self.location.href).href,
      tag: String(payload.tag || (payload.kind + "-" + payload.eventId) || "cam-era-notification").slice(0, 100),
      renotify: true,
      silent: payload.silent === true,
      data: {
        url: payload.url ? new URL(payload.url, APP_SCOPE).href : APP_HOME,
        kind: payload.kind || "message",
        eventId: payload.eventId || "",
        conversationId: payload.conversationId || "",
        senderId: payload.senderId || "",
        senderName: payload.senderName || "",
        roomTitle: payload.roomTitle || "",
        taskTitle: payload.taskTitle || ""
      }
    };
    await self.registration.showNotification(title, options);
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const data = event.notification.data || {};
    const target = new URL(data.url || APP_HOME);
    target.searchParams.set("camEraPush", "1");
    target.searchParams.set("kind", data.kind || "message");
    if (data.eventId) target.searchParams.set("eventId", data.eventId);
    if (data.conversationId) target.searchParams.set("conversationId", data.conversationId);
    if (data.senderId) target.searchParams.set("senderId", data.senderId);
    if (data.senderName) target.searchParams.set("senderName", data.senderName);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin && client.url.includes("/the-genie/")) {
        await client.focus();
        client.postMessage({ type: "CAM_ERA_OPEN_PUSH", ...data });
        return;
      }
    }
    await self.clients.openWindow(target.href);
  })());
});