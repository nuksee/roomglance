# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An Android-only Expo (SDK 52 / React Native 0.76) app called Roomglance (plus a Windows desktop app in `desktop/`, see below) that talks to Blink Mini cameras directly from the phone using Blink's private, reverse-engineered API (same flows as [blinkpy](https://github.com/fronzbot/blinkpy)). The UI is English and left-to-right (it was Persian/RTL until 2026-12; `App.tsx` turns the persisted RTL flag off). It includes a custom Kotlin Expo module for live view, so **Expo Go does not work**; a dev build is required.

## Commands

```bash
npm install
npm run typecheck      # tsc --noEmit; the only automated check (no tests, no linter configured)
npm run prebuild       # expo prebuild --platform android -> generates android/ (gitignored, never commit)
npm run android        # expo run:android (local build; needs Android SDK + JDK 17)
npm start              # expo start --dev-client (after installing a dev build)

# EAS dev APK (sideload), profiles in eas.json: development, preview
eas build --profile development --platform android
```

Release signing: `scripts/create-release-key.sh <folder outside the repo>` makes the key once; its `RELEASE_*` Gradle properties make `assembleRelease` (APK) and `bundleRelease` (AAB) use it, through `plugins/withReleaseSigning.js`. Without them a release build is debug-signed: fine for testing, not for publishing. `app.config.js` works out Android's `versionCode` from the version in `app.json`, so raise that version (and `package.json`'s) for every published build. Published APKs are arm64 only (`-PreactNativeArchitectures=arm64-v8a`); `plugins/withMatchingAbis.js` makes other phones refuse the install.

Changes to Kotlin code in `modules/blink-immi/` need a native rebuild (`npm run android` or a new EAS build); JS-only changes hot-reload in the dev client.

## Architecture

**Flow:** `index.ts` -> `App.tsx` forces LTR and gates on `loadSession()`: `LoginScreen` if no stored session, otherwise `HomeScreen`. There is no navigation library; `HomeScreen` swaps itself for `LiveView` (one camera) or `MultiLiveView` (all cameras in a grid) when live view is opened.

**`src/api/blink.ts` is the whole Blink client.** Key conventions:
- **Session threading:** every API function takes a `Session` and returns the (possibly refreshed) session alongside its data, e.g. `{ session, cameras }`. The private `api()` helper refreshes tokens near expiry and retries once on 401, persisting to SecureStore. Callers must store the returned session (`setSession(...)` / `onSession(...)`), or a refreshed token is lost.
- **Login** is PKCE OAuth against `api.oauth.blink.com` with scraping of the hosted sign-in page (CSRF token, manual cookie jar). `login()` returns `'ok'` or `'2fa'`; then `verifyTwoFactor()`. Mid-login state lives in a module-level `pending` variable. The password is never stored; only tokens + account id/tier go into SecureStore under `blink-session-v1`.
- **Tier** picks the REST host `https://rest-<tier>.immedia-semi.com`; discovered at login by probing `prod`, `prde`, `prsg`, `a001`.
- **Owl vs camera:** Blink Minis (`owl`) and classic cameras use different endpoint paths/versions for snapshot, motion config and liveview. Keep both branches when changing these calls.
- Media (thumbnails) require the bearer token, so images are fetched to data URIs via `fetchImageDataUri`.
- User-facing error messages (`BlinkError`) are in English.

**Live view (the reason for the native module):** Blink live view is not HTTP/HLS.
1. JS `startLiveview()` POSTs a liveview session and parses the `immis://host:port/<connId>__IMDS_...?client_id=N` URL. `rms.blink.amazon.dev` relays have ordinary certificates; classic IP / `immedia-semi` relays get `blinkCert: true`, which also accepts Blink's one self-signed certificate, pinned by public key (`BLINK_RELAY_KEY_SHA256`, in the Kotlin module and `desktop/src/main/immi.ts`). Seen on one account so far; relays elsewhere may differ, in which case live view refuses to connect. Never go back to accepting any certificate.
2. `modules/blink-immi` (Kotlin, `BlinkImmiModule.kt`) opens TLS to the relay, sends a 122-byte IMMI auth header, reads 9-byte-header framed packets (type `0x00` payloads starting with `0x47` are MPEG-TS; `0x08` means the relay rejected the session), and sends keepalives (`0x0A` every 10 s, `0x12` every 1 s; the relay drops silent consumers after ~15 s).
3. The TS bytes are re-served on a loopback HTTP server `http://127.0.0.1:<port>/live.ts`, which `expo-video` plays.
4. Several streams can run at once (multi-camera grid): every native call takes a JS-chosen stream id (`cam-<cameraId>`) and every `onImmiEvent` carries it; `addImmiListener(id, ...)` filters by id.
5. Push to talk (unofficial; sequence from github.com/zperkd/blink-plus, verified there on a Mini): after auth the module sends a sequence-0 keepalive; `startTalk(id)` sends `0x17` with sequence 3 and waits ≤3 s for a `0x18` reply, then streams the phone mic (AudioRecord VOICE_COMMUNICATION -> MediaCodec AAC-LC 16 kHz mono 24 kbps) as one ADTS frame per `0x05` packet, sequence from 0; `stopTalk` sends `0x17` sequence 4. Needs RECORD_AUDIO (asked at first hold). Camera audio is muted while talking.
6. Native -> JS events go through `onImmiEvent` (`connected`, `firstVideo`, `error`, `closed`, `talkStarted`, `talkStopped`, `talkError`). The JS wrapper is `modules/blink-immi/src/index.ts`; the module is autolinked via `expo.autolinking.nativeModulesDir` in `package.json`.

