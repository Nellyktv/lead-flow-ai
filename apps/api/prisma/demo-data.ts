import {
  estimate,
  getLocalWeekDays,
  type BusinessConfig,
  type LeadField,
  type LeadFields,
} from 'shared';
import { getLeadReply } from '../src/i18n/replies.js';
import ru from '../src/i18n/ru.json' with { type: 'json' };
import { DEMO_STORIES, type StudioReply } from './demo-stories.js';

const LEADS_PER_DAY = [3, 6, 2, 5, 1, 8, 5];
const FIRST_SLOT_RATIO = 0.4;
const LAST_SLOT_RATIO = 0.93;
const MESSAGE_INTERVAL_MINUTES = [1, 3, 12, 6, 20];
const MS_PER_MINUTE = 60_000;
const REPLIES_PER_TURN = 2;

const renderStudioReply = (
  reply: StudioReply,
  config: BusinessConfig,
  fields: LeadFields,
  missing: LeadField[],
) => {
  switch (reply) {
    case 'accepted':
      return getLeadReply(config, fields, missing);
    case 'supplement':
      return ru.leadSupplementReply;
    case 'area':
      return ru.demo.clarifyArea;
    case 'deadline':
      return ru.demo.clarifyDeadline;
    case 'estimate': {
      const result = estimate(config, fields.service ?? '', fields.areaM2 ?? 0);
      if (!result) throw new Error('Demo estimate unavailable');
      return ru.demo.estimateReply
        .replace('{priceMin}', String(result.priceMin))
        .replace('{priceMax}', String(result.priceMax));
    }
    case 'warranty': {
      const answer = config.faq.find(({ question }) =>
        /гаранти/iu.test(question),
      )?.answer;
      if (!answer) throw new Error('Demo warranty FAQ unavailable');
      return answer;
    }
  }
};

export const buildDemoLeads = (config: BusinessConfig, now = new Date()) => {
  const days = getLocalWeekDays(now, config.workingHours.timezone);
  const serviceKeys = new Set(config.services.map(({ key }) => key));
  let storyIndex = 0;

  return days.flatMap(({ start, end }, dayIndex) => {
    const availableTime =
      Math.min(end.getTime(), now.getTime()) - start.getTime();
    const count = LEADS_PER_DAY[dayIndex];

    return Array.from({ length: count }, (_, index) => {
      const [service, status, areaM2, deadline, dialogue, ...replies] =
        DEMO_STORIES[storyIndex++];
      if (!serviceKeys.has(service))
        throw new Error('Demo service missing from business config');

      const client = ru.demo.clients[dialogue];
      const name = 'name' in client ? client.name : undefined;
      const fields: LeadFields = {
        service,
        ...(areaM2 !== null && { areaM2 }),
        ...(deadline !== null && { deadline }),
        ...(name !== undefined && { name }),
        phone: `+375 00 000-00-${String(storyIndex).padStart(2, '0')}`,
      };
      const missing = config.requiredFields.filter(
        (field) => fields[field] === undefined,
      );
      const slot = count === 1 ? 0.5 : index / (count - 1);
      const offset =
        (FIRST_SLOT_RATIO + slot * (LAST_SLOT_RATIO - FIRST_SLOT_RATIO)) *
        availableTime;
      const latestReplyAt = start.getTime() + offset;
      const lastReply = client.messages.length * REPLIES_PER_TURN - 1;
      const intervalMinutes =
        MESSAGE_INTERVAL_MINUTES[
          (storyIndex - 1) % MESSAGE_INTERVAL_MINUTES.length
        ];
      const messageInterval = Math.min(
        intervalMinutes * MS_PER_MINUTE,
        offset / lastReply,
      );
      const messages = client.messages
        .flatMap((text, turnIndex) => [
          {
            from: 'client' as const,
            text: name ? text.replace('{name}', name) : text,
          },
          {
            from: 'studio' as const,
            text: renderStudioReply(
              replies[turnIndex] ?? 'accepted',
              config,
              fields,
              missing,
            ),
          },
        ])
        .map((message, replyIndex) => ({
          ...message,
          createdAt: new Date(
            latestReplyAt - messageInterval * (lastReply - replyIndex),
          ),
        }));
      const acceptedTurn = client.messages.findIndex(
        (_, turnIndex) => (replies[turnIndex] ?? 'accepted') === 'accepted',
      );
      const createdAt = messages[acceptedTurn * REPLIES_PER_TURN + 1].createdAt;

      return {
        fields,
        missing,
        status,
        isDemo: true as const,
        createdAt,
        messages,
      };
    });
  });
};

export type DemoLead = ReturnType<typeof buildDemoLeads>[number];
