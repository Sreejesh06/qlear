export type SemanticStatus =
  | "Waiting for Delivery"
  | "Held in Escrow"
  | "Paid"
  | "Vendor Paid"
  | "Verified"
  | "Refunded"
  | "100% Refunded"
  | "Attack Blocked"
  | "Vault Frozen"
  | "Quantum Lock Active"
  | "Spend Rules Active"
  | "Funded in ERC-6551 Vault"
  | "Validated & Settled"
  | "Auto-Chargeback Refunded"
  | "Agent Locked Out (3/3 Strikes)"
  | "Quantum Seal Active"
  | "Abelian ZK-Verified"
  | "Virtual Batch"
  | "Sequenced"
  | "Treasury Frozen"
  | "Mandate Active"
  | "Not Armed"
  | "Read-Only RPC Inspection"
  | "Live Chain 44005"
  | "Local Fork 440050";

const VARIANT_CLASS: Record<SemanticStatus, string> = {
  "Waiting for Delivery": "pill-amber",
  "Held in Escrow": "pill-amber",
  Paid: "pill-emerald",
  "Vendor Paid": "pill-emerald",
  Verified: "pill-emerald",
  Refunded: "pill-rose",
  "100% Refunded": "pill-rose",
  "Attack Blocked": "pill-rose",
  "Vault Frozen": "pill-rose",
  "Quantum Lock Active": "pill-violet",
  "Spend Rules Active": "pill-emerald",
  "Funded in ERC-6551 Vault": "pill-amber",
  "Validated & Settled": "pill-emerald",
  "Auto-Chargeback Refunded": "pill-rose",
  "Agent Locked Out (3/3 Strikes)": "pill-rose",
  "Quantum Seal Active": "pill-violet",
  "Abelian ZK-Verified": "pill-emerald",
  "Virtual Batch": "pill-amber",
  Sequenced: "pill-neutral",
  "Treasury Frozen": "pill-rose",
  "Mandate Active": "pill-emerald",
  "Not Armed": "pill-neutral",
  "Read-Only RPC Inspection": "pill-neutral",
  "Live Chain 44005": "pill-emerald",
  "Local Fork 440050": "pill-violet",
};

const HUMAN_DISPLAY_LABEL: Partial<Record<SemanticStatus, string>> = {
  "Funded in ERC-6551 Vault": "Waiting for Delivery",
  "Validated & Settled": "Paid",
  "Auto-Chargeback Refunded": "Refunded",
  "Agent Locked Out (3/3 Strikes)": "Locked After 3 Strikes",
  "Quantum Seal Active": "Quantum Lock Active",
  "Treasury Frozen": "Vault Frozen",
  "Mandate Active": "Spend Rules Active",
  "Read-Only RPC Inspection": "Live Preview",
};

export function StatusPill({
  status,
  label,
}: {
  status: SemanticStatus;
  label?: string;
}) {
  const cls = VARIANT_CLASS[status] ?? "pill-neutral";
  return (
    <span className={`status-pill ${cls}`}>
      <span className="status-pill-dot" aria-hidden="true" />
      <span>{label ?? HUMAN_DISPLAY_LABEL[status] ?? status}</span>
    </span>
  );
}
