import { getDailyAssistantQuestionById } from './dailyAssistantQuestions.js';

// Deliberately isolated from the shared paid-example engine: this module only uses the current free-day source record.

const clean = (value) => String(value ?? '').trim();
const list = (value) => Array.isArray(value) ? value.map(clean).filter(Boolean) : clean(value) ? [clean(value)] : [];
const paragraph = (...parts) => parts.map(clean).filter(Boolean).join('\n\n');

function extractClosingCriterion(value) {
  for (const line of String(value ?? '').split(/\r?\n/u)) {
    const match = line.trim().match(/^(?:معیار موفقیت|معیار امروز)\s*[:：]\s*(.+)$/u);
    if (match) return match[1].trim();
  }
  return '';
}

function buildObservableExerciseChecks(exercise) {
  const checks = [];
  if (/توصیف کن/u.test(exercise)) checks.push('آیا توصیفی روشن و قابل فهم نوشته‌ای، نه فقط یک عنوان کلی؟');
  if (/ثبت کن|یادداشت کن|بنویس/u.test(exercise)) checks.push('آیا همه مواردی را که دستور خواسته، واقعاً ثبت کرده‌ای؟');
  if (/شناسایی کن|مشخص کن|تعیین کن|انتخاب کن/u.test(exercise)) checks.push('آیا مورد یا انتخاب خواسته‌شده را مشخص کرده‌ای و آن را با حدس یا قضاوت جایگزین نکرده‌ای؟');
  if (/مقایسه کن|تفکیک کن|جدا کن/u.test(exercise)) checks.push('آیا بخش‌های موردنظر را جداگانه نوشته‌ای تا تفاوتشان دیده شود؟');
  if (/برنامه|طراحی کن|گام/u.test(exercise)) checks.push('آیا خروجی برنامه یا گام مشخصی را که دستور خواسته، آماده کرده‌ای؟');
  if (/امتحان کن|اجرا کن|به.?کار ببر/u.test(exercise)) checks.push('آیا همان اقدام را فقط در موقعیت امن و مناسب انجام داده‌ای و نتیجه واقعی را ثبت کرده‌ای؟');
  if (!checks.length) checks.push('آیا خروجی‌ای را که فعل اصلی دستور تمرین می‌خواهد، واقعاً تهیه کرده‌ای؟');
  return checks;
}

function buildFreeSuccessAnswer({ dailyContent, exercise, success }) {
  // When an exercise is replaced, inherited metadata is deliberately cleared.
  // A criterion authored in that same day's closing text is still valid; if
  // none exists, evaluate only the observable instruction, never invent a
  // therapeutic outcome.
  const criterion = success || extractClosingCriterion(dailyContent?.closing);
  const checks = buildObservableExerciseChecks(exercise);
  return paragraph(
    criterion
      ? 'معیار ثبت‌شده موفقیت امروز: ' + criterion
      : 'برای بررسی درست انجام‌شدن، متن تمرین را کنار خروجی خودت بگذار و این موارد را کنترل کن: ' + checks.map((item, index) => (['۱', '۲', '۳', '۴', '۵', '۶'][index] || String(index + 1)) + ') ' + item).join(' '),
    criterion
      ? 'برای سنجش، یک شاهد واقعی از خروجی خودت پیدا کن و بنویس کدام بخش معیار برآورده شده و کدام بخش هنوز نه. تغییر فوری احساس یا نتیجه بیرونی شرط موفقیت نیست.'
      : 'اگر یکی از بخش‌های دستور جا مانده، فقط همان بخش را تکمیل کن؛ لازم نیست کل تمرین را از ابتدا تکرار کنی. انجام‌نشدن کامل تمرین به معنی شکست تو نیست.',
    'متن دقیق تمرین امروز برای مقایسه: ' + exercise,
  );
}
const CONTACT_PATTERN = /(?:با|از|به)\s*(?:فرد|شخص|دوست|همکار|عضو خانواده|درمانگر|مشاور|طرف مقابل)|(?:گفت.?وگو|تماس|پیام|درخواست بازخورد|مطرح کن|در میان بگذار|هماهنگ کن)/u;

