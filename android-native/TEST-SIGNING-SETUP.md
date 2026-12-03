# Android internal test signing

The Android debug APK uses a dedicated, stable internal test certificate so later test builds can update an existing installation without changing its signing identity.

Before running **Android Debug APK (No Deployment)**, add this repository Actions secret:

- Name: `ANDROID_TEST_SIGNING_PASSWORD`
- Value: the password supplied by the project owner in the setup handoff

The encrypted PKCS#12 test keystore is stored in `android-native/path28-test-signing.p12.enc.b64`. The workflow decrypts it only during the build, verifies its pinned SHA-256 certificate fingerprint, and removes the temporary encrypted copy. The keystore is not included in the APK artifact.

This is an internal **debug/test** signing key only. It must never be reused as the production Android release key. Android versionCode is set from the GitHub Actions run number so every later build has a higher version code.

The first APK signed with this stable certificate cannot update an installation signed by a different debug certificate. A one-time migration may therefore be required for installations created by earlier ephemeral-runner builds.
