# Building the PocketOrca development APK

The `chat-redesign` branch builds through GitHub Actions. No local Android SDK/NDK is required.

## Automatic build

Every push to `chat-redesign` starts **Actions → Build PocketOrca APK**. The workflow:

1. Checks out this branch.
2. Downloads the official PocketOrca v1.5.2 APK and verifies its published SHA-256.
3. Reuses its ARM64 llama.cpp / Qualcomm runtime libraries as binary build inputs; sherpa-onnx Java/JNI libraries are supplied by the versioned Android AAR.
4. Compiles the current Java, HTML, and JavaScript source with the Android Gradle Plugin.
5. Produces a development APK with application ID `com.dawoer.npullm.dev`.
6. Uploads the APK and checksum as a 30-day workflow artifact.

The development application ID is deliberately different from the official app. This allows the test build to be installed beside the official app without uninstalling it or erasing its data. The development build has its own data directory and model storage.

## Downloading the APK

Open the repository's **Actions** tab, select the latest successful **Build PocketOrca APK** run, and download the artifact named `PocketOrca-LLM-chat-redesign-...`. Extract the ZIP and install the APK on the phone. Android may ask to allow installation from the browser or file manager.

The APK targets Android 13 (API 33) and later and packages ARM64 native libraries. The Xiaomi 15 is an ARM64 target.

## Keeping app data between development builds

For a first smoke test, the workflow can produce a debug-signed APK without secrets. GitHub generates that debug signing key on the runner, so it changes between workflow runs. Android will not install a newly signed APK as an update to the previous development APK; uninstalling the old **development** app would erase its local data. The official app remains untouched.

To install future builds as updates and keep the development app's data, create one private signing key and store it as repository Actions secrets:

```bash
keytool -genkeypair -v -keystore pocketorca-dev.jks -alias pocketorca-dev -keyalg RSA -keysize 3072 -validity 10000
base64 -w0 pocketorca-dev.jks
```

On Windows PowerShell, use:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("pocketorca-dev.jks"))
```

Add these repository secrets under **Settings → Secrets and variables → Actions**:

- `ANDROID_KEYSTORE_BASE64`: the base64 output above
- `ANDROID_KEY_ALIAS`: `pocketorca-dev` (or the alias you chose)
- `ANDROID_KEYSTORE_PASSWORD`: the keystore password
- `ANDROID_KEY_PASSWORD`: the key password

Keep the keystore and passwords private; never commit the JKS file to Git. With all four secrets set, the workflow switches to a signed `DevRelease` APK. The first transition from a temporary debug key to the stable key requires uninstalling the earlier development app once; later builds can update it in place.

## Important signing distinction

The official PocketOrca APK is signed by the upstream publisher. This fork cannot sign with that private key. A development build therefore uses the separate `.dev` application ID. It is not an in-place update of the official application and cannot inherit the official app's private data.

## Native runtime provenance

The workflow pins the official v1.5.2 APK as the binary llama.cpp / Qualcomm runtime source and verifies SHA-256 before extracting its ARM64 libraries. The sherpa-onnx Java API and matching JNI runtime are taken together from the documented JitPack Android AAR (`v1.13.5`) to avoid mixing Java bindings and native binaries from different sherpa versions. When either runtime is intentionally updated, revise the source/version together and test on-device. The runtime contains Qualcomm/Hexagon components; the project's README describes their hardware-specific redistribution/use constraints.
