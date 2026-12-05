import { answerPageAssistantQuestion, getPageAssistantContext } from './pageAssistantContext.js';
import { answerPageSpecificQuestion } from './pageAssistantPrompts.js';

export function makePageAssistantPageTurn({ screen, text, libraryContext = null } = {}) {
  const message = String(text ?? '').trim();
  if (!message) return Object.freeze({ status: 'invalid_input', message: 'پیام خالی است.', knowledge: Object.freeze([]), conversationState: null });
  if (message.length > 3000) return Object.freeze({ status: 'input_too_long', message: 'پیام بیش از حد طولانی است.', knowledge: Object.freeze([]), conversationState: null });
  const reply = answerPageSpecificQuestion({ screen, message })
    || answerPageAssistantQuestion({ screen, message, libraryContext });
  const context = getPageAssistantContext(screen);
  return Object.freeze({
    status: reply ? 'page_guidance_available' : 'prepared_question_required',
    message: reply || 'برای این بخش پاسخ آماده‌ای در دسترس نیست.',
    knowledge: Object.freeze([]),
    page_context: context.screen,
    conversationState: null,
  });
}
