import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { SENDING_TASK } from "./build";
import { FLAG, surfacesSpec, type Surfaces } from "./ios-surfaces";

const REPO = resolve(import.meta.dir, "../../..");
const GENERATED = `${REPO}/native/shell/gen/apple`;
const NATIVE = `${REPO}/native/shell/ios`;
const APP = "tend-window_iOS";
const ID = "dev.tend.window";
const VERSION = { short: "0.1.76", build: "42" };
const UNSIGNED: Surfaces = {
  kind: "on",
  push: "development",
  signing: { kind: "unsigned" },
  version: VERSION,
};
const SIGNED: Surfaces = {
  kind: "on",
  push: "production",
  signing: {
    kind: "profiles",
    team: "ABCDE12345",
    widget: "Tend Widget Store",
    share: "Tend Share Store",
  },
  version: VERSION,
};

type Target = {
  readonly sources: readonly {
    readonly path: string;
    readonly buildPhase?: string;
  }[];
  readonly settings: { readonly base: Record<string, string> };
  readonly info: { readonly properties: Record<string, unknown> };
  readonly entitlements: { readonly properties: Record<string, unknown> };
};

const targetsOf = (surfaces: Surfaces): Record<string, Target> =>
  (surfacesSpec(APP, ID, surfaces) as { targets: Record<string, Target> })
    .targets;

const swift = (path: string): string =>
  readFileSync(`${NATIVE}/${path}`, "utf8");

