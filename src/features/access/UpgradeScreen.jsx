import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  accessStateReady,
  activateAccessCode,
  refreshAccessState,
  getAccessSnapshot,
  getStoredActivationCode,
  subscribeAccessState,
} from './accessService.js';
import { buildUpgradeSmsBody } from './upgradeSms.js';
import { inspectPremiumCatalogOfflineReadiness, syncPremiumCatalogOffline } from '../content/contentApi.js';
import { normalizeActivationCodeInput } from './activationCode.js';
import AppIcon from '../../shared/components/AppIcon.jsx';
const asciiDigits=v=>String(v??'').replace(/[۰-۹٠-٩]/g,d=>{const i='۰۱۲۳۴۵۶۷۸۹'.indexOf(d);return String(i>=0?i:'٠١٢٣٤٥٦٧٨٩'.indexOf(d));});
const persianDigits=v=>String(v??'').replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[+d]);
function formatPaymentDateTime(v){const d=asciiDigits(v).replace(/\D/g,'').slice(0,12);let o=d.slice(0,4);if(d.length>4)o+='/'+d.slice(4,6);if(d.length>6)o+='/'+d.slice(6,8);if(d.length>8)o+=' - '+d.slice(8,10);if(d.length>10)o+=':'+d.slice(10,12);return persianDigits(o);}
function validPaymentDateTime(v){const m=asciiDigits(v).match(/^(\d{4})\/(\d{2})\/(\d{2}) - (\d{2}):(\d{2})$/);if(!m)return false;const[,ys,ms,ds,hs,ns]=m,y=+ys,mo=+ms,d=+ds,h=+hs,n=+ns;if(y<1300||y>1500||mo<1||mo>12||h>23||n>59)return false;const leap=[1,5,9,13,17,22,26,30].includes(y%33);return d>=1&&d<=(mo<=6?31:mo<=11?30:leap?30:29);}


// Approved Android-specific upgrade form refinements are kept isolated here.
const SUPPORT_PHONE = '09190889062';
const UPGRADE_PRICE = '۳۰۰۰۰۰۰';
const UPGRADE_PRICE_LABEL = '۳٬۰۰۰٬۰۰۰ تومان';

const ERROR_MESSAGES = {
  activation_not_configured: 'فعالسازی هنوز برای این نسخه پیکربندی نشده است.',
  activation_requires_update: 'این کد مربوط به سازوکار قبلی است. برای فعال‌سازی کامل آفلاین، درخواست ارتقا را با شناسه نصب و کلید عمومی جدید دوباره برای پشتیبانی بفرست تا کد جدید صادر شود.',
  crypto_unavailable: 'این دستگاه امکان بررسی امن کد را ندارد. نسخه WebView باید به‌روزرسانی شود.',
  invalid_code: 'کد واردشده معتبر نیست.',
  invalid_code_format: 'ساختار کد صحیح نیست.',
  invalid_signature: 'امضای کد معتبر نیست؛ کد را از پشتیبانی برنامه دریافت کنید.',
  wrong_target: 'این کد برای شناسه نصب دیگری صادر شده است.',
  code_expired: 'اعتبار زمانی کد به پایان رسیده است.',
  invalid_issued_at: 'زمان صدور کد معتبر نیست.',
  invalid_expiry: 'تاریخ انقضای کد معتبر نیست.',
  invalid_public_key: 'کلید عمومی برنامه معتبر نیست.',
  missing_target_id: 'شناسه نصب در دسترس نیست.',
  wrong_product_or_entitlement: 'این کد برای محصول یا سطح دسترسی دیگری صادر شده است.',
  activation_storage_failed: 'ذخیره امن کد انجام نشد. فضای ذخیره‌سازی دستگاه را بررسی کنید.',
  installation_identity_unavailable: 'ارتباط با بخش امن اندروید برقرار نشد؛ شناسه نصب در دسترس نیست. دوباره تلاش کن.',
  android_keystore_plugin_unavailable: 'بخش بومی ساخت شناسه نصب در این نسخه بارگذاری نشده است. این خطای برنامه است و با خالی‌کردن حافظه حل نمی‌شود.',
  android_installation_identity_invalid: 'اطلاعات دریافتی از بخش امن اندروید ناقص یا نامعتبر است؛ ساخت شناسه نصب کامل نشد.',
  android_installation_identity_timeout: 'بخش امن اندروید در زمان مقرر پاسخ نداد. ساخت شناسه نصب متوقف شد؛ دوباره تلاش کن.',
};

