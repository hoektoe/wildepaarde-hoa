export type SignerPalette = {
  color: string;
  tint: string;
};

export function getSignerPalette(index: number): SignerPalette {
  if (index === 0) {
    return {
      color: "var(--signer-1)",
      tint: "var(--signer-1-tint)",
    };
  }

  if (index === 1) {
    return {
      color: "var(--signer-2)",
      tint: "var(--signer-2-tint)",
    };
  }

  if (index === 2) {
    return {
      color: "var(--signer-3)",
      tint: "var(--signer-3-tint)",
    };
  }

  // Wilde Paarde: eight colours, then they repeat, so signer 5 on is not
  // green like signer 4.
  const slot = (index % 8) + 1;

  return {
    color: `var(--signer-${String(slot)})`,
    tint: `var(--signer-${String(slot)}-tint)`,
  };
}