The protocol layout is documented in blinkpy's API.md; check it before changing the auth header or framing.

**Live UI pieces:** `src/live/useLiveStream.ts` owns one camera's stream (liveview session, native stream, player, phase). `src/components/LiveStage.tsx` draws the video area and the honest-state labels; `ZoomableView.tsx` adds pinch/pan/double-tap zoom with PanResponder + Animated (no gesture library). Fullscreen is the same component tree with different styles plus `useImmersive` (landscape lock via `expo-screen-orientation`, bars hidden via `expo-navigation-bar`), so streams are never torn down when toggling it. In the grid, non-expanded tiles stay mounted with `display: 'none'` so their streams keep running. Grid layout (`src/live/gridLayout.ts`): small/medium/large = 3/2/1 per row in portrait, 4/3/2 in landscape; a size for all plus per-camera overrides, a user order, and Auto-arrange (`packGrid` fills each row with the first tiles that fit, then stretches unfilled rows; tiles never taller than the visible area). Persisted in SecureStore under `grid-layout-v1`. Tiles render as one flat keyed list in packed order (never per-row containers), so reordering doesn't remount streams. The grid screen unlocks rotation (the rest of the app stays portrait); `useImmersive(active, 'unlocked')` restores that after fullscreen.

**UI system:** colours live in `src/ui/theme.ts` and carry meaning: green only for real live playback, amber for "not live", red for an open mic/errors/sign-out, blue for actions and selection. Shared buttons, `TopBar` and `ErrorNote` are in `src/ui/controls.tsx` (icons: MaterialIcons from `@expo/vector-icons`, never emoji; its font is embedded natively as `assets/fonts/material.ttf` through the `expo-font` plugin, because loading it at runtime fails on Android: `expo-asset` needs `expo-file-system`, which isn't linked. The file name must stay `material`, and the copy must be refreshed when upgrading the icon package); times go through `src/ui/time.ts`. **Nothing may cover a playing picture:** single camera puts the badge in the header and controls below the video; grid tiles have a caption row (`CAPTION`) under the picture; fullscreen puts controls in the black side strips (tap the picture to hide them). Grid size/order controls are in the Layout panel, where tapping a tile selects it instead of opening it. The panel is above the grid, or beside it when the phone is sideways. Don't put a `flexGrow` child in a row that has no width of its own: React Native's Yoga lets it take the whole parent and squashes its neighbours to nothing, which a browser preview doesn't show. Safe-area padding comes from `react-native-safe-area-context`.

**App icons:** `assets/icon/generate.js` draws every icon from one vector design; its PNG/ICO output is committed next to it. `android-*.png` are used by `app.json` (adaptive icon plus a monochrome layer for themed icons); `icon.ico`, `icon.png` and the tiles in `desktop/build/appx/` are for the Windows app. Change the script and re-run it instead of editing the images. The icon has no green, because green means live.

**expo-video is patched** (`patches/expo-video+2.0.6.patch`, applied by `patch-package` on `postinstall`): the inline `PlayerView` uses a TextureView instead of a SurfaceView, because RN transforms (zoom) and clipping don't apply to a SurfaceView. It also disables the audio track while the player is muted: the camera stops sending audio while its speaker plays (push to talk), and a starved audio track makes ExoPlayer buffer and freeze the video. Before regenerating the patch, delete `node_modules/expo-video/android/build`, or patch-package adds megabytes of build output. Re-check the patch when upgrading expo-video (SDK 53+ has a `surfaceType` prop that can replace it).

## Windows desktop app (`desktop/`)

An Electron app with its own `package.json` and `node_modules`; the root `tsconfig.json` excludes it. In `desktop/`: `npm run typecheck`, `npm start`, `npm run dist` (NSIS installer in `release/`; on Linux it needs a working 32-bit `wine`, only to extract the uninstaller), `npm run dist:store` (Microsoft Store package; Windows only). `.github/workflows/windows-app.yml` builds and smoke-tests both.

- It **runs `src/api/blink.ts` unchanged** in the main process: `desktop/tsconfig.json` `paths` swap `expo-crypto` / `expo-secure-store` for `src/main/shims/`, and `src/main/http.ts` replaces the global `fetch` with one that acts like React Native's on Android (returns the `immedia-blink://` redirect, keeps cookies across redirects). It also shares `src/ui/theme.ts` and `src/ui/time.ts`, so keep those three free of React Native imports.
- `src/main/immi.ts` is the TypeScript twin of `BlinkImmiModule.kt`; change header, framing or keepalives in both.
- Tokens never leave the main process. The window calls the methods in `src/ipc.ts` and reads video from `blink://app/live/<streamId>` (no local port), played by mpegts.js.
- The honest-live-state rules below apply. "Live" follows the playback clock in `src/renderer/useLive.ts`.
- `src/renderer/Watch.tsx` is live view of one camera or the grid. Each `CameraView` stays the same element as a tile or enlarged, in a fixed page order (CSS `order` places it), because moving or remounting a `<video>` interrupts its stream. The layout maths is shared with the phone in `src/live/packGrid.ts`; the layout is saved in the window's localStorage and removed at sign-out.
- **Push to talk:** `useTalk.ts` opens the microphone only while the button is held; `src/main/aac.ts` encodes with the worker from `@mediabunny/aac-encoder` (pinned: it uses that package's internal messages) and `immi.ts` sends it. Cameras send no sound while their speaker plays, which would freeze the player, so `src/main/silence.ts` adds silent AAC to the stream meanwhile.
- The app name is `productName` in `desktop/package.json` and nowhere else; `build.mjs` passes it to the window as `__APP_NAME__`.
- **Microsoft Store:** `build.appx` in `package.json` holds the package identity. `identityName`, `publisher` and `publisherDisplayName` come from Partner Center > Product identity and must match it exactly. The Store rejects versions starting with 0. Tiles in `desktop/build/appx/` come from `assets/icon/generate.js`.
- The Help menu (`src/renderer/Help.tsx`) contains the privacy text. Update it, and the public privacy policy, whenever the app sends or stores something new.
- **Demo** (`src/main/demo.ts`): "Try the demo" on the sign-in page shows made-up cameras from `demo/` (made by `demo/generate.js` from the generated pictures in `demo/photos/`), so Store testers can use the app without an account. It replaces only the Blink calls and the relay; the player is the real one. It must stay labelled as a demo, never show the green "Live", and never contact Blink. New features must work there or be hidden (talk is hidden).
- `test/fake-blink.mjs` is a pretend Blink for trying it without an account; its header says how.

## Rules specific to this app

- **This repository is public.** Everything pushed is visible at once: no keys, personal details, real camera pictures or test notes, and commit with a noreply address. Commit straight to `main`; no pull requests. Never merge or push history from the old private repo, `blink-expo-app`.
- **Honest live state:** `LiveView` must never present a stale image as live. Until the player is actually playing, the old thumbnail is dimmed and labelled "Previous camera photo — not live" with its timestamp (grid tiles use the short form "Not live · photo <time>"); the "Live" badge appears only on real playback. Preserve this when touching LiveView.
- Timestamps are shown in the device's own time zone (`en-CA` locale).
- Don't name people or pets in the UI or app name; the app is "Roomglance" (chosen 2026-12-23; "Blink" is Amazon's trademark, so it stays out of the name).
- The app's name on Android is only in `app.json` (`name`); the UI reads it through `expo-constants`.
- Never log `liveviewToken` or tokens.
- Don't add aggressive retries on the OAuth sign-in POST: Blink returns 406 as a bot block; the app tells the user to wait.

## Known gaps (from README)

- Classic (non-Mini) cameras follow blinkpy and are untested on a real account; the Android camera list and live view are confirmed with Blink Minis.
- New `rms.blink.amazon.dev:8560` relays may reject unofficial sessions (blinkpy #1375); snapshot mode still works.
- Live sessions (~300 s) are not auto-renewed. Clip playback is not wired (clip URLs need authenticated fetch).
