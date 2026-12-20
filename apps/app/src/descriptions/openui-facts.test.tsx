import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  createLibrary,
  defineComponent,
  FormNameContext,
  Renderer,
  useFormName,
  useSetFieldValue,
  useTriggerAction,
  type ActionEvent,
} from "@openuidev/react-lang";
import { useEffect } from "react";
import { z } from "zod/v4";

afterEach(cleanup);

const lines = (...said: readonly string[]): string => said.join("\n");

const mounted: string[] = [];

const Said = defineComponent({
  name: "Said",
  description: "words",
  props: z.object({ words: z.any() }),
  component: function SaidView({ props }) {
    useEffect(() => {
      mounted.push(String(props.words));
    }, []);
    return <p>{String(props.words)}</p>;
  },
});

const Field = defineComponent({
  name: "Field",
  description: "a box to type in",
  props: z.object({ name: z.string() }),
  component: ({ props }) => <input aria-label={props.name} />,
});

const Rows = defineComponent({
  name: "Rows",
  description: "children",
  props: z.object({ children: z.array(z.any()) }),
  component: ({ props, renderNode }) => (
    <div data-testid="rows" className="overflow-y-auto">
      {renderNode(props.children)}
    </div>
  ),
});

type Tools = Readonly<
  Record<string, (args: Record<string, unknown>) => Promise<unknown>>
>;

const library = createLibrary({
  root: "Rows",
  components: [Rows, Said, Field],
});

const drawn = (
  response: string,
  more: Partial<Parameters<typeof Renderer>[0]> = {},
) => (
  <Renderer
    response={response}
    library={library}
    isStreaming={false}
    publishObservability={false}
    {...more}
  />
);

describe("OpenUI 1.2: a new response text that differs in one statement", () => {
  const before = lines(
    "root = Rows([field, a, b])",
    'field = Field("Note")',
    'a = Said("first")',
    'b = Said("second")',
  );
  const after = lines(
    "root = Rows([field, a, b])",
    'field = Field("Note")',
    'a = Said("first")',
    'b = Said("changed")',
  );

  test("keeps what was typed, the focus, the scroll, and the parts that did not change", () => {
    mounted.length = 0;
    const view = render(drawn(before));
    const rows = view.getByTestId("rows");
    rows.scrollTop = 40;
    const box = view.getByLabelText("Note") as HTMLInputElement;
    box.focus();
    fireEvent.change(box, { target: { value: "typed" } });
    view.rerender(drawn(after));
    const still = view.getByLabelText("Note") as HTMLInputElement;
    expect(still).toBe(box);
    expect(still.value).toBe("typed");
    expect(document.activeElement).toBe(still);
    expect(view.getByTestId("rows")).toBe(rows);
    expect(rows.scrollTop).toBe(40);
    expect(view.getByText("changed")).toBeTruthy();
    expect(mounted).toEqual(["first", "second"]);
  });

  test("re-mounts a part whose place in its parent moved", () => {
    mounted.length = 0;
    const view = render(drawn(before));
    const box = view.getByLabelText("Note");
    view.rerender(
      drawn(
        lines(
          "root = Rows([a, field, b])",
          'field = Field("Note")',
          'a = Said("first")',
          'b = Said("second")',
        ),
      ),
    );
    expect(view.getByLabelText("Note")).not.toBe(box);
    expect(mounted).toEqual(["first", "second", "first"]);
  });
});

