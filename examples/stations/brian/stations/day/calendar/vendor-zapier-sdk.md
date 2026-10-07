# Calendar SDK bundle

`vendor-zapier-sdk.js` is the self-contained bundle used by Day's calendar
adapter. It keeps captured station replacements independent of an installed
`node_modules` tree. It was built with Bun 1.4.2 from the existing installed
Zapier SDK and exports only the four functions the adapter consumes.

Bundled package versions:

- `@zapier/zapier-sdk`: 0.114.4
- `@zapier/zapier-sdk-core`: 0.15.1
- `@zapier/kitcore`: 0.21.3
- `@zapier/policy-context`: 1.2.2
- `zod`: 4.3.6

The build replaced the optional `@zapier/zapier-sdk-cli/login` import with a
module that throws: Day uses its configured client credentials, and the
interactive CLI login is unavailable in a captured replacement. Node builtins
use explicit `node:` imports. The declaration facade describes the adapter's
existing client contract. The SDK credentials, bounded fetch, cancellation,
network retry limit, and approval mode remain configured by `zapier-sdk.ts`.

The matching Zapier and Zod notices are in `vendor-zapier-sdk.LICENSE`.
Generic dependency capture and authoring SDK distribution remain follow-up
deployment work; this bundle preserves the verified live calendar repair.
