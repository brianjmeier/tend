//! Tend's guidance: the one owner of what every agent is told, rendered the same way by every
//! adapter, which puts it where its model reads it (an appended system prompt, never only the MCP
//! server's instructions, which some programs do not show the model).

/// Giving a file names its trigger, so the model knows when to reach for it.
pub const FILES_GIVE: &str = "Whenever you would point the person at a path on your machine, give them the file with `files.give` instead: \
                              the person is not on your machine.";

/// Saved code names when to reach for it: Tend calls made again (3c231ca6d, 32892ec68).
pub const SAVE_CODE: &str = "Repeating Tend work? Save it once with `code.save` (a program `async (tools, args) => { … }`) \
                             and rerun it by name with `code.run`: each `tools.x(input)` calls Tend's tool x as you.";

const PRESENCE: &str = "This conversation runs in Tend, the workspace the person shares with their agents. \
                        Tend's operations are tools on its MCP server.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guidance {
    pub items: Vec<String>,
}

impl Guidance {
    /// What every Tend agent is told, on every program.
    pub fn tend() -> Guidance {
        Guidance { items: [PRESENCE, FILES_GIVE, SAVE_CODE].map(str::to_owned).to_vec() }
    }

    /// The text a program's model reads: every item, then where its MCP client puts Tend's tools,
    /// as the program's own setup reports it (`tools_at`).
    pub fn render(&self, tools_at: &str) -> String {
        format!("{}\n\nTend's tools are at {tools_at}.\n", self.items.join("\n\n"))
    }
}
