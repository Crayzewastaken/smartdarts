# SmartDarts

Offline darts scorer for Android: X01 and Around the World (with house rules), stats, leaderboards,
tournaments, and coaching tips based on where your darts actually land.

**Download the latest APK:** [SmartDarts.apk](../../releases/latest/download/SmartDarts.apk)

Open it on your phone and tap Install (allow "install unknown apps" for your browser the first time).
The app checks this repo for new releases and offers the update when one is out. Your data stays on the phone.

## How updates work
Every push to `main` triggers `.github/workflows/release.yml`, which builds a signed APK with
`android/build_apk.py` (pure Python, no Android SDK needed) and publishes it as release `v1.N`.

The signing key lives in the `SIGNING_KEY_PEM` Actions secret. Every release must be signed with the same key
or Android refuses to install it over the old version, so never change or lose that key.

## Layout
- `www/` — the app (plain HTML/CSS/JS, runs inside an Android WebView)
- `android/build_apk.py` — builds `classes.dex`, the binary manifest, resources and v2 signature
- `android/src/` — Java source the hand-assembled dex corresponds to (reference only)
- `docs/ARCHITECTURE.md` — module contract and data model
- `tests/` — Playwright checks (`pip install playwright`)
