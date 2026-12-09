import { parse } from 'parse5';

export function parseHtml(markup: string): unknown {
  return parse(markup);
}
