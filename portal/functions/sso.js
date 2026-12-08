import { handleSso } from '../server/sso.js';

export const onRequest = (context) => handleSso(context);
