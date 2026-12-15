import { decodeHTML } from "entities"

import { rawPageTitleOf } from "../../protocol/src/page-check"

export const htmlTitleOf = (html: string): string => decodeHTML(rawPageTitleOf(html)).replace(/[\t\n\f\r ]+/g, " ").trim()
