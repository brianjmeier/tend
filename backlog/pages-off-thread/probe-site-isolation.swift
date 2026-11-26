import Cocoa
import WebKit
let mode = CommandLine.arguments[1]
let BUSY = "try{webkit.messageHandlers.busy.postMessage(\"s\"+Date.now())}catch(e){}; const s=performance.now(); while(performance.now()-s<3000){}; try{webkit.messageHandlers.busy.postMessage(\"e\"+Date.now())}catch(e){}"
var rtts: [(Double, Double)] = []
var busyS = 0.0, busyE = 0.0
class Out: NSObject, WKScriptMessageHandler {
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    if m.name == "busy" { let b = m.body as! String; let v = Double(b.dropFirst())!; if b.hasPrefix("s") { busyS = v } else { busyE = v }; return }
    let r = m.body as! [String: Any]
    let ticks = r["ticks"] as! [Double], clicks = r["clicks"] as! [Double]
    var worst = 0.0
    for i in 1..<ticks.count where ticks[i] >= busyS && ticks[i-1] <= busyE { worst = max(worst, ticks[i]-ticks[i-1]) }
    let lat = rtts.filter { $0.0 >= busyS && $0.0 <= busyE }.map { $0.1 }.max() ?? -1
    let inside = clicks.filter { $0 >= busyS && $0 <= busyE }.count
    print("\(mode): busy \(busyE > 0 ? Int(busyE-busyS) : -1) ms; parent worst gap in it \(Int(worst)) ms; clicks handled during it \(inside) of ~\(Int((busyE-busyS)/200)); total clicks \(clicks.count); worst eval round trip during it \(Int(lat)) ms; pids parent \(pid(parent)) child \(child.map(pid) ?? -1)"); fflush(stdout); exit(0)
  }
}
class Scheme: NSObject, WKURLSchemeHandler {
  let pages: [String: String]
  init(_ p: [String: String]) { pages = p }
  func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
    let path = t.request.url!.path
    let body = (pages[path] ?? "<p>none</p>").data(using: .utf8)!
    t.didReceive(URLResponse(url: t.request.url!, mimeType: "text/html", expectedContentLength: body.count, textEncodingName: "utf-8"))
    t.didReceive(body); t.didFinish()
  }
  func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}
