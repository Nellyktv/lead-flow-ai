import type { Context } from 'grammy';
import ru from '../i18n/ru.json' with { type: 'json' };

export const handleUnsupported = async (ctx: Context) => {
  await ctx.reply(ru.textOnly);
};
