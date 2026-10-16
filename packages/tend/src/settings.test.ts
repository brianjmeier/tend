import { describe, expect, expectTypeOf, test } from "bun:test"

import {
  defineStation,
  local,
  resolveStationMachine,
  setting,
  settingsOf,
  SettingsRefusal,
  ssh,
  type SettingsOf,
  type SettingsSchema,
  type Terminal,
} from "./index"
import { isSettingsSchema, unreadableReasonOf, unreadableSettings } from "./settings"

const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => ({ result: Promise.resolve("fake-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const workersSchema = {
  machine: setting.machine({ title: "Where workers run" }),
  login: setting.text({ title: "GitHub login" }),
  repositories: setting.list({ title: "Repositories (origin URLs)" }),
  namingModel: setting.text({ title: "Model that names conversations", optional: true }),
} satisfies SettingsSchema

const minimalConfig = () => ({
  id: "workers",
  title: "Workers",
  machine: local({ terminal: fakeTerminal() }),
})

describe("setting builders", () => {
  test("an options object that is not an object is refused, naming the call", () => {
    expect(() => setting.text(null as never)).toThrow(
      "setting.text(...) needs an options object naming its title.",
    )
    expect(() => setting.list("Repositories" as never)).toThrow(
      "setting.list(...) needs an options object naming its title.",
    )
    expect(() => setting.machine(undefined as never)).toThrow(
      "setting.machine(...) needs an options object naming its title.",
    )
    expect(() => setting.switch(null as never)).toThrow(
      "setting.switch(...) needs an options object naming its title.",
    )
  })

  test("a title is one trimmed line", () => {
    expect(() => setting.list({ title: "" })).toThrow(
      "setting.list(...) needs a title: one trimmed line, at most 60 characters.",
    )
    expect(() => setting.text({ title: "two\nlines" })).toThrow(
      "setting.text(...) needs a title: one trimmed line, at most 60 characters.",
    )
    expect(() => setting.machine({ title: " padded " })).toThrow(
      "setting.machine(...) needs a title: one trimmed line, at most 60 characters.",
    )
    expect(() => setting.switch({ title: "two\nlines" })).toThrow(
      "setting.switch(...) needs a title: one trimmed line, at most 60 characters.",
    )
  })

  test("an unknown option key is refused, named", () => {
    expect(() =>
      setting.text({ title: "A", default: "x", extra: 1 } as never),
    ).toThrow('setting.text(...) does not know the key "extra".')
    expect(() => setting.machine({ title: "A", optional: true } as never)).toThrow(
      'setting.machine(...) does not know the key "optional".',
    )
    expect(() => setting.switch({ title: "A", optional: true } as never)).toThrow(
      'setting.switch(...) does not know the key "optional".',
    )
  })

  test("a default must match its kind", () => {
    expect(() => setting.text({ title: "A", default: 1 } as never)).toThrow(
      "setting.text(...)'s default must be a string.",
    )
    expect(() => setting.list({ title: "A", default: "x" } as never)).toThrow(
      "setting.list(...)'s default must be a list of strings.",
    )
    expect(() =>
      setting.list({ title: "A", default: ["ok", 2] } as never),
    ).toThrow("setting.list(...)'s default must be a list of strings.")
    expect(() => setting.switch({ title: "A", default: "yes" } as never)).toThrow(
      "setting.switch(...)'s default must be true or false.",
    )
  })
})

describe("settingsOf", () => {
  test("values must be a JSON object", () => {
    expect(() => settingsOf(workersSchema, [], "workers")).toThrow(
      'The settings of "workers" must be a JSON object.',
    )
    expect(() => settingsOf(workersSchema, "login=me", "workers")).toThrow(
      'The settings of "workers" must be a JSON object.',
    )
  })

  test("an undeclared key is refused, named", () => {
    expect(() =>
      settingsOf(workersSchema, { login: "me", untracked: true }, "workers"),
    ).toThrow('The setting "untracked" is not one "workers" declares.')
  })

  test("a required setting with no default names the file that answers it", () => {
    expect(() => settingsOf(workersSchema, { repositories: [] }, "workers")).toThrow(
      'The setting "login" of "workers" is not set — enter it in Settings › Stations or in workers/settings.json.',
    )
  })

  test("every refusal carries the settings it judged against, so Configure can offer them", () => {
    const refusalOf = (values: unknown): unknown => {
      try { settingsOf(workersSchema, values, "workers") } catch (error) { return error }
      throw new Error("expected a refusal")
    }
    for (const values of [[], { untracked: true }, { repositories: [] }, { login: 5, repositories: [] }, unreadableSettings("unreadable")]) {
      expect(refusalOf(values)).toBeInstanceOf(SettingsRefusal)
      expect((refusalOf(values) as SettingsRefusal).settings).toBe(workersSchema)
    }
  })

  test("values that could not be read are refused in the words they carry", () => {
    expect(() => settingsOf(workersSchema, unreadableSettings('The settings file of "workers" is not valid JSON: oops.'), "workers")).toThrow(
      'The settings file of "workers" is not valid JSON: oops.',
    )
    expect(unreadableReasonOf(unreadableSettings("why"))).toBe("why")
    expect(unreadableReasonOf({})).toBeUndefined()
  })

  test("a wrong type is refused, naming the setting", () => {
    expect(() =>
      settingsOf(workersSchema, { login: 5, repositories: [] }, "workers"),
    ).toThrow('The setting "login" of "workers" must be a string.')
    expect(() =>
      settingsOf(workersSchema, { login: "me", repositories: "one" }, "workers"),
    ).toThrow('The setting "repositories" of "workers" must be a list of strings.')
    expect(() =>
      settingsOf(workersSchema, { login: "me", repositories: [1] }, "workers"),
    ).toThrow('The setting "repositories" of "workers" must be a list of strings.')
  })

  test("a machine is a string, local or a host", () => {
    expect(() =>
      settingsOf(
        workersSchema,
        { login: "me", repositories: [], machine: 5 },
        "workers",
      ),
    ).toThrow('The setting "machine" of "workers" must be a string.')
    expect(() =>
      settingsOf(
        workersSchema,
        { login: "me", repositories: [], machine: "not a host!" },
        "workers",
      ),
    ).toThrow('The setting "machine" of "workers" must be "local" or a host name.')
  })

  test("the machine setting defaults to local on any host", () => {
    const admitted = settingsOf(workersSchema, { login: "me", repositories: [] }, "workers")
    expect(admitted.machine).toBe("local")
  })

  test("a full schema round-trips, defaults fill, and optional absences stay absent", () => {
    const admitted = settingsOf(
      workersSchema,
      {
        machine: "devbox",
        login: "octocat",
        repositories: ["git@github.com:acme/api.git", "git@github.com:acme/web.git"],
      },
      "workers",
    )

    expect(admitted.machine).toBe("devbox")
    expect(admitted.login).toBe("octocat")
    expect(admitted.repositories).toEqual([
      "git@github.com:acme/api.git",
      "git@github.com:acme/web.git",
    ])
    expect(admitted.namingModel).toBeUndefined()
    expect(Object.keys(admitted)).toEqual(["machine", "login", "repositories"])
    expect(Object.isFrozen(admitted)).toBe(true)
  })

  test("a declared default fills an absent optional key and is copied out", () => {
    const schema = {
      mode: setting.text({ title: "Mode", default: "fast" }),
      tags: setting.list({ title: "Tags", default: ["one"] }),
    } satisfies SettingsSchema
    const admitted = settingsOf(schema, {}, "workers")

    expect(admitted).toEqual({ mode: "fast", tags: ["one"] })
    expect(Object.isFrozen(admitted.tags)).toBe(false)
    expect(admitted.tags).not.toBe(schema.tags.default)
  })

  test("a switch is true or false, always admitted", () => {
    const schema = {
      signIn: setting.switch({ title: "Sign in with gcloud" }),
      tunnels: setting.switch({ title: "Open tunnels", default: true }),
    } satisfies SettingsSchema

    expect(() => settingsOf(schema, { signIn: "yes" }, "workers")).toThrow(
      'The setting "signIn" of "workers" must be true or false.',
    )
    expect(settingsOf(schema, {}, "workers")).toEqual({ signIn: false, tunnels: true })
    expect(settingsOf(schema, { signIn: true, tunnels: false }, "workers")).toEqual({
      signIn: true,
      tunnels: false,
    })
  })

  test("a switch's value is typed boolean whether or not it is defaulted", () => {
    const schema = {
      signIn: setting.switch({ title: "Sign in with gcloud" }),
      tunnels: setting.switch({ title: "Open tunnels", default: true }),
    } satisfies SettingsSchema
    const admitted: SettingsOf<typeof schema> = settingsOf(schema, {}, "workers")
    const signIn: boolean = admitted.signIn
    const tunnels: boolean = admitted.tunnels

    expect([signIn, tunnels]).toEqual([false, true])
  })

  test("the admitted values are typed from the schema", () => {
    const admitted: SettingsOf<typeof workersSchema> = settingsOf(
      workersSchema,
      { login: "me", repositories: [] },
      "workers",
    )
    const machine: string = admitted.machine
    const login: string = admitted.login
    const repositories: readonly string[] = admitted.repositories
    const namingModel: string | undefined = admitted.namingModel

    expect([machine, login, repositories, namingModel]).toEqual([
      "local",
      "me",
      [],
      undefined,
    ])
  })

  test("a station can no longer declare a secret: credentials live in Settings › Credentials", () => {
    expectTypeOf<typeof setting>().not.toHaveProperty("secret")
    expect(setting).not.toHaveProperty("secret")
    expect(isSettingsSchema({ token: { kind: "secret", title: "Provider token" } })).toBe(false)
    expect(() =>
      defineStation({ ...minimalConfig(), settings: { token: { kind: "secret", title: "Provider token" } } as never }),
    ).toThrow("settings must be a record of setting.text/list/machine/switch declarations.")
  })
})

describe("isSettingsSchema", () => {
  test("a whole schema passes; a malformed field does not", () => {
    expect(isSettingsSchema(workersSchema)).toBe(true)
    expect(isSettingsSchema({})).toBe(true)
    expect(isSettingsSchema(null)).toBe(false)
    expect(isSettingsSchema([])).toBe(false)
    expect(isSettingsSchema({ bad: { kind: "nope", title: "Bad" } })).toBe(false)
    expect(isSettingsSchema({ bad: { kind: "text", title: "" } })).toBe(false)
    expect(isSettingsSchema({ bad: { kind: "list", title: "Bad", default: "x" } })).toBe(false)
    expect(isSettingsSchema({ bad: { kind: "text", title: "Bad", extra: 1 } })).toBe(false)
    expect(isSettingsSchema({ good: { kind: "switch", title: "Good" } })).toBe(true)
    expect(isSettingsSchema({ bad: { kind: "switch", title: "Bad", default: "yes" } })).toBe(false)
    expect(isSettingsSchema({ bad: { kind: "switch", title: "Bad", optional: true } })).toBe(false)
  })
})

describe("defineStation with settings", () => {
  test("a station declaring settings keeps them whole", () => {
    const config = defineStation({ ...minimalConfig(), settings: workersSchema })
    expect(config.settings).toBe(workersSchema)
  })

  test("a malformed settings record is refused", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), settings: { bad: { kind: "nope" } } as never }),
    ).toThrow("settings must be a record of setting.text/list/machine/switch declarations.")
  })

  test("machineOf is admitted beside the settings it reads", () => {
    const config = defineStation({
      ...minimalConfig(),
      settings: workersSchema,
      machineOf: (settings) =>
        settings.machine === "local"
          ? local({ terminal: fakeTerminal() })
          : ssh({ host: String(settings.machine), terminal: fakeTerminal() }),
    })
    expect(typeof config.machineOf).toBe("function")
    expect(config.machine.transport).toBe("local")
  })

  test("machineOf without settings is refused", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), machineOf: () => local({ terminal: fakeTerminal() }) }),
    ).toThrow("machineOf needs settings to read; declare them or write machine alone.")
  })

  test("a machine that is not a declaration is refused", () => {
    expect(() =>
      defineStation({ ...minimalConfig(), machine: "devbox" as never }),
    ).toThrow("machine must be written explicitly: local({...}) or ssh({...}).")
  })
})

