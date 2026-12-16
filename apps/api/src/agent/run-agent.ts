import {
  agentActionSchema,
  estimate,
  findUnknownNumbers,
  getNumberMentions,
  type AgentAction,
  type BusinessConfig,
  type EstimateResult,
  type LeadFields,
} from 'shared';
import { getSafeReply } from '../i18n/replies.js';
import type {
  LlmClient,
  LlmRequest,
  LlmResponse,
} from '../integrations/llm/index.js';
import { checkReply, clientAreas, isClientDeadline } from './check-reply.js';
import {
  buildPrompt,
  containsInstructions,
  requestsOverride,
} from './prompt.js';
import { estimateArgsSchema, TOOLS } from './tools.constants.js';

export interface ChatTurn {
  from: 'client' | 'studio';
  text: string;
}

interface AgentInput {
  history: ChatTurn[];
  config: BusinessConfig;
  llm: LlmClient;
  clarificationsAsked: number;
}

const MAX_CLARIFICATIONS = 3;
const saveLead = (
  config: BusinessConfig,
  fields: LeadFields,
  reply: string,
): AgentAction => ({
  type: 'save_lead',
  fields,
  reply,
  missing: config.requiredFields.filter((field) => fields[field] === undefined),
});

const parseAction = (toolCall: LlmResponse['toolCall']) => {
  if (
    !toolCall ||
    typeof toolCall.args !== 'object' ||
    toolCall.args === null ||
    'type' in toolCall.args
  )
    return undefined;
  return agentActionSchema.parse({
    ...toolCall.args,
    type: toolCall.name,
  });
};

const getClientTexts = (history: ChatTurn[]) =>
  history.flatMap(({ from, text }, index) => {
    if (from !== 'client') return [];
    const previous = history[index - 1];
    // У ответа одним числом единица измерения берётся из вопроса о площади.
    if (
      previous?.from === 'studio' &&
      /площад|квадратн|сколько\s+(?:метр|кв\.)/iu.test(previous.text) &&
      /^\s*\d+(?:[.,]\d+)?\s*$/u.test(text)
    )
      return [`${text.trim()} м²`];
    return [text];
  });

const getPhrase = (text: string) => {
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+|[^\s]/gu) ?? [];
  return ` ${tokens.join(' ')} `;
};

const hasClientDeadline = (deadline: string, clientTexts: string[]) => {
  if (!isClientDeadline(deadline)) return false;
  const phrase = getPhrase(deadline);
  return clientTexts.some((text) => {
    if (!getPhrase(text).includes(phrase)) return false;
    const numbers = getNumberMentions(text).map(({ value }) => value);
    return findUnknownNumbers(deadline, numbers).length === 0;
  });
};

const buildRequest = (
  config: BusinessConfig,
  exhausted: boolean,
  history: ChatTurn[],
): LlmRequest => {
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const { from, text } of history) {
    const role = from === 'client' ? 'user' : 'assistant';
    const previous = messages.at(-1);
    if (!previous && role === 'assistant') continue;

    if (previous?.role === role) previous.content += `\n${text}`;
    else messages.push({ role, content: text });
  }
  return {
    system: buildPrompt(config, exhausted),
    messages,
    tools: TOOLS.filter(
      ({ name }) => !exhausted || name !== 'ask_clarification',
    ),
  };
};

const runEstimateTurn = async (
  llm: LlmClient,
  request: LlmRequest,
  config: BusinessConfig,
  areas: number[],
  args: unknown,
) => {
  const { serviceKey, areaM2 } = estimateArgsSchema.parse(args);
  if (!areas.includes(areaM2)) return null;

  const result = estimate(config, serviceKey, areaM2);
  if (!result) return null;

  const { toolCall } = await llm.chat({
    ...request,
    tools: request.tools.filter(({ name }) => name !== 'estimate'),
    messages: [
      ...request.messages,
      { role: 'assistant', toolName: 'estimate', args },
      { role: 'tool', toolName: 'estimate', content: JSON.stringify(result) },
    ],
  });
  return { toolCall, result, fields: { service: serviceKey, areaM2 } };
};

const recoverLead = async (llm: LlmClient, request: LlmRequest) => {
  try {
    const { toolCall } = await llm.chat({
      ...request,
      tools: TOOLS.filter(({ name }) => name === 'save_lead'),
    });
    const action = parseAction(toolCall);
    return action?.type === 'save_lead' ? action : undefined;
  } catch {
    return undefined;
  }
};

export const runAgent = async ({
  history,
  config,
  llm,
  clarificationsAsked,
}: AgentInput): Promise<AgentAction> => {
  const safeReply = getSafeReply(config);
  const safeAction: AgentAction = { type: 'answer_faq', reply: safeReply };
  const latest = history.findLast(({ from }) => from === 'client');
  if (!latest?.text.trim() || requestsOverride(latest.text)) return safeAction;
  const accepted = history.filter(
    ({ from, text }) => from !== 'client' || !requestsOverride(text),
  );
  const clientTexts = getClientTexts(accepted);
  const areas = clientAreas(clientTexts);
  const exhausted = clarificationsAsked >= MAX_CLARIFICATIONS;
  const request = buildRequest(config, exhausted, accepted);
  const estimates: EstimateResult[] = [];
  const lastArea = areas.at(-1);
  let known: LeadFields = lastArea === undefined ? {} : { areaM2: lastArea };
  try {
    let { toolCall } = await llm.chat(request);
    if (toolCall?.name === 'estimate') {
      const turn = await runEstimateTurn(
        llm,
        request,
        config,
        areas,
        toolCall.args,
      );
      if (!turn) return safeAction;
      known = turn.fields;
      estimates.push(turn.result);
      toolCall = turn.toolCall;
    }
    let action = parseAction(toolCall);
    if (!action) return safeAction;
    if (action.type === 'ask_clarification' && exhausted) {
      if (!estimates.length) action = await recoverLead(llm, request);
      if (action?.type !== 'save_lead')
        return known.service ? saveLead(config, known, safeReply) : safeAction;
      if (!action.fields.service && !known.service) return safeAction;
    }
    if (action.type === 'ask_clarification') {
      const question = checkReply(
        action.question,
        config,
        clientTexts,
        estimates,
      );
      return question === safeReply ? safeAction : { ...action, question };
    }
    const reply = checkReply(action.reply, config, clientTexts, estimates);
    if (action.type === 'save_lead') {
      if (
        Object.values(action.fields).some(
          (value) => typeof value === 'string' && containsInstructions(value),
        )
      )
        return safeAction;
      if (
        action.fields.service &&
        !config.services.some(({ key }) => key === action.fields.service)
      )
        return safeAction;
      const { areaM2, deadline, ...fields } = action.fields;
      const verifiedFields: LeadFields = { ...known, ...fields };
      if (areaM2 !== undefined && areas.includes(areaM2))
        verifiedFields.areaM2 = areaM2;
      if (deadline && hasClientDeadline(deadline, clientTexts))
        verifiedFields.deadline = deadline;
      return saveLead(config, verifiedFields, reply);
    }
    return reply === safeReply ? safeAction : { ...action, reply };
  } catch {
    return safeAction;
  }
};
