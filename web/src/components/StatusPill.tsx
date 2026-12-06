export type SemanticStatus =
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
  | "Read-Only RPC Inspection"
  | "Live Chain 44005"
  | "Local Fork 440050";

const VARIANT_CLASS: Record<SemanticStatus, string> = {
  "Funded in ERC-6551 Vault": "pill-vault",
  "Validated & Settled": "pill-settled",
  "Auto-Chargeback Refunded": "pill-chargeback",
  "Agent Locked Out (3/3 Strikes)": "pill-lockout",
  "Quantum Seal Active": "pill-quantum",
  "Abelian ZK-Verified": "pill-settled",
  "Virtual Batch": "pill-vault",
  Sequenced: "pill-neutral",
  "Treasury Frozen": "pill-lockout",
  "Mandate Active": "pill-settled",
  "Read-Only RPC Inspection": "pill-neutral",
  "Live Chain 44005": "pill-settled",
  "Local Fork 440050": "pill-vault",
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
      <span>{label ?? status}</span>
    </span>
  );
}
