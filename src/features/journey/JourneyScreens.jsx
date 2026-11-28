import React, { useEffect, useRef, useState } from 'react';
import SmartSelect from '../../shared/components/SmartSelect.jsx';
import AppIcon from '../../shared/components/AppIcon.jsx';
import { preserveDailyGuidanceSourceIdentity } from '../assistant/dailyGuidanceSourceIdentity.js';
import { buttonLabel } from '../../shared/buttonLabel.jsx';
import { getJourneyProgressCounts } from './progress.js';
import { copyTextToClipboard, fa, formatDate, normalizeDigits } from '../../shared/utils.js';
import { burdenScoreFromAnswers, evaluatePqhtEligibility, getTrustedNowMs, safeText, validDailyAnswer, validName, validPathDuration, validPersianText, validPhone } from './journeyStore.js';
import { exportArchivesZip, triggerBlobDownload } from './archiveExport.js';
import { selectCanonicalDailyRecord, selectDailyContentCategory } from '../content/dailyContentSelector.js';
import { getCanonicalTopicIdForCategory } from './relationshipSafetyGate.js';

export const SCALE_QUESTIONS = [
  'این مشکل در حال حاضر چقدر شدت دارد؟',
  'این مشکل چقدر در زندگی روزمره تو اختلال ایجاد می‌کند؟',
  'چقدر احساس می‌کنی کنترل این مشکل برایت دشوار است؟',
  'چقدر این مشکل باعث اجتناب، تنش یا واکنش ناخواسته می‌شود؟',
  'چقدر می‌خواهی در این ۲۸ روز روی تغییر آن کار کنی؟',
];

export const FINAL_SCALE_QUESTIONS = [
  ...SCALE_QUESTIONS.slice(0, 4),
  'در حال حاضر، تا چه اندازه روی تغییری که انتخاب کرده بودی، پیشرفت داشته‌ای؟',
];

export const GENDER_OPTIONS = [{ value: '', label: 'انتخاب کنید' }, { value: 'زن', label: 'زن' }, { value: 'مرد', label: 'مرد' }, { value: 'ترجیح می‌دهم نگویم', label: 'ترجیح می‌دهم نگویم' }];
export const MEDICAL_OPTIONS = [{ value: '', label: 'انتخاب کنید' }, { value: 'none', label: 'موردی ندارم' }, { value: 'epilepsy', label: 'صرع' }, { value: 'seizure', label: 'سابقه تشنج' }, { value: 'panic', label: 'پانیک' }, { value: 'bipolar', label: 'اختلال دو قطبی' }, { value: 'speech_hearing', label: 'مشکل گفتاری یا شنوایی' }, { value: 'other', label: 'سایر موارد مهم' }];
export const MEDICATION_OPTIONS = [{ value: '', label: 'انتخاب کنید' }, { value: 'no', label: 'خیر' }, { value: 'yes_fixed', label: 'بله، ساعت مصرف مشخص دارد' }, { value: 'yes_flexible', label: 'بله، ساعت مصرف مشخص ندارد' }];
export const RISK_OPTIONS = [{ value: '', label: 'انتخاب کنید' }, { value: 'no', label: 'خیر' }, { value: 'yes', label: 'بله' }, { value: 'unknown', label: 'نمی‌دانم' }];
export const FEEDBACK_OPTIONS = [{ value: '', label: 'انتخاب کنید' }, { value: 'better', label: 'بهتر شدم' }, { value: 'same', label: 'تقریباً مثل قبل' }, { value: 'worse', label: 'بدتر شدم' }, { value: 'hard', label: 'تمرین برایم سخت بود' }];

