export const withoutAnalyticsDefaults = (code: string): string =>
  code
    .replace(
      /"https:\/\/[a-z0-9]+\.cloudfront\.net"/g,
      '"https://telemetry.invalid"',
    )
    .replace(/"phc_[A-Za-z0-9]+"/g, '""');
