use tend_world::World;

/// The zellij this machine has, against C6's terminal suite: a pane runs its program, shows the
/// keys it is sent, passes each size it is given to its program, and once closed ends its screen
/// and cannot be attached. It runs on the real clock, so it is a manual lane.
#[tokio::test]
#[ignore = "manual lane: runs the installed zellij on the real clock"]
async fn manual_lane_the_installed_zellij_passes_the_terminal_contract() {
    let world = World::real();
    tend_terminal::contract::terminal(&tend_zellij::terminal(world.clone()), &world).await;
}