export function Header({ activeDay = 0 }) {
  const n = Math.max(0, Math.min(28, Number(activeDay) || 0));
  const progress = Math.round((n / 28) * 100);
  const [headerHidden, setHeaderHidden] = useState(false);
  const previousYRef = useRef(0);

  useEffect(() => {
    previousYRef.current = window.scrollY;

    let frameId = 0;
    const handleScroll = () => {
      if (frameId) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = 0;
        const currentY = Math.max(0, window.scrollY);
        const delta = currentY - previousYRef.current;

        // Keep the header visible at the top. Scrolling down hides it;
        // scrolling back up reveals it. Programmatic scrolls use the same path.
        if (currentY < 40) {
          setHeaderHidden(false);
        } else if (delta > 3) {
          setHeaderHidden(true);
        } else if (delta < -3) {
          setHeaderHidden(false);
        }

        previousYRef.current = currentY;
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, []);

  return (
    <header className={`header${headerHidden ? ' header-hidden' : ''}`}>
      <div className="brand">
        <img className="logo" src={`${import.meta.env.BASE_URL}assets/splash-logo.webp`} alt="لوگوی مرکز هیپنوتراپی شفا" />
        <div><div className="subtitle">مرکز هیپنوتراپی شفا</div><h1>مسیر ۲۸ روزه بازسازی ذهن</h1><div className="subtitle">یک قدم کوچک، هر روز</div></div>
      </div>
      <div className="progress"><div className="bar" id="bar" style={{ width: `${progress}%` }} /></div>
      <div className="stats"><span id="progressText">روز {fa(n)} از ۲۸</span><span id="percent">{fa(progress)}٪</span></div>
    </header>
  );
}

export function Home({ onStart, onHow, onAbout }) {
  return <section className="card" id="home"><div className="welcome"><span className="badge">مسیر اختصاصی شما</span><h2>به مسیر ۲۸ روزه بازسازی ذهن خوش آمدید</h2><p className="muted">یک مسیر ساختاریافته برای خودمشاهده، تمرین روزانه و پیگیری تغییرات؛ هر روز فقط یک قدم مشخص.</p><div className="introBox"><b>قبل از شروع</b><br/><span className="muted">ابتدا اطلاعات پرونده و ارزیابی اولیه را ثبت می‌کنی. سپس هر روز یک تمرین و یک اقدام عملی دریافت می‌کنی و نتیجه همان روز را ثبت می‌کنی.</span></div><button className="primary" onClick={onStart}>{buttonLabel('شروع مسیر ۲۸ روزه بازسازی ذهن')}</button><button className="secondary" onClick={onHow}><AppIcon name="info" size={17} /> مسیر ۲۸ روزه چگونه کار می‌کند؟</button><button className="secondary" id="aboutProgramButton" onClick={onAbout}><AppIcon name="bookOpen" size={17} /> درباره برنامه و نکات مهم</button></div></section>;
}
export function HowWorks({ onBack }) {
  return <section className="card guidePage" id="howWorks"><span className="badge">راهنمای مسیر</span><h2>مسیر ۲۸ روزه چگونه کار می‌کند؟</h2><p className="muted">در این برنامه، یک مسیر ۲۸ روزه را طی می‌کنی که با شناخت وضعیت فعلی تو آغاز می‌شود و با بررسی تجربه‌ها و ارزیابی پایانی ادامه پیدا می‌کند.</p><div className="introBox">
    <p><b>۱. ثبت اطلاعات و ارزیابی اولیه</b><br/><span className="muted">در ابتدا اطلاعات موردنیاز را ثبت می‌کنی، موضوع اصلی موردنظر خود را مشخص می‌کنی و به پرسش‌های ارزیابی اولیه پاسخ می‌دهی. این اطلاعات، نقطه شروع مسیر تو را مشخص می‌کنند.</span></p>
    <p><b>۲. دریافت تمرین و اقدام روزانه</b><br/><span className="muted">در هر روز، متناسب با موضوع انتخاب‌شده و مرحله‌ای که در آن قرار داری، یک تمرین و یک اقدام عملی مشخص در اختیار تو قرار می‌گیرد.</span></p>
    <p><b>۳. ثبت تجربه و عملکرد روزانه</b><br/><span className="muted">پس از انجام تمرین، وضعیت و تجربه خود را ثبت می‌کنی. همچنین شدت درگیری با موضوع موردنظر را از صفر تا ده مشخص می‌کنی تا بتوانی وضعیت روزهای مختلف را با یکدیگر مقایسه کنی.</span></p>
    <p><b>۴. دریافت بازخورد</b><br/><span className="muted">بر اساس اطلاعاتی که ثبت می‌کنی، بازخوردی متناسب با وضعیت و مرحله مسیر دریافت می‌کنی. این بازخورد به تو کمک می‌کند تجربه روزانه‌ات را بهتر بررسی کنی و برای ادامه مسیر توجه بیشتری داشته باشی.</span></p>
    <p><b>۵. ادامه مسیر با گام‌های روزانه</b><br/><span className="muted">در طول ۲۸ روز، تمرین‌ها و اقدام‌های روزانه را دنبال می‌کنی. هدف این است که به‌جای تلاش برای تغییرات ناگهانی، هر روز یک گام مشخص و قابل اجرا برداری.</span></p>
    <p><b>۶. ارزیابی پایانی</b><br/><span className="muted">پس از پایان روز بیست‌وهشتم، ارزیابی پایانی را تکمیل می‌کنی تا بتوانی وضعیت ثبت‌شده در پایان مسیر را با اطلاعات و ارزیابی اولیه مقایسه کنی.</span></p>
    <p><b>۷. مشاهده گزارش و پیشنهاد ادامه مسیر</b><br/><span className="muted">پس از تکمیل ارزیابی پایانی، گزارش عملکرد مسیر در اختیارت قرار می‌گیرد. این گزارش، اطلاعات و تجربه‌های ثبت‌شده را جمع‌بندی می‌کند و بر اساس اطلاعات موجود، پیشنهادهایی برای ادامه مسیر ارائه می‌دهد.</span></p>
    <p><b>۸. کتابخانه اختصاصی و آرشیو</b><br/><span className="muted">در طول استفاده از برنامه، به کتابخانه اختصاصی شامل پنج کتاب دسترسی داری. همچنین پس از پایان مسیر، می‌توانی مسیرهای قبلی خود را در بخش آرشیو مشاهده کنی.</span></p>
  </div><p className="guideClosing"><b>به یاد داشته باش:</b> هدف این مسیر، برداشتن گام‌های کوچک و پیوسته است. با آرامش پیش برو و تجربه واقعی خود را ثبت کن.</p><button className="secondary" onClick={onBack}>{buttonLabel('متوجه شدم و بازمی‌گردم')}</button></section>;
}

export function AboutProgram({ onBack }) {
  return <section className="card guidePage" id="aboutProgram"><span className="badge">شناخت برنامه</span><h2>درباره برنامه و نکات مهم</h2>
    <div className="introBox">
    <h3>۱. درباره این برنامه</h3>
    <p>«مسیر ۲۸ روزه بازسازی ذهن» یک برنامه آموزشی و خودیاری است که با هدف افزایش خودآگاهی و کمک به شناخت بهتر افکار، احساسات و الگوهای رفتاری طراحی شده است.</p>
    <p>بسیاری از واکنش‌ها و رفتارهای روزمره ما تحت تأثیر عادت‌ها، برداشت‌ها و الگوهای فکری شکل می‌گیرند؛ الگوهایی که گاهی بدون توجه و آگاهی کافی تکرار می‌شوند.</p>
    <p>توجه به این الگوها و شناخت بهتر آن‌ها می‌تواند فرصتی برای انتخاب‌های آگاهانه‌تر و ایجاد تغییرات تدریجی فراهم کند.</p>
    <p>این برنامه تلاش می‌کند فضایی برای مکث، مشاهده و توجه بیشتر به تجربه‌های فردی ایجاد کند.</p>
    <h3>۲. نگاه واقع‌بینانه به تغییر</h3>
    <p>شناخت بهتر خود و تغییر الگوهای رفتاری، فرایندی تدریجی است و برای همه افراد به یک شکل اتفاق نمی‌افتد.</p>
    <p>ممکن است در طول استفاده از برنامه، متوجه برخی عادت‌ها و واکنش‌های خود شوی، برداشت تازه‌ای از تجربه‌هایت پیدا کنی یا در بعضی موقعیت‌ها آگاهانه‌تر تصمیم بگیری.</p>
    <p>با این حال، نباید انتظار داشته باشی که همه مشکلات در مدت ۲۸ روز برطرف شوند یا نتیجه‌ای یکسان و قطعی برای همه افراد به دست آید.</p>
    <p>تکمیل برنامه به‌تنهایی تضمین‌کننده تغییر پایدار یا رفع مشکلات فردی نیست. ارزش این مسیر در فرصتی است که برای شناخت، تأمل و تمرین فراهم می‌کند.</p>
    <h3>۳. محدودیت‌های برنامه</h3>
    <p>این برنامه ماهیت آموزشی و خودیاری دارد و جایگزین خدمات تخصصی سلامت روان نیست.</p>
    <ul className="guideList"><li>این برنامه ابزار تشخیص اختلالات روان‌شناختی یا بیماری‌های روان‌پزشکی نیست.</li><li>جایگزین ارزیابی، مشاوره یا درمان توسط روان‌شناس، روان‌پزشک یا سایر متخصصان واجد صلاحیت نیست.</li><li>نتیجه یا میزان اثربخشی مشخصی را برای همه افراد تضمین نمی‌کند.</li><li>برای رسیدگی به شرایط بحرانی، خطر فوری یا مشکلاتی که نیازمند مداخله تخصصی هستند طراحی نشده است.</li></ul>
    <p>اگر با مشکلات روان‌شناختی شدید، مداوم یا نگران‌کننده روبه‌رو هستی، مراجعه به متخصص واجد صلاحیت را به تعویق نینداز.</p><p>در شرایط بحرانی یا خطر فوری برای خود یا دیگران، از خدمات فوریت‌های محلی کمک بگیر.</p>
    <h3>۴. نکات ایمنی و مراقبت از خود</h3><p>در استفاده از برنامه، شرایط و ظرفیت روانی خود را در نظر بگیر.</p>
    <ul className="guideList"><li>هیچ تمرینی را با اجبار یا فشار به خود انجام نده.</li><li>اگر انجام تمرینی باعث اضطراب شدید، آشفتگی یا ناراحتی قابل‌توجه شد، آن را متوقف کن.</li><li>لازم نیست برای انجام تمرین‌ها خود را در معرض خاطرات دردناک یا موقعیت‌هایی قرار دهی که احساس ناامنی یا فشار شدید ایجاد می‌کنند.</li><li>اگر احساس کردی انجام یک تمرین در حال حاضر برایت مناسب نیست، می‌توانی آن را متوقف کنی یا به زمان دیگری موکول کنی.</li><li>تجربه‌ها و احساسات خود را بدون قضاوت ثبت کن و از سرزنش خود بپرهیز.</li><li>اگر ناراحتی ادامه پیدا کرد یا شدت گرفت، از متخصص واجد صلاحیت کمک بگیر.</li></ul>
    <p><b>مراقبت از خود و احترام به محدودیت‌های فردی، از هر تمرینی مهم‌تر است.</b></p><h3>سخن پایانی</h3>
    <p>این برنامه فرصتی برای توجه بیشتر به خود و تجربه‌های روزمره است.</p><p>قرار نیست در ۲۸ روز به فرد دیگری تبدیل شوی یا همه مسائل زندگی‌ات را حل کنی. هدف این است که با شناخت و آگاهی بیشتر، امکان انتخاب‌ها و قدم‌های سنجیده‌تر را در زندگی روزمره خود فراهم کنی.</p>
    </div>
    <p className="guideClosing"><b>یک قدم کوچک، هر روز.</b><br/>با آرامش پیش برو و به مسیر خود فرصت بده.</p>
    <button className="secondary" onClick={onBack}>{buttonLabel('متوجه شدم و بازمی‌گردم')}</button>
  </section>;
}
export function ProfileScreen({ initial, editing, onSave, onCancel, onValidation }) {
  const [form, setForm] = useState({ name: '', age: '', gender: '', phone: '', medical: '', medicalNote: '', medication: '', medicationRisk: '' });
  useEffect(() => setForm({ name: initial?.name || '', age: initial?.age || '', gender: initial?.gender || '', phone: initial?.phone || '', medical: initial?.medical || '', medicalNote: initial?.medicalNote || '', medication: initial?.medication || '', medicationRisk: initial?.medicationRisk || '' }), [initial]);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  function submit() {
    const name = form.name.trim(), age = Number(normalizeDigits(form.age)), phone = normalizeDigits(form.phone.trim()), missing = [];
    if (!validName(name)) missing.push('نام و نام خانوادگی');
    if (!Number.isInteger(age) || age < 12 || age > 100) missing.push('سن بین ۱۲ تا ۱۰۰');
    if (!form.gender) missing.push('جنسیت');
    if (!validPhone(phone)) missing.push('شماره موبایل ۱۱ رقمی با ۰۹');
    if (!form.medical) missing.push('بیماری یا وضعیت پزشکی');
    if (form.medical === 'other' && !safeText(form.medicalNote, 1000)) missing.push('توضیح سایر بیماری‌ها/وضعیت‌ها');
    if (!form.medication) missing.push('وضعیت مصرف دارو');
    if (!form.medicationRisk) missing.push('خطر احتمالی داروی ساعت‌دار');
    if (missing.length) return onValidation(missing, 'پروفایل هنوز کامل نشده است');
    onSave({ ...form, name, age, phone, medicalNote: form.medicalNote.trim(), updatedAt: new Date().toISOString() });
  }
  return <section className="card" id="profile"><span className="badge">پروفایل من</span><h2>اطلاعات شخصی و ثابت</h2><p className="muted">اطلاعات شخصی تو برای مسیرهای بعدی ذخیره می‌شود. پس از تکمیل اولیه، هر زمان بخواهی می‌توانی آن را ویرایش کنی.</p><div className="sectionHint"><span>۱</span><div><b>پروفایل مستقل</b><small>اطلاعات شخصی از مسئله‌ای که روی آن کار می‌کنی جدا نگه داشته می‌شود.</small></div></div><label>نام و نام خانوادگی</label><input autoComplete="name" id="pName" maxLength={80} placeholder="نام و نام خانوادگی" value={form.name} onChange={(e) => set('name', e.target.value)} /><label>سن</label><input id="pAge" inputMode="numeric" maxLength={3} pattern="[0-9۰-۹٠-٩]{2,3}" placeholder="مثلاً ۳۸" type="text" value={fa(normalizeDigits(form.age))} onChange={(e) => set('age', e.target.value)} /><label>جنسیت</label><SmartSelect id="pGender" value={form.gender} onChange={(v) => set('gender', v)} options={GENDER_OPTIONS} /><label>شماره تماس</label><input autoComplete="tel" id="pPhone" inputMode="numeric" maxLength={11} placeholder="شماره تماس" value={fa(normalizeDigits(form.phone))} onChange={(e) => set('phone', e.target.value)} /><label>بیماری یا وضعیت پزشکی مهم</label><SmartSelect id="pMedical" value={form.medical} onChange={(v) => set('medical', v)} options={MEDICAL_OPTIONS} /><label>توضیح سایر بیماری‌ها/وضعیت‌های مهم</label><textarea className="small" id="pMedicalNote" maxLength={1000} placeholder="در صورت انتخاب سایر موارد، توضیح کوتاه بنویسید." value={form.medicalNote} onChange={(e) => set('medicalNote', e.target.value)} /><label>داروی منظم مصرف می‌کنم</label><SmartSelect id="pMedication" value={form.medication} onChange={(v) => set('medication', v)} options={MEDICATION_OPTIONS} /><label>اگر داروی ساعت‌دار مصرف نشود، آیا احتمال تشدید بیماری/علائم در طول جلسه ۸ ساعته وجود دارد؟</label><SmartSelect id="pMedicationRisk" value={form.medicationRisk} onChange={(v) => set('medicationRisk', v)} options={RISK_OPTIONS} /><button className="primary" onClick={submit}><AppIcon name="save" size={17} /> {editing ? 'ذخیره تغییرات پروفایل' : 'ذخیره پروفایل و ادامه'}</button>{editing && <button className="secondary" id="profileCancelEdit" onClick={onCancel}>{buttonLabel('بازگشت')}</button>}</section>;
}

export function PathSetupScreen({ initial, problems, onSave, onEditProfile, onValidation }) {
  const [form, setForm] = useState({ problem: '', durationYears: '', durationMonths: '', goal: '' });
  useEffect(() => setForm({
    problem: initial?.problem || '',
    durationYears: initial?.durationConfirmed === true ? String(initial.durationYears) : '',
    durationMonths: initial?.durationConfirmed === true ? String(initial.durationMonths) : '',
    goal: initial?.goal || '',
  }), [initial]);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  function submit() {
    const missing = [];
    if (!form.problem) missing.push('مهم‌ترین مسئله');
    if (!safeText(form.goal, 1000)) missing.push('نتیجه ارزشمند مورد انتظار');
    if (!validPathDuration(form.durationYears, form.durationMonths)) missing.push('مدت درگیری (انتخاب سال و ماه)');
    if (missing.length) return onValidation(missing, 'اطلاعات مسیر هنوز کامل نشده است');
    onSave({ problem: form.problem, durationYears: form.durationYears, durationMonths: form.durationMonths, durationConfirmed: true, goal: form.goal.trim() });
  }
  const years = [{ value: '', label: 'انتخاب کنید' }, ...Array.from({ length: 31 }, (_, i) => ({ value: String(i), label: i === 0 ? 'کمتر از یک سال' : `${fa(i)} سال` }))];
  const months = [{ value: '', label: 'انتخاب کنید' }, ...Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: i === 0 ? 'بدون ماه اضافه' : `${fa(i)} ماه` }))];
  return <section className="card" id="pathSetup"><span className="badge">مسیر جدید · مرحله دوم</span><h2>موضوع این مسیر</h2><p className="muted">پروفایل تو ثابت می‌ماند؛ برای هر مسئله می‌توانی یک مسیر ۲۸ روزه مستقل بسازی.</p><div className="sectionHint"><span>۲</span><div><b>انتخاب مسئله</b><small>این اطلاعات فقط به مسیر فعلی تعلق دارد و در آرشیو همان مسیر ذخیره می‌شود.</small></div></div><label>مهم‌ترین مسئله‌ای که می‌خواهی روی آن کار کنی</label><SmartSelect id="pProblem" value={form.problem} onChange={(v) => set('problem', v)} options={[{ value: '', label: 'انتخاب کنید' }, ...problems.map((p) => ({ value: p, label: p }))]} /><div className="durationGrid"><div><label>مدت درگیری · سال</label><SmartSelect id="pDurationYears" value={String(form.durationYears)} onChange={(v) => set('durationYears', v)} options={years} /></div><div><label>مدت درگیری · ماه</label><SmartSelect id="pDurationMonths" value={String(form.durationMonths)} onChange={(v) => set('durationMonths', v)} options={months} /></div></div><label>از این مسیر چه نتیجه‌ای برای خودت ارزشمند می‌دانی؟</label><textarea className="small" id="pGoal" maxLength={1000} placeholder="در پایان این مسیر دوست دارم..." value={form.goal} onChange={(e) => set('goal', e.target.value)} /><button className="primary" onClick={submit}>{buttonLabel('ادامه به ارزیابی اولیه')}</button><button className="secondary" onClick={onEditProfile}><AppIcon name="edit" size={17} /> مشاهده یا ویرایش پروفایل</button></section>;
}

