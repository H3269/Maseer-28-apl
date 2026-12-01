import React, { useEffect, useState } from 'react';
import { getOrCreateInstallationId, verifyActivationCode } from './activationCode.js';

const ACTIVATION_STORAGE_KEY = 'maseer28_signed_activation_v1';
const PUBLIC_KEY = import.meta.env.VITE_ACTIVATION_PUBLIC_KEY || '';

const ERROR_MESSAGES = {
  activation_not_configured: 'فعالسازی هنوز برای این نسخه پیکربندی نشده است.',
  crypto_unavailable: 'این دستگاه امکان بررسی امن کد را ندارد. نسخه WebView باید به‌روزرسانی شود.',
  invalid_code: 'کد واردشده معتبر نیست.',
  invalid_code_format: 'ساختار کد صحیح نیست.',
  invalid_signature: 'امضای کد معتبر نیست؛ کد را از مالک برنامه دریافت کنید.',
  wrong_target: 'این کد برای شناسه نصب دیگری صادر شده است.',
  code_expired: 'اعتبار زمانی این کد به پایان رسیده است.',
  invalid_issued_at: 'زمان صدور کد معتبر نیست.',
  invalid_expiry: 'تاریخ انقضای کد معتبر نیست.',
  invalid_public_key: 'کلید عمومی برنامه معتبر نیست.',
  missing_target_id: 'شناسه نصب در دسترس نیست.',
  wrong_product_or_entitlement: 'این کد برای محصول یا سطح دسترسی دیگری صادر شده است.',
};

export default function UpgradeScreen({ onBack }) {
  const [installationId, setInstallationId] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState({ kind: 'checking', message: 'در حال بررسی وضعیت دسترسی…' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      const id = getOrCreateInstallationId();
      if (!active) return undefined;
      setInstallationId(id);
      const stored = window.localStorage.getItem(ACTIVATION_STORAGE_KEY) || '';
      if (!stored) {
        setStatus({ kind: 'free', message: 'هنوز کد دسترسی کامل روی این نصب فعال نشده است.' });
      } else {
        verifyActivationCode(stored, PUBLIC_KEY, { targetId: id }).then((result) => {
          if (!active) return;
          if (result.valid) setStatus({ kind: 'active', message: 'کد معتبر است و برای این نصب ذخیره شده؛ اتصال نهایی قفل امکانات در مرحله بعد تکمیل می‌شود.', entitlement: result.entitlement });
          else {
            if (!['activation_not_configured', 'crypto_unavailable'].includes(result.reason)) {
              window.localStorage.removeItem(ACTIVATION_STORAGE_KEY);
            }
            setStatus({ kind: 'free', message: ERROR_MESSAGES[result.reason] || 'کد ذخیره‌شده دیگر معتبر نیست؛ برای فعال‌سازی دوباره کد جدید بگیرید.' });
          }
        });
      }
    } catch {
      setStatus({ kind: 'error', message: 'شناسه امن نصب ساخته یا ذخیره نشد. فضای ذخیره‌سازی دستگاه را بررسی کنید.' });
    }
    return () => { active = false; };
  }, []);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(installationId);
      setStatus((current) => ({ ...current, message: 'شناسه نصب کپی شد. آن را برای مالک برنامه بفرستید.' }));
    } catch {
      setStatus((current) => ({ ...current, message: 'کپی خودکار ممکن نشد؛ شناسه را با نگه‌داشتن متن انتخاب و کپی کنید.' }));
    }
  };

  const activate = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    try {
      const result = await verifyActivationCode(code.trim(), PUBLIC_KEY, { targetId: installationId });
      if (!result.valid) {
        setStatus({ kind: 'error', message: ERROR_MESSAGES[result.reason] || 'کد قابل تأیید نیست.' });
        return;
      }
      window.localStorage.setItem(ACTIVATION_STORAGE_KEY, code.trim());
      setStatus({ kind: 'active', message: 'کد با موفقیت تأیید و ذخیره شد. اتصال نهایی امکانات کامل در مرحله بعد انجام می‌شود.', entitlement: result.entitlement });
      setCode('');
    } catch {
      setStatus({ kind: 'error', message: 'بررسی کد انجام نشد. دوباره تلاش کنید.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="card accessUpgradeCard" aria-labelledby="accessUpgradeTitle">
      <button type="button" className="secondary" onClick={onBack}>بازگشت</button>
      <h2 id="accessUpgradeTitle">ارتقای دسترسی مسیر ۲۸</h2>
      <p>برای درخواست ارتقا، شناسه نصب را برای مالک برنامه بفرستید. پس از بررسی پرداخت، کد اختصاصی همین نصب را دریافت می‌کنید. این صفحه فعلاً کد را بررسی و ذخیره می‌کند؛ بازشدن واقعی همه امکانات هنوز در حال تکمیل است.</p>
      <section className="accessInstallation" aria-label="شناسه نصب">
        <strong>شناسه نصب</strong>
        <code dir="ltr">{installationId || 'در حال ساخت…'}</code>
        <button type="button" className="secondary" onClick={copyId} disabled={!installationId}>کپی شناسه</button>
      </section>
      <label htmlFor="accessActivationCode">کد فعال‌سازی</label>
      <textarea id="accessActivationCode" value={code} onChange={(event) => setCode(event.target.value)} rows={3} dir="ltr" autoComplete="off" spellCheck="false" placeholder="p28a1.…" />
      <button type="button" className="primary" onClick={activate} disabled={!installationId || !code.trim() || busy}>{busy ? 'در حال بررسی…' : 'تأیید و فعال‌سازی کد'}</button>
      <p className={status.kind === 'error' ? 'accessStatus error' : 'accessStatus'} role="status" aria-live="polite">{status.message}</p>
      {status.kind === 'active' && status.entitlement?.expiresAt && <p>اعتبار تا: {new Date(status.entitlement.expiresAt).toLocaleDateString('fa-IR')}</p>}
      <p className="muted">کد به شناسه همین نصب متصل است. در این نسخه، تغییر دستگاه یا پاک‌کردن داده‌های برنامه ممکن است به دریافت کد تازه نیاز داشته باشد.</p>
    </main>
  );
}
