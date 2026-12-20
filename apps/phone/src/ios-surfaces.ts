import type { Files } from "../../../packages/world/src/index";

export type SurfaceVersion = { readonly short: string; readonly build: string };

export type SurfaceProfiles = {
  readonly team: string;
  readonly widget: string;
  readonly share: string;
};

export type SurfaceSigning =
  | { readonly kind: "unsigned" }
  | ({ readonly kind: "profiles" } & SurfaceProfiles);

export type PushEnvironment = "development" | "production";

export type Surfaces =
  | { readonly kind: "off" }
  | {
      readonly kind: "on";
      readonly push: PushEnvironment;
      readonly signing: SurfaceSigning;
      readonly version: SurfaceVersion;
    };

export type SurfaceIds = {
  readonly widget: string;
  readonly share: string;
  readonly group: string;
};

export const SPEC = "surfaces.yml";

export const NATIVE = "../../ios";

export const FLAG = "TEND_SURFACES";

export const EXTENSIONS = ["TendWidget", "TendShare"] as const;

export type Extension = (typeof EXTENSIONS)[number];

const INCLUDE = `include:\n  - ${SPEC}\n`;

const INCLUDED = /^include\s*:/m;

const FIRST_TARGET = /^targets:[ \t]*\n[ \t]+([^\s:#]+)[ \t]*:/m;

const DISTRIBUTION = "Apple Distribution";

const SWIFT_VERSION = "5.0";

const DEPLOYMENT = "16.0";

const MOST_SHARED_FILES = 8;

export const surfaceIds = (identifier: string): SurfaceIds => ({
  widget: `${identifier}.widget`,
  share: `${identifier}.share`,
  group: `group.${identifier}`,
});

export const extensionIdOf = (ids: SurfaceIds, extension: Extension): string =>
  extension === "TendWidget" ? ids.widget : ids.share;

const sources = (...folders: readonly string[]) =>
  folders.map((folder) => ({ path: `${NATIVE}/${folder}` }));

export const PRIVACY_MANIFEST = "PrivacyInfo.xcprivacy";

const privacy = {
  path: `${NATIVE}/Privacy/${PRIVACY_MANIFEST}`,
  buildPhase: "resources",
};

const signingSettings = (
  signing: SurfaceSigning,
  profile: (profiles: SurfaceProfiles) => string,
): Record<string, string> =>
  signing.kind === "unsigned"
    ? {}
    : {
        DEVELOPMENT_TEAM: signing.team,
        CODE_SIGN_STYLE: "Manual",
        "CODE_SIGN_IDENTITY[sdk=iphoneos*]": DISTRIBUTION,
        "PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]": profile(signing),
      };

const extensionTarget = (
  name: Extension,
  id: string,
  group: string,
  version: SurfaceVersion,
  signing: Record<string, string>,
  extension: Record<string, unknown>,
  frameworks: readonly string[],
) => ({
  type: "app-extension",
  platform: "iOS",
  deploymentTarget: DEPLOYMENT,
  sources:
    name === "TendWidget"
      ? [
          ...sources("Widget", "Shared"),
          privacy,
          ...["blue", "sage"].map((color) => ({
            path: `../../../../apps/app/src/face/widget/tendy-${color}.png`,
            buildPhase: "resources",
          })),
        ]
      : [...sources("Share", "Shared"), privacy],
  info: {
    path: `${name}/Info.plist`,
    properties: {
      CFBundleDisplayName: "Tend",
      CFBundleShortVersionString: version.short,
      CFBundleVersion: version.build,
      TendAppGroup: group,
      NSExtension: extension,
    },
  },
  entitlements: {
    path: `${name}/${name}.entitlements`,
    properties: { "com.apple.security.application-groups": [group] },
  },
  settings: {
    base: {
      PRODUCT_BUNDLE_IDENTIFIER: id,
      PRODUCT_NAME: name,
      SWIFT_VERSION,
      TARGETED_DEVICE_FAMILY: "1,2",
      SKIP_INSTALL: "YES",
      ...signing,
    },
  },
  dependencies: frameworks.map((sdk) => ({ sdk })),
});

export const surfacesSpec = (
  app: string,
  identifier: string,
  surfaces: Surfaces,
): object => {
  const base = {
    sources: [...sources("App", "Shared"), privacy],
    settings: { base: { SWIFT_VERSION } },
  };
  if (surfaces.kind === "off") return { targets: { [app]: base } };
  const ids = surfaceIds(identifier);
  const { group } = ids;
  const { signing, version } = surfaces;
  return {
    targets: {
      [app]: {
        ...base,
        settings: {
          base: {
            SWIFT_VERSION,
            SWIFT_ACTIVE_COMPILATION_CONDITIONS: `$(inherited) ${FLAG}`,
          },
        },
        info: {
          path: `${app}/Info.plist`,
          properties: { TendAppGroup: group },
        },
        entitlements: {
          path: `${app}/${app}.entitlements`,
          properties: {
            "aps-environment": surfaces.push,
            "com.apple.security.application-groups": [group],
          },
        },
        dependencies: [
          ...EXTENSIONS.map((target) => ({ target })),
          { sdk: "UserNotifications.framework" },
          { sdk: "WidgetKit.framework" },
        ],
      },
      TendWidget: extensionTarget(
        "TendWidget",
        ids.widget,
        group,
        version,
        signingSettings(signing, (profiles) => profiles.widget),
        { NSExtensionPointIdentifier: "com.apple.widgetkit-extension" },
        ["WidgetKit.framework", "SwiftUI.framework"],
      ),
      TendShare: extensionTarget(
        "TendShare",
        ids.share,
        group,
        version,
        signingSettings(signing, (profiles) => profiles.share),
        {
          NSExtensionPointIdentifier: "com.apple.share-services",
          NSExtensionPrincipalClass:
            "$(PRODUCT_MODULE_NAME).ShareViewController",
          NSExtensionAttributes: {
            NSExtensionActivationRule: {
              NSExtensionActivationSupportsText: true,
              NSExtensionActivationSupportsWebURLWithMaxCount: 1,
              NSExtensionActivationSupportsImageWithMaxCount: MOST_SHARED_FILES,
              NSExtensionActivationSupportsMovieWithMaxCount: MOST_SHARED_FILES,
              NSExtensionActivationSupportsFileWithMaxCount: MOST_SHARED_FILES,
              NSExtensionActivationSupportsAttachmentsWithMaxCount:
                MOST_SHARED_FILES,
            },
          },
        },
        ["UIKit.framework", "UniformTypeIdentifiers.framework"],
      ),
    },
  };
};

const included = (project: string): string | null => {
  if (project.includes(INCLUDE)) return project;
  return INCLUDED.test(project) ? null : `${INCLUDE}${project}`;
};

export const withSurfaces = async (
  files: Files,
  generated: string,
  identifier: string,
  surfaces: Surfaces,
): Promise<string | null> => {
  const path = `${generated}/project.yml`;
  const project = new TextDecoder().decode(await files.read(path));
  const app = FIRST_TARGET.exec(project)?.[1] ?? null;
  if (app === null)
    return `${path} names no target under targets:, so Tend's widget, share and push code have no app to join: the Tauri template moved, and apps/phone/src/ios-surfaces.ts must follow it.`;
  const withInclude = included(project);
  if (withInclude === null)
    return `${path} already includes another spec, and Tend's ${SPEC} would be merged beside something it does not know: the Tauri template moved, and apps/phone/src/ios-surfaces.ts must follow it.`;
  await files.writeAtomic(
    `${generated}/${SPEC}`,
    new TextEncoder().encode(
      `${JSON.stringify(surfacesSpec(app, identifier, surfaces), null, 2)}\n`,
    ),
  );
  await files.writeAtomic(path, new TextEncoder().encode(withInclude));
  return null;
};

export const appexOf = (app: string, extension: Extension): string =>
  `${app}/PlugIns/${extension}.appex`;

export const builtSurfaceRefusals = async (
  files: Files,
  app: string,
  surfaces: Surfaces,
): Promise<readonly string[]> => {
  if (surfaces.kind === "off") return [];
  const missing: string[] = [];
  for (const extension of EXTENSIONS)
    if (
      (await files.kind(`${appexOf(app, extension)}/Info.plist`)).kind !==
      "file"
    )
      missing.push(
        `${app} holds no ${extension}.appex, so the ${extension === "TendWidget" ? "widget" : "share sheet"} would not appear`,
      );
  return missing;
};