function AssessmentScale({ prefix, values, setValues }) {
  const selected = values.filter((v) => v !== '' && v != null).length;
  const complete = selected === 5;
  const burden = complete ? burdenScoreFromAnswers(values.slice(0, 4).map(Number)) : null;
  const motivation = complete ? Number(values[4]) : null;
  return <>{SCALE_QUESTIONS.map((question, qIndex) => <div className="scaleQuestion" key={`${prefix}-${qIndex}`}><div className="scaleQuestionTitle"><b>{fa(qIndex + 1)}.</b><span>{question}</span></div><div className="scaleOptions" role="group" aria-label={question}>{[0,1,2,3,4].map((n) => <button type="button" key={n} className={`scaleOption ${Number(values[qIndex]) === n && values[qIndex] !== '' ? 'selected' : ''}`} data-scale={`${prefix}-${qIndex + 1}`} data-value={n} aria-pressed={Number(values[qIndex]) === n && values[qIndex] !== '' ? 'true' : 'false'} onClick={() => setValues(values.map((v, i) => i === qIndex ? n : v))}><AppIcon name={Number(values[qIndex]) === n && values[qIndex] !== '' ? 'checkCircle' : 'circle'} size={14} /> {fa(n)}</button>)}</div><div className="scaleLegend"><span>۰ = اصلاً</span><span>۴ = بسیار زیاد</span></div><input id={`${prefix}Q${qIndex + 1}`} type="hidden" value={values[qIndex]} readOnly data-touched={values[qIndex] === '' ? '0' : '1'} /></div>)}<div className={`assessmentSummary ${complete ? 'complete' : ''}`} id={`${prefix}ScaleSummary`}>{complete ? `ارزیابی کامل است · امتیاز خودگزارشی شدت: ${fa(burden)} از ۱۰ · انگیزه تغییر: ${fa(motivation)} از ۴` : `${fa(selected)} از ۵ پاسخ انتخاب شده`}</div><input id={`${prefix}Score`} type="hidden" value={complete ? burden : 0} readOnly data-touched={complete ? '1' : '0'} /></>;
}

function FinalAssessmentScale({ prefix, values, setValues }) {
  const selected = values.filter((v) => v !== '' && v != null).length;
  const complete = selected === 5;
  const burden = complete ? burdenScoreFromAnswers(values.slice(0, 4).map(Number)) : null;
  const progress = complete ? Number(values[4]) : null;
  return <>{FINAL_SCALE_QUESTIONS.map((question, qIndex) => <div className="scaleQuestion" key={`${prefix}-${qIndex}`}><div className="scaleQuestionTitle"><b>{fa(qIndex + 1)}.</b><span>{question}</span></div><div className="scaleOptions" role="group" aria-label={question}>{[0,1,2,3,4].map((n) => <button type="button" key={n} className={`scaleOption ${Number(values[qIndex]) === n && values[qIndex] !== '' ? 'selected' : ''}`} data-scale={`${prefix}-${qIndex + 1}`} data-value={n} aria-pressed={Number(values[qIndex]) === n && values[qIndex] !== '' ? 'true' : 'false'} onClick={() => setValues(values.map((v, i) => i === qIndex ? n : v))}><AppIcon name={Number(values[qIndex]) === n && values[qIndex] !== '' ? 'checkCircle' : 'circle'} size={14} /> {fa(n)}</button>)}</div><div className="scaleLegend"><span>{qIndex === 4 ? '۰ = هیچ پیشرفتی نداشته‌ام' : '۰ = اصلاً'}</span><span>{qIndex === 4 ? '۴ = پیشرفت بسیار زیادی داشته‌ام' : '۴ = بسیار زیاد'}</span></div><input id={`${prefix}Q${qIndex + 1}`} type="hidden" value={values[qIndex]} readOnly data-touched={values[qIndex] === '' ? '0' : '1'} /></div>)}<div className={`assessmentSummary ${complete ? 'complete' : ''}`} id={`${prefix}ScaleSummary`}>{complete ? `ارزیابی کامل است · امتیاز خودگزارشی شدت: ${fa(burden)} از ۱۰ · میزان پیشرفت: ${fa(progress)} از ۴` : `${fa(selected)} از ۵ پاسخ انتخاب شده`}</div><input id={`${prefix}Score`} type="hidden" value={complete ? burden : 0} readOnly data-touched={complete ? '1' : '0'} /><input id={`${prefix}Progress`} type="hidden" value={complete ? progress : 0} readOnly data-touched={complete ? '1' : '0'} /></>;
}

export function AssessmentScreen({ initial, onSave, onValidation }) {
  const [values, setValues] = useState(() => Array.isArray(initial) && initial.length === 5 ? initial : ['', '', '', '', '']);
  useEffect(() => setValues(Array.isArray(initial) && initial.length === 5 ? initial : ['', '', '', '', '']), [initial]);
  function submit() {
    if (values.some((v) => v === '')) return onValidation(values.map((v, i) => v === '' ? `سؤال ${fa(i + 1)} ارزیابی اولیه` : null).filter(Boolean), 'ارزیابی اولیه هنوز کامل نشده است');
    onSave(values.map(Number));
  }
  return <section className="card assessmentCard" id="assessment"><span className="badge">روز صفر · ارزیابی اولیه</span><h2>نقطه شروع مسیر را ثبت کن</h2><p className="muted">این ۵ سؤال یک خودگزارش‌دهی اختصاصی برای ثبت وضعیت امروزت هستند. پاسخ درست یا غلطی وجود ندارد؛ وضعیتت را از ۰ تا ۴ انتخاب کن تا در پایان مسیر تغییر ادراک‌شده را مرور کنی. این پرسش‌ها ابزار تشخیص یا مقیاس روان‌سنجی اعتبارسنجی‌شده نیستند.</p><div className="assessmentIntro"><span>۰</span><div><b>اصلاً / بسیار کم</b><small>هرچه عدد به ۴ نزدیک‌تر شود، شدت یا میزان تجربه بیشتر است.</small></div><span>۴</span></div><AssessmentScale prefix="a" values={values} setValues={setValues} /><button className="primary heroAction" onClick={submit}>{buttonLabel('ثبت ارزیابی و شروع روز ۱')}</button></section>;
}

