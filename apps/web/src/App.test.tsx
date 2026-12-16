// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiError,
  CREATED_AT,
  LEAD,
  renderApp,
  resetPanelMocks,
} from './test/panel';
import { getSession, login, loginDemo, logout } from './api/auth.api';
import { getLead, getLeads, updateLeadStatus } from './api/leads.api';

const TAKEN_LEAD = {
  ...LEAD,
  id: 'c000000000000000000000002',
  fields: { service: 'Отделка балкона' },
  isDemo: false,
  status: 'taken' as const,
  firstMessage: null,
};

const MARKUP = "<script>0</script><b>Тест</b> 'SELECT'";
const AREA_QUESTION = 'Подскажите, какая площадь кухни?';
const FIRST_MESSAGE =
  `${MARKUP} ${'Хочу обновить кухню. '.repeat(20)}`.trimEnd();
const TAKE = 'Взять в работу';

beforeEach(resetPanelMocks);
afterEach(cleanup);

describe('вход в панель', () => {
  it('объясняет на странице входа, как AI-агент обрабатывает заявки', async () => {
    vi.mocked(getSession).mockRejectedValue(apiError(401));
    renderApp('/login');

    expect(await screen.findByText(/telegram/i)).toHaveTextContent(
      /AI-агент.*услугу.*площадь.*срок.*стоимость.*прайс.*владелице.*заполненн/iu,
    );
  });

  it.each([
    [401, /неверн.*пароль|пароль.*неверн/i],
    [429, /слишком много|попробуйте позже|попыток входа/i],
  ])('показывает сообщение для ответа %s на вход', async (status, message) => {
    vi.mocked(getSession).mockRejectedValue(apiError(401));
    vi.mocked(login).mockRejectedValue(apiError(status));
    const { user } = renderApp('/login');

    await user.type(
      await screen.findByLabelText(/пароль/i),
      'fictional-password',
    );
    await user.click(screen.getByRole('button', { name: /^войти$/i }));

    expect(await screen.findByText(message)).toBeVisible();
    expect(login).toHaveBeenCalledWith('fictional-password');
    expect(getLeads).not.toHaveBeenCalled();
  });

  it('после демо-входа открывает заявку и скрывает смену статуса', async () => {
    vi.mocked(getSession)
      .mockRejectedValueOnce(apiError(401))
      .mockResolvedValue({ role: 'demo' });
    vi.mocked(loginDemo).mockResolvedValue({ role: 'demo' });
    vi.mocked(getLeads).mockResolvedValue({
      items: [LEAD],
    });
    const { user } = renderApp('/login');

    await user.click(
      await screen.findByRole('button', { name: /войти как демо|демо-вход/i }),
    );
    expect(
      await screen.findByText('Демо: выдуманные заявки, кнопки статуса скрыты'),
    ).toBeVisible();
    const leadTitle = await screen.findByText(LEAD.fields.service);
    await user.click(leadTitle);

    await waitFor(() => expect(getLead).toHaveBeenCalledWith(LEAD.id));
    expect(
      await screen.findByRole('heading', { name: /переписка|сообщения/i }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /беру|отказ|взять|отклонить/i }),
    ).not.toBeInTheDocument();
  });

  it('при истечении сессии во время загрузки заявки возвращает на вход', async () => {
    vi.mocked(getLead).mockRejectedValue(apiError(401));
    renderApp(`/leads/${LEAD.id}`);

    expect(await screen.findByLabelText(/пароль/i)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: TAKE }),
    ).not.toBeInTheDocument();
  });

  it('выходит из панели и после демо-входа показывает заявки текущей роли', async () => {
    vi.mocked(getLeads).mockResolvedValue({ items: [TAKEN_LEAD] });
    vi.mocked(logout).mockImplementation(async () => {
      vi.mocked(getSession).mockRejectedValue(apiError(401));
    });
    vi.mocked(loginDemo).mockImplementation(async () => {
      vi.mocked(getSession).mockResolvedValue({ role: 'demo' });
      vi.mocked(getLeads).mockResolvedValue({ items: [LEAD] });
      return { role: 'demo' };
    });
    const { user } = renderApp('/leads');

    expect(await screen.findByText(TAKEN_LEAD.fields.service)).toBeVisible();
    await user.click(await screen.findByRole('button', { name: /выйти/i }));
    expect(logout).toHaveBeenCalledOnce();
    expect(await screen.findByLabelText(/пароль/i)).toBeVisible();
    expect(
      screen.queryByText(TAKEN_LEAD.fields.service),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /войти как демо|демо-вход/i }),
    );
    expect(await screen.findByText(LEAD.fields.service)).toBeVisible();
    expect(
      screen.queryByText(TAKEN_LEAD.fields.service),
    ).not.toBeInTheDocument();
  });
});

