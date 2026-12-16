import type { onRequestAsyncHookHandler } from 'fastify';

export const requireSameOrigin: onRequestAsyncHookHandler = async (
  request,
  reply,
) => {
  const site = request.headers['sec-fetch-site'];
  const origin = request.headers.origin;
  const protocol =
    process.env.NODE_ENV === 'production' ? 'https' : request.protocol;
  const expectedOrigin = URL.parse(
    `${protocol}://${request.headers.host}`,
  )?.origin;
  const crossOrigin = site
    ? site !== 'same-origin'
    : origin !== undefined && (!expectedOrigin || origin !== expectedOrigin);

  if (crossOrigin) await reply.code(403).send({ error: 'forbidden' });
};
