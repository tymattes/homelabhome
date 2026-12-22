import { createContext, useContext } from 'react';
import { markWords } from '../search';

/** What the board is being searched for. Empty when it isn't. */
export const SearchQuery = createContext('');

/** Text with the searched words marked in it. */
export function Marked({ text }: { text: string }) {
  const query = useContext(SearchQuery);
  if (!query) return text;
  return markWords(text, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text));
}
