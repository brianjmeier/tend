import { createLibrary } from "@openuidev/react-lang"

import { Do } from "../../../../packages/kit/src/do"
import { KIT_ROOT, type PartName } from "../../../../packages/kit/src/kit"
import { DrawnBadge } from "./parts/badge/badge"
import { DrawnBanner } from "./parts/banner/banner"
import { DrawnBoard } from "./parts/board/board"
import { DrawnBusy } from "./parts/busy/busy"
import { DrawnCard } from "./parts/card/card"
import { DrawnColumn } from "./parts/column/column"
import { DrawnCombobox } from "./parts/combobox/combobox"
import { DrawnConfirm } from "./parts/confirm/confirm"
import { DrawnEmpty } from "./parts/empty/empty"
import { DrawnLabel } from "./parts/label/label"
import { DrawnMenu } from "./parts/menu/menu"
import { DrawnMeter } from "./parts/meter/meter"
import { DrawnOverlay } from "./parts/overlay/overlay"
import { DrawnPress } from "./parts/press/press"
import { DrawnReading } from "./parts/reading/reading"
import { DrawnRecord } from "./parts/record/record"
import { DrawnSection } from "./parts/section/section"
import { DrawnSheet } from "./parts/sheet/sheet"
import { DrawnStack } from "./parts/stack/stack"
import { DrawnTab } from "./parts/tab/tab"
import { DrawnTabs } from "./parts/tabs/tabs"
import { DrawnText } from "./parts/text/text"
import { DrawnTip } from "./parts/tip/tip"
import { DrawnTitle } from "./parts/title/title"
import { DrawnToast } from "./parts/toast/toast"

const DRAWINGS = {
  Stack: DrawnStack,
  Section: DrawnSection,
  Card: DrawnCard,
  Title: DrawnTitle,
  Label: DrawnLabel,
  Text: DrawnText,
  Press: DrawnPress,
  Badge: DrawnBadge,
  Board: DrawnBoard,
  Column: DrawnColumn,
  Overlay: DrawnOverlay,
  Sheet: DrawnSheet,
  Confirm: DrawnConfirm,
  Menu: DrawnMenu,
  Combobox: DrawnCombobox,
  Toast: DrawnToast,
  Meter: DrawnMeter,
  Banner: DrawnBanner,
  Busy: DrawnBusy,
  Empty: DrawnEmpty,
  Record: DrawnRecord,
  Reading: DrawnReading,
  Tabs: DrawnTabs,
  Tab: DrawnTab,
  Tip: DrawnTip,
} satisfies { readonly [N in PartName]: { readonly name: N } }

export const DRAWN = Object.values(DRAWINGS)

export const KIT_DRAWN = createLibrary({ root: KIT_ROOT, components: DRAWN, actions: [Do] })
