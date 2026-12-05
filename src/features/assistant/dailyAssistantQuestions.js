const DISTRESS_KIND_BY_TOPIC = Object.freeze({
  T01: 'anger_increased', T02: 'anxiety_increased', T03: 'fear_increased',
  T04: 'hostility_increased', T05: 'jealousy_increased', T06: 'grief_increased',
  T07: 'guilt_increased', T08: 'dependency_increased', T09: 'procrastination_increased',
  T10: 'sleep_distress', T11: 't11_distress', T12: 'boundary_distress',
  T13: 'loneliness_increased', T14: 'motivation_distress', T15: 'confidence_distress',
  T16: 'rumination_distress', T17: 'relationship_distress', T18: 'self_hatred_distress',
  T19: 'self_blame_distress', T20: 'perfectionism_distress', T21: 'avoidance_distress',
  T22: 'stress_distress', T23: 'worthlessness_distress', T24: 'emotion_regulation_distress',
  T25: 'resentment_distress', T26: 'shame_distress', T27: 'judgment_fear_distress',
  T28: 'failure_fear_distress', T29: 'rejection_fear_distress', T30: 'doubt_distress',
  T31: 'control_distress', T32: 'demotivation_distress', T33: 'self_criticism_distress',
  T34: 'other_topic_distress',
});
const QUESTION_DEFINITIONS = Object.freeze([
  { id: 'q01', label: 'منظور از تمرین امروز چیست؟', value: 'منظور از تمرین امروز چیست؟', kind: 'exercise_meaning' },
  { id: 'q02', label: 'برای تمرین امروز یک مثال می‌زنی؟', value: 'برای تمرین امروز یک مثال می‌زنی؟', kind: 'exercise_example' },
  { id: 'q03', label: 'منظور از اقدام اختصاصی امروز چیست؟', value: 'منظور از اقدام اختصاصی امروز چیست؟', kind: 'action_meaning' },
  { id: 'q04', label: 'برای اقدام امروز یک مثال می‌زنی؟', value: 'برای اقدام امروز یک مثال می‌زنی؟', kind: 'action_example' },
  { id: 'q05', label: 'اگر انجام کاملش برایم سخت بود چه کنم؟', value: 'اگر انجام کاملش برایم سخت بود چه کنم؟', kind: 'light_version' },
  { id: 'q06', label: 'از کجا بفهمم درست انجامش داده‌ام؟', value: 'از کجا بفهمم درست انجامش داده‌ام؟', kind: 'success' },
  { id: 'q07', label: 'چه زمانی باید تمرین امروز را متوقف کنم؟', value: 'چه زمانی باید تمرین امروز را متوقف کنم؟', kind: 'stop' },
  { id: 'q08', label: 'اگر امروز نمونه یا آمادگی انجام تمرین را نداشتم چه کنم؟', value: 'اگر امروز نمونه یا آمادگی انجام تمرین را نداشتم چه کنم؟', kind: 'no_event' },
  { id: 'q09', label: 'تمرین و اقدام امروز چه تفاوتی دارند؟', value: 'تمرین و اقدام امروز چه تفاوتی دارند؟', kind: 'exercise_action_difference' },
  { id: 'q10', label: 'اگر تمرین را انجام ندادم یا فراموش کردم چه کنم؟', value: 'اگر تمرین را انجام ندادم یا فراموش کردم چه کنم؟', kind: 'not_done' },
  { id: 'q11', label: 'اگر هنگام تمرین فشار یا ناراحتی‌ام بیشتر شد چه کنم؟', value: 'اگر هنگام تمرین فشار یا ناراحتی‌ام بیشتر شد چه کنم؟', kind: 'distress_increased' },
  { id: 'q12', label: 'آیا لازم است حتماً با فرد دیگری صحبت کنم؟', value: 'آیا لازم است حتماً با فرد دیگری صحبت کنم؟', kind: 'talk_other' },
  { id: 'q13', label: 'می‌توانم تمرین را تغییر بدهم یا به روش خودم انجام بدهم؟', value: 'می‌توانم تمرین را تغییر بدهم یا به روش خودم انجام بدهم؟', kind: 'can_change' },
  { id: 'q14', label: 'این تمرین چقدر زمان می‌برد؟', value: 'این تمرین چقدر زمان می‌برد؟', kind: 'duration' },
]);
function toDayNumber(value) {
  const normalized = String(value ?? '').replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  const parsed = Number(normalized);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 28 ? parsed : null;
}
export function getDailyAssistantQuestionById(topicId, questionId) {
  const id = String(questionId ?? '').trim();
  if (!Object.hasOwn(DISTRESS_KIND_BY_TOPIC, topicId) || !/^q(?:0[1-9]|1[0-4])$/u.test(id)) return null;
  const question = QUESTION_DEFINITIONS.find((item) => item.id === id);
  if (!question) return null;
  return Object.freeze({ ...question, kind: id === 'q11' ? DISTRESS_KIND_BY_TOPIC[topicId] : question.kind });
}
export function getDailyAssistantPromptGroups(day, topicId) {
  const dayNumber = toDayNumber(day);
  if (!dayNumber || !Object.hasOwn(DISTRESS_KIND_BY_TOPIC, topicId)) return [];
  const questions = QUESTION_DEFINITIONS.map((item) => getDailyAssistantQuestionById(topicId, item.id));
  return [
    { label: 'فهم تمرین روز ' + dayNumber, questions: questions.slice(0, 2) },
    { label: 'فهم اقدام اختصاصی روز ' + dayNumber, questions: questions.slice(2, 4) },
    { label: 'تفاوت تمرین و اقدام', questions: [questions[8]] },
    { label: 'اجرا و موانع', questions: [questions[4], questions[7], questions[9], questions[12], questions[13]] },
    { label: 'ارزیابی و ایمنی', questions: [questions[5], questions[6], questions[10], questions[11]] },
  ];
}
