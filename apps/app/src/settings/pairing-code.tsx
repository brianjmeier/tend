export function PairingCode({ code }: { readonly code: string }) {
  return (
    <span
      data-phone-code=""
      className="font-mono text-figure font-semibold tracking-[0.14em] text-ink"
    >
      {code}
    </span>
  );
}
