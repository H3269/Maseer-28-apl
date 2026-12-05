const GSM7_BASIC = new Set(Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"));
const GSM7_EXTENSION = new Set(Array.from("^{}\\[~]|€"));

export function countSmsSegments(text) {
  const value = String(text ?? '');
  let septets = 0;
  let gsm7 = true;
  for (const character of value) {
    if (GSM7_BASIC.has(character)) septets += 1;
    else if (GSM7_EXTENSION.has(character)) septets += 2;
    else { gsm7 = false; break; }
  }
  if (gsm7) return septets <= 160 ? 1 : Math.ceil(septets / 153);
  const utf16Units = value.length;
  return utf16Units <= 70 ? 1 : Math.ceil(utf16Units / 67);
}

function asciiDigits(value) {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, (digit) => {
    const persian = '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit);
    return String(persian >= 0 ? persian : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
  });
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Encodes the complete 256-bit installation digest as unpadded Base64URL.
 * This is a lossless representation change (43 chars instead of 64 hex chars),
 * not truncation or weakening of the installation identity.
 */
export function compactInstallationIdForSms(installationId) {
  const value = String(installationId || '');
  if (!/^[a-f0-9]{64}$/i.test(value)) return '';
  const bytes = new Uint8Array(32);
  for (let index = 0; index < 32; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytesToBase64Url(bytes);
}

export function buildUpgradeSmsBody({
  installationId,
  contentAgreementPublicKey,
  amount,
  paidAt,
  payerCardLast4,
  trackingCode = '',
} = {}) {
  const compactInstallationId = compactInstallationIdForSms(installationId);
  if (!compactInstallationId) return '';
  if (!/^[A-Za-z0-9_-]{44}$/.test(String(contentAgreementPublicKey || ''))) return '';
  const amountDigits = asciiDigits(amount).replace(/\D/g, '');
  const dateDigits = asciiDigits(paidAt).replace(/\D/g, '');
  const cardDigits = asciiDigits(payerCardLast4).replace(/\D/g, '');
  if (!/^\d{7}$/.test(amountDigits) || !/^\d{12}$/.test(dateDigits) || !/^\d{4}$/.test(cardDigits)) return '';
  const tracking = asciiDigits(trackingCode).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  // P28R2 declares the lossless Base64URL installation-ID representation.
  // The message contains public data only; no private key is ever serialized.
  const message = ['P28R2', compactInstallationId, contentAgreementPublicKey, amountDigits, dateDigits, cardDigits, tracking].join(':');
  if (countSmsSegments(message) > 1) throw new RangeError('upgrade_sms_exceeds_one_gsm7_part');
  return message;
}
