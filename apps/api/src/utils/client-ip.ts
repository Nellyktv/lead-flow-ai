import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

const CLOUDFLARE_IP_HEADER = 'cf-connecting-ip';

// Cloudflare перезаписывает этот заголовок. Без Cloudflare его может подставить
// сам посетитель, поэтому доверяем ему только на Render.
export const getClientIp = (request: FastifyRequest, cloudflare: boolean) => {
  const header = request.headers[CLOUDFLARE_IP_HEADER];
  return cloudflare && typeof header === 'string' && isIP(header)
    ? header
    : request.ip;
};
