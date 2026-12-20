import { expect, test } from "bun:test";
import {
  checkDeviceInfo,
  checkExportCompliance,
  checkPrivacyManifest,
  checkSdk,
  requestOf,
} from "./ios-unsigned";

const request = requestOf("0.1.78", "1078", "0.1.78");
const device = {
  CFBundleIdentifier: "dev.tend.window",
  CFBundleShortVersionString: "0.1.78",
  CFBundleVersion: "1078",
  CFBundleSupportedPlatforms: ["iPhoneOS"],
  UIDeviceFamily: [1, 2],
  CFBundleExecutable: "Tend",
};

test("the unsigned device build requires pinned source and a positive decimal build number", () => {
  for (const number of ["", "0", "1.0", "012", "../1", "2100000001"])
    expect(() => requestOf("0.1.78", number, "0.1.78")).toThrow();
  expect(() => requestOf("0.1.78", "1078", "0.1.77")).toThrow();
});

test("a simulator, wrong app, altered marketing or build version, missing iPad, or an invalid executable cannot ship", () => {
  expect(checkDeviceInfo(device, "dev.tend.window", request)).toBe("Tend");
  for (const patch of [
    { CFBundleSupportedPlatforms: ["iPhoneSimulator"] },
    { CFBundleVersion: "1077" },
    { CFBundleShortVersionString: "0.1.77" },
    { CFBundleIdentifier: "dev.other" },
    { UIDeviceFamily: [1] },
    { CFBundleExecutable: "../other" },
  ]) {
    expect(() =>
      checkDeviceInfo({ ...device, ...patch }, "dev.tend.window", request),
    ).toThrow();
  }
});

test("the app declares encryption beyond what iOS provides, since it seals with ML-KEM-768 and X25519 itself", () => {
  expect(() =>
    checkExportCompliance({ ITSAppUsesNonExemptEncryption: false }),
  ).not.toThrow();
  for (const info of [
    {},
    { ITSAppUsesNonExemptEncryption: true },
    { ITSAppUsesNonExemptEncryption: "NO" },
  ])
    expect(() => checkExportCompliance(info)).toThrow();
});

test("every bundle carries a privacy manifest that tracks nothing and gives the reason for reading file dates", () => {
  const fileDates = {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
    NSPrivacyAccessedAPITypeReasons: ["C617.1"],
  };
  expect(() =>
    checkPrivacyManifest({
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [fileDates],
    }),
  ).not.toThrow();
  for (const manifest of [
    {},
    { NSPrivacyTracking: true, NSPrivacyAccessedAPITypes: [fileDates] },
    { NSPrivacyTracking: false },
    {
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [
        { ...fileDates, NSPrivacyAccessedAPITypeReasons: ["DDA9.1"] },
      ],
    },
  ])
    expect(() => checkPrivacyManifest(manifest)).toThrow();
});

test("every bundle is built with the iOS 27 SDK or later, which App Store Connect requires from April 2027", () => {
  const built = {
    DTPlatformName: "iphoneos",
    DTSDKName: "iphoneos27.2",
    DTPlatformVersion: "27.2",
  };
  expect(checkSdk(built, "dev.tend.window")).toBe("iphoneos27.2");
  expect(
    checkSdk(
      { ...built, DTSDKName: "iphoneos28.0", DTPlatformVersion: "28.0" },
      "dev.tend.window",
    ),
  ).toBe("iphoneos28.0");
  for (const patch of [
    { DTSDKName: "iphoneos26.5", DTPlatformVersion: "26.5" },
    { DTSDKName: "iphonesimulator27.2" },
    { DTPlatformName: "iphonesimulator" },
    { DTPlatformVersion: "26.5" },
    { DTSDKName: undefined },
    { DTPlatformVersion: undefined },
  ]) {
    expect(() => checkSdk({ ...built, ...patch }, "dev.tend.window")).toThrow();
  }
});
