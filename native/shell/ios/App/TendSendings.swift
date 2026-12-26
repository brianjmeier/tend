import BackgroundTasks
import UIKit
import UserNotifications

/// The page sends. This asks iOS to keep Tend awake while it does and the person is elsewhere, and says when it had to pause.
/// iOS gives about half a minute. From iOS 26 it may give more, and then shows the progress and a cancel of its own.
final class TendSendings {
  static let shared = TendSendings()

  static let task = "dev.tend.window.sending"
  private static let notice = "tend.sending"

  // Everything below is read and written on the main queue.
  private var sendingPaused: ((Bool) -> Void)?
  private var paused = false
  private var isGoing = false
  private var percent = 0
  private var away = false
  private var asked = false
  private var registered = false
  private final class Moment { var id = UIBackgroundTaskIdentifier.invalid }
  private var moment: Moment?
  private var longer: Longer?

  func boot(_ sendingPaused: @escaping (Bool) -> Void) {
    self.sendingPaused = sendingPaused
    let center = NotificationCenter.default
    center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in self.left() }
    center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in self.back() }
  }

  /// Said again with each piece that arrives.
  func going(_ percent: Int?, pressed: Bool) {
    DispatchQueue.main.async {
      guard !self.paused || (pressed && !self.away) else { return }
      self.paused = false
      self.isGoing = true
      self.percent = percent ?? 0
      self.longer?.moved(to: self.percent)
      guard pressed, percent != nil, !self.asked, !self.away else { return }
      self.asked = true
      self.askToNotify()
      self.askForLonger()
    }
  }

  func gone(_ failed: String?) {
    DispatchQueue.main.async {
      guard !self.paused else { return }
      self.isGoing = false
      self.asked = false
      self.longer?.end(failed == nil)
      self.longer = nil
      guard self.away, let failed else {
        self.unsay()
        return self.endMoment()
      }
      let held = self.moment
      self.say("A message did not go", failed) {
        if self.moment === held { self.endMoment() }
      }
    }
  }

  private func left() {
    away = true
    guard isGoing, !paused, moment == nil else { return }
    let held = Moment()
    held.id = UIApplication.shared.beginBackgroundTask(withName: Self.task) {
      guard self.moment === held, self.away else { return }
      if self.longer?.isRunning == true { return self.endMoment() }
      self.longer?.end(false)
      self.longer = nil
      self.pause(then: {})
    }
    if held.id != .invalid { moment = held }
  }

  private func back() {
    away = false
    unsay()
    endMoment()
    paused = false
    sendingPaused?(false)
  }

  private func endMoment() {
    guard let moment else { return }
    self.moment = nil
    UIApplication.shared.endBackgroundTask(moment.id)
  }

  // iOS may suspend Tend as soon as its time is handed back, so that waits until the notice is taken.
  private func pause(then handBack: @escaping () -> Void) {
    guard isGoing, !paused else { return handBack() }
    paused = true
    isGoing = false
    asked = false
    sendingPaused?(true)
    guard away else { return handBack() }
    let held = moment
    say("A message has not gone yet", "Open Tend to finish sending.") {
      handBack()
      if self.moment === held { self.endMoment() }
      if !self.away, !self.paused { self.unsay() }
    }
  }

  // iOS shows its question once, and only while the person has not answered it.
  private func askToNotify() {
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
  }

  // iOS takes this only while Tend is on the screen, and only for something the person pressed.
  private func askForLonger() {
    guard #available(iOS 26.0, *) else { return }
    if !registered {
      registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.task, using: .main) { began in
        guard let began = began as? BGContinuedProcessingTask else { return began.setTaskCompleted(success: false) }
        self.began(Continued(began))
      }
    }
    guard registered else { return }
    // The lock screen shows this title whatever the person chose to hide, so it names no file.
    let request = BGContinuedProcessingTaskRequest(identifier: Self.task, title: "Sending a message", subtitle: "\(percent)%")
    let waiting = Asked()
    longer = waiting
    do {
      try BGTaskScheduler.shared.submit(request)
    } catch {
      if longer === waiting { longer = nil }
    }
  }

  @available(iOS 26.0, *)
  private func began(_ continued: Continued) {
    guard isGoing, !paused, longer is Asked else { return continued.end(true) }
    longer = continued
    continued.moved(to: percent)
    // iOS does not say whether it ended this or the person cancelled it, so either one pauses the message.
    continued.onEarlyEnd = { [weak continued] handBack in
      guard let continued, self.longer === continued else { return handBack() }
      self.longer = nil
      self.pause(then: handBack)
    }
  }

  private func say(_ title: String, _ body: String, then done: @escaping () -> Void) {
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.notice, content: content, trigger: nil)) { _ in
      DispatchQueue.main.async(execute: done)
    }
  }

  private func unsay() {
    UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.notice])
  }
}

/// More time than iOS gives every app: first asked for, then running.
private protocol Longer: AnyObject {
  var isRunning: Bool { get }
  func moved(to percent: Int)
  func end(_ success: Bool)
}

private final class Asked: Longer {
  let isRunning = false
  func moved(to percent: Int) {}
  func end(_ success: Bool) { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: TendSendings.task) }
}

@available(iOS 26.0, *)
private final class Continued: Longer {
  private static let steps = 1000
  private let task: BGContinuedProcessingTask
  private var percent = -1
  private var pieces = 0
  private(set) var isRunning = true
  /// Called when iOS or the person ends it early, with what gives the time back.
  var onEarlyEnd: ((@escaping () -> Void) -> Void)?

  init(_ task: BGContinuedProcessingTask) {
    self.task = task
    task.progress.totalUnitCount = Int64(100 * Self.steps)
    task.expirationHandler = { [weak self] in
      DispatchQueue.main.async { self?.endedEarly() }
    }
  }

  // Of a large file many pieces arrive within one percent. Each moves the progress a little, or iOS may take it for stuck.
  func moved(to percent: Int) {
    guard isRunning else { return }
    if percent == self.percent {
      pieces = min(pieces + 1, Self.steps - 1)
    } else {
      self.percent = percent
      pieces = 0
      task.updateTitle(task.title, subtitle: "\(percent)%")
    }
    task.progress.completedUnitCount = min(Int64(percent * Self.steps + pieces), task.progress.totalUnitCount)
  }

  func end(_ success: Bool) {
    guard isRunning else { return }
    isRunning = false
    onEarlyEnd = nil
    task.setTaskCompleted(success: success)
  }

  private func endedEarly() {
    guard isRunning else { return }
    isRunning = false
    let tell = onEarlyEnd
    onEarlyEnd = nil
    let handBack = { self.task.setTaskCompleted(success: false) }
    if let tell { tell(handBack) } else { handBack() }
  }
}
