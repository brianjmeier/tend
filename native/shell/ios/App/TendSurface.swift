import Foundation
import ObjectiveC
import UIKit
import UserNotifications
import WidgetKit

private let pinnedLink = "tend://pinned"
private let askLink = "tend://ask?ticket="
private let ticketLength = 208
private let longestPinField = 512

@_cdecl("tend_surface")
public func tend_surface(_ request: UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>? {
  guard let request else { return strdup(TendSurface.refusal("there is no request")) }
  return strdup(TendSurface.shared.answer(String(cString: request)))
}

@_cdecl("tend_surface_boot")
public func tend_surface_boot(_ sendingPaused: @escaping @convention(c) (Bool) -> Void) {
  TendSurface.shared.boot(sendingPaused)
}

private enum Registration {
  case idle
  case asked
  case failed
}

final class TendSurface: NSObject, UNUserNotificationCenterDelegate {
  static let shared = TendSurface()

  private let lock = NSLock()
  private var open: String?
  private var token: String?
  private var registration = Registration.idle
  private var patched = false
  private var cameraHidden = false
  private let preferences: TendCoordinatedFile<TendPreferences>
  private let group: URL?
  private let shares: TendCoordinatedFile<[TendShareItem]>?

  override init() {
    group = TendShared.groupFolder()
    preferences = TendShared.preferences(in: group ?? TendSurface.ownFolder())
    shares = group.map(TendShared.shares(in:))
    super.init()
  }

  private static func ownFolder() -> URL {
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
    return support.appendingPathComponent("Tend")
  }

  static func refusal(_ why: String) -> String {
    json(["error": why])
  }

  private static func json(_ object: [String: Any]) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: object), let text = String(data: data, encoding: .utf8) else { return #"{"error":"the answer could not be written"}"# }
    return text
  }

  func answer(_ text: String) -> String {
    guard let data = text.data(using: .utf8), let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let kind = request["kind"] as? String else {
      return Self.refusal("the request is not a JSON object with a kind")
    }
    do {
      return Self.json(try handle(kind, request))
    } catch {
      return Self.refusal("\(error)")
    }
  }

  private func handle(_ kind: String, _ request: [String: Any]) throws -> [String: Any] {
    switch kind {
    case "read": return read()
    case "ack":
      let id = try field(request, "id")
      guard let shares, let group else { return [:] }
      try shares.update { queue in queue.removeAll { $0.id == id } }
      try shares.update { queue in try TendShared.sweep(keeping: queue, in: group) }
      return [:]
    case "piece":
      let data = try piece(request)
      return ["data": data]
    case "pin":
      let pin = TendPin(id: try field(request, "id"), name: try field(request, "name"))
      try preferences.update { $0.pin = pin }
      WidgetCenter.shared.reloadAllTimelines()
      return [:]
    case "bubble":
      let on = try flag(request)
      try preferences.update { $0.bubble = on }
      return [:]
    case "push":
      try setPush(try flag(request))
      return [:]
    case "open":
      try openOutside(request["href"] as? String)
      return [:]
    case "nearby":
      return TendNearby.shared.look()
    case "stopNearby":
      TendNearby.shared.stop()
      return [:]
    case "clear":
      try clear()
      return [:]
    case "sending":
      let percent = request["percent"] is NSNull ? nil : try whole(request, "percent")
      TendSendings.shared.going(percent, pressed: request["pressed"] as? Bool == true)
      return [:]
    case "sent":
      TendSendings.shared.gone(request["failed"] as? String)
      return [:]
    default:
      throw TendRefusal(description: "\(kind) is not a kind the surface answers")
    }
  }

  private func field(_ request: [String: Any], _ name: String) throws -> String {
    guard let value = request[name] as? String, (1...longestPinField).contains(value.utf16.count) else {
      throw TendRefusal(description: "\(name) must be text of 1 to \(longestPinField) characters")
    }
    return value
  }

  // iOS opens a link only from the main thread, and this is never called on it.
  private func openOutside(_ href: String?) throws {
    guard let href, let url = URL(string: href) else { throw TendRefusal(description: "This device cannot read that link.") }
    let answered = DispatchSemaphore(value: 0)
    var isOpened = false
    DispatchQueue.main.async {
      UIApplication.shared.open(url) { opened in
        isOpened = opened
        answered.signal()
      }
    }
    answered.wait()
    guard isOpened else { throw TendRefusal(description: url.scheme == "mailto" ? "No app on this device sends email." : "No app on this device opens web pages.") }
  }

  private func whole(_ request: [String: Any], _ name: String) throws -> Int {
    guard let value = request[name] as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID(), let whole = Int(exactly: value.doubleValue), whole >= 0 else {
      throw TendRefusal(description: "\(name) must be a whole number of 0 or more")
    }
    return whole
  }

  // Hands the page one bounded piece of a held share's file; the file is read under the queue's lock, so an ack cannot remove it midway.
  private func piece(_ request: [String: Any]) throws -> String {
    guard let shares, let group else { throw TendRefusal(description: "this build holds no shares") }
    let id = try field(request, "id")
    let index = try whole(request, "index")
    let offset = try whole(request, "offset")
    let length = try whole(request, "length")
    guard (1...TendShared.largestPiece).contains(length) else { throw TendRefusal(description: "length must be from 1 to \(TendShared.largestPiece)") }
    return try shares.holding { queue in
      guard let item = queue.first(where: { $0.id == id }) else { throw TendRefusal(description: "that share is not held") }
      guard item.files.indices.contains(index) else { throw TendRefusal(description: "index must be below \(item.files.count)") }
      let file = item.files[index]
      guard offset <= file.sizeBytes - length else { throw TendRefusal(description: "the piece runs past the end of the file") }
      let handle = try FileHandle(forReadingFrom: TendShared.storedFile(file, of: item, in: group))
      defer { try? handle.close() }
      try handle.seek(toOffset: UInt64(offset))
      let data = try handle.read(upToCount: length) ?? Data()
      guard data.count == length else { throw TendRefusal(description: "the file is shorter than it was kept") }
      return data.base64EncodedString()
    }
  }

  private func flag(_ request: [String: Any]) throws -> Bool {
    guard let value = request["on"] as? NSNumber, CFGetTypeID(value) == CFBooleanGetTypeID() else { throw TendRefusal(description: "on must be true or false") }
    return value.boolValue
  }

  private func read() -> [String: Any] {
    let held = preferences.read()
    let share: Any = shares?.read().last.map(Self.described) ?? NSNull()
    let pin: Any = held.pin.map { ["id": $0.id, "name": $0.name] as Any } ?? NSNull()
    let push = pushState(wanted: held.push)
    let opened: Any = take().map { $0 as Any } ?? NSNull()
    return ["platform": "ios", "push": push, "pin": pin, "bubble": held.bubble, "open": opened, "share": share, "talk": NSNull(), "assistant": "unavailable", "update": false]
  }

  // A text share keeps its first shape exactly; a file share adds what each file is, never where it lies.
  private static func described(_ item: TendShareItem) -> Any {
    guard !item.files.isEmpty else { return ["id": item.id, "text": item.text] }
    let files = item.files.map { ["name": $0.name, "mimeType": $0.mimeType, "sizeBytes": $0.sizeBytes] as [String: Any] }
    return ["id": item.id, "text": item.text, "files": files] as [String: Any]
  }

  private func held<T>(_ body: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }

  private func take() -> String? {
    held {
      let link = open
      open = nil
      return link
    }
  }

  private func keep(_ link: String) {
    held { open = link }
  }

  private func clear() throws {
    TendNearby.shared.stop()
    TendSendings.shared.gone(nil)
    try preferences.update { $0 = .empty }
    if let shares, let group {
      try shares.update { queue in
        queue = []
        try TendShared.forgetFiles(in: group)
      }
    }
    held {
      open = nil
      token = nil
      registration = .idle
    }
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    forgetPush()
    WidgetCenter.shared.reloadAllTimelines()
  }

  // MARK: Push

  #if TEND_SURFACES
  private func pushState(wanted: Bool) -> [String: Any] {
    guard wanted else { return ["kind": "off"] }
    let status = authorization()
    if status == .denied { return ["kind": "denied"] }
    let state: (String?, Registration) = held { (token, registration) }
    if let token = state.0 { return ["kind": "apns", "token": token] }
    if state.1 == .failed { return ["kind": "unavailable"] }
    if isAllowed(status) && state.1 == .idle { register() }
    return ["kind": "pending"]
  }

  private func setPush(_ on: Bool) throws {
    try preferences.update { $0.push = on }
    guard on else { return forgetPush() }
    held { registration = .idle }
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
      if granted { self.register() }
    }
  }

  private func forgetPush() {
    held {
      token = nil
      registration = .idle
    }
    DispatchQueue.main.async { UIApplication.shared.unregisterForRemoteNotifications() }
  }

  private func register() {
    held { registration = .asked }
    DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
  }

  private func registerIfAllowed() {
    guard preferences.read().push else { return }
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      if self.isAllowed(settings.authorizationStatus) { self.register() }
    }
  }
  #else
  private func pushState(wanted: Bool) -> [String: Any] {
    ["kind": "unavailable"]
  }

  private func setPush(_ on: Bool) throws {
    try preferences.update { $0.push = on }
  }

  private func forgetPush() {}

  private func registerIfAllowed() {}
  #endif

  private func isAllowed(_ status: UNAuthorizationStatus) -> Bool {
    [.authorized, .provisional, .ephemeral].contains(status)
  }

  // Asked off the main thread, so waiting for the settings never holds the window.
  private func authorization() -> UNAuthorizationStatus {
    let answered = DispatchSemaphore(value: 0)
    var status = UNAuthorizationStatus.notDetermined
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      status = settings.authorizationStatus
      answered.signal()
    }
    _ = answered.wait(timeout: .now() + 2)
    return status
  }

  fileprivate func registered(_ device: Data) {
    let hex = device.map { String(format: "%02x", $0) }.joined()
    held {
      token = hex
      registration = .asked
    }
  }

  fileprivate func failedToRegister() {
    held { registration = .failed }
  }

  // MARK: Launch, links and taps

  func boot(_ sendingPaused: @escaping (Bool) -> Void) {
    TendSendings.shared.boot(sendingPaused)
    NotificationCenter.default.addObserver(forName: UIApplication.didFinishLaunchingNotification, object: nil, queue: nil) { note in
      self.launched(note.userInfo)
    }
  }

  private func launched(_ options: [AnyHashable: Any]?) {
    UNUserNotificationCenter.current().delegate = self
    hideCamera()
    keepPageOutOfBackups()
    if let delegate = UIApplication.shared.delegate { patch(object_getClass(delegate as AnyObject)) }
    if let url = options?[UIApplication.LaunchOptionsKey.url] as? URL { _ = opened(url) }
    if let push = options?[UIApplication.LaunchOptionsKey.remoteNotification] as? [AnyHashable: Any] { tapped(push) }
    registerIfAllowed()
  }

  fileprivate func opened(_ url: URL) -> Bool {
    guard url.absoluteString == pinnedLink else { return false }
    keep(pinnedLink)
    return true
  }

  private func tapped(_ push: [AnyHashable: Any]) {
    guard let ticket = push["ticket"] as? String, isTicket(ticket) else { return }
    keep(askLink + ticket)
  }

  private func isTicket(_ ticket: String) -> Bool {
    ticket.utf8.count == ticketLength && ticket.utf8.allSatisfy(isBase64URL)
  }

  private func isBase64URL(_ byte: UInt8) -> Bool {
    (UInt8(ascii: "A")...UInt8(ascii: "Z")).contains(byte) || (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(byte) || (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(byte) || byte == UInt8(ascii: "-") || byte == UInt8(ascii: "_")
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
    completionHandler([.banner, .list, .sound])
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
    if response.actionIdentifier == UNNotificationDefaultActionIdentifier { tapped(response.notification.request.content.userInfo) }
    completionHandler()
  }

  // Tauri owns the application delegate, so the surface adds its callbacks to that class and hands every call on to what was there.
  private func patch(_ type: AnyClass?) {
    guard let type else { return }
    let first: Bool = held {
      let was = patched
      patched = true
      return !was
    }
    guard first else { return }
    chainToken(type)
    chainFailure(type)
    chainOpen(type)
  }

  // WebKit's file panel offers to take a photo or video whenever the camera is available, and Tend asks the camera only to scan a pairing code, so the picker is told there is none.
  private func hideCamera() {
    let first: Bool = held {
      let was = cameraHidden
      cameraHidden = true
      return !was
    }
    guard first, let type = object_getClass(UIImagePickerController.self) else { return }
    typealias Previous = @convention(c) (AnyObject, Selector, Int) -> Bool
    let selector = #selector(UIImagePickerController.isSourceTypeAvailable(_:))
    guard let method = class_getClassMethod(UIImagePickerController.self, selector) else { return }
    let previous = unsafeBitCast(method_getImplementation(method), to: Previous.self)
    let block: @convention(block) (AnyObject, Int) -> Bool = { picker, source in
      source != UIImagePickerController.SourceType.camera.rawValue && previous(picker, selector, source)
    }
    install(type, selector, imp_implementationWithBlock(block), "B@:q")
  }

  private func keepPageOutOfBackups() {
    let folder = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("WebKit", isDirectory: true)
    do {
      try TendShared.makePrivateFolder(folder)
    } catch {
      NSLog("Tend could not keep its page out of backups: %@", "\(error)")
    }
  }

  private func install(_ type: AnyClass, _ selector: Selector, _ implementation: IMP, _ types: String) {
    guard !class_addMethod(type, selector, implementation, types), let method = class_getInstanceMethod(type, selector) else { return }
    method_setImplementation(method, implementation)
  }

  private func chainToken(_ type: AnyClass) {
    typealias Previous = @convention(c) (AnyObject, Selector, UIApplication, NSData) -> Void
    let selector = NSSelectorFromString("application:didRegisterForRemoteNotificationsWithDeviceToken:")
    let previous = class_getInstanceMethod(type, selector).map { unsafeBitCast(method_getImplementation($0), to: Previous.self) }
    let block: @convention(block) (AnyObject, UIApplication, NSData) -> Void = { delegate, application, device in
      TendSurface.shared.registered(device as Data)
      previous?(delegate, selector, application, device)
    }
    install(type, selector, imp_implementationWithBlock(block), "v@:@@")
  }

  private func chainFailure(_ type: AnyClass) {
    typealias Previous = @convention(c) (AnyObject, Selector, UIApplication, NSError) -> Void
    let selector = NSSelectorFromString("application:didFailToRegisterForRemoteNotificationsWithError:")
    let previous = class_getInstanceMethod(type, selector).map { unsafeBitCast(method_getImplementation($0), to: Previous.self) }
    let block: @convention(block) (AnyObject, UIApplication, NSError) -> Void = { delegate, application, error in
      TendSurface.shared.failedToRegister()
      previous?(delegate, selector, application, error)
    }
    install(type, selector, imp_implementationWithBlock(block), "v@:@@")
  }

  private func chainOpen(_ type: AnyClass) {
    typealias Previous = @convention(c) (AnyObject, Selector, UIApplication, NSURL, NSDictionary) -> Bool
    let selector = NSSelectorFromString("application:openURL:options:")
    let previous = class_getInstanceMethod(type, selector).map { unsafeBitCast(method_getImplementation($0), to: Previous.self) }
    let block: @convention(block) (AnyObject, UIApplication, NSURL, NSDictionary) -> Bool = { delegate, application, url, options in
      if TendSurface.shared.opened(url as URL) { return true }
      return previous?(delegate, selector, application, url, options) ?? false
    }
    install(type, selector, imp_implementationWithBlock(block), "B@:@@@")
  }
}
