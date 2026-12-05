package ir.maseer28.mobile;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.AlgorithmParameters;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.math.BigInteger;
import java.security.KeyFactory;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.MGF1ParameterSpec;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "Path28OfflineVault")
public final class Path28OfflineVaultPlugin extends Plugin {
    private static final String IDENTITY_ALIAS = "path28_install_sign_v1";
    private static final String CONTENT_WRAP_ALIAS = "path28_content_wrap_rsa_v1";
    private static final String CONTENT_ALIAS = "path28_content_aes_v1";
    private static final String AGREEMENT_STORAGE_ALIAS = "path28_content_agreement_store_v1";
    private static final String AGREEMENT_KEYSTORE_ALIAS = "path28_content_agreement_ecdh_v1";
    private static final String AGREEMENT_KEY_FILE = "path28_content_agreement_v1.json";
    private static final byte[] COMPACT_ENVELOPE_INFO = "path28-activation-v4-content-key".getBytes(StandardCharsets.UTF_8);
    private static final String FILE_PREFIX = "path28_vault_";
    private static final String PRODUCT_ID = "maseer28";
    private static final int GCM_TAG_BITS = 128;
    private static final int GCM_IV_BYTES = 12;
    // Payload bytes, ciphertext bytes (including the GCM tag), and the on-disk
    // JSON envelope have different sizes because Base64 expands binary data.
    private static final int MAX_PLAINTEXT_BYTES = 2 * 1024 * 1024;
    private static final int MAX_ENCRYPTED_BYTES = MAX_PLAINTEXT_BYTES + 16;
    private static final int MAX_RECORD_FILE_BYTES = 3 * 1024 * 1024;

