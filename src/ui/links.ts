/** Where this copy can be rated: the store of the browser it was built for (Edge and Brave install from Chrome's). */
export const RATE_URL = import.meta.env.FIREFOX
  ? 'https://addons.mozilla.org/firefox/addon/localapply-job-autofill/reviews/'
  : 'https://chromewebstore.google.com/detail/codbdjbapnhnfglckfejehkpegjilfpg/reviews';

export const ISSUES_URL = 'https://github.com/somewordshere/LocalApply/issues';
