const RUNTIME_TEXT_FIELDS = Object.freeze([
  'title', 'intro', 'exercise', 'actionText', 'closing',
  'lightExerciseText', 'lightActionText', 'progressActionText',
  'restExerciseText', 'restActionText', 'exerciseExample', 'actionExample',
]);

const DAILY_RUNTIME_METADATA_FIELDS = Object.freeze([
  'objective', 'skill', 'mechanism', 'lightVersion', 'progressVersion', 'restVersion',
  'successCriterion', 'reflectionQuestion', 'stopCondition', 'stopConditions',
  'contraindications', 'whenToSeekHumanSupport', 'durationMinutes', 'durationStatus',
  'exerciseType', 'sourceIds', 'evidenceGrade', 'subtopicId', 'subtopicIds',
  'subtopicMappingStatus', 'duration_minutes', 'duration_status', 'exercise_type',
  'risk_level', 'evidence_grade', 'source_ids', 'subtopic_ids', 'subtopic_mapping_status',
  'stop_conditions', 'when_to_seek_human_support', 'learning_objective', 'target_skill',
  'teaching_point', 'instructions', 'success_criterion', 'reflection_prompt',
  'stop_condition_text',
]);


// Safety metadata is part of the canonical daily record contract for every
// topic, not only the legacy topic-specific metadata migrations below.
const SAFETY_RUNTIME_METADATA_FIELDS = Object.freeze([
  'risk_level', 'safety_rule_ids', 'stop_conditions', 'contraindications',
  'when_to_seek_human_support', 'subtopic_ids', 'control_context',
  'relationship_safety_action_requires_confirmation',
]);

export function mergeDailyTextOverrides(content, overrides) {
  if (!content || typeof content !== 'object' || !overrides || typeof overrides !== 'object') {
    return content;
  }

  const baseCategories = content.categories;
  const overrideCategories = overrides.categories;
  if (!baseCategories || typeof baseCategories !== 'object'
    || !overrideCategories || typeof overrideCategories !== 'object') {
    return content;
  }

  const categories = { ...baseCategories };
  for (const [categoryKey, overrideCategory] of Object.entries(overrideCategories)) {
    const baseCategory = categories[categoryKey];
    if (!baseCategory || !Array.isArray(baseCategory.days) || !Array.isArray(overrideCategory?.days)) {
      continue;
    }

    const overridesByDay = new Map(
      overrideCategory.days
        .filter((item) => Number.isInteger(Number(item?.day)))
        .map((item) => [Number(item.day), item])
    );

    categories[categoryKey] = {
      ...baseCategory,
      days: baseCategory.days.map((day) => {
        const replacement = overridesByDay.get(Number(day?.day));
        if (!replacement) return day;
        const textOverrides = Object.fromEntries(
          RUNTIME_TEXT_FIELDS
            .filter((field) => typeof replacement[field] === 'string' && replacement[field].trim())
            .map((field) => [field, replacement[field]]),
        );
        const isT11Record = categoryKey === 'عادت‌های تکراری'
          && (day?.topic_id === 'T11'
            || /^عادت‌های تکراری-[0-9]{1,2}$/u.test(String(day?.id || ''))
            || /^T11-D[0-9]{1,2}$/i.test(String(day?.id || '')));
        const isT12Record = categoryKey === 'مرزبندی و نه گفتن'
          && (day?.topic_id === 'T12'
            || /^مرزبندی و نه گفتن-[0-9]{1,2}$/u.test(String(day?.id || ''))
            || /^T12-D[0-9]{1,2}$/i.test(String(day?.id || '')));
        const isT07Record = categoryKey === 'احساس گناه'
          && (day?.topic_id === 'T07'
            || /^احساس گناه-[0-9]{1,2}$/u.test(String(day?.id || ''))
            || /^T07-D[0-9]{1,2}$/i.test(String(day?.id || '')));
        const isT08Record = categoryKey === 'وابستگی عاطفی'
          && (day?.topic_id === 'T08'
            || /^وابستگی عاطفی-[0-9]{1,2}$/u.test(String(day?.id || ''))
            || /^T08-D[0-9]{1,2}$/i.test(String(day?.id || '')));
        // Day overlays may replace the exercise while the source record still
        // contains metadata authored for the previous exercise. Merge explicit
        // metadata for every topic and invalidate inherited success/reflection
        // criteria when their exercise source changes without a replacement.
        const runtimeMetadata = Object.fromEntries(DAILY_RUNTIME_METADATA_FIELDS
          .filter((field) => Object.prototype.hasOwnProperty.call(replacement, field))
          .map((field) => [field, replacement[field]]));
        const exerciseChanged = typeof replacement.exercise === 'string'
          && replacement.exercise.trim()
          && replacement.exercise !== day.exercise;
        const hasReplacementSuccessCriterion = Object.prototype.hasOwnProperty.call(replacement, 'success_criterion')
          || Object.prototype.hasOwnProperty.call(replacement, 'successCriterion');
        const hasReplacementReflection = Object.prototype.hasOwnProperty.call(replacement, 'reflection_prompt')
          || Object.prototype.hasOwnProperty.call(replacement, 'reflectionQuestion');
        const staleExerciseMetadata = exerciseChanged ? {
          ...(!hasReplacementSuccessCriterion ? { success_criterion: null, successCriterion: null } : {}),
          ...(!hasReplacementReflection ? { reflection_prompt: null, reflectionQuestion: null } : {}),
        } : {};
        const safetyMetadata = Object.fromEntries(SAFETY_RUNTIME_METADATA_FIELDS
          .filter((field) => Object.prototype.hasOwnProperty.call(replacement, field))
          .map((field) => [field, replacement[field]]));
        if (isT07Record || isT08Record) {
          if (!Object.hasOwn(runtimeMetadata, 'instructions') && typeof replacement.exercise === 'string') {
            runtimeMetadata.instructions = replacement.exercise;
          }
          if (!Object.hasOwn(runtimeMetadata, 'action') && typeof replacement.actionText === 'string') {
            runtimeMetadata.action = replacement.actionText;
          }
        }
        return { ...day, ...textOverrides, ...staleExerciseMetadata, ...safetyMetadata, ...runtimeMetadata };
      }),
    };
  }

  return { ...content, categories };
}
