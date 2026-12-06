# Android production release signing

This release key is deliberately separate from the internal debug/test key and from all activation/order-ledger keys.

## Create and keep the release key

Create a dedicated PKCS#12 Android signing keystore on a device/computer you control. Do not upload the keystore or passwords to chat, commit them to the repository, or reuse the internal test keystore. Keep at least two encrypted offline backups in separate safe locations. Losing this key can prevent future updates to the distributed Android app.

Example (run locally where Java's keytool is installed):

```sh
keytool -genkeypair -v -keystore path28-release.p12 -storetype PKCS12 -keyalg RSA -keysize 4096 -validity 10000 -alias path28-release
```

Choose strong, unique store and key passwords. Keep the alias and both passwords private. Record the certificate SHA-256 fingerprint:

```sh
keytool -list -v -keystore path28-release.p12 -alias path28-release
```

The fingerprint is public certificate metadata; compare it carefully and store it as the repository variable below. Do not publish the keystore or passwords.

## GitHub Actions configuration

Add these repository Actions secrets:

- `ANDROID_RELEASE_KEYSTORE_BASE64`: standard Base64 encoding of the complete PKCS#12 file (one line).
- `ANDROID_RELEASE_STORE_PASSWORD`: keystore password.
- `ANDROID_RELEASE_KEY_ALIAS`: alias, for example `path28-release`.
- `ANDROID_RELEASE_KEY_PASSWORD`: private-key password.

Add this repository Actions variable:

- `ANDROID_RELEASE_CERT_SHA256`: the certificate SHA-256 fingerprint, with or without colons.

The release workflow verifies the keystore alias is a PrivateKeyEntry and checks its certificate fingerprint against the pinned variable before Gradle is configured. The keystore is materialized only on the ephemeral runner, is not included in the APK artifact, and is not committed to Git.

## Build and distribution

Run **Android Production Release APK (No Deployment)** manually on the `main` branch after all four secrets and the fingerprint variable are configured. The workflow runs application/content checks, prepares production mode, builds the encrypted paid-content package, signs an APK using the release key, verifies the APK signature and app identity, and uploads an artifact.

This workflow does not publish a GitHub Release or send the APK to users automatically. Review the artifact and test installation, upgrade, activation, and offline paid-content access before distributing it.

## Important boundaries

- Never replace or edit the existing activation-code signing keys or order-ledger secrets as part of Android APK signing.
- Never reuse the internal debug/test certificate as the production certificate.
- Never distribute the internal debug APK as the production release.
- The release key must remain stable for all future updates to this app identity.
