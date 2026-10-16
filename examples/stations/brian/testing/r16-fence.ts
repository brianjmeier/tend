/** What a brief on projects never says (R16): a project is not work owed,
 *  so no word frames it as something to get through, order or move along. */
export const R16_UNSAID = /finish|complet|next ticket|what comes next|\bpick|prioriti[sz]|keep moving|advance|get (it|the project) done/i;

/** What no brief an agent on a project reads says anywhere in it, beside
 *  its own work's words: no ticket chosen after another, and no project
 *  framed as something to get through. */
export const R16_DRIVES_WORK = /next ticket|another ticket|following ticket|what comes next|\bpick (up )?(a|an|the|another|next)? ?(ticket|issue)|prioriti[sz]e (the |a |your )?(tickets|issues|project|backlog)|rank (the |its |your )?(tickets|issues)|keep (the project |things )?moving|advance the project|(finish|complete|close out|wrap up|get through|be done with) (the|this|your|a) project|the project (is )?(done|finished|complete)|get (it|the project) done/i;
