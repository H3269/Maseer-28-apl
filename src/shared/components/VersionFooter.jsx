import React, { useEffect, useState } from 'react';
import {
  formatPublishedAtFa,
  isValidReleaseMetadata,
  toPersianDigits,
} from '../releaseMetadata.js';

export default function VersionFooter() {
  const [metadata, setMetadata] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const url = `${import.meta.env.BASE_URL}version.json?refresh=${Date.now()}`;
    fetch(url, { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('release_metadata_unavailable');
        return response.json();
      })
      .then((value) => {
        if (!cancelled && isValidReleaseMetadata(value)) setMetadata(value);
      })
      .catch(() => {
        if (!cancelled) setMetadata(null);
      });
    return () => { cancelled = true; };
  }, []);

  if (!metadata) return null;

  const version = toPersianDigits(metadata.version);
  const isPublished = metadata.channel === 'production';
  const dateValue = isPublished ? metadata.publishedAt : metadata.buildAt;
  const date = dateValue ? formatPublishedAtFa(dateValue) : '';

  return (
    <aside className="releaseFooter" dir="rtl" aria-label="اطلاعات نسخه برنامه">
      <div
        className="releaseFooterVersion"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '32px', width: '100%' }}
      >
        <>
          <span className="releaseFooterVersionNumber">نسخه {version}</span>
          {date && <span className="releaseFooterDate">{isPublished ? `انتشار: ${date}` : `ساخت: ${date}`}</span>}
          <span className="releaseFooterStatus">{isPublished ? 'منتشرشده' : 'آماده آزمون'}</span>
        </>
      </div>
      <span className="releaseFooterOwner">کلیه حقوق مادی و معنوی این اثر متعلق به مرکز هیپنوتراپی شفا است.</span>
    </aside>
  );
}