export default function UpgradeScreen({ onBack, onOfflineReady = null, notice = '' }) {
  const [access, setAccess] = useState(getAccessSnapshot);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('در حال بررسی وضعیت دسترسی…');
  const [busy, setBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const [step, setStep] = useState(1);
  const [stepPhase, setStepPhase] = useState('idle');
  const [pendingStep, setPendingStep] = useState(null);
  const autoSyncStartedRef = useRef(false);
  const changeStep = (next) => {
    if (next === step || stepPhase === 'exit' || stepPhase === 'enter') return;
    setPendingStep(next);
    setStepPhase('exit');
  };
  const handleStepAnimationEnd = (event) => {
    if (event.target !== event.currentTarget) return;
    if (stepPhase === 'exit' && pendingStep !== null) {
      setStep(pendingStep);
      setPendingStep(null);
      setStepPhase('enter');
    } else if (stepPhase === 'enter') {
      setStepPhase('idle');
    }
  };
  const [paidAt, setPaidAt] = useState('');
  useEffect(() => {
    if (stepPhase !== 'enter') return;
    const frame = requestAnimationFrame(() => {
      document.querySelector('.accessUpgradeStepPanel')?.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
    return () => cancelAnimationFrame(frame);
  }, [step, stepPhase]);

  const [payerCardLast4, setPayerCardLast4] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [identityRetryBusy, setIdentityRetryBusy] = useState(false);
  const isAndroidNative = globalThis.Capacitor?.isNativePlatform?.() === true;

  useEffect(() => {
    const unsubscribe = subscribeAccessState(setAccess);
    accessStateReady.then(setAccess);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (access.status === 'verified') {
      setMessage('کد معتبر است؛ بسته رمزنگاری‌شده محتوای کامل داخل برنامه قرار دارد و اکنون روی همین گوشی آماده‌سازی می‌شود.');
    } else if (access.status === 'unverified') {
      setMessage(ERROR_MESSAGES[access.reason] || 'کد ذخیره شده اما هنوز قابل بررسی نیست.');
    } else if (access.status === 'free') {
      setMessage(access.reason
        ? (ERROR_MESSAGES[access.reason] || 'کد قبلی معتبر نبود؛ برای فعال‌سازی دوباره با پشتیبانی تماس بگیر.')
        : 'هنوز کد دسترسی کامل روی این نصب فعال نشده است.');
    } else if (access.status === 'error') {
      setMessage(ERROR_MESSAGES[access.reason] || 'شناسه نصب ساخته یا ذخیره نشد؛ امکان ادامه درخواست ارتقا وجود ندارد.');
    }
  }, [access]);

  const deviceAgreementPublicKey = access.contentAgreementPublicKey || '';

  const retryInstallationIdentity = async () => {
    if (identityRetryBusy) return;
    setIdentityRetryBusy(true);
    try {
      await refreshAccessState();
    } finally {
      setIdentityRetryBusy(false);
    }
  };

  const smsBody = useMemo(() => buildUpgradeSmsBody({
    installationId: access.installationId,
    contentAgreementPublicKey: deviceAgreementPublicKey,
    amount: UPGRADE_PRICE,
    paidAt,
    payerCardLast4,
    trackingCode,
  }), [access.installationId, deviceAgreementPublicKey, paidAt, payerCardLast4, trackingCode]);

  const smsHref = `sms:${SUPPORT_PHONE}?body=${encodeURIComponent(smsBody)}`;
  const paymentDetailsReady = Boolean(access.installationId && smsBody && (!isAndroidNative || deviceAgreementPublicKey) && validPaymentDateTime(paidAt) && /^\d{4}$/.test(asciiDigits(payerCardLast4)));

  const activate = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    try {
      const result = await activateAccessCode(code);
      if (!result.valid) {
        setMessage(ERROR_MESSAGES[result.reason] || 'کد قابل تأیید نیست.');
        return;
      }
      setMessage('کد معتبر است؛ دسترسی کامل به همه امکانات همین حالا فعال شد. مجوز دسترسی کامل تأیید شد و همه ۳۴ موضوع با هر ۲۸ روز، متن کامل هر پنج کتاب و دستیارهای راهنمای مسیر ۲۸ و کتابخانه از بسته همراه برنامه قابل بازیابی‌اند؛ آماده‌سازی ذخیره آفلاین همه محتوا در پس‌زمینه ادامه دارد.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const syncOfflineContent = async ({ force = false } = {}) => {
    const currentAccess = getAccessSnapshot();
    if (syncBusy || currentAccess.status !== 'verified') return;
    setSyncBusy(true);
    setSyncProgress({ completed: 0, total: 39, label: 'آماده‌سازی دریافت محتوا', failed: 0 });
    setMessage('دسترسی کامل فعال است. در حال آماده‌سازی آفلاین ۳۴ موضوع و پنج کتاب در پس‌زمینه؛ استفاده از برنامه در این مدت آزاد است.');
    let offlineReady = false;
    try {
      const result = await syncPremiumCatalogOffline({
        force,
        credentials: {
          installationId: currentAccess.installationId,
          activationCode: getStoredActivationCode(),
        },
        onProgress: setSyncProgress,
      });
      setSyncProgress({ completed: result.completed, total: result.total, label: 'تکمیل شد', failed: 0 });
      const readiness = await inspectPremiumCatalogOfflineReadiness();
      if (!readiness.ready) {
        const firstFailure = readiness.failures?.[0]?.reason || readiness.reason || 'offline_readback_verification_failed';
        throw new Error('offline_catalog_readback_failed:' + firstFailure);
      }
      window.dispatchEvent(new Event('path28-offline-catalog-ready'));
      setMessage('دسترسی آفلاین فعال است. تمام ۳۴ موضوع و پنج کتاب از مخزن امن همین گوشی بازیابی و بررسی شدند.');
      offlineReady = true;
    } catch (error) {
      const failed = Array.isArray(error?.failures) ? error.failures : [];
      setSyncProgress((previous) => ({ completed: previous?.completed || 0, total: 39, label: 'ذخیره آفلاین کامل نشد', failed: failed.length || 1 }));
      const reason = String(error?.message || error?.code || 'offline_sync_failed').slice(0, 180);
      const firstFailures = failed.slice(0, 3).map((item) => String(item?.reason || 'sync_failed')).join(' | ');
      const diagnostic = firstFailures || reason;
      const keyMismatch = reason.includes('paid_content_key_mismatch');
      setMessage(keyMismatch
        ? 'کد فعال‌سازی معتبر است، اما کلید محتوای آن با بستهٔ رمزنگاری‌شدهٔ همین نسخهٔ برنامه مطابقت ندارد. هیچ‌یک از ۳۹ رکورد وارد نشد. باید APK با همان کلید محتوایی که کد با آن صادر شده ساخته و نصب شود.'
        : failed.length
          ? 'ذخیره سراسری آفلاین ' + failed.length + ' مورد کامل نشد. مجوز دسترسی کامل تأیید شده است، اما آماده‌بودن همه محتوا در مخزن امن گوشی هنوز تأیید نشده؛ نمونه خطاهای فنی: ' + diagnostic + '. پس از رفع علت دوباره تلاش کن.'
          : 'ذخیره آفلاین کامل نشد. علت فنی ثبت‌شده: ' + reason + '.');
    } finally {
      setSyncBusy(false);
      if (offlineReady) onOfflineReady?.();
    }
  };

  useEffect(() => {
    if (!isAndroidNative || access.status !== 'verified' || autoSyncStartedRef.current) return;
    autoSyncStartedRef.current = true;
    void inspectPremiumCatalogOfflineReadiness().then((readiness) => {
      if (readiness.ready) {
        setSyncProgress({ completed: readiness.total, total: readiness.total, label: 'تأیید کامل مخزن آفلاین', failed: 0 });
        setMessage('دسترسی آفلاین فعال است. تمام محتوای خریداری‌شده از مخزن امن همین گوشی بازیابی و بررسی شد.');
        onOfflineReady?.();
        return;
      }
      return syncOfflineContent({ force: true });
    }).catch((error) => {
      setMessage('بررسی مخزن آفلاین کامل نشد: ' + String(error?.message || 'offline_readiness_check_failed'));
    });
  }, [access.status, access.installationId, isAndroidNative, onOfflineReady]);

  return (
    <main className="card accessUpgradeCard" aria-labelledby="accessUpgradeTitle">
      <header className="globalAssistantDialogTop accessUpgradeHeader">
        <h2 id="accessUpgradeTitle">ارتقای دسترسی مسیر ۲۸</h2>
        <button type="button" className="iconButton accessUpgradeClose" onClick={onBack} aria-label="خروج از صفحه ارتقای محصول" title="خروج">
          <AppIcon name="x" size={18} />
        </button>
      </header>
      {notice && <p className="accessStatus" role="status">{notice}</p>}

      {step === 1 && (
        <section key={step} className={`accessUpgradeStepPanel ${stepPhase === 'exit' ? 'is-exiting' : stepPhase === 'enter' ? 'is-entering' : ''}`} onAnimationEnd={handleStepAnimationEnd} aria-label="امکانات نسخه کامل مسیر ۲۸">
          <ul>
            <li>دسترسی به برنامه‌های ۲۸ روزه در ۳۴ موضوع تخصصی.</li>
            <li>تمرین‌ها و اقدام‌های اختصاصی روزانه برای هر موضوع.</li>
            <li>دستیار راهنمای سؤال‌محور مسیر ۲۸ برای همه روزهای ۳۴ موضوع، همراه با دستیار راهنمای کتابخانه برای پرسش از متن کامل کتاب‌ها.</li>
            <li>متن کامل هر پنج کتاب اختصاصی مسیر ۲۸ در کتابخوان و دستیار راهنمای کتابخانه.</li>
            <li>ثبت تجربه‌ها، پیگیری پیشرفت، ارزیابی آغاز و پایان و آرشیو مسیرهای قبلی.</li>
            <li>امکان ذخیره رمزنگاری‌شده محتوا روی همین گوشی برای استفاده آفلاین، پس از فعال‌سازی و دریافت کامل محتوا.</li>
          </ul>
          <p className="muted">دستیار مسیر ۲۸ ابزار راهنماست و جایگزین روان‌شناس، روان‌پزشک یا خدمات تخصصی درمانی نیست.</p>
          <p><strong>هزینه ارتقا: {UPGRADE_PRICE_LABEL}</strong></p>
          <p>کد فعال سازی بدون تاریخ انقضا صادر می‌شود؛ بنابراین دسترسی روی همین گوشی دائمی است. قابلیت استفاده بدون اینترنت از اپلیکیشن بعد از ارتقا فعال می‌گردد.</p>
          <button type="button" className="primary" onClick={() => changeStep(2)}><AppIcon name="arrow" size={17} className="buttonIcon" /> ارتقای مسیر ۲۸</button>
        </section>
      )}

      {step === 2 && (
        <section key={step} className={`accessUpgradeStepPanel ${stepPhase === 'exit' ? 'is-exiting' : stepPhase === 'enter' ? 'is-entering' : ''}`} onAnimationEnd={handleStepAnimationEnd} aria-label="اطلاعات پرداخت و ثبت درخواست">
          <p>مبلغ ارتقا را به حساب زیر واریز کن. پس از پرداخت، اطلاعات تراکنش را با پیامک برای پشتیبانی بفرست. پشتیبانی پرداخت را با گردش حساب بررسی می‌کند و در صورت تأیید، کد فعال‌سازی همین گوشی را می‌فرستد.</p>
          <section className="accessInstallation" aria-label="اطلاعات حساب مقصد">
            <strong>مبلغ قابل پرداخت: {UPGRADE_PRICE_LABEL}</strong>
            <p>شماره کارت</p>
            <code dir="ltr">۶۲۱۹ ۸۶۱۰ ۹۰۵۲ ۰۱۳۰</code>
            <p>شماره شبا</p>
            <code dir="ltr">IR۱۱۰۵۶۰۲۱۳۷۸۰۰۰۵۱۹۳۵۰۴۰۰۱</code>
            <p>به نام: حسن عابدی برنجستانکی</p>
          </section>

          <label htmlFor="upgradePaidAt">تاریخ و ساعت واریز</label>
          <input id="upgradePaidAt" type="text" inputMode="numeric" value={paidAt} onChange={(event) => setPaidAt(formatPaymentDateTime(event.target.value))} placeholder="۱۴۰۵/۰۹/۱۱ - ۱۴:۳۰" autoComplete="off" maxLength={18} dir="ltr" />
          <label htmlFor="upgradePayerCard">چهار رقم آخر کارت مبدأ</label>
          <input id="upgradePayerCard" type="text" inputMode="numeric" maxLength={4} value={payerCardLast4} onChange={(event) => setPayerCardLast4(persianDigits(asciiDigits(event.target.value).replace(/\D/g, '').slice(0, 4)))} placeholder="مثلاً ۱۲۳۴" dir="ltr" autoComplete="off" />
          <p className="muted">برای امنیت، شماره کامل کارت، رمز، CVV2 یا رمز یک‌بارمصرف را پیامک نکن.</p>
          <label htmlFor="upgradeTrackingCode">شماره پیگیری یا شناسه تراکنش (در صورت وجود)</label>
          <input id="upgradeTrackingCode" type="text" value={trackingCode} onChange={(event) => setTrackingCode(persianDigits(asciiDigits(event.target.value).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24)))} placeholder="شماره پیگیری درج‌شده در رسید بانکی" autoComplete="off" maxLength={24} />
          <a className={`primary accessUpgradeSms${paymentDetailsReady ? '' : ' is-disabled'}`} href={paymentDetailsReady ? smsHref : undefined} aria-disabled={!paymentDetailsReady} onClick={(event) => { if (!paymentDetailsReady) event.preventDefault(); }}>
            <span className="accessUpgradeSmsIcon"><AppIcon name="message" size={17} className="buttonIcon" /></span><span className="accessUpgradeSmsDivider" aria-hidden="true" /><span>ارسال پیامک درخواست ارتقا</span>
          </a>
          <p className="muted">با زدن این گزینه فقط برنامه پیامک و متن آماده باز می‌شود؛ ارسال پیامک با تأیید خودت انجام می‌شود. پیامک به‌تنهایی تأیید پرداخت نیست.</p>
          <section className="accessInstallation" aria-label="شناسه نصب این گوشی">
            <strong>شناسه نصب این گوشی</strong>
            <code dir="ltr">{access.installationId || (access.status === 'error' ? 'شناسه نصب در دسترس نیست' : 'در حال دریافت شناسه نصب…')}</code>
            {access.status === 'error' && (
              <>
                <p className="accessStatus" role="alert">{ERROR_MESSAGES[access.reason] || (access.reason?.startsWith('android_installation_identity_') ? 'خطای داخلی در مرحله ' + access.reason.replace('android_installation_identity_', '').replace(/_/g, ' ') + ' رخ داد. این کد برای عیب‌یابی ثبت شده است.' : 'شناسه نصب ساخته یا ذخیره نشده است. امکان ادامه درخواست ارتقا وجود ندارد.')}</p>
                <button type="button" className="secondary" onClick={retryInstallationIdentity} disabled={identityRetryBusy}>
                  {identityRetryBusy ? 'در حال تلاش دوباره…' : 'تلاش دوباره برای ساخت شناسه نصب'}
                </button>
              </>
            )}
          </section>
          <button type="button" className="primary" onClick={() => changeStep(3)}><AppIcon name="arrow" size={17} className="buttonIcon" /> رفتن به مرحله فعال‌سازی</button>
          <button type="button" className="secondary" onClick={() => changeStep(1)}><AppIcon name="chevronLeft" size={17} className="buttonIcon" /> بازگشت به مرحله قبل</button>
        </section>
      )}

      {step === 3 && (
        <section key={step} className={`accessUpgradeStepPanel ${stepPhase === 'exit' ? 'is-exiting' : stepPhase === 'enter' ? 'is-entering' : ''}`} onAnimationEnd={handleStepAnimationEnd} aria-label="فعال‌سازی دسترسی">
          <p>پس از آنکه پشتیبانی پرداخت را بررسی کرد، کد فعال‌سازی مخصوص همین گوشی را برایت می‌فرستد. کد را در کادر زیر وارد کن.</p>
          <label htmlFor="accessActivationCode">کد فعال‌سازی</label>
          <textarea id="accessActivationCode" value={code} onChange={(event) => setCode(normalizeActivationCodeInput(event.target.value))} rows={3} dir="ltr" autoComplete="off" spellCheck="false" placeholder="p28a3.…" />
          <button type="button" className="primary" onClick={activate} disabled={!access.installationId || !code.trim() || busy}><AppIcon name="checkCircle" size={17} className="buttonIcon" /> {busy ? 'در حال بررسی…' : 'تأیید و فعال‌سازی کد'}</button>
          <button type="button" className="secondary" onClick={() => changeStep(2)}><AppIcon name="chevronLeft" size={17} className="buttonIcon" /> بازگشت به اطلاعات پرداخت</button>
        </section>
      )}

      <p className="accessStatus" role="status" aria-live="polite">{message}</p>

      {access.status === 'verified' && isAndroidNative && (
        <section className="accessInstallation" aria-label="وضعیت ذخیره آفلاین محتوای خریداری‌شده">
          <strong>فعال‌سازی آفلاین محتوای کامل</strong>
          <p>پس از تأیید کد، دسترسی کامل فوراً فعال می‌شود. بسته رمزنگاری‌شده ۳۴ موضوع و پنج کتاب که همراه برنامه نصب شده است، بدون مسدودکردن استفاده از برنامه در پس‌زمینه روی همین گوشی رمزگشایی و ذخیره می‌شود. اگر برنامه بسته شود، آماده‌سازی در اجرای بعدی ادامه می‌یابد؛ برای این مرحله به اینترنت یا سرور مستقل نیاز نیست.</p>
          {syncBusy && syncProgress && (
            <p className="accessStatus" role="status" aria-live="polite">
              {syncProgress.label}: {syncProgress.completed} از {syncProgress.total}
              {syncProgress.failed ? '؛ ناموفق: ' + syncProgress.failed : ''}
            </p>
          )}
          {syncProgress?.failed > 0 && (
            <button type="button" className="primary" onClick={() => syncOfflineContent({ force: true })} disabled={syncBusy}>
              <AppIcon name="refresh" size={17} className="buttonIcon" /> {syncBusy ? 'در حال تلاش دوباره…' : 'تلاش دوباره برای تکمیل ذخیره آفلاین'}
            </button>
          )}
        </section>
      )}

      {access.status === 'verified' && access.entitlement?.expiresAt && <p>اعتبار تا: {new Date(access.entitlement.expiresAt).toLocaleDateString('fa-IR')}</p>}
      <p className="muted">کد به شناسه همین نصب متصل است. تغییر دستگاه یا پاک‌کردن داده‌های برنامه ممکن است به دریافت کد تازه نیاز داشته باشد.</p>
    </main>
  );
}