describe("OpenUI 1.2: data reaching a description whose text does not change", () => {
  const text = lines("$count = 0", "root = Rows([Said($count)])");

  test("a $ key in initialState is read by the statements and a new value redraws them", () => {
    const view = render(drawn(text, { initialState: { $count: 3 } }));
    expect(view.getByText("3")).toBeTruthy();
    view.rerender(drawn(text, { initialState: { $count: 4 } }));
    expect(view.getByText("4")).toBeTruthy();
  });

  test("a key without $ is not readable by the statements", () => {
    const view = render(
      drawn(lines("root = Rows([Said(count)])"), {
        initialState: { count: 3 },
        onError: () => {},
      }),
    );
    expect(view.queryByText("3")).toBeNull();
  });

  test("a Query asks the toolProvider once and does not ask again when the app's data changes", async () => {
    const asked: string[] = [];
    const provider = (answer: string): Tools => ({
      tickets: async () => {
        asked.push(answer);
        return { words: answer };
      },
    });
    const queried = lines(
      'q = Query("tickets", {}, {words: "waiting"})',
      "root = Rows([Said(q.words)])",
    );
    const view = render(drawn(queried, { toolProvider: provider("one") }));
    await act(async () => {});
    expect(view.getByText("one")).toBeTruthy();
    view.rerender(drawn(queried, { toolProvider: provider("two") }));
    await act(async () => {});
    expect(view.getByText("one")).toBeTruthy();
    expect(asked).toEqual(["one"]);
  });

  test("a Query asks again when a $ value it is given changes", async () => {
    const asked: unknown[] = [];
    const provider: Tools = {
      tickets: async (args: Record<string, unknown>) => {
        asked.push(args["which"]);
        return { words: `for ${String(args["which"])}` };
      },
    };
    const queried = lines(
      '$which = "a"',
      'q = Query("tickets", {which: $which}, {words: "waiting"})',
      "root = Rows([Said(q.words)])",
    );
    const view = render(
      drawn(queried, { toolProvider: provider, initialState: { $which: "a" } }),
    );
    await act(async () => {});
    view.rerender(
      drawn(queried, { toolProvider: provider, initialState: { $which: "b" } }),
    );
    await act(async () => {});
    expect(view.getByText("for b")).toBeTruthy();
    expect(asked).toEqual(["a", "b"]);
  });
});

const Form = defineComponent({
  name: "Form",
  description: "a named form",
  props: z.object({ name: z.string(), children: z.array(z.any()) }),
  component: ({ props, renderNode }) => (
    <FormNameContext.Provider value={props.name}>
      {renderNode(props.children)}
    </FormNameContext.Provider>
  ),
});

const Typed = defineComponent({
  name: "Typed",
  description: "a box whose words go to the form",
  props: z.object({ name: z.string() }),
  component: function TypedView({ props }) {
    const form = useFormName();
    const set = useSetFieldValue();
    return (
      <input
        aria-label={props.name}
        onChange={(event) =>
          set(form, "Typed", props.name, event.target.value, false)
        }
      />
    );
  },
});

const Send = defineComponent({
  name: "Send",
  description: "the form's one press",
  props: z.object({ word: z.string() }),
  component: function SendView({ props }) {
    const form = useFormName();
    const trigger = useTriggerAction();
    return (
      <button type="button" onClick={() => void trigger(props.word, form)}>
        {props.word}
      </button>
    );
  },
});

const formLibrary = createLibrary({
  root: "Rows",
  components: [Rows, Form, Typed, Send],
});

describe("OpenUI 1.2: a form is one press", () => {
  test("the press hands onAction every field the form holds at once, in formState under the form's name, each field as its value and the part that set it", () => {
    const heard: ActionEvent[] = [];
    const view = render(
      <Renderer
        response={lines(
          "root = Rows([start])",
          'start = Form("start", [name, brief, Send("Start")])',
          'name = Typed("Name")',
          'brief = Typed("Brief")',
        )}
        library={formLibrary}
        isStreaming={false}
        publishObservability={false}
        onAction={(event) => void heard.push(event)}
      />,
    );
    fireEvent.change(view.getByLabelText("Name"), {
      target: { value: "Fern" },
    });
    fireEvent.change(view.getByLabelText("Brief"), {
      target: { value: "Add the test" },
    });
    fireEvent.click(view.getByRole("button", { name: "Start" }));
    expect(
      heard.map((event) => [
        event.type,
        event.humanFriendlyMessage,
        event.formName,
        event.formState,
      ]),
    ).toEqual([
      [
        "continue_conversation",
        "Start",
        "start",
        {
          start: {
            Name: { componentType: "Typed", value: "Fern" },
            Brief: { componentType: "Typed", value: "Add the test" },
          },
        },
      ],
    ]);
  });
});
