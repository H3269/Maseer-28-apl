import React from 'react';
import { formatPublishedAtFa, toPersianDigits } from '../releaseMetadata.js';
import { buttonLabel } from '../buttonLabel.jsx';

export default function ReleaseNotesModal({ metadata, onAcknowledge }) {
  const version = toPersianDigits(metadata.version);
  const isPreview = metadata.channel === 'preview';
  const displayDate = formatPublishedAtFa(isPreview ? metadata.buildAt : metadata.publishedAt);
  return (
    <div className="validationModal releaseNotesModal" id="releaseNotesModal" role="dialog" aria-modal="true" aria-labelledby="releaseNotesTitle">
      <section className="validationCard releaseNotesCard">
        <span className="badge">{isPreview ? 'پیش‌نمایش نسخه آزمایشی' : 'نسخه تازه منتشر شده'}</span>
        <h2 id="releaseNotesTitle">تغییرات نسخه جدید مسیر ۲۸</h2>
        <p className="muted">
          {isPreview
            ? `پیش‌نمایش نسخه ${version}${displayDate ? ` در ${displayDate}` : ''}؛ تغییرات این نسخه:`
            : `نسخه ${version} منتشر شده است${displayDate ? ` در ${displayDate}` : ''}. تغییرات این نسخه:`}
        </p>
        <ul className="releaseNotesList">
          {metadata.releaseNotes.map((note, index) => <li className="muted" key={`${metadata.sourceCommit}-${index}`}>{note}</li>)}
        </ul>
        <button className="primary" type="button" onClick={onAcknowledge}>{buttonLabel('متوجه شدم')}</button>
      </section>
    </div>
  );
}
