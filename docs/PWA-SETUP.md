# LeaseAccom — PWA setup

The website is already configured as an installable PWA. `manifest.json` defines the app identity and icons; `sw.js` caches core pages and assets, serves pages network-first, and activates new cache versions immediately.

## How to enable PWA on your live site
1. Publish the repository root over HTTPS, including `manifest.json`, `sw.js`, and the files listed in the service-worker precache.
2. The homepage links the manifest and registers the service worker. Increment the cache name in `sw.js` whenever updating the precached assets so installed clients download the new set.
3. On Android Chrome choose **Install app** or **Add to Home screen**. On iOS Safari use **Share → Add to Home Screen**.

## Capacitor (later, for real APK)
When you are ready for a proper app store build:
1. Install Node.js
2. `npm install -g @capacitor/cli`
3. In a new folder: `npx cap init LeaseAccom com.leaseaccom.app --web-dir=www`
4. Copy your live site files into `www/` or point the webDir at a build.
5. `npx cap add android`
6. `npx cap open android` → build APK in Android Studio.

The PWA route above is enough for testing on your phone right now without a full native rebuild.
