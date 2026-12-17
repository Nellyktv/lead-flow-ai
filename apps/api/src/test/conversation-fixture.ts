import type { Lead, Message } from '@prisma/client';
import type { BusinessConfig } from 'shared';
import { afterEach, beforeEach, vi } from 'vitest';
import { createDb } from '../db.js';
import type { LlmClient } from '../integrations/llm/index.js';
import { createConversationService } from '../service/conversation-service.js';
import {
  botTestConfig,
  TEST_LEAD_FIELDS,
  TEST_LEAD_TEXT,
  TEST_SAVE_LEAD,
} from './bot-fixtures.js';

export const TELEGRAM_ID = '99999992';
const CLIENT = {
  id: 'test-client',
  telegramId: TELEGRAM_ID,
  trialMode: false,
  inviteId: 'test-invite',
};
export const MODEL_CLIENT = {
  id: 'test-model-usage',
  telegramId: 'lead-flow:model-usage',
  trialMode: false,
  inviteId: null,
};
export const CONVERSATION = {
  id: 'test-conversation',
  clientId: CLIENT.id,
  activeFor: CLIENT.id,
  closedByUpdateId: null,
  clarificationsAsked: 0,
  createdAt: new Date(0),
};
export const LEAD: Lead = {
  id: 'clzn9q80d0000spc0frf36s7q',
  conversationId: CONVERSATION.id,
  status: 'new',
  isDemo: false,
  fields: TEST_LEAD_FIELDS,
  missing: [],
  createdAt: new Date(0),
  ownerReminderSentAt: null,
  reminderSentAt: null,
};
export const MESSAGE = {
  telegramId: TELEGRAM_ID,
  updateId: 1,
  text: TEST_LEAD_TEXT,
};
export const SUPPLEMENT = {
  telegramId: TELEGRAM_ID,
  updateId: 2,
  text: 'Можно связаться утром 🌞',
};

export const useConversationFixture = (
  config: BusinessConfig = botTestConfig,
) => {
  let db: ReturnType<typeof createDb>;
  let handleMessage: ReturnType<
    typeof createConversationService
  >['handleMessage'];
  let storedMessages: Message[];
  let storedLead: Lead | null;
  let completedTransactions: number;
  const chat = vi.fn<LlmClient['chat']>();

  beforeEach(() => {
    db = createDb('postgresql://test:test@127.0.0.1:1/unused');
    storedMessages = [];
    storedLead = null;
    completedTransactions = 0;
    chat.mockReset();
    chat.mockResolvedValue(TEST_SAVE_LEAD);
    vi.spyOn(db, '$transaction').mockImplementation(async (run) => {
      const result = await run(db);
      completedTransactions++;
      return result;
    });
    vi.spyOn(db.client, 'findUnique').mockResolvedValue(CLIENT);
    vi.spyOn(db.client, 'upsert').mockResolvedValue(MODEL_CLIENT);
    vi.spyOn(db.dailyUsage, 'createMany').mockResolvedValue({ count: 1 });
    vi.spyOn(db.dailyUsage, 'updateMany').mockResolvedValue({ count: 1 });
    vi.spyOn(db.conversation, 'upsert').mockResolvedValue(CONVERSATION);
    vi.spyOn(db.message, 'findUnique').mockImplementation(({ where }) => {
      const message = storedMessages.find(
        ({ updateId, text }) =>
          updateId === where.updateId && text === where.text,
      );
      const reply = message
        ? (storedMessages.find(({ replyToId }) => replyToId === message.id) ??
          null)
        : null;
      const result = message
        ? {
            ...message,
            conversation: CONVERSATION,
            reply,
          }
        : null;
      return Promise.resolve(result) as ReturnType<
        typeof db.message.findUnique
      >;
    });
    vi.spyOn(db.message, 'create').mockImplementation(({ data }) => {
      const message: Message = {
        id: storedMessages.length + 1,
        conversationId: CONVERSATION.id,
        from: data.from,
        text: data.text,
        updateId: data.updateId == null ? null : BigInt(data.updateId),
        replyToId: 'replyToId' in data ? (data.replyToId ?? null) : null,
        replyLeadId: data.replyLeadId ?? null,
        createdAt: new Date(0),
      };
      storedMessages.push(message);
      return Promise.resolve(message) as ReturnType<typeof db.message.create>;
    });
    vi.spyOn(db.message, 'findMany').mockImplementation(
      () =>
        Promise.resolve(storedMessages) as ReturnType<
          typeof db.message.findMany
        >,
    );
    vi.spyOn(db.lead, 'findUnique').mockImplementation(
      () =>
        Promise.resolve(storedLead) as ReturnType<typeof db.lead.findUnique>,
    );
    vi.spyOn(db.lead, 'create').mockImplementation(() => {
      storedLead = LEAD;
      return Promise.resolve(LEAD) as ReturnType<typeof db.lead.create>;
    });

    ({ handleMessage } = createConversationService({
      db,
      llm: { chat },
      config,
    }));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.$disconnect();
  });

  return {
    get db() {
      return db;
    },
    get handleMessage() {
      return handleMessage;
    },
    get storedMessages() {
      return storedMessages;
    },
    get storedLead() {
      return storedLead;
    },
    get completedTransactions() {
      return completedTransactions;
    },
    chat,
  };
};
