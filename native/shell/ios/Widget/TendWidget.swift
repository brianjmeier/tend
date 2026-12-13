import SwiftUI
import WidgetKit
import UIKit

private let pinnedLink = URL(string: "tend://pinned")!
private let ground = Color(uiColor: .secondarySystemBackground)
private let ink = Color.primary
private let home = "Home"

struct PinnedEntry: TimelineEntry {
  let date: Date
  let name: String
}

struct PinnedProvider: TimelineProvider {
  func placeholder(in context: Context) -> PinnedEntry {
    PinnedEntry(date: Date(), name: home)
  }

  func getSnapshot(in context: Context, completion: @escaping (PinnedEntry) -> Void) {
    completion(entry())
  }

  // The app reloads the timeline when the pin changes, so the widget never polls.
  func getTimeline(in context: Context, completion: @escaping (Timeline<PinnedEntry>) -> Void) {
    completion(Timeline(entries: [entry()], policy: .never))
  }

  private func entry() -> PinnedEntry {
    let pinned = TendShared.groupFolder().flatMap { TendShared.preferences(in: $0).read().pin }
    return PinnedEntry(date: Date(), name: pinned?.name ?? home)
  }
}

struct PinnedView: View {
  @Environment(\.widgetFamily) private var family
  let entry: PinnedEntry

  var body: some View {
    content
      .widgetURL(pinnedLink)
      .tendBackground()
  }

  @ViewBuilder
  private var portrait: some View {
    let color = entry.name == home ? "blue" : "sage"
    if let sheet = UIImage(named: "tendy-\(color).png")?.cgImage,
       let frame = sheet.cropping(to: CGRect(x: 0, y: 0, width: sheet.width / 8, height: sheet.height / 19)) {
      Image(uiImage: UIImage(cgImage: frame)).resizable().scaledToFit().accessibilityHidden(true)
    }
  }

  @ViewBuilder
  private var content: some View {
    switch family {
    case .accessoryCircular:
      portrait
        .accessibilityLabel("Talk to \(entry.name) in Tend")
    case .accessoryRectangular:
      HStack {
        portrait
        Text(entry.name).font(.headline).lineLimit(1)
      }
    default:
      VStack(spacing: 4) {
        portrait
        Text(entry.name).font(.headline).foregroundColor(ink).lineLimit(1).minimumScaleFactor(0.75)
      }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

private extension View {
  @ViewBuilder
  func tendBackground() -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      containerBackground(ground, for: .widget)
    } else {
      padding().background(ground)
    }
  }
}

struct PinnedWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "dev.tend.window.pinned", provider: PinnedProvider()) { entry in
      PinnedView(entry: entry)
    }
    .configurationDisplayName("Tendy")
    .description("Opens the Tendy you pinned in Tend, or Home.")
    .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
  }
}

@main
struct TendWidgets: WidgetBundle {
  var body: some Widget {
    PinnedWidget()
  }
}
