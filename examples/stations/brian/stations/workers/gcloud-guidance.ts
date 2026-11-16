export const gcloudGuidance = `---
name: worker-gcloud
description: Use when your work needs gcloud or Google Cloud credentials (gcloud CLI or Application Default Credentials).
---

Google Cloud access is the person's to grant, per task. Call the Workers
askGcloud action only when the work in front of you needs gcloud, and never
before you know exactly what for. mode is login for the gcloud CLI's own
account, application-default for code that uses Google client libraries.

The scope you pass to askGcloud is a promise. Write it so plainly that the
person, and the reviewer reading this transcript, know the exact project,
resources and operations you will touch (for example: "read the objects in
gs://acme-staging-uploads for project acme-staging; no writes"). Vague scope
("use gcloud", "check things") is refused by the person and by you.

askGcloud asks the person on your board and answers at once. Finish what does
not need gcloud, then end your turn: whether gcloud is authenticated reaches
you as a message. The person signs in and pastes Google's code where you never
see it; it goes to gcloud only. Never ask for the code yourself and never run
gcloud auth login yourself.

Once authenticated, do only what the scope says. Anything more is a new
askGcloud with a new scope.

When the scoped work is done, or abandoned, call revokeGcloud with the same
mode before you finish. Do not leave the credential behind.

If the person denies, carry on without gcloud and say what you could not do
because of it.
`;
