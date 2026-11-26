import { createLibrary } from "@openuidev/lang-core"

import { Do } from "./do"
import type { Part } from "./part"
import { Badge } from "./parts/badge/badge"
import { Banner } from "./parts/banner/banner"
import { Board } from "./parts/board/board"
import { Busy } from "./parts/busy/busy"
import { Card } from "./parts/card/card"
import { Choice } from "./parts/choice/choice"
import { Column } from "./parts/column/column"
import { Combobox } from "./parts/combobox/combobox"
import { Comment } from "./parts/comment/comment"
import { Confirm } from "./parts/confirm/confirm"
import { Decision } from "./parts/decision/decision"
import { Empty } from "./parts/empty/empty"
import { FilePart } from "./parts/file/file"
import { FolderField } from "./parts/folderfield/folderfield"
import { KeyField } from "./parts/keyfield/keyfield"
import { Label } from "./parts/label/label"
import { ListField } from "./parts/listfield/listfield"
import { Machines } from "./parts/machines/machines"
import { Menu } from "./parts/menu/menu"
import { Meter } from "./parts/meter/meter"
import { Need } from "./parts/need/need"
import { NumberField } from "./parts/numberfield/numberfield"
import { Overlay } from "./parts/overlay/overlay"
import { Picker } from "./parts/picker/picker"
import { Plot } from "./parts/plot/plot"
import { Press } from "./parts/press/press"
import { ReadField } from "./parts/readfield/readfield"
import { Reading } from "./parts/reading/reading"
import { RecordPart } from "./parts/record/record"
import { Says } from "./parts/says/says"
import { SecretField } from "./parts/secretfield/secretfield"
import { Section } from "./parts/section/section"
import { Sheet } from "./parts/sheet/sheet"
import { Sketch } from "./parts/sketch/sketch"
import { Stack } from "./parts/stack/stack"
import { Switch } from "./parts/switch/switch"
import { Tab } from "./parts/tab/tab"
import { Tabs } from "./parts/tabs/tabs"
import { Terminal } from "./parts/terminal/terminal"
import { Text } from "./parts/text/text"
import { TextField } from "./parts/textfield/textfield"
import { Tie } from "./parts/tie/tie"
import { Tip } from "./parts/tip/tip"
import { Title } from "./parts/title/title"
import { Toast } from "./parts/toast/toast"

const PARTS = [Stack, Section, Card, Title, Label, Text, Press, Badge, Board, Column, Overlay, Sheet, Confirm, Menu, Combobox, Toast, Meter, Banner, Busy, Empty, RecordPart, Reading, Tabs, Tab, Tip, TextField, SecretField, NumberField, Switch, Choice, Picker, ListField, FolderField, KeyField, ReadField, FilePart, Terminal, Sketch, Comment, Says, Need, Plot, Decision, Machines, Tie] as const

export type PartName = (typeof PARTS)[number]["name"]

export const KIT: readonly Part[] = PARTS

export const KIT_ROOT = Stack.name

export const KIT_LIBRARY = createLibrary({ root: KIT_ROOT, components: [...KIT], actions: [Do] })
