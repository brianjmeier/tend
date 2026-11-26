import { createLibrary } from "@openuidev/react-lang"

import { Do } from "../../../../packages/kit/src/do"
import { KIT_ROOT } from "../../../../packages/kit/src/kit"
import { DrawnBadge } from "./parts/badge/badge"
import { DrawnBoard } from "./parts/board/board"
import { DrawnCard } from "./parts/card/card"
import { DrawnColumn } from "./parts/column/column"
import { DrawnLabel } from "./parts/label/label"
import { DrawnPress } from "./parts/press/press"
import { DrawnSection } from "./parts/section/section"
import { DrawnStack } from "./parts/stack/stack"
import { DrawnText } from "./parts/text/text"
import { DrawnTitle } from "./parts/title/title"

export const DRAWN = [DrawnStack, DrawnSection, DrawnCard, DrawnTitle, DrawnLabel, DrawnText, DrawnPress, DrawnBadge, DrawnBoard, DrawnColumn]

export const KIT_DRAWN = createLibrary({ root: KIT_ROOT, components: DRAWN, actions: [Do] })
