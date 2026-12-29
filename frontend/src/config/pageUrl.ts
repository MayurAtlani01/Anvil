/**
 * Address of a page as saved with notes, highlights and flashcards.
 *
 * The fragment is dropped because sites put one-time secrets there (password reset links, OAuth
 * responses). In-app routes such as `#/chapter/2` identify the page, so they are kept.
 */
export function pageUrl(href: string = window.location.href): string {
  const hash = href.indexOf('#');
  return hash === -1 || /^#!?\//.test(href.slice(hash)) ? href : href.slice(0, hash);
}
