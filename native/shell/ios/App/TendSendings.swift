import BackgroundTasks
import UIKit
import UserNotifications

/// The page sends. This asks iOS to keep Tend awake while it does and the person is elsewhere, and says when it could not finish.
/// iOS gives about half a minute. From iOS 26 it may give more, and then shows the progress and a cancel of its own.
final class TendSendings {
  static let shared = TendSendings()

  static let task = "dev.tend.window.sending"
  private static let notice = "tend.sending"

  private struct Going {
    let what: String
    let percent: Int?
  }

  // Everything below is read and written on the main queue.
  private var going: Going?
  private var away = false
  private var moment = UIBackgroundTaskIdentifier.invalid
  private var longer: Longer?
  private var registered = false

  func boot() {
    let center = NotificationCenter.default
    center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in self.left() }
    center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in self.back() }
  }

  func going(_ what: String, _ percent: Int?) {
    DispatchQueue.main.async {
      let isNew = self.going == nil
      self.going = Going(what: what, percent: percent)
      if isNew {
        self.askToNotify()
        self.askForLonger()
      }
      self.longer?.moved(to: percent ?? 0)
    }
  }

  func gone(_ failed: String?) {
    DispatchQueue.main.async {
      self.going = nil
      self.longer?.end()
      self.longer = nil
      if self.away, let failed { self.say("A message did not go", failed) } else { self.unsay() }
      self.endMoment()
    }
  }

  private func left() {
    away = true
    guard going != nil else { return }
    moment = UIApplication.shared.beginBackgroundTask(withName: Self.task) {
      if self.longer?.isRunning != true { self.sayUnfinished() }
      self.endMoment()
    }
  }

  private func back() {
    away = false
    unsay()
    endMoment()
  }

  private func endMoment() {
    guard moment != .invalid else { return }
    UIApplication.shared.endBackgroundTask(moment)
    moment = .invalid
  }

  // iOS shows its question once, and only while the person has not answered it.
  private func askToNotify() {
    guard !away else { return }
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
  }

  // iOS takes this only while Tend is on the screen, and only for something the person pressed: the Send that began it.
  private func askForLonger() {
    guard #available(iOS 26.0, *), let going, let percent = going.percent, !away else { return }
    if !registered {
      registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.task, using: .main) { began in
        guard let began = began as? BGContinuedProcessingTask else { return began.setTaskCompleted(success: false) }
        self.began(Continued(began))
      }
    }
    guard registered else { return }
    let request = BGContinuedProcessingTaskRequest(identifier: Self.task, title: "Sending \(going.what)", subtitle: "\(percent)%")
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
    guard let going else { return continued.end() }
    longer = continued
    continued.moved(to: going.percent ?? 0)
    continued.onEnd = {
      guard self.longer === continued else { return }
      self.longer = nil
      if self.away, self.going != nil, self.moment == .invalid { self.sayUnfinished() }
    }
  }

  private func sayUnfinished() {
    guard going != nil else { return }
    say("A message has not gone yet", "Open Tend to finish sending.")
  }

  private func say(_ title: String, _ body: String) {
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.notice, content: content, trigger: nil))
  }

  private func unsay() {
    UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.notice])
  }
}

/// More time than iOS gives every app: first asked for, then running.
private protocol Longer: AnyObject {
  var isRunning: Bool { get }
  func moved(to percent: Int)
  func end()
}

private final class Asked: Longer {
  let isRunning = false
  func moved(to percent: Int) {}
  func end() { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: TendSendings.task) }
}

@available(iOS 26.0, *)
private final class Continued: Longer {
  private let task: BGContinuedProcessingTask
  private(set) var isRunning = true
  /// Called when iOS or the person ends it early.
  var onEnd: (() -> Void)?

  init(_ task: BGContinuedProcessingTask) {
    self.task = task
    task.progress.totalUnitCount = 100
    task.expirationHandler = { [weak self] in
      DispatchQueue.main.async {
        guard let self, self.isRunning else { return }
        self.finish(false)
        self.onEnd?()
      }
    }
  }

  func moved(to percent: Int) {
    guard isRunning else { return }
    task.progress.completedUnitCount = Int64(percent)
    task.updateTitle(task.title, subtitle: "\(percent)%")
  }

  func end() {
    if isRunning { finish(true) }
  }

  private func finish(_ success: Bool) {
    isRunning = false
    task.setTaskCompleted(success: success)
  }
}