    private KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private KeyPair installationKeyPair() throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(IDENTITY_ALIAS)) {
            return new KeyPair(store.getCertificate(IDENTITY_ALIAS).getPublicKey(),
                    (PrivateKey) store.getKey(IDENTITY_ALIAS, null));
        }
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC", "AndroidKeyStore");
        generator.initialize(new KeyGenParameterSpec.Builder(
                IDENTITY_ALIAS,
                KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(false)
                .build());
        return generator.generateKeyPair();
    }

    private KeyPair contentWrappingKeyPair() throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(CONTENT_WRAP_ALIAS)) {
            return new KeyPair(store.getCertificate(CONTENT_WRAP_ALIAS).getPublicKey(),
                    (PrivateKey) store.getKey(CONTENT_WRAP_ALIAS, null));
        }
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA", "AndroidKeyStore");
        generator.initialize(new KeyGenParameterSpec.Builder(
                CONTENT_WRAP_ALIAS,
                KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(2048)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
                .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
                .setUserAuthenticationRequired(false)
                .build());
        return generator.generateKeyPair();
    }

    private boolean signingKeyInsideSecureHardware() throws Exception {
        PrivateKey privateKey = installationKeyPair().getPrivate();
        KeyInfo info = KeyFactory.getInstance(privateKey.getAlgorithm(), "AndroidKeyStore")
                .getKeySpec(privateKey, KeyInfo.class);
        return info.isInsideSecureHardware();
    }

    private String installationId() throws Exception {
        byte[] encoded = installationKeyPair().getPublic().getEncoded();
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(encoded);
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for (byte value : digest) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return hex.toString();
    }

    /**
     * Android Keystore keys configured with randomized encryption must generate
     * their own GCM IV. Supplying a caller-created GCMParameterSpec for ENCRYPT_MODE
     * is rejected by AndroidKeyStore with InvalidAlgorithmParameterException.
     * Persist this generated IV beside the ciphertext and supply it only for decrypt.
     */
    private byte[] initKeystoreGcmEncryption(Cipher cipher, SecretKey key) throws Exception {
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != GCM_IV_BYTES) {
            throw new IllegalStateException("keystore_generated_invalid_gcm_iv");
        }
        return iv;
    }

    private SecretKey contentKey() throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(CONTENT_ALIAS)) {
            return (SecretKey) store.getKey(CONTENT_ALIAS, null);
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
                CONTENT_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setUserAuthenticationRequired(false)
                .build());
        return generator.generateKey();
    }


    private SecretKey agreementStorageKey() throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(AGREEMENT_STORAGE_ALIAS)) {
            try {
                SecretKey existing = (SecretKey) store.getKey(AGREEMENT_STORAGE_ALIAS, null);
                if (existing != null) return existing;
            } catch (Exception staleAliasFailure) {
                android.util.Log.w("Path28OfflineVault",
                        "Discarding unusable agreement-storage alias", staleAliasFailure);
            }
            store.deleteEntry(AGREEMENT_STORAGE_ALIAS);
        }

        // Some OEM Keymaster implementations reject AES-256 even though AES-GCM
        // itself is available. AES-128 remains cryptographically strong and is
        // used only to encrypt this device's locally stored ECDH private key.
        Exception lastFailure = null;
        for (int keySize : new int[] { 256, 128 }) {
            try {
                KeyGenerator generator = KeyGenerator.getInstance(
                        KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
                generator.init(new KeyGenParameterSpec.Builder(
                        AGREEMENT_STORAGE_ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                        .setKeySize(keySize)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setRandomizedEncryptionRequired(true)
                        .setUserAuthenticationRequired(false)
                        .build());
                return generator.generateKey();
            } catch (Exception failure) {
                lastFailure = failure;
                android.util.Log.w("Path28OfflineVault",
                        "Agreement storage AES-" + keySize + " initialization failed", failure);
            }
        }
        if (lastFailure != null) throw lastFailure;
        throw new IllegalStateException("agreement_storage_key_unavailable");
    }

    private byte[] compressedP256PublicKey(ECPublicKey publicKey) {
        byte[] raw = new byte[33];
        raw[0] = (byte) (publicKey.getW().getAffineY().testBit(0) ? 3 : 2);
        byte[] x = publicKey.getW().getAffineX().toByteArray();
        int sourceOffset = x.length > 32 ? x.length - 32 : 0;
        int copyLength = Math.min(32, x.length);
        System.arraycopy(x, sourceOffset, raw, 33 - copyLength, copyLength);
        return raw;
    }

    private KeyPair contentAgreementKeyPairInKeystore() throws Exception {
        KeyStore store = keyStore();
        if (store.containsAlias(AGREEMENT_KEYSTORE_ALIAS)) {
            return new KeyPair(store.getCertificate(AGREEMENT_KEYSTORE_ALIAS).getPublicKey(),
                    (PrivateKey) store.getKey(AGREEMENT_KEYSTORE_ALIAS, null));
        }
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC", "AndroidKeyStore");
        generator.initialize(new KeyGenParameterSpec.Builder(
                AGREEMENT_KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_AGREE_KEY)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setUserAuthenticationRequired(false)
                .build());
        return generator.generateKeyPair();
    }

    private ECParameterSpec p256Parameters() {
        java.math.BigInteger p = new java.math.BigInteger(
                "FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF", 16);
        java.math.BigInteger a = new java.math.BigInteger(
                "FFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFC", 16);
        java.math.BigInteger b = new java.math.BigInteger(
                "5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B", 16);
        java.math.BigInteger gx = new java.math.BigInteger(
                "6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296", 16);
        java.math.BigInteger gy = new java.math.BigInteger(
                "4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5", 16);
        java.math.BigInteger n = new java.math.BigInteger(
                "FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551", 16);
        java.security.spec.EllipticCurve curve = new java.security.spec.EllipticCurve(
                new java.security.spec.ECFieldFp(p), a, b);
        return new ECParameterSpec(curve, new ECPoint(gx, gy), n, 1);
    }

    private Cipher agreementPrivateKeyCipher(int mode) throws Exception {
        Cipher rsa = Cipher.getInstance("RSA/ECB/OAEPPadding");
        OAEPParameterSpec parameters = new OAEPParameterSpec(
                "SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT);
        KeyPair wrappingPair = contentWrappingKeyPair();
        rsa.init(mode,
                mode == Cipher.ENCRYPT_MODE ? wrappingPair.getPublic() : wrappingPair.getPrivate(),
                parameters);
        return rsa;
    }

    private KeyPair generateSoftwareP256KeyPair() throws Exception {
        Exception lastFailure = null;
        // Explicit curve parameters avoid OEM/provider-specific named-curve aliases.
        // Never select AndroidKeyStore: this fallback needs an exportable PKCS#8 private key.
        for (java.security.Provider provider : java.security.Security.getProviders()) {
            if ("AndroidKeyStore".equalsIgnoreCase(provider.getName())
                    || provider.getService("KeyPairGenerator", "EC") == null) continue;
            for (int strategy = 0; strategy < 4; strategy++) {
                try {
                    KeyPairGenerator generator = KeyPairGenerator.getInstance("EC", provider);
                    if (strategy == 0) {
                        generator.initialize(p256Parameters(), new java.security.SecureRandom());
                    } else {
                        String curveName = strategy == 1 ? "secp256r1"
                                : strategy == 2 ? "prime256v1" : "P-256";
                        generator.initialize(new ECGenParameterSpec(curveName));
                    }
                    KeyPair pair = generator.generateKeyPair();
                    if (!(pair.getPublic() instanceof ECPublicKey)
                            || pair.getPrivate().getEncoded() == null) {
                        throw new IllegalStateException("software_ec_provider_returned_non_exportable_key");
                    }
                    return pair;
                } catch (Exception failure) {
                    lastFailure = failure;
                    android.util.Log.w("Path28OfflineVault",
                            "Software P-256 strategy " + strategy + " failed with provider "
                                    + provider.getName(), failure);
                }
            }
        }
        if (lastFailure != null) throw lastFailure;
        throw new IllegalStateException("software_p256_provider_unavailable");
    }

    private JSONObject ensureContentAgreementKey() throws Exception {
        File target = new File(getContext().getFilesDir(), AGREEMENT_KEY_FILE);
        if (target.isFile()) {
            try {
                JSONObject stored = new JSONObject(readSmallFile(target));
                byte[] publicKey = Base64.decode(
                        stored.getString("publicKey"), Base64.URL_SAFE | Base64.NO_WRAP);
                byte[] encryptedPrivate = Base64.decode(
                        stored.getString("privateKey"), Base64.URL_SAFE | Base64.NO_WRAP);
                int schema = stored.getInt("schema");
                boolean validLegacyRecord = false;
                if (schema == 1) {
                    byte[] iv = Base64.decode(stored.getString("iv"), Base64.URL_SAFE | Base64.NO_WRAP);
                    validLegacyRecord = iv.length == GCM_IV_BYTES
                            && encryptedPrivate.length > GCM_TAG_BITS / 8;
                }
                boolean validRsaRecord = schema == 2
                        && "rsa-oaep-sha256-mgf1-sha1".equals(stored.optString("storageMode"))
                        && encryptedPrivate.length == 256;
                boolean validAesRecord = false;
                if (schema == 2 && "aes-gcm-keystore".equals(stored.optString("storageMode"))) {
                    byte[] iv = Base64.decode(stored.getString("iv"), Base64.URL_SAFE | Base64.NO_WRAP);
                    validAesRecord = iv.length == GCM_IV_BYTES
                            && encryptedPrivate.length > GCM_TAG_BITS / 8;
                }
                if (publicKey.length == 33 && (validLegacyRecord || validRsaRecord || validAesRecord)) {
                    return stored;
                }
            } catch (Exception corruptRecord) {
                android.util.Log.w("Path28OfflineVault",
                        "Discarding malformed local agreement-key record", corruptRecord);
            }
            // This record is only a local key cache. A malformed/incomplete
            // record cannot be used safely; recreate it rather than deadlocking
            // identity generation on every subsequent launch.
            if (!target.delete()) throw new IllegalStateException("agreement_key_corrupt_record_delete_failed");
        }

        KeyPair pair = generateSoftwareP256KeyPair();
        byte[] privateBytes = pair.getPrivate().getEncoded();
        // P-256 PKCS#8 fits comfortably in RSA-2048 OAEP/SHA-256 (190-byte limit).
        // Reuse the already-required device RSA Keystore key, avoiding a second
        // AES KeyGenParameterSpec path that fails on some OEM Keymaster builds.
        if (privateBytes.length > 190) {
            java.util.Arrays.fill(privateBytes, (byte) 0);
            throw new IllegalStateException("p256_private_key_exceeds_rsa_oaep_limit");
        }
        byte[] encryptedPrivate;
        byte[] storageIv = null;
        String storageMode;
        try {
            try {
                encryptedPrivate = agreementPrivateKeyCipher(Cipher.ENCRYPT_MODE).doFinal(privateBytes);
                storageMode = "rsa-oaep-sha256-mgf1-sha1";
            } catch (Exception rsaStorageFailure) {
                android.util.Log.w("Path28OfflineVault",
                        "RSA-OAEP agreement-key storage failed; trying Android Keystore AES-GCM",
                        rsaStorageFailure);
                Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
                storageIv = initKeystoreGcmEncryption(aes, agreementStorageKey());
                aes.updateAAD("path28-content-agreement-key-v1".getBytes(StandardCharsets.UTF_8));
                encryptedPrivate = aes.doFinal(privateBytes);
                storageMode = "aes-gcm-keystore";
            }
        } finally {
            java.util.Arrays.fill(privateBytes, (byte) 0);
        }

        JSONObject record = new JSONObject();
        record.put("schema", 2);
        record.put("storageMode", storageMode);
        record.put("publicKey", Base64.encodeToString(compressedP256PublicKey((ECPublicKey) pair.getPublic()),
                Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
        if (storageIv != null) {
            record.put("iv", Base64.encodeToString(storageIv,
                    Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
        }
        record.put("privateKey", Base64.encodeToString(encryptedPrivate,
                Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
        File temporary = new File(getContext().getFilesDir(), AGREEMENT_KEY_FILE + ".tmp");
        try (FileOutputStream output = new FileOutputStream(temporary, false)) {
            output.write(record.toString().getBytes(StandardCharsets.UTF_8));
            output.getFD().sync();
        }
        if (!temporary.renameTo(target)) throw new IllegalStateException("agreement_key_commit_failed");
        java.util.Arrays.fill(privateBytes, (byte) 0);
        return record;
    }

    private String contentAgreementPublicKey() throws Exception {
        File fallbackFile = new File(getContext().getFilesDir(), AGREEMENT_KEY_FILE);
        if (fallbackFile.isFile()) return ensureContentAgreementKey().getString("publicKey");
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                return Base64.encodeToString(compressedP256PublicKey(
                        (ECPublicKey) contentAgreementKeyPairInKeystore().getPublic()),
                        Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            } catch (Exception keystoreAgreementUnavailable) {
                KeyStore store = keyStore();
                if (store.containsAlias(AGREEMENT_KEYSTORE_ALIAS)) store.deleteEntry(AGREEMENT_KEYSTORE_ALIAS);
                // Older vendor Keystore implementations may not expose ECDH consistently.
                // Fall back to an EC private key encrypted at rest by an Android Keystore AES key.
            }
        }
        return ensureContentAgreementKey().getString("publicKey");
    }

    private PrivateKey contentAgreementPrivateKey() throws Exception {
        File fallbackFile = new File(getContext().getFilesDir(), AGREEMENT_KEY_FILE);
        if (!fallbackFile.isFile() && Build.VERSION.SDK_INT >= 31) {
            try {
                return contentAgreementKeyPairInKeystore().getPrivate();
            } catch (Exception keystoreAgreementUnavailable) {
                KeyStore store = keyStore();
                if (store.containsAlias(AGREEMENT_KEYSTORE_ALIAS)) store.deleteEntry(AGREEMENT_KEYSTORE_ALIAS);
            }
        }
        JSONObject record = ensureContentAgreementKey();
        byte[] encrypted = Base64.decode(record.getString("privateKey"), Base64.URL_SAFE | Base64.NO_WRAP);
        byte[] encoded;
        if (record.getInt("schema") == 2
                && "rsa-oaep-sha256-mgf1-sha1".equals(record.optString("storageMode"))) {
            encoded = agreementPrivateKeyCipher(Cipher.DECRYPT_MODE).doFinal(encrypted);
        } else {
            byte[] iv = Base64.decode(record.getString("iv"), Base64.URL_SAFE | Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, agreementStorageKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            cipher.updateAAD("path28-content-agreement-key-v1".getBytes(StandardCharsets.UTF_8));
            encoded = cipher.doFinal(encrypted);
        }
        try {
            return KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(encoded));
        } finally {
            java.util.Arrays.fill(encoded, (byte) 0);
        }
    }

    private String readSmallFile(File file) throws Exception {
        if (file.length() > 8192) throw new IllegalArgumentException("agreement_key_file_too_large");
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        return output.toString(StandardCharsets.UTF_8.name());
    }

    private ECPublicKey decodeCompressedP256(byte[] encoded) throws Exception {
        if (encoded == null || encoded.length != 33 || (encoded[0] != 2 && encoded[0] != 3)) {
            throw new IllegalArgumentException("invalid_compact_ephemeral_public_key");
        }
        AlgorithmParameters parameters = AlgorithmParameters.getInstance("EC");
        parameters.init(new ECGenParameterSpec("secp256r1"));
        ECParameterSpec spec = parameters.getParameterSpec(ECParameterSpec.class);
        BigInteger p = ((java.security.spec.ECFieldFp) spec.getCurve().getField()).getP();
        BigInteger x = new BigInteger(1, java.util.Arrays.copyOfRange(encoded, 1, 33));
        if (x.compareTo(p) >= 0) throw new IllegalArgumentException("invalid_compact_ephemeral_point");
        BigInteger b = new BigInteger("5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B", 16);
        BigInteger rhs = x.modPow(BigInteger.valueOf(3), p)
                .subtract(x.multiply(BigInteger.valueOf(3))).add(b).mod(p);
        BigInteger y = rhs.modPow(p.add(BigInteger.ONE).shiftRight(2), p);
        if (!y.multiply(y).mod(p).equals(rhs)) throw new IllegalArgumentException("invalid_compact_ephemeral_point");
        if (y.testBit(0) != (encoded[0] == 3)) y = p.subtract(y);
        return (ECPublicKey) KeyFactory.getInstance("EC")
                .generatePublic(new ECPublicKeySpec(new ECPoint(x, y), spec));
    }

    private byte[] hmacSha256(byte[] key, byte[] value) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(value);
    }

    private byte[] decryptCompactContentKey(JSObject envelope) throws Exception {
        String ephemeralText = envelope.getString("ephemeralPublicKey");
        String ivText = envelope.getString("iv");
        String ciphertextText = envelope.getString("ciphertext");
        String targetHashText = envelope.getString("targetHash");
        String aadText = envelope.getString("aad");
        byte[] ephemeralBytes = Base64.decode(ephemeralText, Base64.URL_SAFE | Base64.NO_WRAP);
        byte[] iv = Base64.decode(ivText, Base64.URL_SAFE | Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(ciphertextText, Base64.URL_SAFE | Base64.NO_WRAP);
        byte[] targetHash = Base64.decode(targetHashText, Base64.URL_SAFE | Base64.NO_WRAP);
        byte[] aad = Base64.decode(aadText, Base64.URL_SAFE | Base64.NO_WRAP);
        if (ephemeralBytes.length != 33 || iv.length != 12 || encrypted.length != 48
                || targetHash.length != 12 || aad.length != 58) {
            throw new IllegalArgumentException("invalid_compact_content_key_envelope");
        }
        byte[] expectedHash = MessageDigest.getInstance("SHA-256")
                .digest(installationId().getBytes(StandardCharsets.UTF_8));
        if (!MessageDigest.isEqual(targetHash, java.util.Arrays.copyOf(expectedHash, 12))
                || aad[0] != 4
                || !MessageDigest.isEqual(targetHash, java.util.Arrays.copyOfRange(aad, 1, 13))
                || !MessageDigest.isEqual(ephemeralBytes, java.util.Arrays.copyOfRange(aad, 25, 58))) {
            throw new IllegalArgumentException("compact_content_key_wrong_installation");
        }
        KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
        agreement.init(contentAgreementPrivateKey());
        agreement.doPhase(decodeCompressedP256(ephemeralBytes), true);
        byte[] shared = agreement.generateSecret();
        byte[] prk = hmacSha256(targetHash, shared);
        byte[] info = java.util.Arrays.copyOf(COMPACT_ENVELOPE_INFO, COMPACT_ENVELOPE_INFO.length + 1);
        info[info.length - 1] = 1;
        byte[] derived = hmacSha256(prk, info);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new javax.crypto.spec.SecretKeySpec(derived, "AES"),
                    new GCMParameterSpec(GCM_TAG_BITS, iv));
            cipher.updateAAD(aad);
            byte[] raw = cipher.doFinal(encrypted);
            if (raw.length != 32) {
                java.util.Arrays.fill(raw, (byte) 0);
                throw new IllegalArgumentException("invalid_content_key_size");
            }
            return raw;
        } finally {
            java.util.Arrays.fill(shared, (byte) 0);
            java.util.Arrays.fill(prk, (byte) 0);
            java.util.Arrays.fill(derived, (byte) 0);
        }
    }

    private String canonicalAad(String contentId, String revision, String installationId) {
        return PRODUCT_ID + "|1|" + contentId + "|" + revision + "|" + installationId;
    }

    private String fileName(String contentId) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(contentId.getBytes(StandardCharsets.UTF_8));
        return FILE_PREFIX + Base64.encodeToString(digest, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private void validateRecordInput(String contentId, String revision) {
        if (contentId == null || !contentId.matches("[A-Za-z0-9._:-]{1,160}")) {
            throw new IllegalArgumentException("invalid_content_id");
        }
        if (revision == null || !revision.matches("[A-Za-z0-9._:-]{1,80}")) {
            throw new IllegalArgumentException("invalid_content_revision");
        }
    }

    private JSONObject readRecord(String contentId) throws Exception {
        File file = new File(getContext().getFilesDir(), fileName(contentId));
        if (!file.isFile() || file.length() > MAX_RECORD_FILE_BYTES) return null;
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
        return new JSONObject(output.toString(StandardCharsets.UTF_8.name()));
    }

    private String safeFailureDetails(Throwable failure) {
        StringBuilder details = new StringBuilder();
        Throwable current = failure;
        int depth = 0;
        while (current != null && depth < 3) {
            if (details.length() > 0) details.append("_caused_by_");
            details.append(current.getClass().getSimpleName());
            String message = current.getMessage();
            if (message != null && !message.trim().isEmpty()) {
                details.append("_").append(message.replaceAll("[^A-Za-z0-9]+", "_"));
            }
            current = current.getCause();
            depth++;
        }
        String value = details.toString();
        return value.length() > 180 ? value.substring(0, 180) : value;
    }

    @PluginMethod
    public void getInstallationIdentity(PluginCall call) {
        String stage = "installation_key";
        try {
            KeyPair pair = installationKeyPair();
            String installId = installationId();

            stage = "legacy_content_key";
            String legacyContentPublicKey = Base64.encodeToString(
                    contentWrappingKeyPair().getPublic().getEncoded(),
                    Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);

            stage = "content_agreement_key";
            String agreementPublicKey = contentAgreementPublicKey();

            // Hardware classification is diagnostic only. Some OEM KeyInfo
            // providers cannot report it even though the signing key works.
            // Never make installation identity depend on this optional query.
            boolean hardwareBacked = false;
            try {
                hardwareBacked = signingKeyInsideSecureHardware();
            } catch (Exception ignored) {
                hardwareBacked = false;
            }

            JSObject result = new JSObject();
            result.put("installationId", installId);
            result.put("publicKey", Base64.encodeToString(
                    pair.getPublic().getEncoded(), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            result.put("contentPublicKey", legacyContentPublicKey);
            result.put("contentAgreementPublicKey", agreementPublicKey);
            result.put("secureHardware", hardwareBacked);
            call.resolve(result);
        } catch (Exception error) {
            String detail = "android_installation_identity_" + stage + "_"
                    + safeFailureDetails(error);
            android.util.Log.e("Path28OfflineVault", detail, error);
            call.reject(detail, error);
        }
    }

    @PluginMethod
    public void signMessage(PluginCall call) {
        try {
            String message = call.getString("message");
            if (message == null || message.length() > 8192) {
                call.reject("invalid_signing_message");
                return;
            }
            PrivateKey privateKey = installationKeyPair().getPrivate();
            Signature signer = Signature.getInstance("SHA256withECDSA");
            signer.initSign(privateKey);
            signer.update(message.getBytes(StandardCharsets.UTF_8));
            JSObject result = new JSObject();
            result.put("signature", Base64.encodeToString(
                    signer.sign(), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            result.put("installationId", installationId());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("device_signature_failed", error);
        }
    }

    @PluginMethod
    public void putEncryptedRecord(PluginCall call) {
        try {
            String contentId = call.getString("contentId");
            String revision = call.getString("revision");
            String plaintext = call.getString("plaintext");
            validateRecordInput(contentId, revision);
            if (plaintext == null || plaintext.getBytes(StandardCharsets.UTF_8).length > MAX_PLAINTEXT_BYTES) {
                call.reject("invalid_record_payload");
                return;
            }
            String installId = installationId();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            byte[] iv = initKeystoreGcmEncryption(cipher, contentKey());
            cipher.updateAAD(canonicalAad(contentId, revision, installId).getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));

            JSONObject record = new JSONObject();
            record.put("schema", 1);
            record.put("contentId", contentId);
            record.put("revision", revision);
            record.put("installationId", installId);
            record.put("iv", Base64.encodeToString(iv, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            record.put("ciphertext", Base64.encodeToString(encrypted, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            File target = new File(getContext().getFilesDir(), fileName(contentId));
            File temporary = new File(getContext().getFilesDir(), fileName(contentId) + ".tmp");
            try (FileOutputStream output = new FileOutputStream(temporary, false)) {
                output.write(record.toString().getBytes(StandardCharsets.UTF_8));
                output.getFD().sync();
            }
            // Same-directory rename replaces the prior record atomically on Android filesystems.
            if (!temporary.renameTo(target)) throw new IllegalStateException("record_commit_failed");
            JSObject result = new JSObject();
            result.put("stored", true);
            result.put("contentId", contentId);
            result.put("revision", revision);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("encrypted_record_store_failed", error);
        }
    }


    @PluginMethod
    public void validateContentKeyEnvelope(PluginCall call) {
        byte[] rawContentKey = null;
        byte[] probeCiphertext = null;
        byte[] probePlaintext = null;
        String stage = "read_envelope";
        try {
            JSObject envelope = call.getObject("contentKeyEnvelope");
            String expectedFingerprint = call.getString("expectedContentKeyFingerprint");
            if (envelope == null || expectedFingerprint == null
                    || !expectedFingerprint.matches("[a-f0-9]{64}")) {
                call.reject("invalid_content_key_preflight_request");
                return;
            }

            stage = "unwrap_device_content_key";
            rawContentKey = decryptCompactContentKey(envelope);

            stage = "verify_package_key_fingerprint";
            byte[] actual = MessageDigest.getInstance("SHA-256").digest(rawContentKey);
            StringBuilder hex = new StringBuilder(actual.length * 2);
            for (byte value : actual) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            byte[] expected = expectedFingerprint.getBytes(StandardCharsets.US_ASCII);
            byte[] actualHex = hex.toString().getBytes(StandardCharsets.US_ASCII);
            if (!MessageDigest.isEqual(expected, actualHex)) {
                throw new IllegalStateException("paid_content_key_mismatch");
            }

            // Test the device-local AES vault key before attempting all 39 imports.
            // This isolates Keystore/provider failures from bundle/key-envelope failures.
            stage = "initialize_device_vault_key";
            SecretKey localKey = contentKey();
            byte[] probe = "path28-offline-vault-preflight-v1".getBytes(StandardCharsets.UTF_8);
            Cipher encrypt = Cipher.getInstance("AES/GCM/NoPadding");
            byte[] probeIv = initKeystoreGcmEncryption(encrypt, localKey);
            encrypt.updateAAD("path28-vault-preflight-v1".getBytes(StandardCharsets.UTF_8));
            probeCiphertext = encrypt.doFinal(probe);

            stage = "verify_device_vault_roundtrip";
            Cipher decrypt = Cipher.getInstance("AES/GCM/NoPadding");
            decrypt.init(Cipher.DECRYPT_MODE, localKey, new GCMParameterSpec(GCM_TAG_BITS, probeIv));
            decrypt.updateAAD("path28-vault-preflight-v1".getBytes(StandardCharsets.UTF_8));
            probePlaintext = decrypt.doFinal(probeCiphertext);
            if (!MessageDigest.isEqual(probe, probePlaintext)) {
                throw new IllegalStateException("device_vault_roundtrip_mismatch");
            }

            JSObject result = new JSObject();
            result.put("valid", true);
            result.put("deviceVaultReady", true);
            call.resolve(result);
        } catch (Exception error) {
            String detail = "offline_content_key_preflight_failed:" + stage + ":"
                    + safeFailureDetails(error);
            android.util.Log.e("Path28OfflineVault", detail, error);
            call.reject(detail, error);
        } finally {
            if (rawContentKey != null) java.util.Arrays.fill(rawContentKey, (byte) 0);
            if (probeCiphertext != null) java.util.Arrays.fill(probeCiphertext, (byte) 0);
            if (probePlaintext != null) java.util.Arrays.fill(probePlaintext, (byte) 0);
        }
    }

    @PluginMethod
    public void decryptAndStoreEncryptedRecord(PluginCall call) {
        byte[] rawContentKey = null;
        byte[] plaintextBytes = null;
        byte[] localEncrypted = null;
        String stage = "validate_record_input";
        try {
            String contentId = call.getString("contentId");
            String revision = call.getString("revision");
            String wrappedContentKey = call.getString("wrappedContentKey");
            JSObject compactEnvelope = call.getObject("contentKeyEnvelope");
            String ivText = call.getString("iv");
            String ciphertextText = call.getString("ciphertext");
            validateRecordInput(contentId, revision);
            if (revision == null || !revision.matches("[a-f0-9]{64}")
                    || ivText == null || ivText.length() != 16
                    || ciphertextText == null
                    || ciphertextText.length() > ((MAX_ENCRYPTED_BYTES * 4 / 3) + 8)) {
                throw new IllegalArgumentException("invalid_encrypted_bundle_record");
            }

            stage = "decode_bundle_ciphertext";
            byte[] bundleIv = Base64.decode(ivText, Base64.URL_SAFE | Base64.NO_WRAP);
            byte[] bundleEncrypted = Base64.decode(ciphertextText, Base64.URL_SAFE | Base64.NO_WRAP);
            if (bundleIv.length != GCM_IV_BYTES
                    || bundleEncrypted.length < GCM_TAG_BITS / 8
                    || bundleEncrypted.length > MAX_ENCRYPTED_BYTES) {
                throw new IllegalArgumentException("invalid_encrypted_bundle_record");
            }

            stage = "unwrap_device_content_key";
            if (compactEnvelope != null) {
                if (wrappedContentKey != null) throw new IllegalArgumentException("ambiguous_content_key_envelope");
                rawContentKey = decryptCompactContentKey(compactEnvelope);
            } else {
                if (wrappedContentKey == null || wrappedContentKey.length() != 342) {
                    throw new IllegalArgumentException("invalid_encrypted_bundle_record");
                }
                byte[] wrappedKey = Base64.decode(wrappedContentKey, Base64.URL_SAFE | Base64.NO_WRAP);
                if (wrappedKey.length != 256) throw new IllegalArgumentException("invalid_encrypted_bundle_record");
                Cipher rsa = Cipher.getInstance("RSA/ECB/OAEPPadding");
                rsa.init(Cipher.DECRYPT_MODE, contentWrappingKeyPair().getPrivate(),
                        new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1,
                                PSource.PSpecified.DEFAULT));
                rawContentKey = rsa.doFinal(wrappedKey);
                if (rawContentKey.length != 32) throw new IllegalArgumentException("invalid_content_key_size");
            }

            stage = "decrypt_paid_bundle_record";
            Cipher bundleCipher = Cipher.getInstance("AES/GCM/NoPadding");
            SecretKey bundleKey = new javax.crypto.spec.SecretKeySpec(rawContentKey, "AES");
            bundleCipher.init(Cipher.DECRYPT_MODE, bundleKey, new GCMParameterSpec(GCM_TAG_BITS, bundleIv));
            bundleCipher.updateAAD((PRODUCT_ID + "|paid-bundle|" + contentId + "|" + revision)
                    .getBytes(StandardCharsets.UTF_8));
            plaintextBytes = bundleCipher.doFinal(bundleEncrypted);
            if (plaintextBytes.length > MAX_PLAINTEXT_BYTES) {
                throw new IllegalArgumentException("bundle_record_too_large");
            }

            stage = "initialize_device_vault_key";
            String installId = installationId();
            Cipher localCipher = Cipher.getInstance("AES/GCM/NoPadding");
            byte[] localIv = initKeystoreGcmEncryption(localCipher, contentKey());
            localCipher.updateAAD(canonicalAad(contentId, revision, installId).getBytes(StandardCharsets.UTF_8));

            stage = "encrypt_local_record";
            localEncrypted = localCipher.doFinal(plaintextBytes);

            stage = "write_temporary_record";
            JSONObject record = new JSONObject();
            record.put("schema", 1);
            record.put("contentId", contentId);
            record.put("revision", revision);
            record.put("installationId", installId);
            record.put("iv", Base64.encodeToString(localIv, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            record.put("ciphertext", Base64.encodeToString(localEncrypted, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            File target = new File(getContext().getFilesDir(), fileName(contentId));
            File temporary = new File(getContext().getFilesDir(), fileName(contentId) + ".tmp");
            try (FileOutputStream output = new FileOutputStream(temporary, false)) {
                output.write(record.toString().getBytes(StandardCharsets.UTF_8));
                output.getFD().sync();
            }

            stage = "commit_record";
            if (!temporary.renameTo(target)) throw new IllegalStateException("record_commit_failed");

            JSObject result = new JSObject();
            result.put("stored", true);
            result.put("contentId", contentId);
            result.put("revision", revision);
            call.resolve(result);
        } catch (Exception error) {
            String detail = "encrypted_bundle_import_failed:" + stage + ":"
                    + safeFailureDetails(error);
            android.util.Log.e("Path28OfflineVault", detail, error);
            call.reject(detail, error);
        } finally {
            if (rawContentKey != null) java.util.Arrays.fill(rawContentKey, (byte) 0);
            if (plaintextBytes != null) java.util.Arrays.fill(plaintextBytes, (byte) 0);
            if (localEncrypted != null) java.util.Arrays.fill(localEncrypted, (byte) 0);
        }
    }

    @PluginMethod
    public void getDecryptedRecord(PluginCall call) {
        try {
            String contentId = call.getString("contentId");
            String requestedRevision = call.getString("revision");
            if (contentId == null || !contentId.matches("[A-Za-z0-9._:-]{1,160}")) {
                call.reject("invalid_content_id");
                return;
            }
            if (requestedRevision != null && !requestedRevision.matches("[A-Za-z0-9._:-]{1,80}")) {
                call.reject("invalid_content_revision");
                return;
            }
            JSONObject record = readRecord(contentId);
            if (record == null || record.getInt("schema") != 1
                    || !contentId.equals(record.getString("contentId"))
                    || (requestedRevision != null && !requestedRevision.equals(record.getString("revision")))
                    || !installationId().equals(record.getString("installationId"))) {
                call.reject("offline_record_unavailable");
                return;
            }
            byte[] iv = Base64.decode(record.getString("iv"), Base64.URL_SAFE | Base64.NO_WRAP);
            byte[] encrypted = Base64.decode(record.getString("ciphertext"), Base64.URL_SAFE | Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, contentKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            String storedRevision = record.getString("revision");
            cipher.updateAAD(canonicalAad(contentId, storedRevision, installationId()).getBytes(StandardCharsets.UTF_8));
            String plaintext = new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
            JSObject result = new JSObject();
            result.put("contentId", contentId);
            result.put("revision", storedRevision);
            result.put("plaintext", plaintext);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("offline_record_integrity_failed", error);
        }
    }

    @PluginMethod
    public void deleteRecord(PluginCall call) {
        try {
            String contentId = call.getString("contentId");
            if (contentId == null || !contentId.matches("[A-Za-z0-9._:-]{1,160}")) {
                call.reject("invalid_content_id");
                return;
            }
            File file = new File(getContext().getFilesDir(), fileName(contentId));
            if (file.exists() && !file.delete()) throw new IllegalStateException("record_delete_failed");
            JSObject result = new JSObject();
            result.put("deleted", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("offline_record_delete_failed", error);
        }
    }

    @PluginMethod
    public void clearVault(PluginCall call) {
        try {
            File[] files = getContext().getFilesDir().listFiles();
            if (files != null) {
                for (File file : files) {
                    if (file.getName().startsWith(FILE_PREFIX) && !file.delete()) {
                        throw new IllegalStateException("vault_file_delete_failed");
                    }
                }
            }
            KeyStore store = keyStore();
            if (store.containsAlias(CONTENT_ALIAS)) store.deleteEntry(CONTENT_ALIAS);
            if (store.containsAlias(IDENTITY_ALIAS)) store.deleteEntry(IDENTITY_ALIAS);
            if (store.containsAlias(CONTENT_WRAP_ALIAS)) store.deleteEntry(CONTENT_WRAP_ALIAS);
            if (store.containsAlias(AGREEMENT_STORAGE_ALIAS)) store.deleteEntry(AGREEMENT_STORAGE_ALIAS);
            if (store.containsAlias(AGREEMENT_KEYSTORE_ALIAS)) store.deleteEntry(AGREEMENT_KEYSTORE_ALIAS);
            File agreementFile = new File(getContext().getFilesDir(), AGREEMENT_KEY_FILE);
            File agreementTemp = new File(getContext().getFilesDir(), AGREEMENT_KEY_FILE + ".tmp");
            if (agreementFile.exists() && !agreementFile.delete()) throw new IllegalStateException("agreement_key_delete_failed");
            if (agreementTemp.exists() && !agreementTemp.delete()) throw new IllegalStateException("agreement_key_temp_delete_failed");
            JSObject result = new JSObject();
            result.put("cleared", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("offline_vault_clear_failed", error);
        }
    }
}
