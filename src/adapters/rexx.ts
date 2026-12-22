import { host, type Adapter } from './types';

/** rexx systems recruiting (German-speaking employers). The generic rules read the labels of its fields. */
export const rexx: Adapter = {
  name: 'rexx systems',
  matches: host(/(^|\.)rexx-(systems|recruitment)\.com$/),
  // The box above the form reads a CV on the server and writes what it finds over the answers.
  hints: [{ selector: '#btn_cvparser', key: null }],
};
