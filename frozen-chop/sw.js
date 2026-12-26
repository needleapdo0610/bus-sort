/* 遊戲搬到 /frozen-chop/ 了。這個檔案只負責把舊的離線快取清掉，然後把自己移除；存檔不受影響 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.delete('chop-frozen').then(() => self.registration.unregister())));
