import type { BotFullInfo, Update } from 'grammy/types';

export const CLIENT_ID = 900_000_001;
export const OWNER_ID = 900_000_002;
export const UPDATE_ID = 300;
export const INVITE_CODE = 'demo_test_code';
export const TOKEN = 'fake-telegram-token';
export const SERVICE_TOKEN = 'fake-service-token';
export const API_URL = 'http://api.invalid';
export const GROUP_CHAT = { type: 'group', id: -100, title: 'Demo' } as const;
export const BOT_INFO = {
  id: 900_000_003,
  is_bot: true,
  first_name: 'Demo',
  username: 'demo_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
} satisfies BotFullInfo;

export const makeUpdate = (
  content: Partial<NonNullable<Update['message']>>,
  userId = CLIENT_ID,
  updateId = UPDATE_ID,
): Update => ({
  update_id: updateId,
  message: {
    message_id: 1,
    date: 0,
    from: { id: userId, is_bot: false, first_name: 'Demo' },
    chat: { id: userId, type: 'private', first_name: 'Demo' },
    ...content,
  },
});

export const makeCommand = (
  text: string,
  userId = CLIENT_ID,
  chat?: NonNullable<Update['message']>['chat'],
) =>
  makeUpdate(
    {
      text,
      entities: [
        { type: 'bot_command', offset: 0, length: text.split(' ')[0].length },
      ],
      ...(chat && { chat }),
    },
    userId,
  );

const MEDIA_FILE = { file_id: 'demo_file', file_unique_id: 'demo_unique' };
const IMAGE = { ...MEDIA_FILE, width: 10, height: 10 };

export const unsupportedUpdates = {
  empty: makeUpdate({ text: '' }),
  whitespace: makeUpdate({ text: '  ' }),
  oversized: makeUpdate({ text: 'ё'.repeat(5_000) }),
  photo: makeUpdate({ photo: [IMAGE], caption: 'Фото для заявки' }),
  voice: makeUpdate({ voice: { ...MEDIA_FILE, duration: 1 } }),
  sticker: makeUpdate({
    sticker: { ...IMAGE, type: 'regular', is_animated: false, is_video: false },
  }),
};
