# Development APK: build, install, and update

This repository builds a separate test application through GitHub Actions. It does not replace the upstream PocketOrca package.

## Download the APK

1. Open the [Actions runs](https://github.com/KazPulse/PocketOrca-LLM/actions/workflows/build-apk.yml) page.
2. Open the latest successful `Build PocketOrca APK` run on the `chat-redesign` branch.
3. In the **Artifacts** section, download `PocketOrca-LLM-chat-redesign-N`.
4. Extract the ZIP. It contains `app-dev-debug.apk` or `app-dev-release.apk` (depending on signing configuration) plus a `.sha256` file.
5. Verify the APK hash before installing. On Linux/macOS, run `sha256sum -c app-dev-*.apk.sha256` from the extracted directory. On Windows, use `Get-FileHash -Algorithm SHA256 app-dev-release.apk` and compare it with the contents of the `.sha256` file.

Artifacts are retained for 30 days. Download a build you want to keep before its retention period ends.

## Install on Android

The development package ID is `com.dawoer.npullm.dev`, so it can be installed alongside the official `com.dawoer.npullm` app. Copy the APK to the phone, open it, and allow installation from that file manager when Android asks. The current workflow targets `arm64-v8a` devices and uses Android `minSdk 33`.

## Keep development-app data when updating

GitHub Actions can use a persistent signing key. Without it, the workflow creates a one-run debug-signed APK. A later run may have a different debug key, and Android will reject it as an in-place update. You would need to uninstall the old `.dev` app first; doing so deletes that app's local data. The official PocketOrca app remains separate and is not affected.

To enable stable signing, create a keystore locally and keep the file and passwords private. Do not commit the keystore to this repository and do not paste its contents or passwords into a chat.

Example using JDK `keytool`:

```bash
keytool -genkeypair -v -keystore pocketorca-dev.jks -alias pocketorca-dev -keyalg RSA -keysize 4096 -validity 10000
```

Convert the keystore to a single-line Base64 value:

```bash
base64 < pocketorca-dev.jks | tr -d '\n' > pocketorca-dev.jks.base64
```

Then open **Settings → Secrets and variables → Actions** in this GitHub repository and add these four repository secrets:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | The one-line Base64 contents of `pocketorca-dev.jks.base64` |
| `ANDROID_KEY_ALIAS` | `pocketorca-dev` (or the alias you chose) |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore password |
| `ANDROID_KEY_PASSWORD` | The private-key password |

All four secrets must be present. The workflow will then build `DevRelease` and sign it with this keystore. Install this stable-signed version once (uninstall an already-installed debug-signed `.dev` copy first); future builds using the same keystore can update it in place and preserve app data.

## Versioning and checks

Every Actions run uses a monotonically increasing development `versionCode` (`181 + GitHub run number`). CI checks JavaScript syntax, localization dictionary coverage, APK package ID, version code, and APK signature, then uploads the APK and its SHA-256 checksum. A successful build is not a substitute for testing on a physical phone: validate chat-session switching, attachments, voice services, and thermal/performance behavior on the target device.

## Current limitations

- This is a development build, not an upstream release.
- The current test package has not been physically exercised on every device. In particular, Xiaomi 15 runtime behavior, Russian Piper voice quality/latency, and STT accuracy require device testing.
- The avatar is currently a placeholder; the profile data model already reserves an avatar URI for a later picker.
- Russian Piper VITS packs are accepted by the sherpa-onnx importer, but voice weights are not bundled in the APK. Check the model's exact license and provenance before redistributing a downloaded voice.