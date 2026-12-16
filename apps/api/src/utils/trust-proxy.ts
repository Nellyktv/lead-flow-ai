import { BlockList, isIP } from 'node:net';

const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1'];

const getAddressFamily = (address: string) => {
  switch (isIP(address)) {
    case 4:
      return 'ipv4';
    case 6:
      return 'ipv6';
    default:
      return undefined;
  }
};

export const createTrustProxy = (hops: number, proxyIp?: string) => {
  if (hops === 0) return false;

  const trustedPeers = new BlockList();
  for (const address of proxyIp ? [proxyIp] : LOOPBACK_ADDRESSES) {
    const family = getAddressFamily(address);
    if (!family) throw new Error('Invalid trusted proxy IP');
    trustedPeers.addAddress(address, family);
  }

  return (address: string, hop: number) => {
    if (hop >= hops) return false;
    // Fastify walks the chain from the socket and stops at the first refusal.
    if (hop > 0) return true;
    const family = getAddressFamily(address);
    return family !== undefined && trustedPeers.check(address, family);
  };
};
