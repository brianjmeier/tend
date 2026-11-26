import { createLibrary } from "@openuidev/lang-core"

import { Do } from "./do"
import type { Part } from "./part"
import { Badge } from "./parts/badge/badge"
import { Banner } from "./parts/banner/banner"
import { Board } from "./parts/board/board"
import { Busy } from "./parts/busy/busy"
import { Card } from "./parts/card/card"
import { Column } from "./parts/column/column"
import { Combobox } from "./parts/combobox/combobox"
import { Confirm } from "./parts/confirm/confirm"
import { Empty } from "./parts/empty/empty"
import { Label } from "./parts/label/label"
import { Menu } from "./parts/menu/menu"
import { Meter } from "./parts/meter/meter"
import { Overlay } from "./parts/overlay/overlay"
import { Press } from "./parts/press/press"
import { Reading } from "./parts/reading/reading"
import { RecordPart } from "./parts/record/record"
import { Section } from "./parts/section/section"
import { Sheet } from "./parts/sheet/sheet"
import { Stack } from "./parts/stack/stack"
import { Tab } from "./parts/tab/tab"
import { Tabs } from "./parts/tabs/tabs"
import { Text } from "./parts/text/text"
import { Tip } from "./parts/tip/tip"
import { Title } from "./parts/title/title"
import { Toast } from "./parts/toast/toast"

const PARTS = [Stack, Section, Card, Title, Label, Text, Press, Badge, Board, Column, Overlay, Sheet, Confirm, Menu, Combobox, Toast, Meter, Banner, Busy, Empty, RecordPart, Reading, Tabs, Tab, Tip] as const

export type PartName = (typeof PARTS)[number]["name"]

export const KIT: readonly Part[] = PARTS

export const KIT_ROOT = Stack.name

export const KIT_LIBRARY = createLibrary({ root: KIT_ROOT, components: [...KIT], actions: [Do] })
