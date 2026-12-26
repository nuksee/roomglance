# Roomglance

An unofficial app for watching your Blink cameras live, on Android and Windows.
It connects straight from your device to Blink, with no server in between.

> Roomglance is an independent project. It is not affiliated with, endorsed by
> or supported by Blink or Amazon. "Blink" and "Amazon" are trademarks of their
> owners and are used here only to say what the app works with.
>
> **Caution**
>
> Vibecoded, unaudited, use at your own risk. The code and docs were written by
> an AI (Claude) in conversation with the author, and tested only with Blink
> Mini cameras. The app signs in to your Blink account through Blink's private,
> undocumented API. That may be against Blink's terms, it can stop working at
> any time, and Blink can restrict your account. Don't rely on it for security.
> Read the code before you trust it. No warranty.

The Android app is built with Expo / React Native and a custom Kotlin module.
The Windows app is in `desktop/`.

## Why a native module?

Blink live view is not HTTP/HLS. After creating a live-view session via the
REST API, Blink returns an `immis://` relay (raw public IP on :443,
`*.immedia-semi.com`, or the newer `*.rms.blink.amazon.dev:8560`). The client
must open a raw TCP+TLS socket, send a 122-byte IMMI auth header
(serial, client_id, liveview_token, conn_id — layout documented in
[blinkpy's API.md](https://github.com/fronzbot/blinkpy/blob/dev/API.md)),
then read framed packets (9-byte header; type `0x00` payloads starting with
`0x47` are MPEG-TS) while sending keepalives (`0x0A` every ~10 s, `0x12`
every 1 s). Expo Go cannot do any of this, hence
`modules/blink-immi/` (Kotlin). It re-serves the MPEG-TS over a loopback
HTTP server (`http://127.0.0.1:<port>/live.ts`) for expo-video/ExoPlayer.

Every relay is verified before anything is sent to it. Classic IP/immedia
relays present a self-signed Blink certificate, so the apps accept only the one
seen so far, by its public key. `rms.blink.amazon.dev` relays have ordinary
certificates. If a relay uses a different one, live view stops with "could not
confirm that this is Blink's video server" until the key is updated.

## Features

- Blink OAuth login in-app (PKCE + hosted sign-in, same flow as blinkpy),
  with the 2FA code step. Password is used once and never stored; tokens +
  account/tier metadata live in SecureStore, with automatic refresh.
- Camera list (homescreen: owls + cameras), online state, thumbnails.
- Fresh snapshot with 409 busy-retry (backoff, up to 4 attempts).
- Motion-detection toggle per camera.
- Recent motion clips (last 30 days, in your local time).
- Live view with honest state: until real frames play, the stale thumbnail
  is dimmed and labelled "Previous camera photo — not live" with its
  timestamp; the "Live" badge appears only on actual playback.
- Fullscreen live view (landscape) with pinch-to-zoom, pan and double-tap zoom.
- All cameras live at once in a grid; tile sizes for all or per camera
  (buttons or pinch), remembered between visits.

## Build & run (Android only)

Expo Go will **not** work — a dev build is required for the native module.

```bash
npm install
npx expo prebuild --platform android   # generates android/ (gitignored)

# Option A: local build (Android Studio / SDK + JDK 17 required)
npx expo run:android

# Option B: EAS dev build (APK you can sideload)
npm install -g eas-cli
eas login
eas build --profile development --platform android
# install the APK, then:
npx expo start --dev-client
```

## Project layout

```
App.tsx                     LTR root, session gate
src/api/blink.ts            OAuth + REST client (login/2FA, homescreen,
                            snapshot, motion, clips, liveview session)
src/screens/LoginScreen.tsx email/password + 2FA code
src/screens/HomeScreen.tsx  camera cards, clips, logout
src/components/LiveView.tsx live player + stale-thumbnail labelling
modules/blink-immi/         Kotlin IMMI relay client + loopback TS server
```

## Windows desktop app

`desktop/` is an Electron version for a Windows laptop, using the same Blink
client: live view of one camera or all of them in a grid you can arrange,
fullscreen, zoom, sound, push to talk, new photos, the motion switch and a
list of recent motion. "Try the demo" shows it without an account.

```bash
cd desktop
npm install
npm start        # run it
npm run dist     # installer in desktop/release/
npm run dist:store   # Microsoft Store package (on Windows only)
```

The installer is unsigned, so Windows SmartScreen may warn the first time.

## Web page

`site/` is the app's web page with its privacy policy and support page, online at
https://roomglance.trixo.ai (a push to `main` updates it). The name, web address,
support address and download links are only in `site/config.json`; `node site/build.mjs`
writes plain files to `site/dist/`. `site/vercel.json` holds the settings for Vercel,
which already hosts trixo.ai (set the project's Root Directory to `site`). The camera
pictures in `site/src/photos/` are generated examples: don't publish screenshots of real
homes. `site/src/share.jpg` is the picture shown when someone shares the link; after
changing the top of the page, build it and run `node site/share.mjs`, then build again.
Update `site/src/privacy.html` whenever the app stores or sends something new.

## Known limitations / unverified

- The Android app's camera list and live view work with real Blink Mini
  cameras. Classic (non-Mini) cameras follow blinkpy's documented behaviour and
  are untested.
- Blink's new `rms.blink.amazon.dev:8560` relays may reject unofficial
  sessions right after the auth header (blinkpy issue #1375, since
  2026-12-18). If Blink assigns one, live view fails with a clear error and
  snapshot mode still works; retrying may get a classic relay.
- Blink occasionally returns HTTP 406 on the OAuth sign-in POST (edge bot
  block); the app surfaces this and asks to wait and retry — don't hammer it.
- Live sessions are server-managed (typically ~300 s); the app does not yet
  auto-renew a session that ends mid-view — tap "Live view" again.
- Clip rows list metadata only; in-app clip playback is not wired yet
  (video URLs need authenticated fetch).
- This uses Blink's private, undocumented APIs. Amazon can change them at
  any time; expect occasional breakage.

## License

[MIT](LICENSE). Credits and other licenses are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