function buildFreeDailyAssistantAnswerBody({
  topicId,
  topicName,
  day,
  questionId,
  relationshipSafetyResponse = '',
  dailyContent,
} = {}) {
  const dayNumber = Number(day);
  if (!/^T(?:0[1-9]|[12][0-9]|3[0-4])$/u.test(String(topicId || ''))
    || !Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 3
    || !clean(topicName) || !dailyContent || typeof dailyContent !== 'object') return null;
  if (dailyContent.day != null && Number(dailyContent.day) !== dayNumber) return null;
  if (dailyContent.topic_id && dailyContent.topic_id !== topicId) return null;

  const question = getDailyAssistantQuestionById(topicId, questionId);
  if (!question) return null;
  const exercise = clean(dailyContent.exercise || dailyContent.instructions);
  const action = clean(dailyContent.actionText || dailyContent.action);
  if (!exercise || !action) return null;

  const title = clean(dailyContent.title) || 'تمرین امروز';
  const objective = clean(dailyContent.learning_objective || dailyContent.objective);
  const skill = clean(dailyContent.target_skill || dailyContent.skill);
  const exampleExercise = clean(dailyContent.exerciseExample || dailyContent.exercise_example);
  const exampleAction = clean(dailyContent.actionExample || dailyContent.action_example);
  const light = clean(dailyContent.lightVersion || dailyContent.lightExerciseText || dailyContent.lightActionVersion);
  const success = clean(dailyContent.success_criterion || dailyContent.successCriterion);
  const stop = list(dailyContent.stop_conditions || dailyContent.stopConditions
    || dailyContent.stopCondition || dailyContent.stop_condition_text);
  const support = clean(dailyContent.when_to_seek_human_support || dailyContent.whenToSeekHumanSupport);
  const duration = Number(dailyContent.duration_minutes ?? dailyContent.durationMinutes);
  const unsafeInteraction = relationshipSafetyResponse === 'unsafe'
    || dailyContent.relationship_safety_gate_restriction === true;
  const elevatedRisk = ['high', 'moderate'].includes(clean(dailyContent.risk_level));
  const controlContext = clean(dailyContent.control_context);
  const coerciveControl = topicId === 'T31' && elevatedRisk
    && ['relationship_power_safety', 'interpersonal_coercive_control'].includes(controlContext);
  const requiresContact = CONTACT_PATTERN.test(exercise) || CONTACT_PATTERN.test(action);
  const topic = clean(topicName);

  if (unsafeInteraction || coerciveControl) {
    const safety = paragraph(
      'در روز ' + dayNumber + ' از موضوع «' + topic + '»، ایمنی و اختیار تو و دیگران مقدم بر اجرای تمرین است.',
      'بخش نیازمند تماس، گفت‌وگو، مواجهه یا اقدام بین‌فردی را انجام نده و برای انجام آن موقعیت نساز.',
      'فعلاً فقط اگر برایت امن و قابل‌تحمل است، یک یادداشت خصوصی درباره احساس، نیاز و انتخاب خودت بنویس؛ اگر همین کار هم فشار را بیشتر می‌کند، استراحت کن.',
      stop.length ? 'شرایط توقف ثبت‌شده: ' + stop.join(' ') : '',
      support,
    );
    if (['action_meaning', 'action_example', 'talk_other', 'can_change'].includes(question.kind)) return safety;
  }

  switch (question.kind) {
    case 'exercise_meaning':
      return paragraph(
        'تمرین روز ' + dayNumber + ' با عنوان «' + title + '» این است: ' + exercise,
        objective ? 'هدف ثبت‌شده تمرین: ' + objective : '',
        skill ? 'مهارت مورد تمرین: ' + skill : '',
        'این پاسخ فقط متن و هدف ثبت‌شده همین روز را روشن می‌کند؛ نتیجه‌ای را تضمین نمی‌کند.',
      );
    case 'exercise_example':
      return exampleExercise
        ? paragraph('نمونه ثبت‌شده برای تمرین امروز:', exampleExercise, 'اگر شرایط تو متفاوت است، خودت را مجبور به اجرای این نمونه نکن.')
        : paragraph('برای تمرین روز ' + dayNumber + ' نمونه جداگانه‌ای در محتوای رایگان همین روز ثبت نشده است.', 'متن دقیق تمرین: ' + exercise, 'برای جلوگیری از ساختن سناریوی نادرست، مثال ساختگی را به‌عنوان دستور برنامه ارائه نمی‌کنم.');
    case 'action_meaning':
      return paragraph(
        'اقدام اختصاصی روز ' + dayNumber + ' این است: ' + action,
        'تمرین، کار یادگیری امروز است؛ اقدام اختصاصی، به‌کارگیری آن در یک موقعیت واقعی و امن است.',
        'اگر موقعیت مناسب و امنی پیش نیامده، آن را ایجاد نکن و اقدام را به فرصت طبیعی دیگری موکول کن.',
      );
    case 'action_example':
      return exampleAction
        ? paragraph('نمونه ثبت‌شده برای اقدام امروز:', exampleAction, 'فقط در صورت تناسب شرایط و وجود امنیت و رضایت آزادانه قابل استفاده است.')
        : paragraph('برای اقدام اختصاصی امروز نمونه جداگانه‌ای در محتوای رایگان ثبت نشده است.', 'متن دقیق اقدام: ' + action, 'رفتار یا موقعیت دیگری را حدس نمی‌زنم و نمونه ساختگی را به‌جای محتوای تأییدشده نمی‌گذارم.');
    case 'light_version':
      return paragraph(
        light ? 'نسخه سبک ثبت‌شده برای امروز: ' + light : 'برای امروز نسخه سبک تأییدشده‌ای ثبت نشده است؛ بنابراین تمرین یا اقدام جایگزین نمی‌سازم.',
        'اگر انجام تمرین مناسب یا امن نیست، مکث کن و در فرصت مناسب برگرد. بخش ایمنی‌محور را خودسرانه تغییر نده.',
      );
    case 'success':
      return buildFreeSuccessAnswer({ dailyContent, exercise, success });
    case 'stop':
    case 'distress_increased':
    case 'anger_increased':
    case 'anxiety_increased':
    case 'fear_increased':
    case 'hostility_increased':
    case 'jealousy_increased':
    case 'grief_increased':
    case 'guilt_increased':
    case 'dependency_increased':
    case 'procrastination_increased':
    case 'sleep_distress':
    case 't11_distress':
    case 'boundary_distress':
    case 'loneliness_increased':
    case 'motivation_distress':
    case 'confidence_distress':
    case 'rumination_distress':
    case 'relationship_distress':
    case 'self_hatred_distress':
    case 'self_blame_distress':
    case 'perfectionism_distress':
    case 'avoidance_distress':
    case 'stress_distress':
    case 'worthlessness_distress':
    case 'emotion_regulation_distress':
    case 'resentment_distress':
    case 'shame_distress':
    case 'judgment_fear_distress':
    case 'failure_fear_distress':
    case 'rejection_fear_distress':
    case 'doubt_distress':
    case 'control_distress':
    case 'demotivation_distress':
    case 'self_criticism_distress':
    case 'other_topic_distress':
      return paragraph(
        'اگر فشار روانی بیشتر شد، احساس ناایمنی ایجاد شد یا ادامه تمرین آزاردهنده بود، همان لحظه تمرین را متوقف کن. لازم نیست ناراحتی را تحمل کنی.',
        stop.length ? 'شرایط توقف ثبت‌شده برای همین روز: ' + stop.join(' ') : '',
        support,
        'اگر احتمال آسیب فوری به خودت یا فرد دیگری وجود دارد، تنها نمان و از فرد قابل اعتماد یا خدمات اضطراری محل زندگی کمک فوری بگیر.',
      );
    case 'no_event':
      return paragraph(
        'اگر امروز موقعیت طبیعی و مناسبی برای تمرین پیش نیامده، عقب نمانده‌ای و لازم نیست موقعیت دشواری بسازی.',
        'می‌توانی فقط ثبت کنی «امروز موقعیت مرتبطی پیش نیامد» و به فرصت طبیعی بعدی موکول کنی.',
      );
    case 'not_done':
      return paragraph(
        'اگر تمرین امروز انجام نشد، خودت را سرزنش نکن و چند روز را یک‌جا جبران نکن.',
        light ? 'نسخه سبک ثبت‌شده: ' + light : 'نسخه سبک تأییدشده‌ای برای امروز ثبت نشده است.',
        'در فرصت مناسب به همین روز برگرد و بعد به ترتیب ادامه بده.',
      );
    case 'talk_other':
      return paragraph(
        'گفت‌وگو با فرد دیگری فقط وقتی مطرح است که متن تمرین صریحاً آن را بخواهد و انجامش امن و داوطلبانه باشد.',
        requiresContact ? 'در متن امروز به تعامل اشاره شده است؛ فقط با رضایت آزادانه و امکان واقعی توقف اقدام کن.' : 'در متن تمرین و اقدام امروز الزام قطعی به گفت‌وگو با فرد دیگری ثبت نشده است.',
        'اگر تهدید، ترس، اجبار یا احتمال تلافی وجود دارد، تماس مستقیم را به خودت تحمیل نکن.',
      );
    case 'can_change':
      return paragraph(
        'می‌توانی زمان یا مکان امن انجام تمرین را با شرایطت هماهنگ کنی، اما هدف اصلی و شرط‌های ایمنی را تغییر نده.',
        'متن اصلی تمرین: ' + exercise,
        'اگر تغییر پیشنهادی شامل مواجهه، افشاگری یا تماس با فرد دیگری است، بدون بررسی ایمنی و رضایت آزادانه آن را اجرا نکن.',
      );
    case 'duration':
      return paragraph(
        Number.isFinite(duration) && duration > 0
          ? 'زمان ثبت‌شده برای تمرین امروز حدود ' + duration + ' دقیقه است؛ این عدد الزام درمانی یا آزمون سرعت نیست.'
          : 'برای تمرین امروز زمان مشخصی ثبت نشده است؛ بنابراین دقیقه‌ای حدس نمی‌زنم.',
        'کیفیت و ایمنی را فدای زمان نکن و در صورت خستگی مکث کن.',
      );
    case 'exercise_action_difference':
      return paragraph(
        'در روز ' + dayNumber + ' از موضوع «' + topic + '»، تمرین امروز برای یادگیری یا تمرین مهارت است:',
        exercise,
        'اقدام اختصاصی همین روز، به‌کارگیری آن مهارت در یک موقعیت واقعی و امن است:',
        action,
        'ممکن است فرصت اقدام در همان روز پیش نیاید؛ موقعیت دشوار یا ناامن ایجاد نکن.',
      );
    default:
      return null;
  }
}


// Keep every prepared answer explicitly bound to the active topic/day, including
// examples and safety/fallback branches whose body may otherwise say only "today".
export function buildFreeDailyAssistantAnswer(options = {}) {
  const answer = buildFreeDailyAssistantAnswerBody(options);
  if (typeof answer !== 'string' || !answer.trim()) return answer;
  const dayNumber = Number(options.day);
  const topic = clean(options.topicName);
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 3 || !topic) return answer;
  return paragraph('این پاسخ مربوط به روز ' + dayNumber + ' از موضوع «' + topic + '» است.', answer);
}