export function Dashboard({ journey, userProfile, onCurrent, onBooks, onArchive, onSupport, onChannel }) {
  const p = journey.profileData || {}, u = userProfile || {}, progress = getJourneyProgressCounts(journey), pct = Math.round((progress.completedExercises / 28) * 100);
  return <section className="card" id="dashboard"><div id="profileSummary"><section className="profileOverviewCard" aria-label="خلاصه اطلاعات شخصی و مسیر"><div className="profileOverviewHeading"><span className="profileOverviewAccent" aria-hidden="true" /><div><b>اطلاعات شما در این مسیر</b><small>خلاصه اطلاعات ثبت‌شده و روند همراهی شما</small></div><div className="profileOverviewMark" aria-hidden="true"><AppIcon name="home" size={25} /></div></div><div className="profile"><div className="profileBox"><span>پروفایل</span><b>{u?.name || '-'}</b></div><div className="profileBox"><span>کد مراجع</span><b dir="ltr" lang="en" style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{String(p.code || '-').replace(/[۰-۹٠-٩]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'.indexOf(digit) % 10))}</b></div><div className="profileBox"><span>مسئله این مسیر</span><b>{p.problem || '-'}</b></div><div className="profileBox"><span>مدت درگیری</span><b>{fa(p.durationYears || 0)} سال و {fa(p.durationMonths || 0)} ماه</b></div></div><div className="metric"><div className="metricBox"><strong id="dashProgress">{fa(pct)}٪</strong><span>تمرین‌های انجام‌شده</span></div><div className="metricBox"><strong id="dashDays">{fa(progress.recordedDays)}/۲۸</strong><span>روز ثبت‌شده</span></div></div></section></div><button className="primary heroAction" onClick={onCurrent}>{buttonLabel('ادامه مسیر امروز')}</button><p className="muted dashboardNote">هر روز فقط یک مرحله اصلی داری؛ اگر تمرینی به‌دلیل ملاحظه ایمنی یا نیاز به بازبینی انسانی اجرا نشود، بدون امتیاز ثبت می‌شود.</p></section>;
}

function fillProblem(text, problem) {
  return String(text).replaceAll('«موضوع»', `«${problem || 'موضوع انتخاب‌شده'}»`);
}

function cleanDailyCopy(value, categoryName = '') {
  let text = String(value || '');
  if (categoryName) text = text.replace(/\{\s*(?:cat|category|problem)\s*\}/gi, categoryName);
  // Internal authoring/program labels must never be visible in the daily exercise.
  text = text
    .replace(/نسخه\s+(?:سبک|سبک‌تر|کم‌فشار|کم فشار)(?:\s+و\s+کم‌فشار)?\s+برای\s+[^\s،؛.]+/giu, '')
    .replace(/تمرکز\s+امروز\s*:\s*[^\n؛.]+/giu, '')
    .replace(/اقدام\s+اختصاصی\s+امروز\s*:\s*/giu, '')
    .replace(/روش\s+اختصاصی\s+این\s+مسئله\s*:\s*[^\n]+/giu, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+([،؛.!؟])/g, '$1')
    .replace(/([،؛.!؟])(?=\S)/g, '$1 ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return text;
}

export function splitDayContent(d, problem, previousRecord, history = {}) {
  const categoryName = String(problem || '').trim() || 'موضوع انتخاب‌شده';
  const dayNo = Math.min(28, Math.max(1, Number(d?.day) || 1));
  const rawExercise = String(d?.exercise || '');
  const exerciseSource = rawExercise.split(/\n\s*\n\s*(?:اقدام\s+اختصاصی\s+امروز|روش\s+اختصاصی\s+این\s+مسئله)\s*:/u)[0].trim();
  const historyRecords = Object.entries(history || {}).map(([n, rec]) => ({ day: Number(n), ...rec }))
    .filter((x) => x.day < dayNo && x.feedback).sort((a, b) => a.day - b.day);
  const streak = (predicate) => {
    let count = 0;
    for (let i = historyRecords.length - 1; i >= 0; i -= 1) {
      if (predicate(historyRecords[i])) count += 1; else break;
    }
    return count;
  };
  const difficultStreak = streak((x) => x.feedback === 'worse' || x.feedback === 'hard' || Number(x.score) >= 8);
  const worseningStreak = streak((x) => x.feedback === 'worse' || Number(x.score) >= 8);
  const positiveStreak = streak((x) => x.feedback === 'better' && Number(x.score) < 8);
  const previousDifficult = Boolean(previousRecord && (previousRecord.feedback === 'worse' || previousRecord.feedback === 'hard' || Number(previousRecord.score) >= 8));
  const sustainedImprovement = positiveStreak >= 2;
  let exercise = cleanDailyCopy(exerciseSource, categoryName);
  const contextualAction = (value) => {
    const text = cleanDailyCopy(String(value || ''), categoryName);
    return text && !text.includes(categoryName) ? `برای مسئله «${categoryName}»، ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
  };
  let action = contextualAction(d?.actionText);
  let adaptation = '';
  if (difficultStreak >= 2 || worseningStreak >= 2) {
    exercise = cleanDailyCopy(d.restExerciseText || d.lightExerciseText || exercise, categoryName);
    action = contextualAction(d.restActionText || d.lightActionText || action);
    adaptation = 'در چند روز اخیر انجام تمرین دشوار بوده یا وضعیت سخت‌تر شده است؛ امروز فقط همین گام سبک را انجام بده. لازم نیست وارد موقعیت دشوار شوی. اگر همین گام هم فشار زیادی ایجاد می‌کند، متوقف شو و از حمایت مناسب کمک بگیر.';
  } else if (previousDifficult) {
    exercise = cleanDailyCopy(d.lightExerciseText || exercise, categoryName);
    action = contextualAction(d.lightActionText || action);
    adaptation = 'با توجه به نتیجه روز گذشته، امروز فقط بخش ساده‌تر را انجام بده. لازم نیست موقعیت دشوار را تجربه کنی؛ اگر فشار بیشتر شد، مکث کن یا تمرین را متوقف کن.';
  } else if (sustainedImprovement) {
    // Keep the day-specific exercise unchanged; progression belongs in the
    // dedicated action field so the displayed exercise remains source-faithful.
    action = contextualAction(d.progressActionText || action);
    adaptation = 'بهبود در چند روز اخیر دیده می‌شود؛ گام بعدی کمی متفاوت است، اما انجام آن اختیاری است و باید در محدوده امن و قابل‌تحمل بماند.';
  } else if (previousRecord?.feedback === 'same') {
    adaptation = 'تغییر محسوسی ثبت نشده است؛ امروز فشار را افزایش نده. به‌جای تکرار، یک مانع مشخص را بررسی کن.';
  }
  const title = cleanDailyCopy(String(d?.title || 'موضوع امروز').replace(/\s*[·•-]?\s*روز\s*\d+\s*$/i, '').trim(), categoryName);
  return preserveDailyGuidanceSourceIdentity(d, { exercise, action, title, adaptation });
}

function structuredText(value) {
  return fa(cleanDailyCopy(value)).split(/(?<=[.!؟])\s+/u).map((line) => line.trim()).filter(Boolean);
}

function DailyText({ id, label, value }) {
  const lines = structuredText(value);
  const preview = lines[0] || '';
  const rest = lines.slice(1);
  return <div id={id} className="dailyText"><p className="dailyTextPreview">{preview}</p>{rest.length > 0 && <details className="dailyTextDisclosure"><summary>نمایش ادامه و مراحل ({fa(rest.length)} بخش)</summary><div className="dailyTextFull">{rest.map((line, index) => <p key={index}>{line}</p>)}</div></details>}</div>;
}

export function severityColorForScore(value) {
  const score = Math.min(10, Math.max(0, Number(value) || 0));
  const stops = [
    [0, [79, 159, 109]],
    [2.5, [135, 185, 109]],
    [5, [225, 198, 87]],
    [7.5, [223, 150, 80]],
    [10, [201, 78, 74]],
  ];
  const upperIndex = stops.findIndex(([position]) => position >= score);
  const upper = stops[upperIndex < 0 ? stops.length - 1 : upperIndex];
  const lower = stops[Math.max(0, (upperIndex < 0 ? stops.length : upperIndex) - 1)];
  const ratio = upper[0] === lower[0] ? 0 : (score - lower[0]) / (upper[0] - lower[0]);
  const rgb = lower[1].map((channel, index) => Math.round(channel + (upper[1][index] - channel) * ratio));
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

export function severityValueTextColor(background) {
  const channels = background.match(/[0-9a-f]{2}/gi)?.map((channel) => parseInt(channel, 16)) || [0, 0, 0];
  const luminance = (0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]);
  return luminance > 150 ? '#263b38' : '#ffffff';
}

export function severityText(n) { return n <= 2 ? '۰ تا ۲ = بسیار کم یا تقریباً بدون درگیری' : n <= 4 ? '۳ تا ۴ = خفیف' : n <= 6 ? '۵ تا ۶ = متوسط' : n <= 8 ? '۷ تا ۸ = زیاد' : '۹ تا ۱۰ = بسیار شدید و درگیرکننده'; }

export function adaptiveGuidance(previousRecord, previousAnswer, problem, history = {}) {
  if (!previousRecord) return '';
  const reflection = String(previousAnswer || '').trim();
  const recent = Object.entries(history || {}).map(([day, rec]) => ({ day: Number(day), ...rec }))
    .filter((row) => row.feedback).sort((a, b) => a.day - b.day).slice(-7);
  const countStreak = (predicate) => {
    let count = 0;
    for (let i = recent.length - 1; i >= 0; i -= 1) {
      if (predicate(recent[i])) count += 1; else break;
    }
    return count;
  };
  const difficultStreak = countStreak((row) => row.feedback === 'worse' || row.feedback === 'hard' || Number(row.score) >= 8);
  const worseningStreak = countStreak((row) => row.feedback === 'worse' || Number(row.score) >= 8);
  const positiveStreak = countStreak((row) => row.feedback === 'better' && Number(row.score) < 8);
  const feedback = previousRecord.feedback;
  const score = Number(previousRecord.score);
  let base;
  if (difficultStreak >= 2 || worseningStreak >= 2) {
    base = 'چند روز اخیر دشوار بوده یا شدت درگیری بالا مانده است. امروز فشار را کمتر کن و فقط بخش ساده‌تر را انجام بده؛ لازم نیست وارد موقعیت دشوار شوی. اگر فشار همچنان زیاد است، تمرین را متوقف کن و از حمایت مناسب کمک بگیر.';
  } else if (feedback === 'worse' || feedback === 'hard' || score >= 8) {
    base = 'نتیجه روز گذشته نشان می‌دهد امروز بهتر است فشار را کمتر کنی. فقط بخش ساده‌تر را انجام بده و اگر فشار بیشتر شد، مکث کن یا متوقف شو.';
  } else if (positiveStreak >= 2) {
    base = 'در چند روز اخیر بهبود دیده می‌شود. اگر آمادگی داری، یک گام کمی متفاوت و امن را امتحان کن؛ دشواری را ناگهانی افزایش نده.';
  } else if (feedback === 'better') {
    base = 'یک روز بهتر ثبت شده است؛ برای نتیجه‌گیری درباره روند، به چند روز دیگر هم نیاز داریم. فعلاً همین سطح را حفظ کن و ببین چه چیزی کمک کرده است.';
  } else if (feedback === 'same') {
    base = 'تغییر محسوسی ثبت نشده است. فشار را افزایش نده؛ یک مانع مشخص را بررسی کن و فقط یک عامل کوچک را تغییر بده.';
  } else {
    base = 'تمرین را با سرعتی انجام بده که برایت قابل‌تحمل باشد. اگر شرایط یا احساس تو تغییر کرد، می‌توانی مکث کنی یا از حمایت مناسب کمک بگیری.';
  }
  const note = reflection ? ' پاسخ روز گذشته‌ات هم در نظر گرفته شده است؛ لازم نیست نوشته قبلی را دوباره بنویسی.' : '';
  return cleanDailyCopy(`${base}${note}`, problem);
}

export function DayScreen({ day, problem, data, record, savedAnswer, previousRecord, previousAnswer, history = {}, onDashboard, onPrevious, onComplete, onNext, completed, onValidation }) {
  const parts = splitDayContent(data, problem, previousRecord, history);
  const guidance = parts.adaptation || adaptiveGuidance(previousRecord, previousAnswer, problem, history);
  const [entryOpen, setEntryOpen] = useState(Boolean(record?.score != null || savedAnswer || record?.feedback));
  const [score, setScore] = useState(record?.score ?? 0);
  const [touched, setTouched] = useState(record?.score != null);
  const [feedback, setFeedback] = useState(record?.feedback || '');
  const [answer, setAnswer] = useState(savedAnswer || '');
  const entryPanelRef = React.useRef(null);

  useEffect(() => {
    setEntryOpen(Boolean(record?.score != null || savedAnswer || record?.feedback));
    setScore(record?.score ?? 0);
    setTouched(record?.score != null);
    setFeedback(record?.feedback || '');
    setAnswer(savedAnswer || '');
  }, [day, record, savedAnswer]);

  useEffect(() => {
    if (!entryOpen) return undefined;
    const frame = requestAnimationFrame(() => {
      entryPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [entryOpen]);

  if (!data) return null;
  const bubblePos = Math.min(96, Math.max(4, (10 - Number(score)) * 10));
  const guidanceLines = structuredText(guidance);

  function submit() {
    const missing = [];
    if (!touched || Number(score) < 0 || Number(score) > 10) missing.push('شدت یا میزان درگیری از ۰ تا ۱۰');
    if (!feedback) missing.push('بازخورد امروز');
    if (!validDailyAnswer(answer)) missing.push('پاسخ یا تجربه امروز (فقط کلمات فارسی و نشانه‌های مجاز)');
    if (missing.length) return onValidation(missing, 'نتیجه امروز هنوز کامل نشده است');
    onComplete({ answer: answer.trim(), score: Number(score), feedback });
  }

  return <section className="card dayCard" id="day">
    <div className="dayTopline">
      <span className="badge" id="dayBadge">روز {fa(day)} از ۲۸ · {problem}</span>
      <button aria-label="داشبورد" className="iconButton subtle" onClick={onDashboard}><AppIcon name="home" size={19} /></button>
    </div>
    <h2 id="dayTitle">{parts.title}</h2>
    <p className="muted" id="dayIntro">{fa(data.intro || `امروز روی «${parts.title}» تمرکز می‌کنی.`)}</p>
    {guidance && <div className="recommendation adaptiveGuidance">
      <b>چرا تمرین امروز این‌طور تنظیم شده؟</b>
      <div className="muted">{guidanceLines.map((line, index) => <p key={index} style={{ margin: index === guidanceLines.length - 1 ? '0' : '0 0 8px' }}>{line}</p>)}</div>
    </div>}
    <div className="dailyStep">
      <span className="stepNumber">۱</span>
      <div className="exercise"><b>تمرین امروز</b><DailyText id="dayExercise" label="تمرین امروز" value={parts.exercise} /></div>
    </div>
    <div className="dailyStep">
      <span className="stepNumber">۲</span>
      <div className="action"><b>اقدام اختصاصی امروز</b><DailyText id="dayAction" label="اقدام اختصاصی امروز" value={parts.action} /></div>
    </div>
    <div className="safetyNote"><span><AppIcon name="info" size={18} /></span><p className="muted" id="dayClosing">{fa(data.closing || '')}</p></div>
    {!entryOpen && <button className="primary heroAction m28IconAction" id="openDailyEntryBtn" onClick={() => setEntryOpen(true)}><span className="m28ActionIcon"><AppIcon name="checkCircle" size={18} /></span><span className="m28ActionText">انجام دادم؛ ثبت نتیجه امروز</span></button>}
    {entryOpen && <div ref={entryPanelRef} aria-live="polite" className="dailyEntryPanel" id="dailyEntryPanel">
      <div className="entryHeader"><span className="stepNumber">۳</span><div><b>ثبت نتیجه</b><small>کمتر از یک دقیقه</small></div></div>
      <label>شدت یا میزان درگیری امروز</label>
      <div className="severityWrap">
        <div className="severityValue" id="severityValue" data-touched={touched ? '1' : '0'} style={{ left: `${bubblePos}%`, '--severity-value-background': touched ? severityColorForScore(score) : '#edf1f3', '--severity-value-foreground': touched ? severityValueTextColor(severityColorForScore(score)) : '#52616a', backgroundColor: touched ? severityColorForScore(score) : '#edf1f3', color: touched ? severityValueTextColor(severityColorForScore(score)) : '#52616a', border: touched ? '1px solid #00000020' : '1px solid #cbd5da', boxShadow: touched ? '0 3px 9px #263b3826' : '0 2px 6px #263b3812' }}>{touched ? `${fa(score)} از ۱۰` : 'انتخاب نشده'}</div>
        <div className="severityThumb" id="severityThumb" />
        <input aria-label="شدت درگیری" className="severityRange" id="dayScore" max="10" min="0" step="1" type="range" value={score} data-touched={touched ? '1' : '0'} onChange={(e) => { setScore(Number(e.target.value)); setTouched(true); }} />
      </div>
      <div className="stats" style={{ color: 'var(--muted)', marginTop: 0 }}><span>۰ = بدون درگیری</span><span>۵ = متوسط</span><span>۱۰ = بسیار شدید</span></div>
      <p className="muted" id="severityText" style={{ fontSize: 11, marginTop: 5 }}>{severityText(Number(score))}</p>
      <label>بازخورد امروز</label>
      <SmartSelect id="dayFeedbackChoice" value={feedback} onChange={setFeedback} options={FEEDBACK_OPTIONS} />
      <label>پاسخ یا تجربه امروزت</label>
      <textarea id="answer" maxLength={3000} placeholder="کوتاه و واقعی بنویس؛ چه اتفاقی افتاد و چه چیزی یاد گرفتی؟" value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <button className="primary" onClick={submit}>{buttonLabel('ثبت امروز و دریافت نتیجه')}</button>
      <button className="secondary" onClick={() => setEntryOpen(false)}>{buttonLabel('فعلاً می‌خواهم تمرین را ادامه بدهم')}</button>
    </div>}
    <div className="feedback hidden" id="dailyFeedback" />
    <div className="recommendation hidden" id="dailyRecommendation" />
    <div className="navrow compactNav"><button className="secondary" onClick={onDashboard}>{buttonLabel('داشبورد')}</button></div>
    <div id="nextButtonWrap">
      {day < 28 && completed && <button className="primary" onClick={onNext}>ادامه به روز {fa(day + 1)}</button>}
    </div>
  </section>;
}

export function nextStepText(n, d, rec, problem) {
  if (rec?.status === 'skipped_without_score' || rec?.status === 'skipped_human_review') return 'این تمرین اجرا نشد و امتیازی ثبت نشده است. روز بعد را طبق برنامه ادامه بده.';
  const title = String(d?.title || 'این مرحله').split('·')[0].trim();
  const category = String(problem || 'مسئله انتخاب‌شده').trim();
  const phase = n <= 7
    ? 'در این مرحله، هدف شناخت الگوست؛ لازم نیست همه‌چیز را فوراً تغییر بدهی.'
    : n <= 14
      ? 'حالا یک تغییر کوچک و قابل مشاهده را امتحان کن.'
      : n <= 21
        ? 'اکنون بررسی کن این مهارت در موقعیت دیگری هم به کارت می‌آید یا نه.'
        : 'در روزهای پایانی، برای ادامه تمرین و روزهای دشوار برنامه‌ای واقع‌بینانه بساز.';
  const feedback = rec?.feedback === 'better'
    ? 'بهبودی را ثبت کن و ببین چه شرایط یا رفتاری احتمالاً به آن کمک کرده است.'
    : rec?.feedback === 'worse'
      ? 'فشار را بیشتر نکن؛ به گام کوچک‌تر و امن‌تر برگرد و در صورت تداوم دشواری از متخصص کمک بگیر.'
      : rec?.feedback === 'hard'
        ? 'اندازه یا زمان تمرین را کوچک‌تر کن و فقط بخشی را انجام بده که برایت قابل تحمل و امن است.'
        : 'اگر هنوز تغییری نمی‌بینی، یک مانع مشخص را پیدا کن و در روز بعد فقط همان را بررسی کن.';
  return `در مسیر «${category}»، تمرین «${title}» را مرور کن. ${phase} ${feedback}`;
}

export function DailyResult({ day, journey, data, problem, sourceLabel, onDashboard, onNext, onFinal, onBook }) {
  const rec = journey.daily?.[day] || {};
  const skipped = ['skipped_without_score', 'skipped_without_score', 'skipped_safety_gate'].includes(rec.status);
  const skipReason = rec.status === 'skipped_safety_gate' ? 'به دلیل ملاحظه ایمنی' : 'بدون اجرای تمرین';
  const recommendedBook = skipped ? null : rec.bookRec || null;
  const labels = { better: 'بهتر شدم', same: 'تقریباً مثل قبل', worse: 'بدتر شدم', hard: 'تمرین برایم سخت بود' };
  return <section className="card" id="dailyResult"><span className="badge" id="resultBadge">نتیجه روز {fa(day)} از ۲۸</span><h2 id="resultTitle">عملکرد روز {fa(day)}</h2><div className="metric"><div className="metricBox"><strong id="resultScore">{skipped ? '—' : `${fa(rec.score)}/۱۰`}</strong><span>{skipped ? 'امتیازی ثبت نشد' : 'امتیاز امروز'}</span></div><div className="metricBox"><strong id="resultFeedback">{skipped ? 'تمرین اجرا نشد' : labels[rec.feedback] || 'ثبت شد'}</strong><span>{skipped ? skipReason : 'بازخورد'}</span></div></div><div className="feedback"><b>جمع‌بندی امروز</b><p className="muted" id="resultText">{rec.feedbackText}</p></div><div className="recommendation"><b>قدم بعدی</b><p className="muted" id="resultNext">{skipped ? 'این روز بدون اجرای تمرین ثبت شد. این ثبت را به‌عنوان امتیاز، بهبود یا بدترشدن تفسیر نکن.' : day === 28 ? 'روز ۲۸ کامل شد. اکنون ارزیابی نهایی فعال است.' : nextStepText(day, data, rec, problem)}</p></div><div id="resultNextWrap">{recommendedBook ? <><div className="bookRecommendationSource">{sourceLabel}</div><button className="gold" onClick={() => onBook(recommendedBook)}><AppIcon name="bookOpen" size={17} /> مطالعه پیشنهاد کتاب امروز</button></> : !skipped && rec.bookRecPending ? <p className="muted" id="bookRecommendationPending" aria-live="polite">نتیجه ثبت شد؛ در حال بررسی پیشنهاد مطالعه مرتبط…</p> : !skipped && <p className="muted" id="noNewBookRecommendation">در میان بخش‌های مرتبط و استفاده‌نشده کتاب‌ها، پیشنهاد تازه‌ای پیدا نشد؛ برای جلوگیری از تکرار، پیشنهاد نامرتبط یا تکراری نمایش داده نمی‌شود.</p>}{day === 28 ? <button className="primary" onClick={onFinal}><AppIcon name="checkCircle" size={17} /> رفتن به ارزیابی نهایی →</button> : <button className="primary" onClick={() => onNext(day + 1)}>رفتن به روز {fa(day + 1)}</button>}</div><div className="navrow"><button className="secondary" onClick={onDashboard}>{buttonLabel('بازگشت')}</button></div></section>;
}

export function Support({ content, onBack }) {
  const [help, setHelp] = useState('اگر اپ شما اجازه باز کردن مستقیم پیامک را ندهد، شماره با یک لمس کپی می‌شود.');
  const [copyFailed, setCopyFailed] = useState(false);
  const number = '09190889062';
  async function copySupportNumber() {
    const copied = await copyTextToClipboard(number);
    setCopyFailed(!copied);
    setHelp(copied ? 'مرورگر عملیات کپی را پذیرفت؛ برای اطمینان، شماره را در برنامه دیگری جای‌گذاری کن.' : 'کپی خودکار انجام نشد. شماره را از کادر زیر انتخاب و دستی کپی کن.');
  }
  function sendSms() { const body = 'سلام، برای نوبت‌دهی و دریافت راهنمایی پیام می‌دهم.'; try { if (window.Android && typeof window.Android.openSms === 'function') { window.Android.openSms(number, body); setHelp('برنامه پیامک باز شد.'); return; } if (window.webkit?.messageHandlers?.openSms) { window.webkit.messageHandlers.openSms.postMessage({ number, body }); setHelp('برنامه پیامک باز شد.'); return; } const ua = navigator.userAgent || '', sep = /iPhone|iPad|iPod/i.test(ua) ? '&' : '?', a = document.createElement('a'); a.href = `sms:${number}${sep}body=${encodeURIComponent(body)}`; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => setHelp('اگر پیامک باز نشد، «کپی شماره» را بزنید. در WebView اپ باید scheme پیامک به سیستم تحویل داده شود.'), 900); } catch { copySupportNumber(); } }
  return <section className="card" id="support">
    <span className="badge">پشتیبانی مرکز</span><h2>نیاز به راهنمایی داری؟</h2><p className="muted">اگر برای نوبت‌دهی یا ارتباط با مرکز نیاز به راهنمایی داری، می‌توانی از راه‌های زیر استفاده کنی.</p>
    <div className="support"><h3><AppIcon name="phone" size={18} /> نوبت‌دهی پیامکی</h3><p className="muted">شماره مرکز: <b>۰۹۱۹۰۸۸۹۰۶۲</b></p><div className="contactActions"><button className="sms m28IconAction" onClick={sendSms}><span className="m28ActionIcon"><AppIcon name="message" size={17} /></span><span className="m28ActionText">باز کردن پیامک</span></button><button className="copyAction m28IconAction" onClick={copySupportNumber}><span className="m28ActionIcon"><AppIcon name="copy" size={17} /></span><span className="m28ActionText">کپی شماره</span></button></div><p className="contactHelp" id="smsHelp" role="status" aria-live="polite">{help}</p>{copyFailed && <input aria-label="شماره مرکز برای کپی دستی" readOnly value={number} onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.currentTarget.select()} />}<hr/><h3><AppIcon name="message" size={18} /> نوبت‌دهی تلگرامی</h3><p className="muted">پشتیبانی و نوبت‌دهی تلگرامی مرکز</p><a className="telegram m28IconAction" href={content.supportUrl || content.bookSupportUrl || 'https://t.me/Hypnotherapy_admin'} rel="noopener" target="_blank"><span className="m28ActionIcon"><AppIcon name="headset" size={17} /></span><span className="m28ActionText">ورود به پشتیبانی تلگرام</span></a><hr/><h3><AppIcon name="megaphone" size={18} /> کانال مرکز</h3><p className="muted">مطالب و محتوای تکمیلی مرکز</p>{content.channelUrl ? <a className="telegram m28IconAction" href={content.channelUrl} rel="noopener" target="_blank"><span className="m28ActionIcon"><AppIcon name="megaphone" size={17} /></span><span className="m28ActionText">ورود به کانال مرکز</span></a> : <p className="muted">نشانی کانال در دسترس نیست.</p>}</div>
    <button className="secondary" onClick={onBack}>{buttonLabel('بازگشت')}</button>
  </section>;
}

function reflectionValues(value) { const rows = String(value || '').split('\n---\n').slice(0, 3); return [...rows, '', '', ''].slice(0, 3); }
function ReflectionFields({ prefix, values, setValues }) { return <>{values.map((value, i) => <textarea key={`${prefix}-${i}`} className="small" id={`${prefix}_${i + 1}`} maxLength={2000} placeholder={`مورد ${fa(i + 1)} را بنویس...`} value={value} onChange={(e) => setValues(values.map((row, j) => j === i ? e.target.value : row))} />)}</>; }

export function FinalAssessment({ initial, onSave, onValidation }) {
  const getInitialValues = () => {
    const answers = Array.isArray(initial?.answers) ? initial.answers : [];
    return [0, 1, 2, 3].map((i) => Number.isInteger(Number(answers[i])) && answers[i] !== '' ? Number(answers[i]) : '').concat(initial?.version >= 3 && Number.isInteger(Number(initial?.progress)) ? Number(initial.progress) : '');
  };
  const [values, setValues] = useState(getInitialValues), [changes, setChanges] = useState(() => reflectionValues(initial?.f1)), [awareness, setAwareness] = useState(() => reflectionValues(initial?.f2)), [actions, setActions] = useState(() => reflectionValues(initial?.f3)), [remaining, setRemaining] = useState(initial?.f4 || '');
  useEffect(() => { setValues(getInitialValues()); setChanges(reflectionValues(initial?.f1)); setAwareness(reflectionValues(initial?.f2)); setActions(reflectionValues(initial?.f3)); setRemaining(initial?.f4 || ''); }, [initial]);
  function submit() { const missing = []; if (values.some((v) => v === '')) missing.push('پنج سؤال ارزیابی نهایی'); if (changes.some((v) => !validPersianText(v))) missing.push('سه تغییر واقعی'); if (awareness.some((v) => !validPersianText(v))) missing.push('سه آگاهی مهم'); if (actions.some((v) => !validPersianText(v))) missing.push('سه اقدام ۳۰ روز آینده'); if (!validPersianText(remaining)) missing.push('مهم‌ترین موضوع نیازمند کار'); if (missing.length) return onValidation(missing, 'ارزیابی نهایی هنوز کامل نشده است'); onSave({ answers: values.map(Number), progress: Number(values[4]), changes: changes.map((v) => v.trim()), awareness: awareness.map((v) => v.trim()), actions: actions.map((v) => v.trim()), remaining: remaining.trim() }); }
  return <section className="card assessmentCard" id="final"><span className="badge">روز ۲۸ · ارزیابی نهایی</span><h2>مسیر را کامل کردی؛ حالا تغییر خودگزارشی را مرور کن</h2><p className="muted">چهار سؤال اول دقیقاً همان عبارت‌های آغاز مسیرند تا پاسخ‌ها قابل مقایسه باشند. سؤال پنجم میزان پیشرفت ادراک‌شده در تغییری را می‌سنجد که انتخاب کرده بودی. این خودارزیابی ابزار تشخیص یا مقیاس روان‌سنجی اعتبارسنجی‌شده نیست؛ تغییر امتیاز به‌تنهایی اثربخشی برنامه را ثابت نمی‌کند.</p><FinalAssessmentScale prefix="f" values={values} setValues={setValues} /><div className="finalReflection"><h3>جمع‌بندی کوتاه مسیر</h3><details className="finalAnswerDisclosure" id="f1Disclosure"><summary><span>سه تغییر واقعی که در خودم مشاهده کردم</span><small>{fa(changes.filter((v) => v.trim()).length)} از ۳ پاسخ</small></summary><div className="finalAnswerFields" id="f1Fields"><p className="muted">هر تغییر را در یک کادر جداگانه بنویس.</p><ReflectionFields prefix="f1" values={changes} setValues={setChanges}/></div></details><details className="finalAnswerDisclosure" id="f2Disclosure"><summary><span>سه آگاهی مهمی که به دست آوردم</span><small>{fa(awareness.filter((v) => v.trim()).length)} از ۳ پاسخ</small></summary><div className="finalAnswerFields" id="f2Fields"><p className="muted">هر آگاهی را در یک کادر جداگانه بنویس.</p><ReflectionFields prefix="f2" values={awareness} setValues={setAwareness}/></div></details><details className="finalAnswerDisclosure" id="f3Disclosure"><summary><span>سه اقدام مشخص برای ۳۰ روز آینده</span><small>{fa(actions.filter((v) => v.trim()).length)} از ۳ پاسخ</small></summary><div className="finalAnswerFields" id="f3Fields"><p className="muted">هر اقدام را در یک کادر جداگانه بنویس.</p><ReflectionFields prefix="f3" values={actions} setValues={setActions}/></div></details><label>مهم‌ترین چیزی که هنوز نیاز به کار دارد</label><textarea className="small" id="f4" maxLength={2000} value={remaining} onChange={(e) => setRemaining(e.target.value)} /></div><button className="primary heroAction" onClick={submit}>{buttonLabel('ثبت ارزیابی نهایی')}</button></section>;
}

export function Done({ journey = {}, onReport, onBooks, onSupport, onArchive, onNew }) { return <section className="card" id="done"><div className="welcome"><span className="badge">مسیر ۲۸روزه ثبت شد</span><h2>ثبت ۲۸ روز مسیر انجام شد.</h2><p className="muted">برخی روزها ممکن است به دلیل ملاحظه ایمنی یا انتخاب کاربر بدون اجرای تمرین ثبت شده باشند. گزارش نهایی، روزهای ثبت‌شده و تمرین‌های انجام‌شده را جداگانه نشان می‌دهد. پایان این برنامه، پایان یادگیری نیست؛ شروع مرحله‌ای است که باید آگاهی‌ها را به رفتارهای پایدار تبدیل کنی.</p><button className="primary" onClick={onReport}><AppIcon name="chart" size={17} /> مشاهده گزارش نهایی</button><button className="gold" onClick={onBooks}><AppIcon name="bookOpen" size={17} /> کتابخانه اختصاصی</button><button className="secondary" onClick={onSupport}><AppIcon name="phone" size={17} /> ارتباط با مرکز</button><button className="secondary" onClick={onArchive}><AppIcon name="archive" size={17} /> آرشیو مسیرهای قبلی</button><button className="primary" disabled={journey.archiveRecoveryRequired !== undefined && journey.archiveRecoveryRequired !== null} onClick={onNew}>{buttonLabel('شروع مسیر تازه')}</button></div></section>; }

export function buildFinalAnalysis(s, userProfile = {}) { const days = []; for (let i = 1; i <= 28; i += 1) if (s.daily?.[i]) days.push({ ...s.daily[i], day: i }); const scoredDays = days.filter((x) => x.score !== null && x.score !== undefined && Number.isFinite(Number(x.score))), scores = scoredDays.map((x) => Number(x.score)), counts = { better: 0, same: 0, worse: 0, hard: 0 }; days.forEach((x) => { if (counts[x.feedback] !== undefined) counts[x.feedback] += 1; }); const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0, first = Number(s.daily?.[1]?.score), last = Number(s.daily?.[28]?.score), feedbackCount = days.filter((x) => counts[x.feedback] !== undefined).length, skippedCount = days.filter((x) => ['skipped_without_score', 'skipped_safety_gate'].includes(x.status)).length; return { count: feedbackCount, completedCount: days.length, skippedCount, avg, first: Number.isFinite(first) ? first : null, last: Number.isFinite(last) ? last : null, improvement: Number.isFinite(first) && Number.isFinite(last) ? first - last : 0, counts, persistent: scoredDays.filter((x) => Number(x.score) >= 7).length, assessmentStart: Number(s.assessmentData?.score || 0), finalScore: Number(s.final?.score || 0), problem: s.profileData?.problem || '', age: userProfile?.age || '', medical: userProfile?.medical || '', medication: userProfile?.medication || '', medicationRisk: userProfile?.medicationRisk || '' }; }
function Recommendation({ journey, userProfile }) {
  const profile = userProfile || {};
  const screening = evaluatePqhtEligibility(profile);
  const baselineScore = Number(journey.assessmentData?.score);
  const finalScore = Number(journey.final?.score);
  const hasValidScores = Number.isFinite(baselineScore) && baselineScore >= 0 && baselineScore <= 10
    && Number.isFinite(finalScore) && finalScore >= 0 && finalScore <= 10;
  const severityChange = hasValidScores ? finalScore - baselineScore : null;

  let recommendation;
  if (!screening.eligible) {
    recommendation = 'با توجه به اطلاعات ثبت‌شده در پرونده و غربالگری، در حال حاضر جلسات مشاوره آنلاین پیشنهاد می‌شود. درباره هرگونه مداخله دیگر، از جمله PQHT، فقط پس از بررسی تخصصی تصمیم‌گیری شود.';
  } else if (severityChange == null) {
    recommendation = 'برای تعیین گام بعدی، مرور تجربه‌های ثبت‌شده و تکمیل ارزیابی تخصصی پیشنهاد می‌شود. تصمیم درباره امکان استفاده از PQHT به نتیجه آن ارزیابی وابسته است.';
  } else if (severityChange < 0) {
    recommendation = 'امتیاز خودگزارشی شدت مشکل نسبت به آغاز مسیر کاهش یافته است. این تغییر به‌تنهایی علت تغییر یا اثربخشی برنامه را نشان نمی‌دهد؛ برای تعیین گام بعدی، نتیجه را با متخصص مرور کن. امکان PQHT فقط پس از ارزیابی تخصصی بررسی می‌شود.';
  } else if (severityChange === 0) {
    recommendation = 'امتیاز خودگزارشی شدت مشکل در ابتدا و انتهای مسیر تغییر نکرده است. برای بررسی موانع و تعیین گام بعدی، مشاوره آنلاین و بازبینی تخصصی پیشنهاد می‌شود.';
  } else {
    recommendation = 'امتیاز خودگزارشی شدت مشکل نسبت به آغاز مسیر افزایش یافته است. برای بازبینی وضعیت و انتخاب گام بعدی، ارزیابی تخصصی پیشنهاد می‌شود؛ هیچ مداخله‌ای از جمله PQHT نباید بدون بررسی تخصصی آغاز شود.';
  }

  return <div className="recommendation">
    <b>🎯 پیشنهاد ادامه مسیر</b><br/>
    <span>{recommendation}</span><br/>
    {!screening.eligible && <><b>نیازمند بررسی:</b> {screening.reasons.join('، ')}<br/></>}
    <small>این پیشنهاد بر پایه غربالگری پرونده و امتیازهای خودگزارشی اختصاصی برنامه است؛ ابزار تشخیص یا توصیه درمانی قطعی نیست. تصمیم نهایی درباره امکان انجام جلسه PQHT فقط پس از ارزیابی متخصص واجد صلاحیت گرفته می‌شود.</small>
  </div>;
}
export function Report({ journey, userProfile, content, onBooks, onSupport, onDashboard, onArchive, onNew }) { const p = journey.profileData || {}, person = userProfile || {}, a = buildFinalAnalysis(journey, userProfile), start = Number(journey.assessmentData?.score || 0), end = Number(journey.final?.score || 0), diff = end - start, f = journey.final || {}, cat = content.categories?.[p.problem]; return <section className="card" id="report"><span className="badge">گزارش نهایی مسیر</span><h2>گزارش شخصی مسیر ۲۸ روزه</h2><div id="reportProfile"><div className="profile"><div className="profileBox"><span>نام</span><b>{person.name || 'اطلاعات پروفایل در دسترس نیست'}</b></div><div className="profileBox"><span>مسئله</span><b>{p.problem || ''}</b></div><div className="profileBox"><span>سن</span><b>{person.age ? `${fa(person.age)} سال` : 'ثبت نشده'}</b></div></div></div><div className="metric"><div className="metricBox"><strong id="startScore">{fa(start)}/۱۰</strong><span>امتیاز خودگزارشی شروع</span></div><div className="metricBox"><strong id="endScore">{fa(end)}/۱۰</strong><span>امتیاز خودگزارشی پایان</span></div></div><div className="feedback"><b>نتیجه تغییر</b><p className="muted" id="measurementNote">امتیازهای شروع و پایان بر پایه چهار پرسش اختصاصی برنامه و پاسخ‌های خودگزارشی هستند؛ این پرسش‌ها مقیاس روان‌سنجی اعتبارسنجی‌شده یا ابزار تشخیص نیستند. تغییر نمره به‌تنهایی اثربخشی برنامه، علت تغییر یا سطح خطر را تعیین نمی‌کند.</p><p className="muted" id="scoreChange">{diff > 0 ? `امتیاز خودگزارشی شدت مشکل ${fa(diff)} نمره افزایش یافته است.` : diff < 0 ? `امتیاز خودگزارشی شدت مشکل ${fa(Math.abs(diff))} نمره کاهش یافته است.` : 'امتیاز خودگزارشی شدت مشکل در ابتدا و انتهای مسیر تغییر نکرده است.'}</p><p className="muted" id="progressChange">میزان پیشرفت ادراک‌شده در تغییر انتخاب‌شده: {f.progress == null ? 'ثبت نشده' : `${fa(f.progress)} از ۴`} · انگیزه خودگزارشی آغاز مسیر: {journey.assessmentData?.motivation == null ? 'ثبت نشده' : `${fa(journey.assessmentData.motivation)} از ۴`}</p></div><div className="recommendation"><b>جمع‌بندی مسیر</b><p className="muted" id="reportSummary">گزارش مسیر ۲۸ روزه برای «{p.problem || ''}» آماده شد. از {fa(a.completedCount)} روز ثبت‌شده، {fa(a.count)} بازخورد خودگزارشی دارای امتیاز، {fa(a.counts.better)} مورد «بهتر شدم»، {fa(a.counts.same)} مورد «تقریباً مثل قبل»، {fa(a.counts.worse)} مورد «بدتر شدم» و {fa(a.counts.hard)} مورد «تمرین برایم سخت بود» ثبت شده است. {a.skippedCount > 0 ? `تعداد ${fa(a.skippedCount)} روز بدون اجرای تمرین و به دلایل ایمنی یا نیاز به بازبینی انسانی ثبت شد.` : ''} {a.count > 0 ? `میانگین امتیاز خودگزارشی شدت روزانه ${fa(Math.round(a.avg * 10) / 10)} از ۱۰ بوده است.` : 'امتیاز روزانه‌ای برای محاسبه میانگین ثبت نشده است.'}</p></div><div id="hypnoReportRecommendation"><Recommendation journey={journey} userProfile={userProfile}/></div><hr/><ReportBlock title="سه تغییر من" id="rf1" text={fa(f.f1 || '')}/><ReportBlock title="سه آگاهی من" id="rf2" text={fa(f.f2 || '')}/><ReportBlock title="سه اقدام ۳۰ روز آینده" id="rf3" text={fa(f.f3 || '')}/><ReportBlock title="موضوع نیازمند توجه" id="rf4" text={fa(f.f4 || '')}/><hr/><h3>پاسخ‌های ثبت‌شده</h3><div id="answersList">{Object.entries(journey.answers || {}).sort(([x], [y]) => Number(x) - Number(y)).map(([d, ans]) => { const day = cat?.days?.find((x) => Number(x.day) === Number(d)); return <div className="answerItem" key={d}><b>روز {fa(d)} · {fa(String(day?.title || '').replace(/\s*[·•-]?\s*روز\s*\d+\s*$/i, ''))}</b><p>{fa(ans)}</p><small>شدت: {journey.daily?.[d]?.score == null ? 'ثبت نشده' : `${fa(journey.daily[d].score)} از ۱۰`} · بازخورد: {journey.daily?.[d]?.feedbackText || ''}</small></div>; })}</div><button className="gold" onClick={onBooks}><AppIcon name="bookOpen" size={17} /> کتابخانه اختصاصی</button><button className="secondary" onClick={onSupport}><AppIcon name="phone" size={17} /> پشتیبانی مرکز</button><button className="secondary" onClick={onDashboard}>{buttonLabel('بازگشت به داشبورد')}</button><button className="secondary" onClick={onArchive}><AppIcon name="archive" size={17} /> آرشیو مسیرهای قبلی</button><button className="primary" onClick={onNew}>{buttonLabel('شروع مسیر تازه')}</button></section>; }
function ReportBlock({ title, id, text }) { return <><h3>{title}</h3><div className="answerItem"><p id={id} style={{ whiteSpace: 'pre-wrap' }}>{fa(text || '')}</p></div></>; }

export function Archive({ journey, content, onLoadTopic, onDeleteArchive, onBack, onNew }) {
  const [selected, setSelected] = useState(null);
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  async function handleExportArchives() {
    if (exportBusy || !list.length) return;
    setExportBusy(true);
    setExportMessage('');
    try {
      const blob = await exportArchivesZip(list);
      triggerBlobDownload(blob, `maseer۲۸-archives-${fa(new Date().toISOString().slice(0, 10))}.zip`);
      setExportMessage('درخواست دریافت فایل ZIP شامل گزارش PDF آرشیوها ارسال شد. اگر فایل ذخیره نشد، WebView میزبان دانلود فایل را پشتیبانی نکرده یا مسدود کرده است.');
    } catch {
      setExportMessage('ساخت یا تحویل فایل آرشیو انجام نشد؛ ممکن است مرورگر از Canvas یا دانلود فایل پشتیبانی نکند. داده‌های اصلی تغییری نکرده‌اند.');
    } finally { setExportBusy(false); }
  }
  const list = journey.archive || [];
  const selectedArchive = selected == null ? null : list[selected];
  function confirmDelete(index) {
    // Run the synchronous storage transaction from the confirmation action.
    // Keep the existing confirmation mounted when persistence fails so the
    // user can retry or cancel without losing the selected archive context.
    const removed = onDeleteArchive?.(index);
    if (removed === false) return;
    setSelected(null);
    setDeleteCandidate(null);
  }
  return <section className="card" id="archive"><div><span className="badge">آرشیو مسیرها</span><h2>مسیرهای قبلی</h2></div><p className="muted">هر بار که مسیر تازه‌ای شروع شود، پرونده مسیر قبلی اینجا نگهداری می‌شود. حداکثر ۲۰ مسیر نگهداری می‌شود؛ برای ساخت فضای تازه باید آرشیوهای مشخص را خودت انتخاب و جداگانه حذف کنی. هیچ آرشیوی خودکار پاک نمی‌شود.</p>
    {journey.archiveRecoveryRequired !== undefined && journey.archiveRecoveryRequired !== null && <div className="feedback" role="alert"><b>بازیابی آرشیو لازم است</b><p>ساختار یک آرشیو قدیمی قابل‌خواندن نیست. داده خام آن برای جلوگیری از حذف حفظ شده است؛ از بخش پشتیبانی نسخه پشتیبان JSON بگیر و تا بررسی/بازیابی، مسیر تازه نساز.</p></div>}
    <div id="archiveList" className={selectedArchive ? 'hidden' : ''}><div className="archiveExportControl"><button className="secondary" type="button" disabled={exportBusy || list.length === 0} onClick={handleExportArchives}><AppIcon name="fileText" size={17} /> {exportBusy ? 'در حال ساخت ZIP و PDF…' : 'دریافت خروجی ZIP و PDF آرشیوها'}</button>{list.length === 0 && <p className="muted">هنوز هیچ مسیر بایگانی‌شده‌ای وجود ندارد؛ پس از ثبت حداقل یک مسیر قبلی، دریافت فایل فعال می‌شود. مسیر جاری در این خروجی قرار نمی‌گیرد.</p>}{exportMessage && <p className="contactHelp" role="status" aria-live="polite">{exportMessage}</p>}<p className="muted">هر مسیر آرشیوشده به یک PDF تصویری در فایل ZIP تبدیل می‌شود؛ متن PDF قابل جست‌وجو یا انتخاب مستقیم نیست.</p></div>{!list.length ? <div className="muted">هنوز مسیر قبلی در آرشیو وجود ندارد.</div> : list.map((a, i) => { const p = a.profileData || {}, progress = getJourneyProgressCounts(a); return <div className="answerItem" key={`${a.pathId || 'archive'}-${i}`}><b>مسیر {fa(i + 1)} · {p.problem || 'بدون عنوان'}</b><p>تمرین‌های انجام‌شده: {fa(progress.completedExercises)}/۲۸ · روز ثبت‌شده: {fa(progress.recordedDays)}/۲۸ · بدون اجرا: {fa(progress.skippedDays)} · امتیاز شروع: {a.assessmentData?.score == null ? '-' : `${fa(a.assessmentData.score)}/۱۰`} · امتیاز پایان: {a.final?.score == null ? '-' : `${fa(a.final.score)}/۱۰`}<br/>تاریخ شروع: {formatDate(a.startedAt)}<br/>تاریخ بایگانی: {formatDate(a.archivedAt)}</p><button className="secondary" onClick={() => { setSelected(i); setDeleteCandidate(null); window.scrollTo({ top: 0, behavior: 'auto' }); }}><AppIcon name="eye" size={17} /> مشاهده جزئیات مسیر</button>{deleteCandidate === i ? <div className="feedback" role="group" aria-label={`تأیید حذف آرشیو ${i + 1}`}><b>حذف دائمی این آرشیو؟</b><p className="muted">پاسخ‌ها، ارزیابی‌ها و گزارش این مسیر از ذخیره محلی برنامه حذف می‌شوند. این کار قابل بازگشت نیست.</p><button className="primary" onClick={() => confirmDelete(i)}>بله، حذف شود</button><button className="secondary" onClick={() => setDeleteCandidate(null)}>انصراف</button></div> : <button className="secondary" onClick={() => setDeleteCandidate(i)}><AppIcon name="eraser" size={17} /> حذف این آرشیو</button>}</div>; })}</div><div id="archiveDetail" className={selectedArchive ? '' : 'hidden'}>{selectedArchive && <ArchiveDetail archive={selectedArchive} content={content} onLoadTopic={onLoadTopic} onClose={() => setSelected(null)} />}</div><button className="primary" disabled={journey.archiveRecoveryRequired !== undefined && journey.archiveRecoveryRequired !== null} onClick={onNew}>{buttonLabel('شروع مسیر تازه')}</button><button className="secondary" onClick={onBack}>{buttonLabel('بازگشت')}</button></section>;
}

function ArchiveDetail({ archive, content, onLoadTopic, onClose }) {
  const p = archive.profileData || {};
  const cat = selectDailyContentCategory(content?.categories, p.problem);
  const [loadState, setLoadState] = useState({ status: 'idle', error: '' });

  useEffect(() => {
    if (cat || !p.problem || typeof onLoadTopic !== 'function') return undefined;
    let cancelled = false;
    setLoadState({ status: 'loading', error: '' });
    onLoadTopic(p.problem)
      .then(() => { if (!cancelled) setLoadState({ status: 'loaded', error: '' }); })
      .catch((error) => { if (!cancelled) setLoadState({ status: 'error', error: error?.message || 'دریافت عنوان‌های آرشیو انجام نشد.' }); });
    return () => { cancelled = true; };
  }, [cat, p.problem, onLoadTopic]);

  if (!cat) {
    return <><div className="feedback" role={loadState.status === 'error' ? 'alert' : 'status'}><b>جزئیات مسیر آرشیوشده</b><p>{loadState.error || 'عنوان روزهای این مسیر در حال دریافت است…'}</p></div><button className="secondary" onClick={onClose}>{buttonLabel('بازگشت')}</button></>;
  }

  return <><div className="feedback"><b><AppIcon name="archive" size={17} /> جزئیات مسیر آرشیوشده</b><p className="muted">مسئله: {p.problem || '-'}</p><p className="muted">شروع: {formatDate(archive.startedAt)} · آرشیو: {formatDate(archive.archivedAt)}</p></div>{Object.entries(archive.answers || {}).sort(([x], [y]) => Number(x) - Number(y)).map(([d, ans]) => { const day = selectCanonicalDailyRecord(cat, d); const title = day?.title ? String(day.title).replace(/\s*[·•-]?\s*روز\s*\d+\s*$/i, '').split('·')[0].trim() : 'عنوان روز در داده اصلی موجود نیست'; const daily = archive.daily?.[d]; return <div className="answerItem" key={d}><b>روز {fa(d)} · {fa(title)}</b><p>{fa(ans)}</p><small>شدت: {daily?.score == null ? '-' : `${fa(daily.score)} از ۱۰`} · {daily?.feedbackText || ''}</small></div>; })}<button className="secondary" onClick={onClose}>{buttonLabel('بازگشت')}</button></>;
}
function NavIcon({ name }) {
  const common = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' };
  const paths = {
    home: <><path d="m3 10 9-7 9 7"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-7h6v7"/></>,
    profile: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    archive: <><path d="M3 7h18v13H3z"/><path d="m3 7 2-4h14l2 4"/><path d="M9 11h6"/></>,
    books: <><path d="M12 7v14"/><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3c2.5 0 5 1 6.5 3 1.5-2 4-3 6.5-3A2.5 2.5 0 0 1 21 5.5V19a2 2 0 0 1-2 2c-2.5 0-5-1-7-3-2 2-4.5 3-7 3a2 2 0 0 1-2-2z"/></>,
    support: <><path d="M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4c0 1-1 2-2 2C10 20 4 14 3 5c0-1 1-2 2-2z"/></>
  };
  return <svg {...common}>{paths[name]}</svg>;
}

export function BottomNav({ screen, onHome, onProfile, onBooks, onSupport, onArchive }) {
  const active = screen === 'profile'
    ? 'profile'
    : ['books', 'bookReader'].includes(screen)
      ? 'books'
      : screen === 'support'
        ? 'support'
        : screen === 'archive'
          ? 'archive'
          : 'dashboard';
  return <nav className="bottomNav" id="bottomNav" aria-label="ناوبری اصلی"><button data-view="dashboard" className={active === 'dashboard' ? 'active' : ''} aria-current={active === 'dashboard' ? 'page' : undefined} onClick={onHome}><span className="navIcon"><NavIcon name="home" /></span><b>خانه</b></button><button data-view="profile" className={active === 'profile' ? 'active' : ''} aria-current={active === 'profile' ? 'page' : undefined} onClick={onProfile}><span className="navIcon"><NavIcon name="profile" /></span><b>پروفایل</b></button><button data-view="books" className={active === 'books' ? 'active' : ''} aria-current={active === 'books' ? 'page' : undefined} onClick={onBooks}><span className="navIcon"><NavIcon name="books" /></span><b>مطالعه</b></button><button data-view="archive" className={active === 'archive' ? 'active' : ''} aria-current={active === 'archive' ? 'page' : undefined} onClick={onArchive}><span className="navIcon"><NavIcon name="archive" /></span><b>آرشیو</b></button><button data-view="support" className={active === 'support' ? 'active' : ''} aria-current={active === 'support' ? 'page' : undefined} onClick={onSupport}><span className="navIcon"><NavIcon name="support" /></span><b>ارتباط</b></button></nav>;
}

export function Footer() {
  return <aside className="footerNotice" role="note">
    <p>این برنامه یک مسیر آموزشی برای خودمشاهده‌گری و تمرین روزانه است. با آرامش و به‌اندازه توان خود پیش بروید و از تمرین‌ها برای شناخت بهتر افکار، احساسات و الگوهای رفتاری خود استفاده کنید. این برنامه جایگزین تشخیص یا درمان تخصصی نیست.</p>
  </aside>;
}

export function CopyrightModal({ onAccept }) { return <div className="copyrightModal" id="copyrightModal"><div className="copyrightCard"><div className="copyrightIcon"><AppIcon name="lock" size={24} /></div><h2>احترام به حقوق اثر</h2><p className="muted">محتوای کتاب‌ها، تمرین‌ها و مطالب آموزشی این برنامه متعلق به مرکز هیپنوتراپی شفا و صاحب اثر است و استفاده از آن برای کاربر مجاز برنامه در نظر گرفته شده است.</p><p className="muted">کپی، انتشار، بازنشر، فروش، ارسال برای دیگران یا استفاده تجاری از محتوای کتاب‌ها و مطالب برنامه بدون اجازه صاحب اثر مجاز نیست.</p><p className="muted">طبق قانون جبران و احترام به حقوق صاحب اثر؛ جهت استفاده قانونی از اپلیکیشن مسیر ۲۸، لطفاً از طریق راه‌های ارتباطی مرکز هیپنوتراپی شفا اقدام نمایید.</p><p className="muted">ارسال کد M28 به شماره ۰۹۱۹۰۸۸۹۰۶۲</p><p className="muted">ارسال کد M28 به آدرس تلگرام</p><p className="muted"><a href="http://t.me/Hypnotherapy_admin" target="_blank" rel="noopener noreferrer">http://t.me/Hypnotherapy_admin</a></p><button className="primary" onClick={onAccept}>{buttonLabel('متوجه شدم و ورود به مسیر را ادامه می‌دهم')}</button></div></div>; }
function nextTehranMidnightMs(nowMs) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const partsToValues = (ms) => Object.fromEntries(
    formatter.formatToParts(new Date(ms)).map(({ type, value }) => [type, Number(value)])
  );
  const today = partsToValues(nowMs);
  const nextUtcMidnight = Date.UTC(today.year, today.month - 1, today.day + 1);
  const targetParts = partsToValues(nextUtcMidnight);
  const targetAsUtc = Date.UTC(
    targetParts.year,
    targetParts.month - 1,
    targetParts.day,
    targetParts.hour,
    targetParts.minute,
    targetParts.second
  );
  const tehranOffsetMs = targetAsUtc - nextUtcMidnight;
  return nextUtcMidnight - tehranOffsetMs;
}

function DailyLockCountdown() {
  const [remaining, setRemaining] = useState(null);

  useEffect(() => {
    let intervalId = null;
    let active = true;

    async function startCountdown() {
      const trustedNowMs = await getTrustedNowMs();
      if (!active || !Number.isFinite(trustedNowMs)) return;

      const hasMonotonicClock = typeof performance !== 'undefined' && typeof performance.now === 'function';
      const startClock = hasMonotonicClock ? performance.now() : Date.now();

      const update = () => {
        const currentClock = hasMonotonicClock ? performance.now() : Date.now();
        const elapsed = Math.max(0, currentClock - startClock);
        const nowMs = trustedNowMs + elapsed;
        const remainingMs = nextTehranMidnightMs(nowMs) - nowMs;

        if (remainingMs <= 0) {
          setRemaining(null);
          if (intervalId !== null) window.clearInterval(intervalId);
          return;
        }

        const totalSeconds = Math.ceil(remainingMs / 1000);
        setRemaining({
          seconds: totalSeconds % 60,
          minutes: Math.floor(totalSeconds / 60) % 60,
          hours: Math.floor(totalSeconds / 3600),
        });
      };

      update();
      if (active) intervalId = window.setInterval(update, 1000);
    }

    startCountdown().catch(() => setRemaining(null));

    return () => {
      active = false;
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, []);

  if (!remaining) return null;

  return (
    <div className="dailyLockCountdown" role="timer" aria-label="زمان باقی‌مانده تا باز شدن مرحله بعدی">
      <p className="muted dailyLockCountdownTitle">زمان باقی‌مانده تا باز شدن مرحله بعدی</p>
      <div className="dailyLockCountdownValues" dir="ltr">
        <div className="dailyLockCountdownUnit"><span className="dailyLockCountdownValue">{fa(String(remaining.hours).padStart(2, '0'))}</span><small>ساعت</small></div>
        <span className="dailyLockCountdownSeparator" aria-hidden="true">:</span>
        <div className="dailyLockCountdownUnit"><span className="dailyLockCountdownValue">{fa(String(remaining.minutes).padStart(2, '0'))}</span><small>دقیقه</small></div>
        <span className="dailyLockCountdownSeparator" aria-hidden="true">:</span>
        <div className="dailyLockCountdownUnit"><span className="dailyLockCountdownValue">{fa(String(remaining.seconds).padStart(2, '0'))}</span><small>ثانیه</small></div>
      </div>
    </div>
  );
}

export function ValidationModal({ data, onClose }) {
  const isDailyLock = data.title === 'این روز هنوز فعال نشده است' || data.title === 'این مرحله هنوز فعال نشده است';

  return <div className="validationModal" id="validationModal"><div className="validationCard">
    <span className="badge">{isDailyLock ? 'یادآوری مهم' : 'تکمیل اطلاعات'}</span>
    <h2 id="validationTitle">{isDailyLock ? 'هنوز زمان مرحله بعدی نرسیده است' : data.title}</h2>
    {isDailyLock ? <>
      <p className="muted">مسیر ۲۸ روزه برای برداشتن قدم‌های کوچک و پیوسته طراحی شده است. هر مرحله پس از تکمیل مرحله قبلی و رسیدن روز تقویمی بعد، در دسترس قرار می‌گیرد.</p>
      <DailyLockCountdown />
      <p className="muted">عجله‌ای نیست؛ به تمرین امروز فرصت بده تا در زندگی‌ات اثر بگذارد. فردا با آمادگی بیشتر، قدم بعدی را بردار.</p>
    </> : <>
      <p className="muted">موارد زیر را بررسی کن تا بتوانی ادامه بدهی:</p>
      <ul id="validationList">{data.items.map((item, i) => <li key={`${item}-${i}`}>{item}</li>)}</ul>
    </>}
    <button className="primary" onClick={onClose}>{buttonLabel('متوجه شدم')}</button>
  </div></div>;
}
export function BookPreviewModal({ preview, onClose, onOpen }) { return <div className="bookPreviewModal" id="bookPreviewModal"><div className="bookPreviewCard"><span className="badge">مطالعه پیشنهادی · اختیاری</span><h2 id="bookPreviewTitle"><AppIcon name="bookOpen" size={19} /> مطالعه پیشنهادی روز {fa(preview.day)}</h2><p className="muted" id="bookPreviewMeta">{fa(preview.meta)}</p><article className="bookPreviewText" id="bookPreviewText">{fa(preview.text)}</article><button className="primary" onClick={onOpen}><AppIcon name="bookOpen" size={17} /> رفتن به کتابخانه اختصاصی</button><button className="secondary" onClick={onClose}>{buttonLabel('فعلاً نمی‌خوانم')}</button></div></div>; }
