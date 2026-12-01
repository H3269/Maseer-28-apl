export function cleanDailyCopy(value, categoryName = '') {
  let text = String(value || '');
  if (categoryName) text = text.replace(/\\{\\s*(?:cat|category|problem)\\s*\\}/gi, categoryName);
  return text
    .replace(/نسخه\\s+(?:سبک|سبک‌تر|کم‌فشار|کم فشار)(?:\\s+و\\s+کم‌فشار)?\\s+برای\\s+[^\\s،؛.]+/giu, '')
    .replace(/تمرکز\\s+امروز\\s*:\\s*[^\\n؛.]+/giu, '')
    .replace(/اقدام\\s+اختصاصی\\s+امروز\\s*:\\s*/giu, '')
    .replace(/روش\\s+اختصاصی\\s+این\\s+مسئله\\s*:\\s*[^\\n]+/giu, '')
    .replace(/\\n{3,}/g, '\\n\\n')
    .replace(/\\s+([،؛.!؟])/g, '$1')
    .replace(/([،؛.!؟])(?=\\S)/g, '$1 ')
    .replace(/[ \\t]{2,}/g, ' ')
    .trim();
}

export function contextualDailyAction(value, categoryName = '') {
  const text = cleanDailyCopy(String(value || ''), categoryName);
  return text && categoryName && !text.includes(categoryName)
    ? `برای مسئله «${categoryName}»، ${text.charAt(0).toLowerCase()}${text.slice(1)}`
    : text;
}
