import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";

import type { Call } from "../../../../packages/client/src/index";
import type { PageId, TendyId } from "../../../../packages/protocol/src/index";
import type { DrawnPage } from "../../../../packages/view/src/index";
import {
  pageBook,
  type PageBook,
  type PageReader,
  type PageShown,
} from "./book";

export const PagesContext = createContext<PageBook | null>(null);

export const usePageBook = (
  call: Call,
  read: PageReader,
  named: readonly DrawnPage[],
): PageBook => {
  const [book] = useState(() => pageBook(call, read));
  useEffect(() => book.keep(named), [book, named]);
  return book;
};

export type PageWords = {
  readonly shown: PageShown;
  readonly retry: () => void;
};

export const usePageWords = (
  tendy: TendyId,
  page: PageId,
  revision: number,
): PageWords => {
  const book = useContext(PagesContext);
  if (book === null)
    throw new Error("Page words are handed in at the app's root.");
  const shown = useSyncExternalStore(book.subscribe, () =>
    book.shown(tendy, page),
  );
  useEffect(
    () => book.want(tendy, page, revision),
    [book, tendy, page, revision],
  );
  return { shown, retry: () => book.retry(tendy, page) };
};
