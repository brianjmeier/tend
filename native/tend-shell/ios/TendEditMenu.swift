//  The system edit menu on iPad (DK-06, decided 2026-09-10 by Brian).
//
//  Selecting code in the Worker desk raises UIKit's own edit menu — Copy,
//  Look Up. Our verbs join it as items there; the web layer draws no bubble
//  of its own, because two menus over one selection is the failure the
//  decision exists to avoid (packages/kit/src/edit-menu.ts).
//
//  The channel is the webview's own, not a Tauri command: the page posts to
//  `window.webkit.messageHandlers.tendEditMenu`, and a chosen item comes
//  back through `window.__tendEditMenuChose(id)`. Nothing executable
//  crosses — an id and a title go over, an id comes back — so the native
//  side can only ever name a verb the page already offered.
//
//  Why swizzling: the edit menu is built by the responder chain, and
//  `buildMenu(with:)` on the web view is where an item is inserted (the
//  iOS 16 desktop-class editing model). Tauri owns the WKWebView instance
//  and there is nowhere to subclass it, so the one method is exchanged on
//  the class, once, at install. There is exactly one web view in this app.
//
//  This file is compiled into the generated iOS app target by
//  `patchApple` (tooling/build/mobile-project.ts), which is where the Xcode
//  project's sources are edited idempotently.

//  ---------------------------------------------------------------------
//  NOT VERIFIED ON A DEVICE. Accepted unverified by Brian, 2026-09-11.
//
//  No line of this file has ever been compiled. It was written in a Linux
//  container with no macOS, no Xcode and no iOS SDK, so there is no build
//  of it, let alone a run. The web half is covered by tests; this half is
//  covered by reading. Treat every claim in the header above as intent.
//
//  Two DK-06 acceptance criteria stand open on that basis
//  (backlog/desk/issues/06-ipad.md). Whoever next has a Mac should check,
//  in a Worker desk's file region:
//    1. our two verbs sit at the head of UIKit's menu, Copy link greyed
//       when there is no link to copy, and no bubble of ours is drawn;
//    2. a selection near the pane edge and near the screen edge, where
//       UIKit — not we — decides where the menu goes;
//    3. that presenting the menu does not move DOM focus out of the
//       editor. The web half withdraws our verbs when the editor loses
//       focus, so if UIKit does move focus, the menu comes up empty.
//       That one is reasoning about the platform, not a measurement.
//  ---------------------------------------------------------------------

import ObjectiveC
import UIKit
import WebKit

/// One verb of ours, as the page offered it.
private struct TendEditMenuItem {
    let id: String
    let title: String
    let disabled: Bool
}

@objc final class TendEditMenu: NSObject, WKScriptMessageHandler {
    static let shared = TendEditMenu()
    /// The name the page posts to; the same string lives in
    /// `apps/mobile/web/src/native-edit-menu.ts`.
    static let channel = "tendEditMenu"

    private var items: [TendEditMenuItem] = []
    private weak var webView: WKWebView?
    private static var exchanged = false

    /// Hear the page, and take over the menu the web view builds.
    @objc func install(on webView: WKWebView) {
        self.webView = webView
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: Self.channel)
        controller.add(self, name: Self.channel)
        Self.exchangeBuildMenuOnce()
    }

    /// `{ items: [{ id, title, disabled }] }` — the verbs for the selection
    /// standing right now. An empty list is the page withdrawing them.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.channel,
              let body = message.body as? [String: Any],
              let offered = body["items"] as? [[String: Any]]
        else {
            items = []
            return
        }
        /* Six is more than the desk offers and far more than a menu should
           carry; a title longer than the strip can read is cut rather than
           refused, so a long file name never loses the verb. */
        items = offered.prefix(6).compactMap { item in
            guard let id = item["id"] as? String, !id.isEmpty,
                  let title = item["title"] as? String, !title.isEmpty
            else { return nil }
            return TendEditMenuItem(id: String(id.prefix(64)), title: String(title.prefix(64)), disabled: item["disabled"] as? Bool ?? false)
        }
    }

    /// The menu the web view is about to show, with our verbs at its head.
    fileprivate func insert(into builder: UIMenuBuilder) {
        guard !items.isEmpty else { return }
        let actions: [UIAction] = items.map { item in
            let action = UIAction(title: item.title) { [weak self] _ in self?.chose(item.id) }
            action.attributes = item.disabled ? [.disabled] : []
            return action
        }
        builder.insertChild(UIMenu(title: "", options: .displayInline, children: actions), atStartOfMenu: .standardEdit)
    }

    /// Back to the page, which holds the verb itself: only an id crosses,
    /// and it crosses as a JSON string literal so nothing in it can be read
    /// as code.
    private func chose(_ id: String) {
        guard let webView, let encoded = try? JSONEncoder().encode(id),
              let literal = String(data: encoded, encoding: .utf8)
        else { return }
        webView.evaluateJavaScript("window.__tendEditMenuChose && window.__tendEditMenuChose(\(literal))")
    }

    private static func exchangeBuildMenuOnce() {
        guard !exchanged else { return }
        exchanged = true
        let selector = #selector(UIResponder.buildMenu(with:))
        guard let ours = class_getInstanceMethod(WKWebView.self, #selector(WKWebView.tendBuildMenu(with:))),
              let inherited = class_getInstanceMethod(WKWebView.self, selector)
        else { return }
        /* `buildMenu(with:)` is declared on UIResponder, so where WKWebView
           does not override it `class_getInstanceMethod` answers with
           UIResponder's — and exchanging THAT would land the swap on every
           responder in the process. Adding it to WKWebView first (a no-op
           where it already has its own) keeps the exchange to this one
           class. */
        if class_addMethod(WKWebView.self, selector, method_getImplementation(inherited), method_getTypeEncoding(inherited)) {
            guard let own = class_getInstanceMethod(WKWebView.self, selector) else { return }
            method_exchangeImplementations(own, ours)
            return
        }
        method_exchangeImplementations(inherited, ours)
    }
}

private extension WKWebView {
    /// After the exchange this IS `buildMenu(with:)`, and the call below is
    /// the original — the names read backwards on purpose.
    @objc func tendBuildMenu(with builder: UIMenuBuilder) {
        TendEditMenu.shared.insert(into: builder)
        tendBuildMenu(with: builder)
    }
}

/// Find the one web view and install, as soon as there is a window to find
/// it in. The app has exactly one; a scene that arrives later re-runs this.
@objc final class TendEditMenuBootstrap: NSObject {
    @objc static func start() {
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            guard let webView = UIApplication.shared.connectedScenes
                .compactMap({ ($0 as? UIWindowScene)?.keyWindow })
                .compactMap({ firstWebView(in: $0) })
                .first
            else { return }
            TendEditMenu.shared.install(on: webView)
        }
    }
}

/// Stable symbol for Tauri's Objective-C++ main.mm. It avoids relying on the
/// generated Swift interoperability header or its target-dependent name.
@_cdecl("tend_edit_menu_bootstrap_start")
func tendEditMenuBootstrapStart() {
    TendEditMenuBootstrap.start()
}

private func firstWebView(in view: UIView) -> WKWebView? {
    if let found = view as? WKWebView { return found }
    for child in view.subviews {
        if let found = firstWebView(in: child) { return found }
    }
    return nil
}
