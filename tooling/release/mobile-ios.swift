import Foundation
import Vision

func stop(_ words: String) -> Never {
  FileHandle.standardError.write(Data("mobile-ios: \(words)\n".utf8))
  exit(1)
}

func recognize(_ png: String) {
  let request = VNRecognizeTextRequest()
  // The two known headings need no language model or neural accelerator.
  request.recognitionLevel = .fast
  request.usesLanguageCorrection = false
  do {
    try VNImageRequestHandler(url: URL(fileURLWithPath: png)).perform([request])
  } catch {
    stop("\(png) could not be read: \(error)")
  }
  let lines = (request.results ?? []).sorted { one, other in
    one.boundingBox.minY == other.boundingBox.minY ? one.boundingBox.minX < other.boundingBox.minX : one.boundingBox.minY > other.boundingBox.minY
  }
  for line in lines {
    if let best = line.topCandidates(1).first { print(best.string) }
  }
}

func numbers(_ version: String) -> [Int] { version.split(separator: ".").map { Int($0) ?? 0 } }

func isNewer(_ one: String, than other: String) -> Bool {
  let (mine, theirs) = (numbers(one), numbers(other))
  for at in 0..<max(mine.count, theirs.count) {
    let (a, b) = (at < mine.count ? mine[at] : 0, at < theirs.count ? theirs[at] : 0)
    if a != b { return a > b }
  }
  return false
}

func pick(_ listing: String, _ family: String) {
  guard let data = FileManager.default.contents(atPath: listing),
    let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
    let runtimes = root["runtimes"] as? [[String: Any]]
  else { stop("\(listing) is not simctl's list of runtimes") }
  let ios = runtimes.filter { runtime in
    let version = (runtime["version"] as? String ?? "").replacingOccurrences(of: ".", with: "-")
    return (runtime["platform"] as? String) == "iOS" && (runtime["isAvailable"] as? Bool) == true
      && (runtime["identifier"] as? String) == "com.apple.CoreSimulator.SimRuntime.iOS-\(version)"
  }
  let newest = ios.sorted { isNewer($0["version"] as? String ?? "", than: $1["version"] as? String ?? "") }
  for runtime in newest {
    let types = (runtime["supportedDeviceTypes"] as? [[String: Any]] ?? []).filter { ($0["productFamily"] as? String) == family }
    let compact = types.last { type in
      guard family == "iPad", let identifier = type["identifier"] as? String else { return false }
      let name = type["name"] as? String ?? ""
      return name.hasPrefix("iPad mini") || identifier.contains(".iPad-mini")
    }
    if let type = compact ?? types.last, let runtimeId = runtime["identifier"] as? String, let typeId = type["identifier"] as? String {
      print("\(runtimeId) \(typeId)")
      return
    }
  }
  stop("no available iOS runtime offers an \(family)")
}

private typealias DictionaryEntry = [String: Any]

private func prepare(_ spec: String, _ source: String?) {
  let path = URL(fileURLWithPath: spec)
  let key = "TEND_TEST_LINK"
  let name = "PairingTests"
  let link: String?
  if let source {
    guard let text = try? String(contentsOfFile: source, encoding: .utf8),
      let url = URL(string: text), url.scheme == "tend", url.host == "pair",
      text.utf8.count <= 4096
    else { stop("Invalid pairing fixture") }
    link = text
  } else {
    link = nil
  }

  func read() -> DictionaryEntry {
    guard let data = try? Data(contentsOf: path),
      let root = try? PropertyListSerialization.propertyList(from: data, format: nil) as? DictionaryEntry
    else { stop("Cannot read the UI test configuration") }
    return root
  }

  func configure(_ original: DictionaryEntry, verify: Bool) -> DictionaryEntry {
    var target = original
    var env = target["EnvironmentVariables"] as? DictionaryEntry ?? [:]
    if verify && env[key] as? String != link { stop("The pairing environment did not round-trip") }
    if let link { env[key] = link } else { env.removeValue(forKey: key) }
    target["EnvironmentVariables"] = env
    target["PreferredScreenCaptureFormat"] = "screenshots"
    target["SystemAttachmentLifetime"] = "keepNever"
    target["UserAttachmentLifetime"] = "keepNever"
    target["UITargetAppPerformanceAntipatternCheckerEnabled"] = false
    target["GatherLocalizableStringsData"] = false
    return target
  }

  func configured(_ input: DictionaryEntry, verify: Bool) -> DictionaryEntry {
    var root = input
    if let target = root[name] as? DictionaryEntry {
      root[name] = configure(target, verify: verify)
    } else {
      guard var configs = root["TestConfigurations"] as? [DictionaryEntry], configs.count == 1,
        var targets = configs[0]["TestTargets"] as? [DictionaryEntry], targets.count == 1,
        targets[0]["BlueprintName"] as? String == name
      else { stop("Unrecognized pairing test configuration") }
      targets[0] = configure(targets[0], verify: verify)
      configs[0]["TestTargets"] = targets
      root["TestConfigurations"] = configs
    }
    return root
  }

  do {
    let data = try PropertyListSerialization.data(fromPropertyList: configured(read(), verify: false), format: .binary, options: 0)
    try data.write(to: path, options: .atomic)
  } catch { stop("Cannot prepare the pairing test environment") }
  _ = configured(read(), verify: true)
}

let args = CommandLine.arguments
switch (args.count, args.count > 1 ? args[1] : "") {
case (3, "preflight"): prepare(args[2], nil)
case (4, "prepare"): prepare(args[2], args[3])
case (3, "read"): recognize(args[2])
case (4, "pick"): pick(args[2], args[3])
default: stop("usage: mobile-ios read <png> | pick <runtimes.json> iPhone|iPad | preflight <xctestrun> | prepare <xctestrun> <link-file>")
}
