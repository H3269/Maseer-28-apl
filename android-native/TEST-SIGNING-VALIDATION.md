# Stable Android test-signing validation

This file records the first build validation after the repository secret `ANDROID_TEST_SIGNING_PASSWORD` was configured. The workflow must verify the pinned certificate fingerprint, build the debug APK, and record its signing certificate for later update-compatibility checks.
