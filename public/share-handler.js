/* Receives Android Web Share Target files without a server. */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-book'))
    return;
  event.respondWith(
    (async () => {
      const form = await event.request.formData();
      const file = form.get('book');
      const base = new URL('./', self.registration.scope);
      if (!(file instanceof File) || file.size > 100000000)
        return Response.redirect(base.href + '?share-error=1', 303);
      const id = crypto.randomUUID();
      const cache = await caches.open('soundreader-shared-books');
      await cache.put(
        new URL(`shared-${id}`, base),
        new Response(file, {
          headers: {
            'X-Book-Name': encodeURIComponent(file.name),
            'Content-Type': file.type || 'application/octet-stream',
          },
        }),
      );
      return Response.redirect(base.href + '?shared=' + id, 303);
    })(),
  );
});
