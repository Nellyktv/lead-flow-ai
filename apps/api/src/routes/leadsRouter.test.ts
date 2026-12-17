import type { Message } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEAD } from '../test/conversation-fixture.js';
import { usePanelFixture } from '../test/panel-fixtures.js';

const LIST_URL = '/leads';
const DEMO_LEAD = { ...LEAD, id: 'clzn9q80d0001spc0frf36s7q', isDemo: true };
const leadUrl = (id = LEAD.id) => `${LIST_URL}/${id}`;
const STATUS_URL = `${leadUrl()}/status`;
const STATUS_CHANGE = { status: 'taken' };
const LARGE_LIST_SIZE = 1000;
const HTML_TEXT = '<script>тестовая строка</script>';
const MESSAGE: Message = {
  id: 1,
  from: 'client',
  text: HTML_TEXT,
  createdAt: LEAD.createdAt,
  conversationId: LEAD.conversationId,
  updateId: 1n,
  replyToId: null,
  replyLeadId: null,
};
const FIRST_CLIENT_MESSAGE = { text: HTML_TEXT };

describe('заявки панели', () => {
  const panel = usePanelFixture();

  beforeEach(() => {
    vi.spyOn(panel.db, '$transaction').mockImplementation((run) =>
      run(panel.db),
    );
    vi.spyOn(panel.db.outbox, 'updateMany').mockResolvedValue({ count: 1 });
  });

  const ownerHeaders = async () => panel.sessionHeaders(await panel.login());
  const demoHeaders = async () => panel.sessionHeaders(await panel.demo());

  it.each([
    { method: 'GET', url: LIST_URL },
    { method: 'GET', url: leadUrl() },
    { method: 'PATCH', url: STATUS_URL, payload: STATUS_CHANGE },
  ] as const)('требует сессию для $method $url', async (request) => {
    expect((await panel.app.inject(request)).statusCode).toBe(401);
  });

  it.each([
    { role: 'demo', isDemo: true, expected: DEMO_LEAD },
    { role: 'owner', isDemo: false, expected: LEAD },
  ] as const)(
    'ограничивает выдачу списков для $role',
    async ({ role, isDemo, expected }) => {
      const findMany = vi.spyOn(panel.db.lead, 'findMany').mockImplementation(
        ({ where } = {}) =>
          Promise.resolve(
            [LEAD, DEMO_LEAD, { ...DEMO_LEAD, status: 'taken' as const }]
              .filter(
                (lead) =>
                  (where?.isDemo === undefined ||
                    where.isDemo === lead.isDemo) &&
                  (where?.status === undefined || where.status === lead.status),
              )
              .map((lead) => ({
                ...lead,
                conversation: { messages: [] },
              })),
          ) as ReturnType<typeof panel.db.lead.findMany>,
      );
      const response = await panel.app.inject({
        url: `${LIST_URL}?status=new`,
        headers: await (role === 'demo' ? demoHeaders() : ownerHeaders()),
      });

      expect(response.statusCode).toBe(200);
      expect(findMany).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          where: expect.objectContaining({ isDemo, status: 'new' }),
        }),
      );
      expect(response.json()).toEqual({
        items: [
          {
            id: expected.id,
            fields: expected.fields,
            missing: expected.missing,
            status: expected.status,
            isDemo: expected.isDemo,
            createdAt: expected.createdAt.toISOString(),
            firstMessage: null,
          },
        ],
      });
    },
  );

  it('читает только первую реплику клиента для предпросмотра', async () => {
    const rows = [
      {
        ...LEAD,
        conversation: { messages: [FIRST_CLIENT_MESSAGE] },
      },
    ];
    const findMany = vi
      .spyOn(panel.db.lead, 'findMany')
      .mockResolvedValue(rows);
    const response = await panel.app.inject({
      url: LIST_URL,
      headers: await ownerHeaders(),
    });

    expect(response.statusCode).toBe(200);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        select: expect.objectContaining({
          conversation: {
            select: {
              messages: {
                where: { from: 'client' },
                orderBy: { id: 'asc' },
                take: 1,
                select: { text: true },
              },
            },
          },
        }),
      }),
    );
    expect(response.json().items).toMatchObject([
      { id: LEAD.id, firstMessage: HTML_TEXT },
    ]);
  });

  it('возвращает пустой список заявок', async () => {
    vi.spyOn(panel.db.lead, 'findMany').mockResolvedValue([]);
    const response = await panel.app.inject({
      url: LIST_URL,
      headers: await ownerHeaders(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
  });

  it('возвращает список из 1 000 заявок', async () => {
    const leads = Array.from({ length: LARGE_LIST_SIZE }, (_, index) => ({
      ...LEAD,
      id: `c${index.toString(36).padStart(24, '0')}`,
      conversation: { messages: [] },
    }));
    vi.spyOn(panel.db.lead, 'findMany').mockResolvedValue(leads);
    const response = await panel.app.inject({
      url: LIST_URL,
      headers: await ownerHeaders(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().items).toHaveLength(LARGE_LIST_SIZE);
  });

  it.each([`${LIST_URL}?status=unknown`, leadUrl('invalid')])(
    'отклоняет неверный параметр %s',
    async (url) => {
      const response = await panel.app.inject({
        url,
        headers: await ownerHeaders(),
      });
      expect(response.statusCode).toBe(400);
    },
  );

  it.each([
    { role: 'demo', isDemo: true, hidden: LEAD },
    { role: 'owner', isDemo: false, hidden: DEMO_LEAD },
  ] as const)(
    'скрывает заявку другой роли от $role до чтения переписки',
    async ({ role, isDemo, hidden }) => {
      const find = vi.spyOn(panel.db.lead, 'findFirst').mockResolvedValue(null);
      const messages = vi
        .spyOn(panel.db.message, 'findMany')
        .mockResolvedValue([]);
      const response = await panel.app.inject({
        url: leadUrl(hidden.id),
        headers: await (role === 'demo' ? demoHeaders() : ownerHeaders()),
      });

      expect(response.statusCode).toBe(404);
      expect(find).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: hidden.id, isDemo }),
        }),
      );
      expect(messages).not.toHaveBeenCalled();
    },
  );

  it.each([LEAD, DEMO_LEAD])(
    'возвращает доступную переписку с исходным текстом и публичными полями (%s)',
    async (lead) => {
      const storedLead = { ...lead, conversation: { messages: [MESSAGE] } };
      vi.spyOn(panel.db.lead, 'findFirst').mockResolvedValue(storedLead);
      const response = await panel.app.inject({
        url: leadUrl(lead.id),
        headers: await (lead.isDemo ? demoHeaders() : ownerHeaders()),
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        lead: {
          id: lead.id,
          fields: lead.fields,
          missing: lead.missing,
          status: lead.status,
          isDemo: lead.isDemo,
          createdAt: lead.createdAt.toISOString(),
        },
        messages: [
          {
            id: MESSAGE.id,
            from: MESSAGE.from,
            text: MESSAGE.text,
            createdAt: MESSAGE.createdAt.toISOString(),
          },
        ],
      });
    },
  );

  it('не меняет статус демо-заявки из сессии владелицы', async () => {
    const update = vi
      .spyOn(panel.db.lead, 'updateMany')
      .mockResolvedValue({ count: 0 });
    const find = vi.spyOn(panel.db.lead, 'findUnique').mockResolvedValue(null);
    const response = await panel.app.inject({
      method: 'PATCH',
      url: `${leadUrl(DEMO_LEAD.id)}/status`,
      headers: await ownerHeaders(),
      payload: STATUS_CHANGE,
    });

    expect(response.statusCode).toBe(404);
    expect(update).toHaveBeenCalledExactlyOnceWith({
      where: { id: DEMO_LEAD.id, status: 'new', isDemo: false },
      data: STATUS_CHANGE,
    });
    expect(find).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ where: { id: DEMO_LEAD.id, isDemo: false } }),
    );
  });

  it.each([LEAD.id, DEMO_LEAD.id])(
    'запрещает демо менять статус заявки %s',
    async (id) => {
      const update = vi.spyOn(panel.db.lead, 'updateMany');
      const response = await panel.app.inject({
        method: 'PATCH',
        url: `${leadUrl(id)}/status`,
        headers: await demoHeaders(),
        payload: STATUS_CHANGE,
      });

      expect(response.statusCode).toBe(403);
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('меняет статус новой заявки, затем возвращает конфликт на повторе', async () => {
    const update = vi
      .spyOn(panel.db.lead, 'updateMany')
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    vi.spyOn(panel.db.lead, 'findUnique').mockResolvedValue({
      ...LEAD,
      status: 'taken',
    });
    const headers = await ownerHeaders();
    const change = () =>
      panel.app.inject({
        method: 'PATCH',
        url: STATUS_URL,
        payload: STATUS_CHANGE,
        headers,
      });

    const first = await change();
    const second = await change();
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ lead: { id: LEAD.id, status: 'taken' } });
    expect(update).toHaveBeenNthCalledWith(1, {
      where: { id: LEAD.id, status: 'new', isDemo: false },
      data: STATUS_CHANGE,
    });
    expect(panel.db.outbox.updateMany).toHaveBeenCalledOnce();
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ status: 'taken' });
  });
});
