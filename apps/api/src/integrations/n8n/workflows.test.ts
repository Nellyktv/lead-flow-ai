import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

interface WorkflowNode {
  name: string;
  type: string;
  parameters: Record<string, unknown>;
  credentials?: Record<string, unknown>;
  onError?: string;
}

interface Workflow {
  nodes: WorkflowNode[];
  connections: Record<string, { main: { node: string }[][] }>;
  settings: Record<string, unknown>;
  pinData: Record<string, unknown>;
}

const loadWorkflow = (name: string): Workflow =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../n8n/${name}.json`, import.meta.url),
      'utf8',
    ),
  );

const findNode = (workflow: Workflow, type: string, operation?: string) => {
  const node = workflow.nodes.find(
    (entry) =>
      entry.type === `n8n-nodes-base.${type}` &&
      (!operation || entry.parameters.operation === operation),
  );
  if (!node) throw new Error(`Отсутствует узел ${type}`);
  return node;
};

const getNextNodes = (workflow: Workflow, name: string) =>
  workflow.connections[name]?.main.map((edges) =>
    edges.map(({ node }) => node),
  );

describe('экспорт процессов n8n', () => {
  it('ждёт записи Sheets перед ответом и обновляет строку по leadId', () => {
    const workflow = loadWorkflow('new-lead-to-sheets');
    const webhook = findNode(workflow, 'webhook');
    const sheets = findNode(workflow, 'googleSheets', 'appendOrUpdate');
    const lookup = findNode(workflow, 'googleSheets', 'read');

    expect(webhook.parameters).toMatchObject({
      httpMethod: 'POST',
      authentication: 'headerAuth',
      responseMode: 'lastNode',
      responseData: 'noData',
    });
    expect(getNextNodes(workflow, webhook.name)).toEqual([[lookup.name]]);
    expect(getNextNodes(workflow, lookup.name)).toEqual([[sheets.name]]);
    expect(lookup).toMatchObject({
      alwaysOutputData: true,
      parameters: {
        documentId: sheets.parameters.documentId,
        sheetName: sheets.parameters.sheetName,
        filtersUI: {
          values: [
            { lookupColumn: 'leadId', lookupValue: '={{ $json.body.leadId }}' },
          ],
        },
        options: { returnFirstMatch: true },
      },
    });
    expect(lookup.onError).toBeUndefined();
    expect(sheets.parameters).toMatchObject({
      operation: 'appendOrUpdate',
      columns: {
        matchingColumns: ['leadId'],
        value: {
          leadId: `={{ $('${webhook.name}').first().json.body.leadId }}`,
        },
      },
      options: { cellFormat: 'RAW' },
    });
    expect(sheets.onError).toBeUndefined();
  });

  it.each([
    [{ status: 'new' }, {}, 'Новая'],
    [{ status: 'taken' }, { status: 'Новая' }, 'В работе'],
    [{ status: 'rejected' }, { status: 'Новая' }, 'Отклонена'],
    [{}, {}, 'Новая'],
    [{ status: 'new' }, { status: 'В работе' }, 'В работе'],
    [{ status: 'new' }, { status: 'Отклонена' }, 'Отклонена'],
    [{}, { status: 'В работе' }, 'В работе'],
    [{}, { status: 'Отклонена' }, 'Отклонена'],
  ])(
    'пишет в последний столбец Sheets статус для %j при строке %j',
    (body, row, expected) => {
      const workflow = loadWorkflow('new-lead-to-sheets');
      const webhook = findNode(workflow, 'webhook');
      const sheets = findNode(workflow, 'googleSheets', 'appendOrUpdate');
      const { value, schema } = sheets.parameters.columns as {
        value: Record<string, string>;
        schema: { id: string; displayName: string }[];
      };
      expect(schema.at(-1)).toMatchObject({
        id: 'status',
        displayName: 'status',
      });
      expect(Object.keys(value).at(-1)).toBe('status');
      const expression = /^=\{\{ (.+) \}\}$/u.exec(value.status);
      if (!expression) throw new Error('В таблице нет выражения для статуса');
      const result = runInNewContext(
        expression[1],
        {
          $json: row,
          $: (name: string) => {
            expect(name).toBe(webhook.name);
            return { first: () => ({ json: { body } }) };
          },
        },
        {
          timeout: 100,
          contextCodeGeneration: { strings: false, wasm: false },
        },
      );
      expect(result).toBe(expected);
    },
  );

  it('после сбоя Telegram пропускает заявку до следующего запуска и не ставит отметку', () => {
    const workflow = loadWorkflow('reminders');
    const loop = findNode(workflow, 'splitInBatches');
    const readBeforeClient = 'Проверить заявку перед отправкой';
    const readNode = workflow.nodes.find(
      ({ name }) => name === readBeforeClient,
    );
    expect(readNode?.parameters).toMatchObject({
      method: 'GET',
      url: expect.stringContaining('/n8n/reminders/due?leadId='),
    });
    expect(getNextNodes(workflow, 'Владелица уже получила сообщение?')).toEqual(
      [[readBeforeClient], ['Напомнить владелице']],
    );
    expect(getNextNodes(workflow, 'Клиенту пора писать?')).toEqual([
      ['Написать клиенту'],
      [loop.name],
    ]);
    expect(getNextNodes(workflow, 'Отметить доставку владелице')).toEqual([
      [readBeforeClient],
      [loop.name],
    ]);

    const notifications = [
      { send: 'Напомнить владелице', mark: 'Отметить доставку владелице' },
      { send: 'Написать клиенту', mark: 'Отметить доставку клиенту' },
    ];
    for (const { send, mark } of notifications) {
      expect(workflow.nodes.find(({ name }) => name === send)?.onError).toBe(
        'continueErrorOutput',
      );
      expect(getNextNodes(workflow, send)).toEqual([[mark], [loop.name]]);
    }
  });

  it('запрашивает сводку в день отправки в 21:00 по Минску', () => {
    const workflow = loadWorkflow('daily-summary');
    const trigger = findNode(workflow, 'scheduleTrigger');
    const request = findNode(workflow, 'httpRequest');
    const telegram = findNode(workflow, 'telegram');

    expect(workflow.settings.timezone).toBe('Europe/Minsk');
    expect(trigger.parameters.rule).toEqual({
      interval: [{ field: 'cronExpression', expression: '0 21 * * *' }],
    });
    expect(request.parameters.url).toContain('/n8n/stats/daily?date=');
    expect(request.parameters.url).toContain('$now.toISODate()');
    expect(telegram.parameters.chatId).toBe('={{ $env.OWNER_TELEGRAM_ID }}');
    expect(getNextNodes(workflow, trigger.name)).toEqual([[request.name]]);
    expect(getNextNodes(workflow, request.name)).toEqual([[telegram.name]]);
  });

  it.each([
    ['daily-summary', 'Отправить сводку'],
    ['reminders', 'Напомнить владелице'],
    ['reminders', 'Написать клиенту'],
  ])('отключает разметку Telegram в %s / %s', (workflowName, nodeName) => {
    const workflow = loadWorkflow(workflowName);
    const node = workflow.nodes.find(({ name }) => name === nodeName);

    expect(node).toMatchObject({
      type: 'n8n-nodes-base.telegram',
      parameters: {
        operation: 'sendMessage',
        additionalFields: { parse_mode: "={{ 'none' }}" },
      },
    });
  });

  it.each(['new-lead-to-sheets', 'reminders', 'daily-summary'])(
    'использует ссылки на credentials и не хранит данные выполнения в %s',
    (name) => {
      const workflow = loadWorkflow(name);
      expect(workflow.pinData).toEqual({});
      expect(workflow.settings).toMatchObject({
        saveDataSuccessExecution: 'none',
        saveDataErrorExecution: 'none',
        saveManualExecutions: false,
        saveExecutionProgress: false,
      });

      for (const node of workflow.nodes) {
        for (const reference of Object.values(node.credentials ?? {})) {
          expect(reference).toEqual({ name: expect.any(String) });
        }
        if (node.type === 'n8n-nodes-base.httpRequest') {
          expect(node.parameters.url).toContain('$env.API_BASE_URL');
          expect(node.parameters.options).toMatchObject({
            redirect: { redirect: { followRedirects: false } },
          });
          expect(node.parameters.headerParameters).toEqual({
            parameters: [
              {
                name: 'x-service-token',
                value: expect.stringMatching(
                  /^=\{\{ \$env\.N8N_SERVICE_TOKEN(?:\.trim\(\))? \}\}$/,
                ),
              },
            ],
          });
        }
      }
    },
  );
});