describe('заявки', () => {
  it('показывает в строках Telegram, данные или пропуски и короткий предпросмотр', async () => {
    vi.mocked(getLeads).mockResolvedValue({
      items: [
        {
          ...LEAD,
          fields: { ...LEAD.fields, areaM2: 12, deadline: 'к апрелю' },
          firstMessage: FIRST_MESSAGE,
        },
        { ...TAKEN_LEAD, missing: ['areaM2', 'deadline'] },
        { ...TAKEN_LEAD, id: 'lead-missing-deadline', missing: ['deadline'] },
      ],
    });
    const { container } = renderApp('/leads');

    const complete = within(
      await screen.findByRole('link', { name: /ремонт кухни/i }),
    );
    expect(complete.getByText('Telegram')).toBeVisible();
    expect(
      complete.getByText(/12\s*м².*к апрелю|к апрелю.*12\s*м²/iu),
    ).toBeVisible();
    const preview = complete.getByText((value) => value.startsWith(MARKUP));
    expect(preview).toBeVisible();
    expect(preview.textContent).toMatch(/…$/u);
    expect(preview.textContent?.length).toBeLessThan(FIRST_MESSAGE.length);
    expect(container.querySelector('script')).toBeNull();
    const incomplete = within(
      screen.getByRole('link', { name: /отделка балкона.*площадь/iu }),
    );
    expect(incomplete.getByText('Telegram')).toBeVisible();
    expect(
      incomplete.getByText('Не хватает: площадь, м² и желаемый срок'),
    ).toBeVisible();
    expect(screen.getByText('Не хватает: желаемый срок')).toBeVisible();
  });

  it('после выбора статуса показывает только заявки из нового ответа', async () => {
    vi.mocked(getLeads).mockImplementation(async (status) => ({
      items: status === 'taken' ? [TAKEN_LEAD] : [LEAD],
    }));
    const { user } = renderApp('/leads');

    expect(await screen.findByText(LEAD.fields.service)).toBeVisible();
    await user.selectOptions(
      screen.getByRole('combobox', { name: /статус/i }),
      'taken',
    );

    await waitFor(() => expect(getLeads).toHaveBeenCalledWith('taken'));
    expect(await screen.findByText(TAKEN_LEAD.fields.service)).toBeVisible();
    expect(screen.queryByText(LEAD.fields.service)).not.toBeInTheDocument();
  });

  it('из списка с 1 000 заявок можно открыть карточку', async () => {
    const LARGE_LIST_SIZE = 1_000;
    const items = Array.from({ length: LARGE_LIST_SIZE - 1 }, (_, index) => ({
      ...LEAD,
      id: `c${String(index + 100).padStart(24, '0')}`,
      fields: { service: `Отделка комнаты ${index + 1}` },
    }));
    vi.mocked(getLeads).mockResolvedValue({ items: [LEAD, ...items] });
    const { user } = renderApp('/leads');

    await user.click(await screen.findByText(LEAD.fields.service));

    expect(
      await screen.findByRole('heading', { name: /переписка|сообщения/i }),
    ).toBeVisible();
    expect(getLead).toHaveBeenCalledWith(LEAD.id);
  });

  it('показывает пустое состояние после успешного ответа без заявок', async () => {
    renderApp('/leads');

    expect(
      await screen.findByText(
        /заявок (пока )?нет|нет заявок|заявок не найдено/i,
      ),
    ).toBeVisible();
  });

  it('различает загрузку, ошибку сервера и успешный повтор', async () => {
    let rejectRequest: (reason: object) => void = () => {};
    vi.mocked(getLeads)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectRequest = reject;
          }),
      )
      .mockResolvedValue({ items: [LEAD] });
    const { user } = renderApp('/leads');

    await waitFor(() => expect(getLeads).toHaveBeenCalledOnce());
    expect(await screen.findByRole('status')).toHaveTextContent(
      /загрузка|загружаем/i,
    );
    expect(screen.queryByText(LEAD.fields.service)).not.toBeInTheDocument();
    rejectRequest(apiError(500));

    expect(
      await screen.findByText(/не удалось загрузить|ошибка/i),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: /повторить/i }));

    expect(await screen.findByText(LEAD.fields.service)).toBeVisible();
    expect(getLeads).toHaveBeenCalledTimes(2);
  });

  it('показывает <script>, HTML и SQL-подобный текст как текст переписки', async () => {
    vi.mocked(getLead).mockResolvedValue({
      lead: LEAD,
      messages: [
        { id: 1, from: 'client', text: MARKUP, createdAt: CREATED_AT },
      ],
    });
    const { container } = renderApp(`/leads/${LEAD.id}`);

    expect(await screen.findByText(MARKUP)).toBeVisible();
    expect(container.querySelector('script')).toBeNull();
  });

  it.each(['studio', 'client'] as const)(
    'помечает уточнение только после вопроса студии (%s)',
    async (from) => {
      vi.mocked(getLead).mockResolvedValue({
        lead: { ...LEAD, missing: ['areaM2'] },
        messages: [{ id: 1, from, text: AREA_QUESTION, createdAt: CREATED_AT }],
      });
      renderApp(`/leads/${LEAD.id}`);

      expect(await screen.findByText(/нужно уточнить/i)).toBeVisible();
      const note = screen.queryByText(/спросили у клиента/i);
      if (from === 'studio') expect(note).toBeVisible();
      else expect(note).not.toBeInTheDocument();
    },
  );

  it('при сбое смены статуса показывает просьбу обновить страницу', async () => {
    vi.mocked(updateLeadStatus).mockRejectedValue(apiError(500));
    const { user } = renderApp(`/leads/${LEAD.id}`);

    await user.click(await screen.findByRole('button', { name: 'Отклонить' }));

    expect(
      await screen.findByText('Не удалось изменить статус. Обновите страницу.'),
    ).toBeVisible();
    expect(updateLeadStatus).toHaveBeenCalledWith(LEAD.id, 'rejected');
  });

  it('владелица может взять новую заявку', async () => {
    vi.mocked(updateLeadStatus).mockImplementation(async () => {
      vi.mocked(getLead).mockResolvedValue({
        lead: { ...LEAD, status: 'taken' },
        messages: [],
      });
      return { lead: { id: LEAD.id, status: 'taken' } };
    });
    const { user } = renderApp(`/leads/${LEAD.id}`);

    await user.click(await screen.findByRole('button', { name: TAKE }));

    await waitFor(() =>
      expect(updateLeadStatus).toHaveBeenCalledWith(LEAD.id, 'taken'),
    );
    expect(await screen.findByText(/^в работе$/i)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: TAKE }),
    ).not.toBeInTheDocument();
  });
});
