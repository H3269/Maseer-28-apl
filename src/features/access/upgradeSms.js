const GSM7_BASIC = new Set(Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"));
const GSM7_EXTENSION = new Set(Array.from("^{}\\\\[~]|€"));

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

export function buildUpgradeSmsBody({
  installationId,
  contentAgreementPublicKey,
  amount,
  paidAt,
  payerCardLast4,
  trackingCode = '',
} = {}) {
  if (!/^[a-f0-9]{64}$/i.test(String(installationId || ''))) return '';
  if (!/^[A-Za-z0-9_-]{44}$/.test(String(contentAgreementPublicKey || ''))) return '';
  const amountDigits = asciiDigits(amount).replace(/\\D/g, '');
  const dateDigits = asciiDigits(paidAt).replace(/\\D/g, '');
  const cardDigits = asciiDigits(payerCardLast4).replace(/\\D/g, '');
  if (!/^\\d{7}$/.test(amountDigits) || !/^\\d{12}$/.test(dateDigits) || !/^\\d{4}$/.test(cardDigits)) return '';
  const tracking = String(trackingCode).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  const message = ['P28R1', installationId.toLowerCase(), contentAgreementPublicKey, amountDigits, dateDigits, cardDigits, tracking].join(':');
  if (countSmsSegments(message) > 2) throw new RangeError('upgrade_sms_exceeds_two_parts');
  return message;
}
