import Foundation
import Vision

func stop(_ words: String) -> Never {
  FileHandle.standardError.write(Data("mobile-ios: \(words)\n".utf8))
  exit(1)
}

func recognize(_ png: String) {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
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
  let ios = runtimes.filter { ($0["platform"] as? String) == "iOS" && ($0["isAvailable"] as? Bool) == true }
  let newest = ios.sorted { isNewer($0["version"] as? String ?? "", than: $1["version"] as? String ?? "") }
  for runtime in newest {
    let types = (runtime["supportedDeviceTypes"] as? [[String: Any]] ?? []).filter { ($0["productFamily"] as? String) == family }
    if let type = types.last, let runtimeId = runtime["identifier"] as? String, let typeId = type["identifier"] as? String {
      print("\(runtimeId) \(typeId)")
      return
    }
  }
  stop("no available iOS runtime offers an \(family)")
}

let args = CommandLine.arguments
switch (args.count, args.count > 1 ? args[1] : "") {
case (3, "read"): recognize(args[2])
case (4, "pick"): pick(args[2], args[3])
default: stop("usage: mobile-ios read <png> | pick <runtimes.json> iPhone|iPad")
}
