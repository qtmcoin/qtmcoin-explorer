import { ApiPromise, WsProvider } from "@polkadot/api";

const DEFAULT_RPC = process.env.NEXT_PUBLIC_RPC_URL || "ws://127.0.0.1:9944";

let apiInstance: ApiPromise | null = null;

export async function getApi(): Promise<ApiPromise> {
  if (apiInstance && apiInstance.isConnected) {
    return apiInstance;
  }
  const provider = new WsProvider(DEFAULT_RPC);
  apiInstance = await ApiPromise.create({ provider });
  return apiInstance;
}

export interface BlockSummary {
  number: number;
  hash: string;
  parentHash: string;
  stateRoot: string;
  extrinsicsRoot: string;
  timestamp: number | null;
  extrinsicCount: number;
}

export interface ExtrinsicInfo {
  index: number;
  hash: string;
  section: string;
  method: string;
  args: string;
  signer: string | null;
  success: boolean;
}

export async function getLatestBlocks(count: number): Promise<BlockSummary[]> {
  const api = await getApi();
  const header = await api.rpc.chain.getHeader();
  const latestNum = header.number.toNumber();
  const blocks: BlockSummary[] = [];

  const start = Math.max(0, latestNum - count + 1);
  for (let i = latestNum; i >= start; i--) {
    const hash = await api.rpc.chain.getBlockHash(i);
    const block = await api.rpc.chain.getBlock(hash);
    const header = block.block.header;

    let timestamp: number | null = null;
    for (const ext of block.block.extrinsics) {
      if (
        ext.method.section === "timestamp" &&
        ext.method.method === "set"
      ) {
        timestamp = Number(ext.method.args[0].toString());
        break;
      }
    }

    blocks.push({
      number: i,
      hash: hash.toHex(),
      parentHash: header.parentHash.toHex(),
      stateRoot: header.stateRoot.toHex(),
      extrinsicsRoot: header.extrinsicsRoot.toHex(),
      timestamp,
      extrinsicCount: block.block.extrinsics.length,
    });
  }
  return blocks;
}

export async function getBlock(
  hashOrNumber: string
): Promise<{ block: BlockSummary; extrinsics: ExtrinsicInfo[] } | null> {
  const api = await getApi();

  let hash: string;
  if (hashOrNumber.startsWith("0x")) {
    hash = hashOrNumber;
  } else {
    const num = parseInt(hashOrNumber, 10);
    if (isNaN(num)) return null;
    const h = await api.rpc.chain.getBlockHash(num);
    hash = h.toHex();
  }

  try {
    const signedBlock = await api.rpc.chain.getBlock(hash);
    const header = signedBlock.block.header;
    const number = header.number.toNumber();

    const apiAt = await api.at(hash);
    const events = await apiAt.query.system.events();

    let timestamp: number | null = null;
    const extrinsics: ExtrinsicInfo[] = [];

    signedBlock.block.extrinsics.forEach((ext, idx) => {
      if (ext.method.section === "timestamp" && ext.method.method === "set") {
        timestamp = Number(ext.method.args[0].toString());
      }

      // Check if extrinsic succeeded
      let success = true;
      (events as any).forEach((record: any) => {
        const { event, phase } = record;
        if (phase.isApplyExtrinsic && phase.asApplyExtrinsic.eq(idx)) {
          if (api.events.system.ExtrinsicFailed.is(event)) {
            success = false;
          }
        }
      });

      extrinsics.push({
        index: idx,
        hash: ext.hash.toHex(),
        section: ext.method.section,
        method: ext.method.method,
        args: JSON.stringify(ext.method.args.map((a) => a.toHuman())),
        signer: ext.isSigned ? ext.signer.toString() : null,
        success,
      });
    });

    return {
      block: {
        number,
        hash,
        parentHash: header.parentHash.toHex(),
        stateRoot: header.stateRoot.toHex(),
        extrinsicsRoot: header.extrinsicsRoot.toHex(),
        timestamp,
        extrinsicCount: extrinsics.length,
      },
      extrinsics,
    };
  } catch {
    return null;
  }
}

export async function getAccountInfo(address: string) {
  const api = await getApi();
  try {
    const account = await api.query.system.account(address);
    const data = (account as any).data;
    return {
      address,
      nonce: (account as any).nonce.toNumber(),
      free: data.free.toString(),
      reserved: data.reserved.toString(),
      frozen: data.frozen?.toString() || "0",
    };
  } catch {
    return null;
  }
}

export async function getChainInfo() {
  const api = await getApi();
  const [chain, name, version, header, health] = await Promise.all([
    api.rpc.system.chain(),
    api.rpc.system.name(),
    api.rpc.system.version(),
    api.rpc.chain.getHeader(),
    api.rpc.system.health(),
  ]);
  return {
    chain: chain.toString(),
    nodeName: name.toString(),
    nodeVersion: version.toString(),
    bestBlock: header.number.toNumber(),
    peers: health.peers.toNumber(),
    isSyncing: health.isSyncing.isTrue,
  };
}
