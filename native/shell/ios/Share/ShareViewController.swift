import UIKit
import UniformTypeIdentifiers

// Keeps what was shared, exactly as given, until Tend's page sends or drops it. Nothing is sent from here.
final class ShareViewController: UIViewController {
  private let label = UILabel()

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    label.font = .preferredFont(forTextStyle: .headline)
    label.textAlignment = .center
    label.numberOfLines = 0
    label.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(label)
    NSLayoutConstraint.activate([
      label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      label.leadingAnchor.constraint(greaterThanOrEqualTo: view.layoutMarginsGuide.leadingAnchor),
      label.trailingAnchor.constraint(lessThanOrEqualTo: view.layoutMarginsGuide.trailingAnchor),
    ])
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
    Task { await keep(providers) }
  }

  @MainActor
  private func keep(_ providers: [NSItemProvider]) async {
    guard let folder = TendShared.groupFolder() else { return finish("Tend cannot take shares in this build.", failed: true) }
    guard let text = await sharedText(providers) else { return finish("There is no text or link to keep.", failed: true) }
    do {
      _ = try TendShared.enqueue(text, into: TendShared.shares(in: folder))
      finish("Kept for Tend. Open Tend to send it.", failed: false)
    } catch {
      finish("\(error)", failed: true)
    }
  }

  // Plain text first, so a share whose text already carries its link stays exactly as written; a link alone is kept as its address.
  private func sharedText(_ providers: [NSItemProvider]) async -> String? {
    if let text = await first(providers, UTType.plainText.identifier, { $0 as? String }) { return text }
    return await first(providers, UTType.url.identifier) { item in
      guard let url = item as? URL, !url.isFileURL else { return nil }
      return url.absoluteString
    }
  }

  private func first(_ providers: [NSItemProvider], _ type: String, _ reading: @escaping (NSSecureCoding?) -> String?) async -> String? {
    for provider in providers where provider.hasItemConformingToTypeIdentifier(type) {
      let item = try? await provider.loadItem(forTypeIdentifier: type)
      if let text = reading(item) { return text }
    }
    return nil
  }

  private func finish(_ words: String, failed: Bool) {
    label.text = words
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
      if failed {
        self.extensionContext?.cancelRequest(withError: TendRefusal(description: words))
      } else {
        self.extensionContext?.completeRequest(returningItems: nil)
      }
    }
  }
}
