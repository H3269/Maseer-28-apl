import React, { useEffect, useState } from 'react';
import {
  accessStateReady,
  activateAccessCode,
  getAccessSnapshot,
  getStoredActivationCode,
  subscribeAccessState,
} from './accessService.js';
import { syncPremiumCatalogOffline } from '../content/contentApi.js';
import { buttonLabel } from '../../shared/buttonLabel.jsx';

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
  activation_storage_failed: 'ذخیره امن کد انجام نشد. فضای ذخیره‌سازی دستگاه را بررسی کنید.',
};

export default function UpgradeScreen({ onBack, notice = '' }) {
  const [access, setAccess] = useState(getAccessSnapshot);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('در حال بررسی وضعیت دسترسی…');
  const [busy, setBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const isAndroidNative = globalThis.Capacitor?.isNativePlatform?.() === true;

  useEffect(() => {
    const unsubscribe = subscribeAccessState(setAccess);
    accessStateReady.then(setAccess);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (access.status === 'verified') {
      setMessage('کد از نظر امضا و شناسه نصب معتبر است؛ دریافت محتوای کامل به سرویس آنلاین نیاز دارد و این تأیید به معنی فعال‌شدن محتوای پولی آفلاین نیست.');
    } else if (access.status === 'unverified') {
      setMessage(ERROR_MESSAGES[access.reason] || 'کد ذخیره شده اما هنوز قابل بررسی نیست.');
    } else if (access.status === 'free') {
      setMessage(access.reason
        ? (ERROR_MESSAGES[access.reason] || 'کد قبلی معتبر نبود؛ برای فعال‌سازی دوباره کد تازه بگیرید.')
        : 'هنوز کد دسترسی کامل روی این نصب فعال نشده است.');
    } else if (access.status === 'error') {
      setMessage('شناسه نصب ساخته یا ذخیره نشد. فضای ذخیره‌سازی دستگاه را بررسی کنید.');
    }
  }, [access]);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(access.installationId);
      setMessage('شناسه نصب کپی شد. آن را برای مالک برنامه بفرستید.');
    } catch {
      setMessage('کپی خودکار ممکن نشد؛ شناسه را با نگه‌داشتن متن انتخاب و کپی کنید.');
    }
  };

  const activate = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    try {
      const result = await activateAccessCode(code);
      if (!result.valid) {
        setMessage(ERROR_MESSAGES[result.reason] || 'کد قابل تأیید نیست.');
        return;
      }
      setMessage('کد از نظر امضا و شناسه نصب معتبر است و ذخیره شد؛ دریافت و استفاده از محتوای کامل به پیکربندی و دسترس‌بودن سرویس آنلاین نیاز دارد. این تأیید به‌تنهایی به معنی آماده‌بودن استفاده آفلاین از محتوای پولی نیست.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };


  const syncOfflineContent = async () => {
    if (syncBusy || access.status !== 'verified') return;
    setSyncBusy(true);
    setSyncProgress({ completed: 0, total: 39, label: 'آماده‌سازی دریافت محتوا', failed: 0 });
    setMessage('در حال دریافت و ذخیره رمز‌شده محتوای کامل ۳۴ موضوع و پنج کتاب… برنامه را تا پایان دریافت نبند.');
    try {
      const result = await syncPremiumCatalogOffline({
        credentials: {
          installationId: access.installationId,
          activationCode: getStoredActivationCode(),
        },
        onProgress: setSyncProgress,
      });
      setSyncProgress({ completed: result.completed, total: result.total, label: 'تکمیل شد', failed: 0 });
      setMessage('تمام محتوای ۳۴ موضوع و پنج کتاب روی همین دستگاه به‌صورت رمز‌شده ذخیره شد و برای استفاده آفلاین آماده است.');
    } catch (error) {
      const failed = Array.isArray(error?.failures) ? error.failures : [];
      setMessage(failed.length
        ? `دریافت کامل نشد؛ ${failed.length} مورد ذخیره نشد. اتصال را بررسی کن و دوباره تلاش کن.`
        : 'ذخیره آفلاین کامل نشد. اتصال اینترنت و فضای خالی دستگاه را بررسی کن و دوباره تلاش کن.');
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <main className="card accessUpgradeCard" aria-labelledby="accessUpgradeTitle">
      <button type="button" className="secondary" onClick={onBack}>{buttonLabel('بازگشت')}</button>
      <h2 id="accessUpgradeTitle">ارتقای دسترسی مسیر ۲۸</h2>
      {notice && <p className="accessStatus" role="status">{notice}</p>}
      <p>روش درخواست ارتقای دسترسی:</p>
      <ol className="accessUpgradeSteps">
        <li>شناسه نصب را کپی کن و همراه عبارت «درخواست ارتقای مسیر ۲۸» به شماره پشتیبانی پیامک کن.</li>
        <li>پس از بررسی درخواست و تأیید پرداخت، پشتیبانی کد فعال‌سازی مخصوص همین نصب را برایت ارسال می‌کند.</li>
        <li>کد دریافتی را در کادر مربوط به همین صفحه وارد کن تا دسترسی کاملت تأیید و فعال شود.</li>
      </ol>
      <a className="secondary accessUpgradeSms" href="sms:09190889062?body=درخواست%20ارتقای%20دسترسی%20مسیر%202۸">ارسال درخواست ارتقا با پیامک به ۰۹۱۹۰۸۸۹۰۶۲</a>
      <section className="accessInstallation" aria-label="شناسه نصب">
        <strong>شناسه نصب</strong>
        <code dir="ltr">{access.installationId || 'در حال ساخت…'}</code>
        <button type="button" className="secondary" onClick={copyId} disabled={!access.installationId}>کپی شناسه</button>
      </section>
      <label htmlFor="accessActivationCode">کد فعال‌سازی</label>
      <textarea id="accessActivationCode" value={code} onChange={(event) => setCode(event.target.value)} rows={3} dir="ltr" autoComplete="off" spellCheck="false" placeholder="p28a1.…" />
      <button type="button" className="primary" onClick={activate} disabled={!access.installationId || !code.trim() || busy}>{busy ? 'در حال بررسی…' : 'تأیید و فعال‌سازی کد'}</button>
      <p className="accessStatus" role="status" aria-live="polite">{message}</p>

      {access.status === 'verified' && isAndroidNative && (
        <section className="accessInstallation" aria-label="ذخیره آفلاین محتوای خریداری‌شده">
          <strong>استفاده آفلاین دائمی روی همین گوشی</strong>
          <p>برای آماده‌شدن استفاده بدون اینترنت، محتوای کامل ۳۴ موضوع و پنج کتاب را یک‌بار دریافت و رمز‌شده ذخیره کن. این کار ممکن است به اینترنت و فضای خالی نیاز داشته باشد.</p>
          <button type="button" className="primary" onClick={syncOfflineContent} disabled={syncBusy}>
            {syncBusy ? 'در حال ذخیره محتوا…' : 'ذخیره همه محتوا برای استفاده آفلاین'}
          </button>
          {syncProgress && (
            <p className="accessStatus" role="status" aria-live="polite">
              {syncProgress.label}: {syncProgress.completed} از {syncProgress.total}
              {syncProgress.failed ? `؛ ناموفق: ${syncProgress.failed}` : ''}
            </p>
          )}
        </section>
      )}

      {access.status === 'verified' && access.entitlement?.expiresAt && <p>اعتبار تا: {new Date(access.entitlement.expiresAt).toLocaleDateString('fa-IR')}</p>}
      <p className="muted">کد به شناسه همین نصب متصل است. در این نسخه، تغییر دستگاه یا پاک‌کردن داده‌های برنامه ممکن است به دریافت کد تازه نیاز داشته باشد.</p>
    </main>
  );
}
