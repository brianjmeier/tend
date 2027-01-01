export const ANDROID_PROJECT = "tend-android-f764d0cb";
export const ANDROID_SENDER =
  "https://tend-alerts-f764d0cb.vercel.app/api/push";
export const ANDROID_ADDRESS = /^[A-Za-z0-9_-]{123,1403}$/;
export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

export const fcmUrl = (project: string) =>
  "https://fcm.googleapis.com/v1/projects/" +
  encodeURIComponent(project) +
  "/messages:send";

export const fcmMessage = (
  token: string,
  data:
    | { readonly ticket: string }
    | { readonly address: string; readonly challenge: string },
) => ({
  message: {
    token,
    data,
    android: { priority: "ticket" in data ? "HIGH" : "NORMAL", ttl: "300s" },
  },
});

export const retiredByFcm = (body: unknown): boolean => {
  if (!body || typeof body !== "object" || !("error" in body)) return false;
  const error = body.error;
  if (
    !error ||
    typeof error !== "object" ||
    !("details" in error) ||
    !Array.isArray(error.details)
  )
    return false;
  return error.details.some((detail) =>
    ["UNREGISTERED", "SENDER_ID_MISMATCH", "INVALID_ARGUMENT"].includes(
      detail?.errorCode,
    ),
  );
};
