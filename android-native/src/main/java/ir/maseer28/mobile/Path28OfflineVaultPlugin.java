package ir.maseer28.mobile;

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
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "Path28OfflineVault")
public final class Path28OfflineVaultPlugin extends Plugin {
    private static final String IDENTITY_ALIAS = "path28_install_sign_v1";
    private static final String CONTENT_WRAP_ALIAS = "path28_content_wrap_rsa_v1";
    private static final String CONTENT_ALIAS = "path28_content_aes_v1";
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

    @PluginMethod
    public void getInstallationIdentity(PluginCall call) {
        try {
            KeyPair pair = installationKeyPair();
            JSObject result = new JSObject();
            result.put("installationId", installationId());
            result.put("publicKey", Base64.encodeToString(
                    pair.getPublic().getEncoded(), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            result.put("contentPublicKey", Base64.encodeToString(
                    contentWrappingKeyPair().getPublic().getEncoded(), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            result.put("secureHardware", signingKeyInsideSecureHardware());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("installation_identity_unavailable", error);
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
            byte[] iv = new byte[GCM_IV_BYTES];
            new java.security.SecureRandom().nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, contentKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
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
    public void decryptAndStoreEncryptedRecord(PluginCall call) {
        try {
            String contentId = call.getString("contentId");
            String revision = call.getString("revision");
            String wrappedContentKey = call.getString("wrappedContentKey");
            String ivText = call.getString("iv");
            String ciphertextText = call.getString("ciphertext");
            validateRecordInput(contentId, revision);
            if (wrappedContentKey == null || wrappedContentKey.length() != 342
                    || ivText == null || ivText.length() != 16
                    || ciphertextText == null
                    || ciphertextText.length() > ((MAX_ENCRYPTED_BYTES * 4 / 3) + 8)
                    || revision == null || !revision.matches("[a-f0-9]{64}")) {
                call.reject("invalid_encrypted_bundle_record");
                return;
            }
            byte[] wrappedKey = Base64.decode(wrappedContentKey, Base64.URL_SAFE | Base64.NO_WRAP);
            byte[] iv = Base64.decode(ivText, Base64.URL_SAFE | Base64.NO_WRAP);
            byte[] encrypted = Base64.decode(ciphertextText, Base64.URL_SAFE | Base64.NO_WRAP);
            if (wrappedKey.length != 256 || iv.length != GCM_IV_BYTES
                    || encrypted.length < GCM_TAG_BITS / 8 || encrypted.length > MAX_ENCRYPTED_BYTES) {
                call.reject("invalid_encrypted_bundle_record");
                return;
            }

            Cipher rsa = Cipher.getInstance("RSA/ECB/OAEPPadding");
            rsa.init(Cipher.DECRYPT_MODE, contentWrappingKeyPair().getPrivate(),
                    new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1,
                            PSource.PSpecified.DEFAULT));
            byte[] rawContentKey = rsa.doFinal(wrappedKey);
            if (rawContentKey.length != 32) throw new IllegalArgumentException("invalid_content_key_size");

            Cipher bundleCipher = Cipher.getInstance("AES/GCM/NoPadding");
            SecretKey bundleKey = new javax.crypto.spec.SecretKeySpec(rawContentKey, "AES");
            bundleCipher.init(Cipher.DECRYPT_MODE, bundleKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
            bundleCipher.updateAAD((PRODUCT_ID + "|paid-bundle|" + contentId + "|" + revision)
                    .getBytes(StandardCharsets.UTF_8));
            byte[] plaintextBytes = bundleCipher.doFinal(encrypted);
            if (plaintextBytes.length > MAX_PLAINTEXT_BYTES) throw new IllegalArgumentException("bundle_record_too_large");
            String plaintext = new String(plaintextBytes, StandardCharsets.UTF_8);

            String installId = installationId();
            byte[] localIv = new byte[GCM_IV_BYTES];
            new java.security.SecureRandom().nextBytes(localIv);
            Cipher localCipher = Cipher.getInstance("AES/GCM/NoPadding");
            localCipher.init(Cipher.ENCRYPT_MODE, contentKey(), new GCMParameterSpec(GCM_TAG_BITS, localIv));
            localCipher.updateAAD(canonicalAad(contentId, revision, installId).getBytes(StandardCharsets.UTF_8));
            byte[] localEncrypted = localCipher.doFinal(plaintextBytes);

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
            if (!temporary.renameTo(target)) throw new IllegalStateException("record_commit_failed");
            java.util.Arrays.fill(rawContentKey, (byte) 0);
            java.util.Arrays.fill(plaintextBytes, (byte) 0);
            JSObject result = new JSObject();
            result.put("stored", true);
            result.put("contentId", contentId);
            result.put("revision", revision);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("encrypted_bundle_import_failed", error);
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
            JSObject result = new JSObject();
            result.put("cleared", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("offline_vault_clear_failed", error);
        }
    }
}
