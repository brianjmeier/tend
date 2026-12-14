final class PairingInput {
  enum Readback { case waiting, accepted, mismatch }

  private var remaining: Substring
  private let batch: Int
  private var sent = ""
  private var acknowledged = 0
  private(set) var state: Readback = .waiting

  init(_ text: String, batch: Int) {
    precondition(batch > 0)
    remaining = text[...]
    self.batch = batch
  }

  var complete: Bool { remaining.isEmpty && state == .accepted }

  func next() -> String? {
    guard state != .mismatch, acknowledged == sent.utf8.count, !remaining.isEmpty else { return nil }
    let part = remaining.prefix(sent.isEmpty ? 1 : batch)
    remaining = remaining.dropFirst(part.count)
    sent += part
    state = .waiting
    return String(part)
  }

  func observe(_ value: String?) -> Readback {
    guard state == .waiting, let value else { return state }
    let length = value.utf8.count
    if length < acknowledged || !sent.utf8.starts(with: value.utf8) {
      state = .mismatch
    } else if length == sent.utf8.count {
      acknowledged = length
      state = .accepted
    }
    return state
  }
}

struct ReadbackBudget {
  private var remaining = 20.0

  mutating func wait(now: () -> Double, until: (Double) -> Bool) -> Bool {
    guard remaining > 0 else { return false }
    let started = now()
    let completed = until(remaining)
    remaining -= max(0, now() - started)
    return completed
  }
}

enum PairingReadiness {
  case waitingForFocus, waitingForKeyboard, waitingForKey, ready

  init(focused: Bool, keyboard: Bool, key: Bool) {
    if !focused { self = .waitingForFocus }
    else if !keyboard { self = .waitingForKeyboard }
    else if !key { self = .waitingForKey }
    else { self = .ready }
  }
}