func pid(_ w: WKWebView) -> Int32 { (w.value(forKey: "_webProcessIdentifier") as? Int32) ?? -1 }
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let out = Out()
let siteIso = mode.hasPrefix("iso")
func config() -> WKWebViewConfiguration {
  let c = WKWebViewConfiguration()
  if siteIso {
    let f = (WKPreferences.self as AnyObject).perform(NSSelectorFromString("_features"))!.takeUnretainedValue() as! [NSObject]
    let iso = f.first { ($0.value(forKey: "key") as? String) == "SiteIsolationEnabled" }!
    let setSel = NSSelectorFromString("_setEnabled:forFeature:")
    typealias S = @convention(c) (AnyObject, Selector, Bool, AnyObject) -> Void
    unsafeBitCast(c.preferences.method(for: setSel), to: S.self)(c.preferences, setSel, true, iso)
  }
  return c
}
let frameTag: String
switch mode {
case "iframe", "iso-srcdoc": frameTag = "<iframe sandbox='allow-scripts' srcdoc='<script>setTimeout(()=>{\(BUSY)},300)</script>'></iframe>"
case "iso-http", "iframe-http": frameTag = "<iframe src='http://localhost:8765/busy.html'></iframe>"
case "iso-scheme", "iframe-scheme": frameTag = "<iframe sandbox='allow-scripts' src='page://localhost/busy'></iframe>"
default: frameTag = ""
}
let parentHTML = """
<!doctype html><html><body style='margin:0'><div id=hit style='width:400px;height:300px;background:#ccc'></div>\(frameTag)<script>
const ticks=[], clicks=[]
setInterval(()=>ticks.push(Date.now()),10)
document.getElementById('hit').addEventListener('mousedown',()=>clicks.push(Date.now()))
window.report=()=>webkit.messageHandlers.out.postMessage({ticks,clicks})
</script></body></html>
"""
let pc = config()
pc.userContentController.add(out, name: "out")
pc.userContentController.add(out, name: "busy")
let scheme = Scheme(["/index.html": parentHTML, "/busy": "<script>setTimeout(()=>{\(BUSY)},300)</script>"])
pc.setURLSchemeHandler(scheme, forURLScheme: "app")
pc.setURLSchemeHandler(scheme, forURLScheme: "page")
let parent = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 400), configuration: pc)
let win = NSWindow(contentRect: parent.frame, styleMask: [.titled], backing: .buffered, defer: false)
win.contentView = NSView(frame: parent.frame)
win.contentView!.addSubview(parent)
var child: WKWebView? = nil
if mode.hasPrefix("webview") {
  let cc: WKWebViewConfiguration = mode == "webview-sharedconfig" ? pc.copy() as! WKWebViewConfiguration : config()
  if mode == "webview-sharedconfig" { cc.userContentController = WKUserContentController() }
  if mode.hasPrefix("webview") { if mode == "webview-sharedconfig" { cc.userContentController.add(out, name: "busy") } else { cc.userContentController.add(out, name: "busy") } }
  if mode == "webview-sharedpool" { cc.processPool = pc.processPool; cc.websiteDataStore = pc.websiteDataStore }
  if mode != "webview-sharedconfig" { cc.setURLSchemeHandler(Scheme(["/busy": "<script>setTimeout(()=>{\(BUSY)},300)</script>"]), forURLScheme: "page") }
  child = WKWebView(frame: NSRect(x: 420, y: 0, width: 380, height: 400), configuration: cc)
  win.contentView!.addSubview(child!)
  child!.load(URLRequest(url: URL(string: mode == "webview-sameorigin" ? "app://localhost/busy" : "page://localhost/busy")!))
  if mode == "webview-sameorigin" { cc.setURLSchemeHandler(nil, forURLScheme: "app") }
}
win.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
if mode.hasSuffix("http") { parent.loadHTMLString(parentHTML, baseURL: URL(string: "http://127.0.0.1:8765/")) } else { parent.load(URLRequest(url: URL(string: "app://localhost/index.html")!)) }
let readSel = NSSelectorFromString("_isEnabledForFeature:")
let feats = (WKPreferences.self as AnyObject).perform(NSSelectorFromString("_features"))!.takeUnretainedValue() as! [NSObject]
let isoF = feats.first { ($0.value(forKey: "key") as? String) == "SiteIsolationEnabled" }!
let onImp = parent.configuration.preferences.method(for: readSel)
typealias F = @convention(c) (AnyObject, Selector, AnyObject) -> Bool
print("\(mode): SiteIsolationEnabled reads", unsafeBitCast(onImp, to: F.self)(parent.configuration.preferences, readSel, isoF))
let start = Date()
for k in 0..<30 {
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.5 + Double(k) * 0.2) {
    let p = NSPoint(x: 100, y: 200)
    for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
      let e = NSEvent.mouseEvent(with: type, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber, context: nil, eventNumber: k, clickCount: 1, pressure: 1)!
      if type == .leftMouseDown { parent.mouseDown(with: e) } else { parent.mouseUp(with: e) }
    }
  }
}
for k in 0..<60 {
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.3 + Double(k) * 0.1) {
    let sent = Date().timeIntervalSince1970 * 1000
    parent.evaluateJavaScript("1") { _, _ in rtts.append((sent, Date().timeIntervalSince1970 * 1000 - sent)) }
  }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 9) { parent.evaluateJavaScript("report()") { _, err in if let err { print("\(mode): eval err \(err)") } } }
DispatchQueue.main.asyncAfter(deadline: .now() + 25) { print("\(mode): timeout"); exit(1) }
app.run()
