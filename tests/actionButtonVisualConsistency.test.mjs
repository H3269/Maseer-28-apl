import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const screens = await readFile(new URL('../src/features/journey/JourneyScreens.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/styles/original-v72.css', import.meta.url), 'utf8');

test('support actions use the shared icon-divider-label structure', () => {
  for (const label of ['باز کردن پیامک', 'کپی شماره', 'ورود به پشتیبانی تلگرام', 'ورود به کانال مرکز']) {
    assert.ok(screens.includes(`m28ActionText">${label}`), `missing action label: ${label}`);
  }
  assert.ok((screens.match(/m28IconAction/g) || []).length >= 4);
});

test('daily completion action uses the same shared structure', () => {
  assert.match(screens, /className="primary heroAction m28IconAction"[^>]*id="openDailyEntryBtn"/);
  assert.match(screens, /m28ActionText">انجام دادم؛ ثبت نتیجه امروز/);
});

test('shared action styles render a visible icon/text divider', () => {
  assert.match(styles, /\.m28ActionIcon[\s\S]*border-inline-end: 1px solid currentColor/);
  assert.match(styles, /\.m28ActionText/);
});


const actionTheme = await readFile(new URL('../src/styles/iranian-turquoise-preview.css', import.meta.url), 'utf8');
const colorContractStart = actionTheme.lastIndexOf('/* M28 · Color-role consistency for every action control.');
const highSpecificityStart = actionTheme.lastIndexOf('/* Higher-specificity legacy overrides are normalized here as well.');
assert.notEqual(highSpecificityStart, -1, 'legacy high-specificity color overrides must be normalized');
const highSpecificityContract = actionTheme.slice(highSpecificityStart);
assert.notEqual(colorContractStart, -1, 'the final action color contract must exist');
const colorContract = actionTheme.slice(colorContractStart);

test('primary action icons inherit the same foreground color as their labels', () => {
  assert.match(colorContract, /\.app button svg[\s\S]*?color: currentColor !important/);
  assert.match(colorContract, /\.app button\.primary[\s\S]*?color: #FFFFFF !important/);
  assert.match(colorContract, /\.app button\.globalAssistantLauncher[\s\S]*?color: #FFFFFF !important/);
});

test('secondary and return action icons inherit the same foreground color as their labels', () => {
  assert.match(colorContract, /\.app button\.secondary[\s\S]*?color: #173E62 !important/);
  assert.match(colorContract, /\.app button\.libraryBack[\s\S]*?color: #173E62 !important/);
  assert.match(colorContract, /\.app \.m28IconAction \.m28ActionIcon,[\s\S]*?color: inherit !important/);
});

test('navigation, semantic actions, and reader controls keep icon and label colors unified', () => {
  assert.match(colorContract, /\.app \.bottomNav button \.navIcon,[\s\S]*?\.app #dashboard \.quickAction b[\s\S]*?color: inherit !important/);
  assert.match(colorContract, /body #bookReader button svg[\s\S]*?color: currentColor !important/);
});


test('legacy primary, assistant, navigation, and support icon overrides cannot split icon and label colors', () => {
  assert.match(highSpecificityContract, /\.app button\.primary svg,[\s\S]*?color: inherit !important/);
  assert.match(highSpecificityContract, /\.app #dashboard \.quickAction > span svg,[\s\S]*?color: inherit !important/);
  assert.match(highSpecificityContract, /html body \.app \.bottomNav button\.active \.navIcon svg,[\s\S]*?color: inherit !important/);
  assert.match(highSpecificityContract, /\.app > section\.card#support \.contactActions svg,[\s\S]*?color: inherit !important/);
});


test('daily next-day action renders one arrow icon without a duplicate text arrow', () => {
  assert.match(screens, /<AppIcon name="arrow" size=\{17\} \/> رفتن به روز \{fa\(day \+ 1\)\}/);
  assert.doesNotMatch(screens, /رفتن به روز \{fa\(day \+ 1\)\} →/u);
});

test('guide and about-program return actions use the shared secondary role', () => {
  assert.match(screens, /id="howWorks"[\s\S]*?<button className="secondary" onClick=\{onBack\}>\{buttonLabel\('متوجه شدم و بازمی‌گردم'\)\}/);
  assert.match(screens, /id="aboutProgram"[\s\S]*?<button className="secondary" onClick=\{onBack\}>\{buttonLabel\('متوجه شدم و بازمی‌گردم'\)\}/);
});

test('start-new-path actions do not inject or display a redundant arrow', async () => {
  assert.doesNotMatch(screens, /buttonLabel\('شروع مسیر تازه →'\)/);
  assert.doesNotMatch(await readFile(new URL('../src/shared/buttonLabel.jsx', import.meta.url), 'utf8'), /\['شروع مسیر تازه', 'arrow'\]/);
});

test('library start-reading icon and label share the white primary-action foreground', () => {
  assert.match(actionTheme, /\.app \.libraryBook button[\s\S]*?color: #FFFFFF !important/);
  assert.match(actionTheme, /\.app \.libraryBook button svg,[\s\S]*?stroke: currentColor !important/);
});

test('daily next-day button has no arrow icon or text glyph', () => {
  assert.match(screens, /onClick=\{\(\) => onNext\(day \+ 1\)\}>رفتن به روز \{fa\(day \+ 1\)\}/);
  assert.doesNotMatch(screens, /onClick=\{\(\) => onNext\(day \+ 1\)\}><AppIcon name="arrow"/);
});

test('all start-new-path labels are rendered without an arrow suffix or mapped arrow icon', async () => {
  assert.doesNotMatch(screens, /شروع مسیر تازه\s*→/u);
  assert.doesNotMatch(await readFile(new URL('../src/shared/buttonLabel.jsx', import.meta.url), 'utf8'), /\['شروع مسیر تازه',\s*'arrow'\]/);
});

test('library reading action uses white icon, label, and an explicit white divider', async () => {
  const page = await readFile(new URL('../src/features/library/LibraryPage.jsx', import.meta.url), 'utf8');
  assert.match(page, /className="m28IconAction libraryStartReadingAction"/);
  assert.match(page, /className="m28ActionIcon"><AppIcon name="bookOpen"/);
  assert.match(actionTheme, /libraryStartReadingAction > \.m28ActionIcon[\s\S]*?border-inline-end: 1px solid #FFFFFF !important/);
  assert.match(actionTheme, /libraryStartReadingAction > \.m28ActionText[\s\S]*?color: #FFFFFF !important/);
});

test('guide return buttons retain the shared secondary foreground color', () => {
  assert.match(actionTheme, /\.guidePage button\.secondary[\s\S]*?color: #173E62 !important/);
});
