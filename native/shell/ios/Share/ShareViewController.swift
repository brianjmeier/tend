import UIKit
import UniformTypeIdentifiers

private struct SharedFile {
  let provider: NSItemProvider
  let type: UTType
}

// Keeps what was shared, text exactly as given and files as private copies, until Tend's page sends or drops it. Nothing is sent from here.
final class ShareViewController: UIViewController {
  private let label = UILabel()
  private var copying = false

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
    guard !copying else { return }
    copying = true
    let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    let caption = items.compactMap { $0.attributedContentText?.string }.first
    Task { await keep(providers, caption: caption) }
  }

  @MainActor
  private func keep(_ providers: [NSItemProvider], caption: String?) async {
    guard let folder = TendShared.groupFolder() else { return finish("Tend cannot take shares in this build.", failed: true) }
    let files = providers.compactMap { provider in TendShared.fileType(provider.registeredTypeIdentifiers).map { SharedFile(provider: provider, type: $0) } }
    let words = await sharedText(providers.filter { TendShared.fileType($0.registeredTypeIdentifiers) == nil })
    let text = words ?? caption
    do {
      if files.isEmpty {
        guard let text else { return finish("There is no text, link or file to keep.", failed: true) }
        _ = try TendShared.enqueue(text, into: TendShared.shares(in: folder))
      } else {
        let captionProviders = files.filter { !$0.type.conforms(to: .text) }.map(\.provider)
        let held = text == nil ? await first(captionProviders, UTType.plainText.identifier, { $0 as? String }) : text
        try await keep(files, held ?? "", in: folder)
      }
      finish("Kept for Tend. Open Tend to send it.", failed: false)
    } catch let refusal as TendRefusal {
      finish(refusal.description, failed: true)
    } catch {
      finish("Tend could not keep what was shared.", failed: true)
    }
  }

  private func keep(_ files: [SharedFile], _ text: String, in folder: URL) async throws {
    guard files.count <= TendShared.mostFiles else { throw TendRefusal(description: "Tend takes at most \(TendShared.mostFiles) files at once") }
    let staging = try TendStaging(in: folder)
    do {
      for file in files { try await copy(file, into: staging) }
      _ = try TendShared.enqueue(text, staged: staging, into: TendShared.shares(in: folder), in: folder)
    } catch {
      staging.discard()
      throw error
    }
  }

  // The system's copy is readable only inside the callback, so the bytes are copied there.
  private func copy(_ file: SharedFile, into staging: TendStaging) async throws {
    let suggested = file.provider.suggestedName
    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
      _ = file.provider.loadFileRepresentation(forTypeIdentifier: file.type.identifier) { url, error in
        guard let url else { return done.resume(throwing: error ?? TendRefusal(description: "Tend could not read a shared file")) }
        done.resume(with: Result { try staging.copy(from: url, suggested: suggested, type: file.type) })
      }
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
