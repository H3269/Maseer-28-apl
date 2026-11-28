import React from 'react';
import { toPersianDigits } from '../releaseMetadata.js';

export default function ReleaseNotesModal({ metadata, onAcknowledge }) {
  const version = toPersianDigits(metadata.version);
  return (
    <div className="validationModal releaseNotesModal" id="releaseNotesModal" role="dialog" aria-modal="true" aria-labelledby="releaseNotesTitle">
      <section className="validationCard releaseNotesCard">
        <span className="badge">نسخه تازه منتشر شده</span>
        <h2 id="releaseNotesTitle">تغییرات نسخه جدید مسیر ۲۸</h2>
        <p className="muted">نسخه {version} منتشر شده است. در این نسخه:</p>
        <ul className="releaseNotesList">
          {metadata.releaseNotes.map((note, index) => <li key={`${metadata.sourceCommit}-${index}`}>{note}</li>)}
        </ul>
        <button className="primary" type="button" onClick={onAcknowledge}>متوجه شدم</button>
      </section>
    </div>
  );
}
