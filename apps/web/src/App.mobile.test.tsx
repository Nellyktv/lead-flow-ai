// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import '@testing-library/jest-dom/vitest';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiError,
  CREATED_AT,
  LEAD,
  renderApp,
  resetPanelMocks,
} from './test/panel';
import { getSession } from './api/auth.api';
import { getLead, getLeads } from './api/leads.api';
import styles from './features/leads/LeadsPage.module.css';

const readSource = (path: string) =>
  readFileSync(resolve(import.meta.dirname, path), 'utf8');

const shell = readSource('../index.html');
const leadsCss = readSource('features/leads/LeadsPage.module.css');
const globalCss = readSource('shared/styles/global.css');
const VIEWPORT_WIDTH = 375;
const ROOT_FONT_SIZE = 16;
const CONTROL_HEIGHT = '2.75rem';
const LONG_TEXT = 'Длинныйтекстбезпробелов'.repeat(15);

const getApplicableStyleRules = (rules: CSSRuleList): CSSStyleRule[] =>
  Array.from(rules).flatMap((rule) => {
    if (rule instanceof CSSStyleRule) return [rule];
    if (!(rule instanceof CSSMediaRule)) return [];
    const condition = rule.conditionText.match(
      /^\(\s*max-width:\s*([\d.]+)(px|rem)\s*\)$/u,
    );
    if (!condition) return [];
    const threshold = Number(condition[1]);
    const maxWidth =
      condition[2] === 'rem' ? threshold * ROOT_FONT_SIZE : threshold;
    return VIEWPORT_WIDTH <= maxWidth
      ? getApplicableStyleRules(rule.cssRules)
      : [];
  });

const readStyleRules = (css: string) => {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  try {
    if (!style.sheet) throw new Error('Таблица стилей недоступна');
    return getApplicableStyleRules(style.sheet.cssRules);
  } finally {
    style.remove();
  }
};

const resolveModuleSelector = (selector: string) =>
  selector.replace(/\.([a-zA-Z][\w-]*)/gu, (token, className: string) =>
    styles[className] ? `.${styles[className]}` : token,
  );

const getDeclaration = (
  rules: CSSStyleRule[],
  element: Element | null,
  property: string,
  resolveSelector = (selector: string) => selector,
) => {
  expect(element).toBeInTheDocument();
  return rules
    .filter((rule) => element?.matches(resolveSelector(rule.selectorText)))
    .map((rule) => rule.style.getPropertyValue(property))
    .filter(Boolean)
    .at(-1);
};

const readModuleDeclarations = () => {
  const rules = readStyleRules(leadsCss);
  return (element: Element | null, property: string) =>
    getDeclaration(rules, element, property, resolveModuleSelector);
};

beforeEach(resetPanelMocks);
afterEach(cleanup);

describe('правила вёрстки при ширине 375 пикселей', () => {
  it('вход использует ширину экрана и даёт доступ к форме и демо', async () => {
    const html = new DOMParser().parseFromString(shell, 'text/html');
    expect(
      html.querySelector('meta[name="viewport"]')?.getAttribute('content'),
    ).toContain('width=device-width');
    const rules = readStyleRules(globalCss);
    vi.mocked(getSession).mockRejectedValue(apiError(401));
    const { user } = renderApp('/login');

    const password = await screen.findByLabelText(/пароль/i);
    const submit = screen.getByRole('button', { name: /^войти$/i });
    const demo = screen.getByRole('button', {
      name: 'Открыть демо-панель',
    });
    const trial = screen.getByRole('button', {
      name: 'Создать тестовую заявку',
    });
    const card = password.closest('.login-card');

    expect(getDeclaration(rules, document.body, 'min-width')).toBe('0px');
    expect(getDeclaration(rules, card, 'box-sizing')).toBe('border-box');
    expect(getDeclaration(rules, card, 'width')).toMatch(/^min\(100%,/u);
    expect(getDeclaration(rules, card, 'min-width')).toBe('0px');
    expect(getDeclaration(rules, password, 'max-width')).toBe('100%');

    await user.tab();
    expect(trial).toHaveFocus();
    await user.tab();
    expect(demo).toHaveFocus();
    await user.tab();
    expect(password).toHaveFocus();
    await user.type(password, 'fictional-password');
    await user.tab();
    expect(submit).toHaveFocus();
    for (const control of [password, submit, demo, trial]) {
      expect(getDeclaration(rules, control, 'min-height')).toBe(CONTROL_HEIGHT);
    }
  });

  it('строка списка с длинным текстом и фильтр допускают перенос', async () => {
    vi.mocked(getLeads).mockResolvedValue({
      items: [{ ...LEAD, fields: { service: LONG_TEXT } }],
    });
    renderApp('/leads');
    const getModuleDeclaration = readModuleDeclarations();

    const link = await screen.findByRole('link', {
      name: new RegExp(LONG_TEXT, 'u'),
    });
    const filter = screen.getByRole('combobox', { name: /статус/i });

    expect(link).toHaveAttribute('href', `/leads/${LEAD.id}`);
    expect(filter).toBeEnabled();
    expect(getModuleDeclaration(link, 'flex-wrap')).toBe('wrap');
    expect(getModuleDeclaration(link, 'overflow-wrap')).toBe('anywhere');
    expect(
      getModuleDeclaration(
        link.querySelector(`.${styles.leadSummary}`),
        'min-width',
      ),
    ).toBe('0px');
    expect(
      getModuleDeclaration(filter.closest(`.${styles.filter}`), 'flex-wrap'),
    ).toBe('wrap');
    const rules = readStyleRules(globalCss);
    expect(getDeclaration(rules, filter, 'min-height')).toBe(CONTROL_HEIGHT);
    expect(getDeclaration(rules, filter, 'max-width')).toBe('100%');
  });

  it('карточка и переписка складываются в одну колонку с переносом текста', async () => {
    vi.mocked(getLead).mockResolvedValue({
      lead: LEAD,
      messages: [
        { id: 1, from: 'client', text: LONG_TEXT, createdAt: CREATED_AT },
      ],
    });
    renderApp(`/leads/${LEAD.id}`);
    const getModuleDeclaration = readModuleDeclarations();

    const message = await screen.findByText(LONG_TEXT);
    const section = message.closest(`.${styles.detailSection}`);
    const action = screen.getByRole('button', { name: 'Взять в работу' });

    expect(action).toBeEnabled();
    expect(
      getModuleDeclaration(
        section?.closest(`.${styles.detailGrid}`) ?? null,
        'grid-template-columns',
      )?.replace(/\s+/gu, ''),
    ).toBe('minmax(0px,1fr)');
    expect(getModuleDeclaration(section, 'min-width')).toBe('0px');
    expect(getModuleDeclaration(section, 'overflow-wrap')).toBe('anywhere');
    expect(
      getModuleDeclaration(action.closest(`.${styles.actions}`), 'flex-wrap'),
    ).toBe('wrap');
  });
});
