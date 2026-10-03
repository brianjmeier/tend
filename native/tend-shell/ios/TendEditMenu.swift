

import ObjectiveC
import UIKit
import WebKit

private struct TendEditMenuItem {
    let id: String
    let title: String
    let disabled: Bool
}

@objc final class TendEditMenu: NSObject, WKScriptMessageHandler {
    static let shared = TendEditMenu()
    static let channel = "tendEditMenu"

    private var items: [TendEditMenuItem] = []
    private weak var webView: WKWebView?
    private static var exchanged = false

    @objc func install(on webView: WKWebView) {
        self.webView = webView
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: Self.channel)
        controller.add(self, name: Self.channel)
        Self.exchangeBuildMenuOnce()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.channel,
              let body = message.body as? [String: Any],
              let offered = body["items"] as? [[String: Any]]
        else {
            items = []
            return
        }
        items = offered.prefix(6).compactMap { item in
            guard let id = item["id"] as? String, !id.isEmpty,
                  let title = item["title"] as? String, !title.isEmpty
            else { return nil }
            return TendEditMenuItem(id: String(id.prefix(64)), title: String(title.prefix(64)), disabled: item["disabled"] as? Bool ?? false)
        }
    }

    fileprivate func insert(into builder: UIMenuBuilder) {
        guard !items.isEmpty else { return }
        let actions: [UIAction] = items.map { item in
            let action = UIAction(title: item.title) { [weak self] _ in self?.chose(item.id) }
            action.attributes = item.disabled ? [.disabled] : []
            return action
        }
        builder.insertChild(UIMenu(title: "", options: .displayInline, children: actions), atStartOfMenu: .standardEdit)
    }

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