describe("resolveStationMachine", () => {
  test("a literal declaration resolves to itself", () => {
    const config = defineStation(minimalConfig())
    expect(resolveStationMachine(config, {}).transport).toBe("local")
  })

  test("machineOf answers with the admitted settings", () => {
    const config = defineStation({
      ...minimalConfig(),
      settings: workersSchema,
      machineOf: (settings) =>
        settings.machine === "local"
          ? local({ terminal: fakeTerminal() })
          : ssh({ host: String(settings.machine), terminal: fakeTerminal() }),
    })
    const settings = settingsOf(workersSchema, { login: "me", repositories: [] }, "workers")

    expect(resolveStationMachine(config, settings).transport).toBe("local")
    const remote = resolveStationMachine(
      config,
      settingsOf(
        workersSchema,
        { machine: "devbox", login: "me", repositories: [] },
        "workers",
      ),
    )
    expect(remote.transport).toBe("ssh")
    if (remote.transport !== "ssh") throw new Error("expected an ssh machine")
    expect(remote.host).toBe("devbox")
  })

  test("a machineOf that answers something else is refused", () => {
    const config = defineStation({
      ...minimalConfig(),
      settings: workersSchema,
      machineOf: (() => ({ transport: "local" })) as never,
    })
    expect(() => resolveStationMachine(config, {})).toThrow(
      "machineOf must answer local({...}) or ssh({...}).",
    )
  })
})
