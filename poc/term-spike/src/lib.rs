pub fn build_log(lines: usize) -> Vec<u8> {
    let mut out = Vec::new();
    for i in 0..lines {
        let colour = 31 + (i % 7);
        out.extend_from_slice(
            format!("\x1b[{colour}m[{i:06}]\x1b[0m compiling crate-{i} \x1b[1mok\x1b[0m in {}ms\r\n", i % 900)
                .as_bytes(),
        );
    }
    out
}

pub fn full_screen_burst(frames: usize) -> Vec<u8> {
    let mut out = b"\x1b[?1049h".to_vec();
    for f in 0..frames {
        for row in 1..=24 {
            out.extend_from_slice(format!("\x1b[{row};1H\x1b[2K\x1b[7m{f:04}\x1b[0m row {row:02} ").as_bytes());
            out.extend_from_slice("·".repeat(60).as_bytes());
        }
    }
    out.extend_from_slice(b"\x1b[?1049l");
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use dxterm_core::{CellPoint, SelectionKind, Terminal};
    use std::time::Instant;

    fn megabytes_per_second(bytes: &[u8]) -> f64 {
        let mut term = Terminal::new(120, 40, 10_000);
        let start = Instant::now();
        for chunk in bytes.chunks(16 * 1024) {
            term.write(chunk);
            term.snapshot();
        }
        bytes.len() as f64 / 1_048_576.0 / start.elapsed().as_secs_f64()
    }

    #[test]
    fn keeps_the_last_lines_of_a_long_log_with_their_colours_stripped() {
        let mut term = Terminal::new(120, 40, 10_000);
        term.write(&build_log(50_000));
        let snapshot = term.snapshot();
        let text: Vec<String> = snapshot.rows.iter().map(|r| r.text()).collect();
        assert!(text.iter().any(|row| row.starts_with("[049999] compiling crate-49999 ok")), "{text:?}");
    }

    #[test]
    fn leaves_the_alternate_screen_and_restores_the_log() {
        let mut term = Terminal::new(120, 40, 10_000);
        term.write(b"before\r\n");
        term.write(&full_screen_burst(5));
        let text: Vec<String> = term.snapshot().rows.iter().map(|r| r.text()).collect();
        assert!(text.iter().any(|row| row.starts_with("before")), "{text:?}");
        assert!(!text.iter().any(|row| row.contains("row 01")), "{text:?}");
    }

    #[test]
    fn selects_a_word_by_cell() {
        let mut term = Terminal::new(120, 40, 1_000);
        term.write(b"hello tend world\r\n");
        term.start_selection(CellPoint { col: 7, row: 0 }, SelectionKind::Word);
        assert_eq!(term.selection_text(), "tend");
    }

    #[test]
    fn parses_a_busy_log_fast_enough_for_a_live_session() {
        let rate = megabytes_per_second(&build_log(200_000));
        eprintln!("log: {rate:.1} MB/s");
        assert!(rate > 20.0, "{rate:.1} MB/s");
    }

    #[test]
    fn parses_full_screen_redraws_fast_enough() {
        let rate = megabytes_per_second(&full_screen_burst(2_000));
        eprintln!("full screen: {rate:.1} MB/s");
        assert!(rate > 20.0, "{rate:.1} MB/s");
    }
}
