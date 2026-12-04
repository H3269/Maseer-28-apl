import React from 'react';
import { formatPublishedAtFa, toPersianDigits } from '../releaseMetadata.js';
import { buttonLabel } from '../buttonLabel.jsx';

// Keep release copy user-facing and stable; implementation-level file changes never appear here.
const DEFAULT_RELEASE_NOTES = [
  'به‌روزرسانی رابط کاربری',
  'بهبود تجربه کاربری و خوانایی بخش‌های برنامه',
  'بهینه‌سازی عملکرد و پایداری برنامه',
];

export default function ReleaseNotesModal({ metadata, onAcknowledge }) {
  const version = toPersianDigits(metadata.version);
  const isPreview = metadata.channel === 'preview';
  const publishedDate = !isPreview && metadata.publishedAt
    ? formatPublishedAtFa(metadata.publishedAt)
    : '';
  return (
    <div className="validationModal releaseNotesModal" id="releaseNotesModal" role="dialog" aria-modal="true" aria-labelledby="releaseNotesTitle">
      <section className="validationCard releaseNotesCard">
        <span className="badge">{isPreview ? 'پیش‌نمایش نسخه آزمایشی' : 'نسخه تازه منتشر شده'}</span>
        <h2 id="releaseNotesTitle">تغییرات نسخه جدید مسیر ۲۸</h2>
        <p className="muted">
          {isPreview
            ? `پیش‌نمایش نسخه ${version}؛ تغییرات این نسخه:`
            : `نسخه ${version} منتشر شده است${publishedDate ? ` در ${publishedDate}` : ''}. تغییرات این نسخه:`}
        </p>
        <ul className="releaseNotesList">
          {DEFAULT_RELEASE_NOTES.map((note) => <li className="muted" key={note}>{note}</li>)}
        </ul>
        <button className="primary" type="button" onClick={onAcknowledge}>{buttonLabel('متوجه شدم')}</button>
      </section>
    </div>
  );
}
