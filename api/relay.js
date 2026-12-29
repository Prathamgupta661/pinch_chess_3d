// The relay as a Vercel Function. Its boxes live in Vercel's Runtime Cache, so there is no database.
import { getCache } from '@vercel/functions';
import { relay } from '../lib/relay.mjs';

export default { fetch: (request) => relay(request, getCache()) };
