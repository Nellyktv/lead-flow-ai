export const LLM_TIMEOUT_MS = 15_000;
// Один вызов включает повторы. Агент может вызвать модель дважды за сообщение.
const MAX_LLM_CALLS_PER_MESSAGE = 2;
export const LLM_TOTAL_BUDGET_MS = LLM_TIMEOUT_MS * MAX_LLM_CALLS_PER_MESSAGE;
export const BOT_API_TIMEOUT_MS = 60_000;
