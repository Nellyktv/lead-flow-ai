import { Bot, GrammyError, type BotConfig, type Context } from 'grammy';
import { createBotApi } from './api/bot.api.js';
import { handleInvite } from './handlers/invite.handler.js';
import { handleMessage } from './handlers/message.handler.js';
import {
  handleNewLead,
  handleNewLeadCallback,
  NEW_LEAD_CALLBACK_DATA,
} from './handlers/new-lead.handler.js';
import { handleOwnerCard } from './handlers/owner-card.handler.js';
import { handleStart } from './handlers/start.handler.js';
import { handleUnsupported } from './handlers/unsupported.handler.js';
import { createBotService } from './services/bot.service.js';
import { createOwnerCardService } from './services/owner-card.service.js';

interface BotOptions {
  token: string;
  apiBaseUrl: string;
  serviceToken: string;
  ownerTelegramId: string;
  botInfo?: BotConfig<Context>['botInfo'];
}

const reportUpdateError = (error: unknown) => {
  const replyFailed =
    error instanceof GrammyError && error.method === 'sendMessage';
  console.error(
    replyFailed ? 'Telegram reply failed' : 'Telegram update handling failed',
  );
};

export const createBot = ({
  token,
  apiBaseUrl,
  serviceToken,
  ownerTelegramId,
  botInfo,
}: BotOptions) => {
  const bot = new Bot(token, { botInfo });
  const api = createBotApi(apiBaseUrl, serviceToken);
  const service = createBotService(api);
  const ownerCard = createOwnerCardService(api, bot.api, ownerTelegramId);

  bot.use(async (_ctx, next) => {
    try {
      await next();
    } catch (error) {
      reportUpdateError(error);
    }
  });
  bot.catch(({ error }) => reportUpdateError(error));

  bot.callbackQuery(
    NEW_LEAD_CALLBACK_DATA,
    handleNewLeadCallback(service.newLead),
  );
  bot.on(
    'callback_query:data',
    handleOwnerCard(ownerCard.changeStatus, ownerTelegramId),
  );

  const privateChat = bot.on('message').chatType('private');
  privateChat.command('start', handleStart(service.start, service.newLead));
  privateChat.command('new', handleNewLead(service.newLead));
  privateChat.command('invite', handleInvite(service.invite, ownerTelegramId));
  privateChat.on(
    'message:text',
    handleMessage(service.message, ownerCard.send),
  );
  privateChat.use(handleUnsupported);

  return bot;
};
