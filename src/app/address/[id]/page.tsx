"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getAccountInfo } from "@/lib/api";

interface AccountData {
  address: string;
  nonce: number;
  free: string;
  reserved: string;
  frozen: string;
}

export default function AddressPage() {
  const params = useParams();
  const address = params.id as string;
  const [account, setAccount] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const data = await getAccountInfo(address);
        if (data) {
          setAccount(data);
        } else {
          setError("Account not found");
        }
      } catch {
        setError("Failed to load account");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [address]);

  if (loading) {
    return <p className="text-[var(--text-secondary)] text-center py-12">Loading...</p>;
  }

  if (error || !account) {
    return (
      <div className="card text-center py-12">
        <p className="text-red-400">{error || "Account not found"}</p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Account</h1>

      <div className="card">
        <div className="space-y-4">
          <div>
            <p className="text-[var(--text-secondary)] text-xs uppercase tracking-wider mb-1">
              Address
            </p>
            <p className="hash text-base">{account.address}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-[var(--border)]">
            <BalanceItem label="Free Balance" value={formatBalance(account.free)} />
            <BalanceItem label="Reserved" value={formatBalance(account.reserved)} />
            <BalanceItem label="Frozen" value={formatBalance(account.frozen)} />
            <BalanceItem label="Nonce" value={account.nonce.toString()} />
          </div>
        </div>
      </div>
    </div>
  );
}

function BalanceItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[var(--text-secondary)] text-xs uppercase tracking-wider mb-1">
        {label}
      </p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}

function formatBalance(raw: string): string {
  const n = BigInt(raw);
  const decimals = BigInt(10 ** 18);
  const whole = n / decimals;
  const frac = n % decimals;
  if (frac === 0n) return whole.toLocaleString() + " QTM";
  const fracStr = frac.toString().padStart(18, "0").replace(/0+$/, "");
  return `${whole.toLocaleString()}.${fracStr.slice(0, 4)} QTM`;
}
