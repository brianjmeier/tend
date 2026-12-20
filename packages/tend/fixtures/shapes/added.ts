type By = { readonly kind: "tendy" } | { readonly kind: "person" };

export type MadeBy = { readonly by: By };

export type Kettle = { readonly litres: number };

export type Teapot = { readonly cups: number };
