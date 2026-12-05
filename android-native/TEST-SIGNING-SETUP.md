# Android internal test signing

The Android debug APK uses a dedicated, stable internal test certificate so later test builds can update an existing installation without changing its signing identity.

Before running **Android Debug APK (No Deployment)**, add this repository Actions secret:

- Name: `ANDROID_TEST_SIGNING_PASSWORD`
- Value: the password supplied by the project owner in the setup handoff

The encrypted PKCS#12 test keystore is stored in `android-native/path28-test-signing.p12.enc.b64`. The workflow decrypts it only during the build, verifies its pinned SHA-256 certificate fingerprint, and removes the temporary encrypted copy. The keystore is not included in the APK artifact.

This is an internal **debug/test** signing key only. It must never be reused as the production Android release key. Android versionCode is set from the GitHub Actions run number so every later build has a higher version code.

## One-time migration from the old ephemeral debug key

The earlier APK delivered from run 47118842169 was signed with this certificate:

`66:8C:77:4B:22:F7:29:F5:73:18:01:D0:2A:17:DA:54:51:CB:2E:B2:C5:50:33:C3:76:8D:13:EA:95:AC:DE:A1`

The stable test APKs are signed with:

`19:AB:81:29:93:04:00:7F:55:64:4E:42:F1:73:35:55:FE:23:A1:23:38:02:CB:FE:27:45:17:C6:1E:6D:FE:09`

These certificates are different. Android will reject an update over the old installation even when the package ID is identical and the new versionCode is higher. The former debug private key was generated on an ephemeral GitHub runner and was not retained; it cannot be reconstructed from the APK certificate. Android signing-key rotation also requires a proof-of-rotation signed by the old private key, which is unavailable.

Therefore, the stable signing chain is valid for updates between stable-key builds, but cannot update installations made with the former ephemeral key. Those legacy installations require a one-time migration/reinstallation and a new installation-bound activation for the new Android Keystore identity. Do not describe this as an ordinary in-place update.
