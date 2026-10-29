//! The SDK's own ids, with the one grammar every Tend id shares (KI-2).

tend_wire::ids! {
    /// A tool as agents and rules call it: `hours.now`, `database`.
    ToolId,
    /// One rule of a scarf.
    RuleId,
    /// A skill a scarf hands its wearer.
    SkillName,
    /// A monitor a Tendy added.
    MonitorId,
}
