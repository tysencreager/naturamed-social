import { handleMedia } from '../../server/media.js';

export const onRequest = (context) => handleMedia(context);