describe("the spec that joins Tend's iOS surfaces to the generated project", () => {
  test("every source it names, seen from the generated project, is a tracked file or folder of the repo", () => {
    const paths = Object.values(targetsOf(UNSIGNED)).flatMap((target) =>
      target.sources.map((source) => resolve(GENERATED, source.path)),
    );
    expect(paths.map((path) => path.slice(REPO.length + 1))).toEqual([
      "native/shell/ios/App",
      "native/shell/ios/Shared",
      "native/shell/ios/Privacy/PrivacyInfo.xcprivacy",
      "native/shell/ios/Widget",
      "native/shell/ios/Shared",
      "native/shell/ios/Privacy/PrivacyInfo.xcprivacy",
      "apps/app/src/face/widget/tendy-blue.png",
      "apps/app/src/face/widget/tendy-sage.png",
      "native/shell/ios/Share",
      "native/shell/ios/Shared",
      "native/shell/ios/Privacy/PrivacyInfo.xcprivacy",
    ]);
    for (const path of paths) expect(existsSync(path)).toBe(true);
  });

  test("off, the app still gets the surface code, so tend_surface links, and no capability, extension or flag", () => {
    expect(surfacesSpec(APP, ID, { kind: "off" })).toEqual({
      targets: {
        [APP]: {
          sources: [
            { path: "../../ios/App" },
            { path: "../../ios/Shared" },
            {
              path: "../../ios/Privacy/PrivacyInfo.xcprivacy",
              buildPhase: "resources",
            },
          ],
          settings: { base: { SWIFT_VERSION: "5.0" } },
        },
      },
    });
  });

  test("every target that compiles the shared Swift copies the privacy manifest, which gives the reason for reading file dates", () => {
    for (const surfaces of [UNSIGNED, { kind: "off" } as const]) {
      for (const target of Object.values(targetsOf(surfaces))) {
        const paths = target.sources.map((source) => source.path);
        expect(paths).toContain("../../ios/Shared");
        expect(target.sources).toContainEqual({
          path: "../../ios/Privacy/PrivacyInfo.xcprivacy",
          buildPhase: "resources",
        });
      }
    }
    expect(swift("Shared/TendShared.swift")).toContain(
      ".contentModificationDateKey",
    );
    const manifest = swift("Privacy/PrivacyInfo.xcprivacy");
    expect(manifest).toContain(
      "<string>NSPrivacyAccessedAPICategoryFileTimestamp</string>",
    );
    expect(manifest).toContain("<string>C617.1</string>");
  });

  test("tend_surface and its boot are always compiled, whatever the flag says", () => {
    const surface = swift("App/TendSurface.swift");
    const firstCondition = surface.indexOf("#if ");
    expect(surface.indexOf('@_cdecl("tend_surface")')).toBeGreaterThan(-1);
    expect(surface.indexOf('@_cdecl("tend_surface")')).toBeLessThan(
      firstCondition,
    );
    expect(surface.indexOf('@_cdecl("tend_surface_boot")')).toBeLessThan(
      firstCondition,
    );
    expect(surface).toContain(`#if ${FLAG}`);
    expect(surface).toContain("#else");
    expect(swift("App/TendSurfaceBoot.m")).toContain(
      "extern void tend_surface_boot(void (*sendingPaused)(bool));",
    );
  });

  test("the task that keeps Tend sending has one name in the Swift that asks for it and in the list iOS lets it ask from", () => {
    expect(swift("App/TendSendings.swift")).toContain(
      `static let task = "${SENDING_TASK}"`,
    );
    expect(
      readFileSync(`${REPO}/native/shell/Info.ios.plist`, "utf8"),
    ).toContain(`<string>${SENDING_TASK}</string>`);
  });

  test("the app group the spec writes into each Info.plist is the key the Swift reads, and each target holds that group", () => {
    const targets = targetsOf(UNSIGNED);
    expect(swift("Shared/TendShared.swift")).toContain(
      'static let groupKey = "TendAppGroup"',
    );
    for (const target of Object.values(targets)) {
      expect(target.info.properties.TendAppGroup).toBe(`group.${ID}`);
      expect(
        target.entitlements.properties["com.apple.security.application-groups"],
      ).toEqual([`group.${ID}`]);
    }
  });

  test("the share extension is the Swift class the spec names, and takes text, one web link, or up to eight images, videos, audio or files", () => {
    const share = targetsOf(UNSIGNED).TendShare!;
    expect(share.info.properties.NSExtension).toEqual({
      NSExtensionPointIdentifier: "com.apple.share-services",
      NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).ShareViewController",
      NSExtensionAttributes: {
        NSExtensionActivationRule: {
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsImageWithMaxCount: 8,
          NSExtensionActivationSupportsMovieWithMaxCount: 8,
          NSExtensionActivationSupportsFileWithMaxCount: 8,
          NSExtensionActivationSupportsAttachmentsWithMaxCount: 8,
        },
      },
    });
    expect(share.settings.base.PRODUCT_NAME).toBe("TendShare");
    expect(swift("Share/ShareViewController.swift")).toContain(
      "final class ShareViewController: UIViewController",
    );
  });

  test("the share sheet's file limit is the one the Swift enforces, alongside the other limits the page relies on", () => {
    const rule = (
      targetsOf(UNSIGNED).TendShare!.info.properties.NSExtension as {
        NSExtensionAttributes: {
          NSExtensionActivationRule: Record<string, unknown>;
        };
      }
    ).NSExtensionAttributes.NSExtensionActivationRule;
    const shared = swift("Shared/TendShared.swift");
    expect(shared).toContain(
      `static let mostFiles = ${rule.NSExtensionActivationSupportsFileWithMaxCount}`,
    );
    expect(shared).toContain("static let largestShareBytes = 64 << 20");
    expect(shared).toContain("static let largestQueueBytes = 256 << 20");
    expect(shared).toContain("static let longestFileField = 255");
    expect(shared).toContain("static let largestPiece = 262144");
    expect(shared).toContain("static let mostShares = 64");
  });

  test("the queue containing unsent text and file names is excluded from backups before writing", () => {
    const shared = swift("Shared/TendShared.swift");
    expect(shared).toContain("values.isExcludedFromBackup = true");
    const protect = shared.indexOf(
      "try TendShared.makePrivateFolder(at.deletingLastPathComponent())",
    );
    expect(protect).toBeGreaterThan(-1);
    expect(
      shared.indexOf("try JSONEncoder().encode(value).write"),
    ).toBeGreaterThan(protect);
  });

  test("files are copied inside the provider's callback, while the system's copy is still readable", () => {
    const share = swift("Share/ShareViewController.swift");
    const callback = share.indexOf("loadFileRepresentation(forTypeIdentifier:");
    expect(callback).toBeGreaterThan(-1);
    expect(share.indexOf("staging.copy(from: url", callback)).toBeGreaterThan(
      callback,
    );
  });

  test("the surface answers a bounded piece of a held file, and reads shares kept before files existed", () => {
    const surface = swift("App/TendSurface.swift");
    expect(surface).toContain('case "piece":');
    expect(surface).toContain("data.base64EncodedString()");
    expect(surface).toContain("queue.first(where: { $0.id == id })");
    expect(swift("Shared/TendShared.swift")).toContain(
      "decodeIfPresent([TendShareFile].self, forKey: .files) ?? []",
    );
  });

  test("from launch, the image picker says the camera is missing and asks the system about every other source", () => {
    const surface = swift("App/TendSurface.swift");
    const launched = surface.slice(
      surface.indexOf("private func launched("),
      surface.indexOf("fileprivate func opened("),
    );
    expect(launched).toContain("hideCamera()");
    const hiding = surface.slice(
      surface.indexOf("private func hideCamera()"),
      surface.indexOf("private func install("),
    );
    expect(hiding).toContain("object_getClass(UIImagePickerController.self)");
    expect(hiding).toContain(
      "#selector(UIImagePickerController.isSourceTypeAvailable(_:))",
    );
    expect(hiding).toContain(
      "source != UIImagePickerController.SourceType.camera.rawValue && previous(picker, selector, source)",
    );
    expect(hiding).toContain(
      'install(type, selector, imp_implementationWithBlock(block), "B@:q")',
    );
  });

  test("from launch, what WebKit keeps for the page is left out of backups through the shared private folder", () => {
    const surface = swift("App/TendSurface.swift");
    const launched = surface.slice(
      surface.indexOf("private func launched("),
      surface.indexOf("fileprivate func opened("),
    );
    expect(launched).toContain("keepPageOutOfBackups()");
    const keeping = surface.slice(
      surface.indexOf("private func keepPageOutOfBackups()"),
      surface.indexOf("private func install("),
    );
    expect(keeping).toContain(
      'FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("WebKit", isDirectory: true)',
    );
    expect(keeping).toContain("try TendShared.makePrivateFolder(folder)");
    expect(keeping).toContain("NSLog(");
    expect(swift("Shared/TendShared.swift")).toContain(
      "values.isExcludedFromBackup = true",
    );
  });

  test("the widget opens tend://pinned, and the surface takes only that link and a push's ticket", () => {
    expect(swift("Widget/TendWidget.swift")).toContain(
      'URL(string: "tend://pinned")',
    );
    const surface = swift("App/TendSurface.swift");
    expect(surface).toContain('private let pinnedLink = "tend://pinned"');
    expect(surface).toContain('private let askLink = "tend://ask?ticket="');
    expect(surface).toContain("private let ticketLength = 208");
    expect(swift("Shared/TendShared.swift")).toContain(
      "static let longestShare = 32768",
    );
  });

  test("the extensions carry the pinned version and build, so App Store Connect takes them beside the app", () => {
    for (const name of ["TendWidget", "TendShare"]) {
      expect(targetsOf(SIGNED)[name]!.info.properties).toMatchObject({
        CFBundleShortVersionString: "0.1.76",
        CFBundleVersion: "42",
      });
    }
  });

  test("signed, each extension is signed by hand for Apple Distribution with its own profile, and the app asks production push", () => {
    const targets = targetsOf(SIGNED);
    expect(targets[APP]!.entitlements.properties["aps-environment"]).toBe(
      "production",
    );
    expect(targets[APP]!.settings.base.DEVELOPMENT_TEAM).toBeUndefined();
    const signing = (name: string) => {
      const base = targets[name]!.settings.base;
      return [
        base.DEVELOPMENT_TEAM,
        base.CODE_SIGN_STYLE,
        base["CODE_SIGN_IDENTITY[sdk=iphoneos*]"],
        base["PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]"],
      ];
    };
    expect(signing("TendWidget")).toEqual([
      "ABCDE12345",
      "Manual",
      "Apple Distribution",
      "Tend Widget Store",
    ]);
    expect(signing("TendShare")).toEqual([
      "ABCDE12345",
      "Manual",
      "Apple Distribution",
      "Tend Share Store",
    ]);
  });
});
