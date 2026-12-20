type By =
  | { readonly kind: "tendy" }
  | { readonly kind: "person" }
  | { readonly kind: "toolkit"; readonly toolkit: string };

export type MadeBy = { readonly by: By };

export type Kettle = { readonly litres: number };
