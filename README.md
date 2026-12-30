# Docsnap

Docsnap is a lightweight Android document scanner app built with a WebView frontend and a minimal native Android bridge.

## Features

- **Smart Scan**: Live camera capture with automatic document edge detection, crop confirmation, and manual corner adjustment.
- **Image Filters**: Original, Magic Color, Lighten, Grayscale, and Black & White.
- **Document Tools**: Import from gallery, ID Card scanning, QR Code scanner, document merging, handwritten signatures, watermarks, and PDF export.
- **Local Organization**: Folders, list/grid views, sorting, and offline local storage.

## Project Structure

In `app/src/main/`:

- `assets/style.css` — Colors and layout
- `assets/ui.js` — Screens, camera, and controls
- `assets/engine.js` — Storage, filters, signature, and PDF generation
- `assets/index.html` — Page skeleton
- `assets/bridge.js` — File saving and Android back button bridge
- `assets/icons.js` — SVG icons
- `java/com/docsnap/app/` — Camera permission, gallery picker, and save dialog
- `res/drawable-xxxhdpi/icon.png` — App icon

## Preview Without Building

Open `app/src/main/assets/index.html` directly in Chrome.

## Build the APK Locally

1. Install VS Code, JDK 17 (e.g. Adoptium, with `JAVA_HOME` set), and Android Studio (open it once to download the Android SDK).
2. Open this folder in VS Code and set `ANDROID_HOME`:
   - Windows (PowerShell): `$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"`
   - macOS / Linux: `export ANDROID_HOME=~/Library/Android/sdk`
3. Build the APK:
   - Windows: `.\gradlew.bat assembleDebug`
   - macOS / Linux: `./gradlew assembleDebug`
4. Find the output at `app/build/outputs/apk/debug/app-debug.apk`.

Keep `docsnap.keystore` private. It signs your app updates and is excluded from Git.

## Automated APK Releases

The GitHub Actions workflow in `.github/workflows/release.yml` runs on every push to `main` (and can also be triggered manually):

1. Collects commits and file changes since the latest release tag.
2. Uses AI (via GitHub Models with `GITHUB_TOKEN`, with automatic fallback) to determine the next semantic version (`x.y.z`) and generate release notes.
3. Updates `versionName` and `versionCode` in `app/build.gradle` for the build.
4. Builds the release APK (`Docsnap-v<x.y.z>.apk`) and publishes a GitHub Release.

To sign CI builds with your personal `docsnap.keystore`, base64-encode the keystore and save it as the `KEYSTORE_BASE64` repository secret.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
