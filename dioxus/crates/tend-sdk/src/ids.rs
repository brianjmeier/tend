//! The SDK's own ids, with the one grammar every Tend id shares (KI-2).

tend_wire::ids! {
    /// A tool as agents and rules call it: `hours.now`, `database`.
    ToolId,
    /// A toolset, by the name its settings and secrets are declared under: `hours`.
    ToolsetId,
    /// One rule of a scarf.
    RuleId,
    /// A monitor a Tendy added.
    MonitorId,
}
